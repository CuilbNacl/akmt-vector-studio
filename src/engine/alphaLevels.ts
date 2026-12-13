import { AlphaLevelsConfig } from './types';

interface CacheEntry {
  key: string;
  canvas: HTMLCanvasElement;
}

type ImageLike = HTMLImageElement | HTMLCanvasElement;

const fullCache = new WeakMap<ImageLike, CacheEntry>();
const previewAlphaCache = new WeakMap<ImageLike, CacheEntry>();
const proxyCache = new WeakMap<ImageLike, HTMLCanvasElement>();

/**
 * Returns a downscaled proxy canvas (longest side <= maxDim) for fast 60fps previewing
 * of huge 4K/8K/10K illustrations. Cached per source element.
 */
export function getPreviewProxy(
  img: ImageLike,
  maxDim = 1600
): HTMLCanvasElement {
  const cached = proxyCache.get(img);
  if (cached) return cached;

  const sw = img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  const sh = img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;
  if (img instanceof HTMLCanvasElement && Math.max(sw, sh) <= maxDim) {
    proxyCache.set(img, img);
    return img;
  }
  const scale = Math.min(1, maxDim / Math.max(sw, sh, 1));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);

  proxyCache.set(img, canvas);
  return canvas;
}

/**
 * Applies Photoshop-equivalent Levels adjustment strictly to the Alpha channel.
 * RGB channels are preserved untouched.
 * When `forPreview` is true, operates on the <=1600px proxy for instant slider/drag feedback.
 */
export function getProcessedFrontCanvas(
  img: ImageLike,
  levels: AlphaLevelsConfig,
  forPreview = false
): HTMLCanvasElement {
  const targetCache = forPreview ? previewAlphaCache : fullCache;
  const key = levels.enabled
    ? `${levels.black}|${levels.gamma.toFixed(2)}|${levels.white}`
    : 'raw';

  const cached = targetCache.get(img);
  if (cached && cached.key === key) {
    return cached.canvas;
  }

  const source: HTMLImageElement | HTMLCanvasElement = forPreview
    ? getPreviewProxy(img)
    : img;
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);

  if (levels.enabled) {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;
    const black = Math.max(0, Math.min(254, levels.black));
    const white = Math.max(black + 1, Math.min(255, levels.white));
    const range = white - black;
    const invGamma = 1 / Math.max(0.05, levels.gamma);

    const lut = new Uint8ClampedArray(256);
    for (let a = 0; a < 256; a++) {
      if (a <= black) {
        lut[a] = 0;
      } else if (a >= white) {
        lut[a] = 255;
      } else {
        const norm = (a - black) / range;
        lut[a] = Math.round(Math.pow(norm, invGamma) * 255);
      }
    }

    for (let i = 3; i < data.length; i += 4) {
      data[i] = lut[data[i]];
    }
    ctx.putImageData(imgData, 0, 0);
  }

  targetCache.set(img, { key, canvas });
  return canvas;
}
