import { loadFlattenedPsdAsImage } from './psdLoader';

export interface CustomSubClassEntry {
  value: string; // e.g. 'NEW MEDIC'
  label: string; // e.g. '新分支 (NEW MEDIC)'
  iconDataUrl?: string; // optional small branch icon (PNG data URL)
}

export type CustomSubClassMap = Record<string, CustomSubClassEntry[]>;

export interface CustomRegionEntry {
  value: string; // e.g. 'TALOS-II'
  label: string; // e.g. '塔卫二 (TALOS-II)'
}

export interface CustomFactionEntry {
  id: string; // e.g. 'user-faction-1796270000000'
  label: string; // e.g. '新阵营'
  dataUrl: string; // PNG data URL
  w: number;
  h: number;
}

const SUBCLASS_KEY = 'arknights-custom-subclasses';
const REGION_KEY = 'arknights-custom-regions';
const FACTION_KEY = 'arknights-custom-factions';

export function loadCustomRegions(): CustomRegionEntry[] {
  try {
    const raw = localStorage.getItem(REGION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomRegionEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomRegions(list: CustomRegionEntry[]): void {
  try {
    localStorage.setItem(REGION_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function loadCustomSubClasses(): CustomSubClassMap {
  try {
    const raw = localStorage.getItem(SUBCLASS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CustomSubClassMap) : {};
  } catch {
    return {};
  }
}

export function saveCustomSubClasses(map: CustomSubClassMap): void {
  try {
    localStorage.setItem(SUBCLASS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function findCustomSubClassIcon(branchValue: string): string | null {
  const key = (branchValue || '').trim().toUpperCase();
  if (!key) return null;
  const map = loadCustomSubClasses();
  for (const list of Object.values(map)) {
    for (const item of list || []) {
      if (item.value.toUpperCase() === key && item.iconDataUrl) {
        return item.iconDataUrl;
      }
    }
  }
  return null;
}

export function loadCustomFactions(): CustomFactionEntry[] {
  try {
    const raw = localStorage.getItem(FACTION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomFactionEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomFactions(list: CustomFactionEntry[]): void {
  localStorage.setItem(FACTION_KEY, JSON.stringify(list));
}

export function findCustomFaction(id: string): CustomFactionEntry | null {
  return loadCustomFactions().find((f) => f.id === id) ?? null;
}

const customFactionImgCache = new Map<string, HTMLImageElement>();

export function clearCustomFactionCache(id?: string): void {
  if (id) customFactionImgCache.delete(id);
  else customFactionImgCache.clear();
}

export async function loadCustomFactionImage(id: string): Promise<HTMLImageElement | null> {
  const cached = customFactionImgCache.get(id);
  if (cached) return cached;
  const entry = findCustomFaction(id);
  if (!entry) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = entry.dataUrl;
    });
    customFactionImgCache.set(id, img);
    return img;
  } catch {
    return null;
  }
}

async function readImageFile(file: File): Promise<HTMLImageElement> {
  if (/\.psd$/i.test(file.name)) {
    return loadFlattenedPsdAsImage(file);
  }
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  if (isSvg) {
    let text = await file.text();
    const vbMatch = text.match(/viewBox\s*=\s*["']\s*[\d.\-]+\s+[\d.\-]+\s+([\d.\-]+)\s+([\d.\-]+)\s*["']/i);
    let targetW = 1024;
    let targetH = 1024;
    if (vbMatch) {
      const vw = Number(vbMatch[1]) || 1;
      const vh = Number(vbMatch[2]) || 1;
      if (vw >= vh) {
        targetW = 1024;
        targetH = Math.max(1, Math.round((1024 * vh) / vw));
      } else {
        targetH = 1024;
        targetW = Math.max(1, Math.round((1024 * vw) / vh));
      }
    }
    text = text.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
      const cleaned = attrs.replace(/\s+(?:width|height)\s*=\s*["'][^"']*["']/gi, '');
      return `<svg${cleaned} width="${targetW}" height="${targetH}">`;
    });
    const blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = (e) => {
        URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    });
  }
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

/**
 * Converts an uploaded PNG / JPG / WebP / SVG / PSD into a compact, crisp PNG data URL (max 1024px)
 * suitable for permanent localStorage persistence.
 */
export async function fileToFactionDataUrl(
  file: File
): Promise<{ dataUrl: string; w: number; h: number }> {
  const img = await readImageFile(file);
  const sw = img.naturalWidth || img.width || 512;
  const sh = img.naturalHeight || img.height || 512;
  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  return {
    dataUrl: canvas.toDataURL('image/png'),
    w,
    h,
  };
}
