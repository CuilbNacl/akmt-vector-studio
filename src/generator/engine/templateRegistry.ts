/**
 * External AKMT template registry.
 *
 * An `.akmt` file is a zip holding a `manifest.json`, optional `assets/**`
 * images, optional `fonts/**` files and an optional `preview.png`. This module
 * unpacks such archives into runtime objects (`LoadedExternalTemplate`), keeps
 * an in-memory registry, and lets the rest of the app react to changes through
 * a simple subscription.
 *
 * Templates enter through two doors:
 *  - `installAkmtZip` for user-provided files (optionally persisted to
 *    IndexedDB so they survive a reload);
 *  - `initExternalTemplates` for previously installed templates plus whatever
 *    the portable `/external-templates/` folder advertises.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';

import {
  buildTemplateDefFromManifest,
  makeExternalId,
  validateAkmtManifest,
  type AkmtManifestV1,
  type LoadedExternalTemplate,
} from './akmtTypes';
import {
  registerExternalTemplateDef,
  unregisterExternalTemplateDef,
  type ExternalTemplateId,
  type TemplateDef,
} from './templates';
import {
  deleteTemplateFromDb,
  discoverPortableTemplates,
  loadAllTemplatesFromDb,
  saveTemplateToDb,
  type PortableTemplateFile,
  type StoredExternalTemplate,
} from './templateStore';

const MANIFEST_FILE = 'manifest.json';
const ASSETS_DIR = 'assets/';
const FONTS_DIR = 'fonts/';
const PREVIEW_FILE = 'preview.png';

const IMAGE_EXTENSIONS: readonly string[] = ['.png', '.svg', '.jpg', '.jpeg', '.webp'];
const FONT_EXTENSIONS: readonly string[] = ['.ttf', '.otf', '.woff2', '.woff'];

/** Normalized zip contents keyed by slash-separated relative path. */
type ZipEntries = Record<string, Uint8Array>;

// ---- Registry state ------------------------------------------------------

const registry = new Map<ExternalTemplateId, LoadedExternalTemplate>();
const listeners = new Set<() => void>();
/** Font families already added to `document.fonts`, to avoid duplicates. */
const registeredFontFamilies = new Set<string>();

let initPromise: Promise<void> | null = null;

function notifyListeners(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch (err) {
      console.error('[templateRegistry] 外部模板监听器执行失败', err);
    }
  }
}

// ---- Small helpers -------------------------------------------------------

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return String(err);
}

