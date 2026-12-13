function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function makeLayerThumb(canvas: HTMLCanvasElement | null): string | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
  const maxDim = 56;
  const s = Math.min(maxDim / canvas.width, maxDim / canvas.height, 1);
  const tw = Math.max(1, Math.round(canvas.width * s));
  const th = Math.max(1, Math.round(canvas.height * s));
  const t = createCanvas(tw, th);
  t.getContext('2d')!.drawImage(canvas, 0, 0, tw, th);
  return t.toDataURL('image/png');
}

export function samplePixelHex(
  canvas: HTMLCanvasElement,
  x: number,
  y: number
): { hex: string; alpha: number } | null {
  const ix = Math.max(0, Math.min(canvas.width - 1, Math.round(x)));
  const iy = Math.max(0, Math.min(canvas.height - 1, Math.round(y)));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const d = ctx.getImageData(ix, iy, 1, 1).data;
  if (d[3] < 8) return null;
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return {
    hex: `#${toHex(d[0])}${toHex(d[1])}${toHex(d[2])}`,
    alpha: d[3],
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').padEnd(6, '0').slice(0, 6);
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

/**
 * Splits a layer canvas by target RGB color within Euclidean tolerance (0..255).
 * Matching pixels move into `extracted`; remaining pixels stay in `remainder`.
 */
export function splitCanvasByColor(
  source: HTMLCanvasElement,
  targetHex: string,
  tolerance: number
): { extracted: HTMLCanvasElement; remainder: HTMLCanvasElement; extractedPixels: number } {
  const w = source.width;
  const h = source.height;
  const sCtx = source.getContext('2d')!;
  const srcImg = sCtx.getImageData(0, 0, w, h);
  const sd = srcImg.data;

  const extCanvas = createCanvas(w, h);
  const remCanvas = createCanvas(w, h);
  const eCtx = extCanvas.getContext('2d')!;
  const rCtx = remCanvas.getContext('2d')!;
  const extImg = eCtx.createImageData(w, h);
  const remImg = rCtx.createImageData(w, h);
  const ed = extImg.data;
  const rd = remImg.data;

  const [tr, tg, tb] = hexToRgb(targetHex);
  const tolSq = tolerance * tolerance * 3;
  let count = 0;

  for (let i = 0; i < sd.length; i += 4) {
    const a = sd[i + 3];
    if (a === 0) continue;
    const dr = sd[i] - tr;
    const dg = sd[i + 1] - tg;
    const db = sd[i + 2] - tb;
    const distSq = dr * dr + dg * dg + db * db;
    if (distSq <= tolSq) {
      ed[i] = sd[i];
      ed[i + 1] = sd[i + 1];
      ed[i + 2] = sd[i + 2];
      ed[i + 3] = a;
      count++;
    } else {
      rd[i] = sd[i];
      rd[i + 1] = sd[i + 1];
      rd[i + 2] = sd[i + 2];
      rd[i + 3] = a;
    }
  }

  eCtx.putImageData(extImg, 0, 0);
  rCtx.putImageData(remImg, 0, 0);
  return { extracted: extCanvas, remainder: remCanvas, extractedPixels: count };
}

export interface CanvasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Splits pixels inside `rect` into `extracted` and clears `rect` from `remainder`.
 */
export function splitCanvasByRect(
  source: HTMLCanvasElement,
  rect: CanvasRect
): { extracted: HTMLCanvasElement; remainder: HTMLCanvasElement } {
  const w = source.width;
  const h = source.height;
  const rx = Math.max(0, Math.round(rect.x));
  const ry = Math.max(0, Math.round(rect.y));
  const rw = Math.max(1, Math.min(w - rx, Math.round(rect.w)));
  const rh = Math.max(1, Math.min(h - ry, Math.round(rect.h)));

  const extracted = createCanvas(w, h);
  extracted.getContext('2d')!.drawImage(source, rx, ry, rw, rh, rx, ry, rw, rh);

  const remainder = createCanvas(w, h);
  const rctx = remainder.getContext('2d')!;
  rctx.drawImage(source, 0, 0);
  rctx.clearRect(rx, ry, rw, rh);

  return { extracted, remainder };
}

export function eraseRectFromCanvas(
  source: HTMLCanvasElement,
  rect: CanvasRect
): HTMLCanvasElement {
  const out = createCanvas(source.width, source.height);
  const ctx = out.getContext('2d')!;
  ctx.drawImage(source, 0, 0);
  ctx.clearRect(
    Math.round(rect.x),
    Math.round(rect.y),
    Math.round(rect.w),
    Math.round(rect.h)
  );
  return out;
}
