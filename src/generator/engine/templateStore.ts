/**
 * Persistence layer for external AKMT templates.
 *
 * Two sources are supported:
 *  - IndexedDB (`arknights-akmt-store` / `templates`), where user-installed
 *    templates are stored as raw zip bytes so they survive a reload;
 *  - a portable folder served from `/external-templates/`, described by an
 *    `index.json` manifest, which lets a template pack ship without install.
 *
 * This module deliberately depends only on `templates.ts` types (no runtime
 * import) so it stays usable from any entry point without a cycle.
 */
import type { ExternalTemplateId } from './templates';

const DB_NAME = 'arknights-akmt-store';
const DB_VERSION = 1;
const STORE_NAME = 'templates';

const PORTABLE_INDEX_URL = '/external-templates/index.json';
const PORTABLE_DIR = '/external-templates';

/** The exact record shape persisted in IndexedDB. */
export interface StoredExternalTemplate {
  id: ExternalTemplateId;
  rawZipBytes: Uint8Array;
  installedAt: number;
}

/** A template zip discovered in the portable `/external-templates/` folder. */
export interface PortableTemplateFile {
  fileName: string;
  rawZipBytes: Uint8Array;
}

// ---- Internals -----------------------------------------------------------

function isExternalId(value: unknown): value is ExternalTemplateId {
  return typeof value === 'string' && value.startsWith('ext:');
}

function toUint8Array(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value.slice(0));
  }
  return null;
}

/** Validates a value read back from IndexedDB into a typed record. */
function parseStoredRecord(value: unknown): StoredExternalTemplate | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as { id?: unknown; rawZipBytes?: unknown; installedAt?: unknown };
  if (!isExternalId(record.id)) return null;
  const bytes = toUint8Array(record.rawZipBytes);
  if (!bytes || bytes.byteLength === 0) return null;
  const installedAt =
    typeof record.installedAt === 'number' && Number.isFinite(record.installedAt)
      ? record.installedAt
      : Date.now();
  return { id: record.id, rawZipBytes: bytes, installedAt };
}

let dbPromise: Promise<IDBDatabase> | null = null;

function resetDatabaseCache(): void {
  dbPromise = null;
}

function openRawDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB，无法持久化外部模板'));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(new Error(`无法打开本地模板数据库：${describeError(err)}`));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer version wants the database: drop our handle so it can upgrade.
      db.onversionchange = () => {
        db.close();
        resetDatabaseCache();
      };
      resolve(db);
    };
    request.onerror = () => {
      reject(new Error(`无法打开本地模板数据库：${describeError(request.error)}`));
    };
    request.onblocked = () => {
      reject(new Error('本地模板数据库被另一个标签页占用，请关闭其它页面后重试'));
    };
  });
}

function openDatabase(): Promise<IDBDatabase> {
  const cached = dbPromise;
  if (cached) return cached;
  const created = openRawDatabase().catch((err: unknown) => {
    resetDatabaseCache();
    throw err;
  });
  dbPromise = created;
  return created;
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return String(err);
}

function readAllRecords(store: IDBObjectStore): Promise<unknown[]> {
  return new Promise<unknown[]>((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => {
      resolve(request.result as unknown[]);
    };
    request.onerror = () => {
      reject(new Error(`读取外部模板列表失败：${describeError(request.error)}`));
    };
  });
}

// ---- IndexedDB API -------------------------------------------------------

/** Inserts or replaces a template record (keyed by `id`). */
export async function saveTemplateToDb(
  id: ExternalTemplateId,
  rawZipBytes: Uint8Array,
): Promise<void> {
  const db = await openDatabase();
  const record: StoredExternalTemplate = {
    id,
    // Copy so we never persist a view over a larger (shared) buffer.
    rawZipBytes: new Uint8Array(rawZipBytes),
    installedAt: Date.now(),
  };

  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STORE_NAME, 'readwrite');
    } catch (err) {
      reject(new Error(`无法写入外部模板：${describeError(err)}`));
      return;
    }

    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(new Error(`写入外部模板失败：${describeError(tx.error)}`));
    };
    tx.onabort = () => {
      reject(new Error(`写入外部模板被中止：${describeError(tx.error)}`));
    };

    try {
      tx.objectStore(STORE_NAME).put(record);
    } catch (err) {
      reject(new Error(`写入外部模板失败：${describeError(err)}`));
    }
  });
}

/** Loads every persisted template; malformed records are skipped. */
export async function loadAllTemplatesFromDb(): Promise<StoredExternalTemplate[]> {
  const db = await openDatabase();
  const raw = await new Promise<unknown[]>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STORE_NAME, 'readonly');
    } catch (err) {
      reject(new Error(`无法读取外部模板：${describeError(err)}`));
      return;
    }
    readAllRecords(tx.objectStore(STORE_NAME)).then(resolve, reject);
  });

  const out: StoredExternalTemplate[] = [];
  for (const item of raw) {
    const record = parseStoredRecord(item);
    if (record) out.push(record);
  }
  return out;
}

/** Deletes a single persisted template; a missing key is not an error. */
export async function deleteTemplateFromDb(id: ExternalTemplateId): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STORE_NAME, 'readwrite');
    } catch (err) {
      reject(new Error(`无法删除外部模板：${describeError(err)}`));
      return;
    }

    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(new Error(`删除外部模板失败：${describeError(tx.error)}`));
    };
    tx.onabort = () => {
      reject(new Error(`删除外部模板被中止：${describeError(tx.error)}`));
    };

    try {
      tx.objectStore(STORE_NAME).delete(id);
    } catch (err) {
      reject(new Error(`删除外部模板失败：${describeError(err)}`));
    }
  });
}

// ---- Portable folder discovery -------------------------------------------

function isPortableFileName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const name = value.trim();
  if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) return false;
  const lower = name.toLowerCase();
  return lower.endsWith('.akmt') || lower.endsWith('.zip');
}

function parsePortableIndex(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const files = (value as { files?: unknown }).files;
  if (!Array.isArray(files)) return [];
  return files.filter(isPortableFileName).map((name) => name.trim());
}

/**
 * Lightweight enumeration of `/external-templates/index.json`.
 * Any failure (missing index, bad JSON, network error) yields `[]`.
 */
export async function discoverPortableTemplates(): Promise<PortableTemplateFile[]> {
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return [];
  }
  let fileNames: string[];
  try {
    const response = await fetch(PORTABLE_INDEX_URL, { cache: 'no-store' });
    if (!response.ok) return [];
    const parsed: unknown = await response.json();
    fileNames = parsePortableIndex(parsed);
  } catch {
    return [];
  }

  if (fileNames.length === 0) return [];
  const unique = Array.from(new Set(fileNames));

  const downloads = await Promise.all(
    unique.map(async (fileName): Promise<PortableTemplateFile | null> => {
      try {
        const url = `${PORTABLE_DIR}/${encodeURIComponent(fileName)}`;
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) return null;
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength === 0) return null;
        return { fileName, rawZipBytes: new Uint8Array(buffer) };
      } catch {
        return null;
      }
    }),
  );

  return downloads.filter((item): item is PortableTemplateFile => item !== null);
}