function fileExtension(path: string): string {
  const [clean = ''] = path.split(/[?#]/);
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return '';
  return clean.slice(dot).toLowerCase();
}

function baseName(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return slash < 0 ? normalized : normalized.slice(slash + 1);
}

function hasExtension(path: string, extensions: readonly string[]): boolean {
  const ext = fileExtension(path);
  return extensions.includes(ext);
}

function mimeTypeFor(path: string): string {
  switch (fileExtension(path)) {
    case '.png':
      return 'image/png';
    case '.svg':
      return 'image/svg+xml';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

/** Copies a byte view into a standalone ArrayBuffer. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function makeBlob(bytes: Uint8Array, type: string): Blob {
  return new Blob([toArrayBuffer(bytes)], { type });
}

function normalizeEntryKey(key: string): string {
  return key.replace(/\\/g, '/').replace(/^\.?\//, '');
}

/**
 * Converts raw unzip output into normalized entries, transparently stripping a
 * single enclosing folder (some zips wrap everything in `my-template/`).
 */
function normalizeZipEntries(raw: Record<string, Uint8Array>): {
  entries: ZipEntries;
  rootPrefix: string;
  manifestKey: string | null;
} {
  const normalized: ZipEntries = {};
  for (const [rawKey, bytes] of Object.entries(raw)) {
    if (bytes.byteLength === 0 && rawKey.endsWith('/')) continue;
    normalized[normalizeEntryKey(rawKey)] = bytes;
  }

  // Pick the shallowest manifest.json so a nested sample zip loses out.
  let manifestKey: string | null = null;
  let manifestDepth = Number.POSITIVE_INFINITY;
  for (const key of Object.keys(normalized)) {
    if (baseName(key).toLowerCase() !== MANIFEST_FILE) continue;
    const depth = key.split('/').length;
    if (depth < manifestDepth) {
      manifestDepth = depth;
      manifestKey = key;
    }
  }

  if (!manifestKey) {
    return { entries: normalized, rootPrefix: '', manifestKey: null };
  }

  const rootPrefix = manifestKey.slice(0, manifestKey.length - MANIFEST_FILE.length);
  if (!rootPrefix) {
    return { entries: normalized, rootPrefix: '', manifestKey };
  }

  const stripped: ZipEntries = {};
  for (const [key, bytes] of Object.entries(normalized)) {
    if (!key.startsWith(rootPrefix)) continue;
    const rest = key.slice(rootPrefix.length);
    if (!rest) continue;
    stripped[rest] = bytes;
  }
  return { entries: stripped, rootPrefix, manifestKey: MANIFEST_FILE };
}

// ---- Image / font loading ------------------------------------------------

/**
 * Decodes image bytes into an `HTMLImageElement` through a Blob object URL.
 * The URL is revoked once decoding settles so nothing leaks.
 */
export function decodeImageFromBytes(
  bytes: Uint8Array,
  path: string,
): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    if (typeof Image === 'undefined' || typeof URL === 'undefined') {
      reject(new Error(`当前环境无法解码图片：${path}`));
      return;
    }

    let url: string;
    try {
      url = URL.createObjectURL(makeBlob(bytes, mimeTypeFor(path)));
    } catch (err) {
      reject(new Error(`无法为图片创建 Blob URL（${path}）：${describeError(err)}`));
      return;
    }

    const image = new Image();
    const cleanup = (): void => {
      image.onload = null;
      image.onerror = null;
      image.onabort = null;
      // The element keeps its decoded bitmap; only the object URL is released.
      URL.revokeObjectURL(url);
    };

    image.onload = () => {
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      cleanup();
      reject(new Error(`图片解码失败：${path}`));
    };
    image.onabort = () => {
      cleanup();
      reject(new Error(`图片解码被中止：${path}`));
    };

    image.src = url;
  });
}

/** Extracts `fonts/**` entries and registers them with the document. */
export async function registerFontsFromZip(entries: Record<string, Uint8Array>): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;

  const fontEntries = Object.entries(entries).filter(
    ([key]) => {
      const normalized = normalizeEntryKey(key);
      return normalized.startsWith(FONTS_DIR) && hasExtension(normalized, FONT_EXTENSIONS);
    },
  );

  for (const [key, bytes] of fontEntries) {
    const normalized = normalizeEntryKey(key);
    if (bytes.byteLength === 0) continue;

    const family = baseName(normalized).replace(/\.[^.]+$/, '').trim();
    if (!family) continue;

    const familyKey = family.toLowerCase();
    if (registeredFontFamilies.has(familyKey)) continue;

    try {
      const face = new FontFace(family, toArrayBuffer(bytes));
      await face.load();
      document.fonts.add(face);
      registeredFontFamilies.add(familyKey);
    } catch (err) {
      console.warn(`[templateRegistry] 注册字体失败（${normalized}）：${describeError(err)}`);
    }
  }
}

// ---- Zip -> runtime template ---------------------------------------------

function listImageKeys(entries: ZipEntries): string[] {
  return Object.keys(entries)
    .filter((key) => key.startsWith(ASSETS_DIR) && hasExtension(key, IMAGE_EXTENSIONS))
    .sort();
}

function resolveAssetKey(entries: ZipEntries, path: string): string | null {
  const normalized = normalizeEntryKey(path);
  if (!normalized) return null;
  if (entries[normalized]) return normalized;

  const withAssets = normalized.startsWith(ASSETS_DIR) ? normalized : `${ASSETS_DIR}${normalized}`;
  if (entries[withAssets]) return withAssets;

  // Last resort: match by file name, which tolerates slightly different
  // folder layouts between exporter versions.
  const target = baseName(normalized).toLowerCase();
  for (const key of Object.keys(entries)) {
    if (baseName(key).toLowerCase() === target) return key;
  }
  return null;
}

/**
 * Parses, validates and fully materializes an `.akmt` archive.
 *
 * Throws a descriptive Chinese error when the archive is not a valid template.
 */
export async function unpackAkmtZip(
  rawZipBytes: Uint8Array,
  source: 'indexeddb' | 'portable-folder',
  installedAt?: number,
): Promise<LoadedExternalTemplate> {
  if (!rawZipBytes || rawZipBytes.byteLength === 0) {
    throw new Error('模板文件为空，无法解包');
  }

  let rawEntries: Record<string, Uint8Array>;
  try {
    rawEntries = unzipSync(rawZipBytes);
  } catch (err) {
    throw new Error(`模板压缩包损坏或不是有效的 zip 文件：${describeError(err)}`);
  }

  const { entries, manifestKey } = normalizeZipEntries(rawEntries);
  if (!manifestKey || !entries[manifestKey]) {
    throw new Error('模板包中缺少 manifest.json，无法安装');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(entries[manifestKey]));
  } catch (err) {
    throw new Error(`manifest.json 不是合法的 JSON：${describeError(err)}`);
  }

  const validation = validateAkmtManifest(parsed);
  if (!validation.ok) {
    throw new Error(`模板清单校验失败：${validation.error}`);
  }
  const manifest = validation.manifest;
  const id = makeExternalId(manifest.meta.id);

  const assetBytes = new Map<string, Uint8Array>();
  for (const key of Object.keys(entries)) {
    if (!key.startsWith(ASSETS_DIR)) continue;
    const bytes = entries[key];
    if (!bytes || bytes.byteLength === 0) continue;
    assetBytes.set(key, bytes);
  }

  const assets = new Map<string, HTMLImageElement>();
  const imageKeys = listImageKeys(entries);
  const decoded = await Promise.all(
    imageKeys.map(async (key): Promise<[string, HTMLImageElement] | null> => {
      try {
        const image = await decodeImageFromBytes(entries[key], key);
        return [key, image];
      } catch (err) {
        console.warn(`[templateRegistry] 跳过无法解码的素材（${key}）：${describeError(err)}`);
        return null;
      }
    }),
  );
  for (const item of decoded) {
    if (item) assets.set(item[0], item[1]);
  }

  let thumbnailUrl: string | null = null;
  const thumbnailPath = manifest.meta.thumbnail;
  if (thumbnailPath) {
    const thumbKey = resolveAssetKey(entries, thumbnailPath);
    const thumbBytes = thumbKey ? entries[thumbKey] : undefined;
    if (thumbKey && thumbBytes && thumbBytes.byteLength > 0) {
      if (!assetBytes.has(thumbKey)) {
        assetBytes.set(thumbKey, thumbBytes);
      }
      try {
        thumbnailUrl = URL.createObjectURL(makeBlob(thumbBytes, mimeTypeFor(thumbKey)));
      } catch (err) {
        console.warn(`[templateRegistry] 生成缩略图失败：${describeError(err)}`);
      }
      if (!assets.has(thumbKey)) {
        try {
          assets.set(thumbKey, await decodeImageFromBytes(thumbBytes, thumbKey));
        } catch (err) {
          console.warn(`[templateRegistry] 缩略图解码失败：${describeError(err)}`);
        }
      }
    }
  }

  await registerFontsFromZip(entries);

  const templateDef: TemplateDef = buildTemplateDefFromManifest(manifest);

  return {
    id,
    manifest,
    templateDef,
    assets,
    assetBytes,
    thumbnailUrl,
    rawZipBytes: new Uint8Array(rawZipBytes),
    source,
    installedAt: installedAt ?? Date.now(),
  };
}

// ---- Runtime template -> zip ---------------------------------------------

function withFolderPrefix(path: string, folder: string): string {
  // Drop leading traversal segments and stray slashes: archive keys must stay
  // relative to the folder they are declared in.
  const segments = normalizeEntryKey(path)
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.' && segment !== '..');
  const normalized = segments.join('/');
  if (!normalized) return folder;
  return normalized.startsWith(folder) ? normalized : `${folder}${normalized}`;
}

/**
 * Serializes a manifest and its binary resources back into an `.akmt` archive.
 * Asset map keys are normalized under `assets/`, font keys under `fonts/`.
 */
export function packAkmtZip(
  manifest: AkmtManifestV1,
  assets: Map<string, Uint8Array>,
  previewPng?: Uint8Array,
  fonts?: Map<string, Uint8Array>,
): Uint8Array {
  const entries: Zippable = {};

  entries[MANIFEST_FILE] = strToU8(`${JSON.stringify(manifest, null, 2)}\n`);

  for (const [path, bytes] of assets) {
    const key = withFolderPrefix(path, ASSETS_DIR);
    if (key === ASSETS_DIR) continue;
    entries[key] = new Uint8Array(bytes);
  }

  if (previewPng && previewPng.byteLength > 0) {
    entries[PREVIEW_FILE] = new Uint8Array(previewPng);
  }

  if (fonts) {
    for (const [path, bytes] of fonts) {
      const key = withFolderPrefix(path, FONTS_DIR);
      if (key === FONTS_DIR) continue;
      entries[key] = new Uint8Array(bytes);
    }
  }

  return zipSync(entries, { level: 6 });
}

// ---- Public registry API -------------------------------------------------

function storeLoadedTemplate(template: LoadedExternalTemplate): void {
  const previous = registry.get(template.id);
  if (previous && previous.thumbnailUrl && previous.thumbnailUrl !== template.thumbnailUrl) {
    try {
      URL.revokeObjectURL(previous.thumbnailUrl);
    } catch {
      // A revoked or foreign URL is harmless here.
    }
  }
  registry.set(template.id, template);
  registerExternalTemplateDef(template.templateDef);
}

async function unpackSafely(
  rawZipBytes: Uint8Array,
  source: 'indexeddb' | 'portable-folder',
  installedAt?: number,
  label?: string,
): Promise<LoadedExternalTemplate | null> {
  try {
    return await unpackAkmtZip(rawZipBytes, source, installedAt);
  } catch (err) {
    console.warn(
      `[templateRegistry] 跳过无法加载的外部模板${label ? `（${label}）` : ''}：${describeError(err)}`,
    );
    return null;
  }
}

async function loadFromIndexedDb(out: LoadedExternalTemplate[]): Promise<void> {
  let records: StoredExternalTemplate[];
  try {
    records = await loadAllTemplatesFromDb();
  } catch (err) {
    console.warn(`[templateRegistry] 无法读取已安装的外部模板：${describeError(err)}`);
    return;
  }

  for (const record of records) {
    const template = await unpackSafely(
      record.rawZipBytes,
      'indexeddb',
      record.installedAt,
      record.id,
    );
    if (!template) continue;
    storeLoadedTemplate(template);
    out.push(template);
  }
}

async function loadFromPortableFolder(
  out: LoadedExternalTemplate[],
  takenIds: Set<string>,
): Promise<void> {
  let files: PortableTemplateFile[];
  try {
    files = await discoverPortableTemplates();
  } catch (err) {
    console.warn(`[templateRegistry] 无法扫描便携模板目录：${describeError(err)}`);
    return;
  }

  for (const file of files) {
    if (file.rawZipBytes.byteLength === 0) continue;
    const template = await unpackSafely(
      file.rawZipBytes,
      'portable-folder',
      undefined,
      file.fileName,
    );
    if (!template) continue;
    // Installed copies win over the bundled folder; re-registering would
    // silently shadow a newer user install.
    if (takenIds.has(template.id) || registry.has(template.id)) {
      if (template.thumbnailUrl) {
        try {
          URL.revokeObjectURL(template.thumbnailUrl);
        } catch {
          // ignore
        }
      }
      continue;
    }
    storeLoadedTemplate(template);
    takenIds.add(template.id);
    out.push(template);
  }
}

async function runInitialization(): Promise<void> {
  const out: LoadedExternalTemplate[] = [];

  await loadFromIndexedDb(out);

  const takenIds = new Set<string>(out.map((template) => template.id));
  for (const id of registry.keys()) takenIds.add(id);

  await loadFromPortableFolder(out, takenIds);

  // Always notify: subscribers mounted before init should refresh even when
  // nothing was found, so an empty state is not mistaken for "not loaded yet".
  notifyListeners();
}

/**
 * Loads every known external template exactly once per session: IndexedDB
 * first, then the portable folder (which never overrides an installed copy).
 */
export async function initExternalTemplates(): Promise<LoadedExternalTemplate[]> {
  if (!initPromise) {
    initPromise = runInitialization().catch((err: unknown) => {
      // Allow a retry after a hard failure.
      initPromise = null;
      throw new Error(`初始化外部模板失败：${describeError(err)}`);
    });
  }
  await initPromise;
  return listLoadedExternalTemplates();
}

/**
 * Installs a template from raw `.akmt` bytes and registers it immediately.
 * Persists to IndexedDB unless `persist` is explicitly `false`.
 */
export async function installAkmtZip(
  rawZipBytes: Uint8Array,
  persist: boolean = true,
): Promise<LoadedExternalTemplate> {
  const template = await unpackAkmtZip(rawZipBytes, 'indexeddb');

  storeLoadedTemplate(template);

  if (persist !== false) {
    try {
      await saveTemplateToDb(template.id, template.rawZipBytes);
    } catch (err) {
      console.error(`[templateRegistry] 模板已加载，但保存到本地失败：${describeError(err)}`);
    }
  }

  notifyListeners();
  return template;
}

/** Removes a template from memory, the template registry and IndexedDB. */
export async function removeExternalTemplate(id: ExternalTemplateId): Promise<void> {
  const existing = registry.get(id);
  if (existing?.thumbnailUrl) {
    try {
      URL.revokeObjectURL(existing.thumbnailUrl);
    } catch {
      // ignore
    }
  }

  registry.delete(id);
  unregisterExternalTemplateDef(id);

  try {
    await deleteTemplateFromDb(id);
  } catch (err) {
    console.error(`[templateRegistry] 无法从本地数据库删除模板：${describeError(err)}`);
  }

  notifyListeners();
}

export function getLoadedExternalTemplate(id: string): LoadedExternalTemplate | undefined {
  return registry.get(id as ExternalTemplateId);
}

export function listLoadedExternalTemplates(): LoadedExternalTemplate[] {
  return Array.from(registry.values());
}

/** Subscribes to registry changes; returns an unsubscribe function. */
export function subscribeExternalTemplates(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
