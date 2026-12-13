/// <reference types="vite/client" />
import { Layer, readPsd } from 'ag-psd';
import * as pdfjsLib from 'pdfjs-dist';
// @ts-expect-error -- pdfjs-dist worker module has no separate .d.ts; attaching to globalThis.pdfjsWorker bypasses file:// Worker restrictions in Electron
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';
import {
  isPdfCompatibleBytes,
  parsePdfVectorElements,
  VectorElement,
} from './aiVectorParser';
import { EndfieldBlendMode } from './types';

(globalThis as Record<string, unknown>).pdfjsWorker = pdfjsWorker;

export interface PsdTextMeta {
  text: string;
  fontSizePx?: number;
  fontName?: string;
  fontWeight?: number;
  letterSpacingPx?: number;
  lineHeight?: number;
  vertical?: boolean;
  colorHex?: string;
  align?: 'left' | 'center' | 'right';
}

export interface ParsedPsdLayerNode {
  id: string;
  name: string;
  isGroup: boolean;
  hidden: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
  blendMode: EndfieldBlendMode;
  clipping: boolean;
  isSmartObject: boolean;
  hasPixelMask: boolean;
  hasVectorMask: boolean;
  textMeta?: PsdTextMeta;
  /** Full-canvas decoded RGBA canvas (null for groups or empty layers) */
  canvas: HTMLCanvasElement | null;
  /** Unmodified backup of canvas before hiding vector elements (enables non-destructive eye toggle) */
  originalCanvas?: HTMLCanvasElement | null;
  /** Optional full-canvas mask (white/alpha where visible) for reuse as clipMaskAsset */
  maskCanvas: HTMLCanvasElement | null;
  thumbUrl: string | null;
  sidecarFileName?: string;
  /** Original 4-corner affine transform of a Photoshop Smart Object [xTL,yTL,xTR,yTR,xBR,yBR,xBL,yBL] */
  placedTransform?: number[];
  /** Individual clickable vector elements parsed from embedded PSD linkedFiles or sidecar .ai */
  vectorElements?: VectorElement[];
  children: ParsedPsdLayerNode[];
}

export interface ParsedPsdDocument {
  fileName: string;
  width: number;
  height: number;
  bitsPerChannel: number;
  /** Tree in ag-psd order (index 0 is bottommost) */
  layers: ParsedPsdLayerNode[];
}

interface RawLr16Channel {
  id: number;
  dataOffset: number;
  dataLength: number;
}

interface RawLr16Mask {
  top: number;
  left: number;
  bottom: number;
  right: number;
  defaultColor: number;
  disabled: boolean;
  invert: boolean;
  realTop?: number;
  realLeft?: number;
  realBottom?: number;
  realRight?: number;
  realDefaultColor?: number;
  realDisabled?: boolean;
  realInvert?: boolean;
}

interface RawLr16Layer {
  top: number;
  left: number;
  bottom: number;
  right: number;
  isDivider: boolean;
  /** 0 = normal leaf, 1 = open folder, 2 = closed folder, 3 = bounding section divider */
  sectionType: number;
  mask: RawLr16Mask | null;
  channels: RawLr16Channel[];
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function mapBlendMode(raw?: string): EndfieldBlendMode {
  const map: Record<string, EndfieldBlendMode> = {
    normal: 'normal',
    darken: 'darken',
    multiply: 'multiply',
    'color burn': 'color-burn',
    'linear burn': 'linear-burn',
    'darker color': 'darker-color',
    lighten: 'lighten',
    screen: 'screen',
    'color dodge': 'color-dodge',
    'linear dodge': 'linear-dodge',
    'lighter color': 'lighter-color',
    overlay: 'overlay',
    'soft light': 'soft-light',
    'hard light': 'hard-light',
    'vivid light': 'vivid-light',
    'linear light': 'linear-light',
    'pin light': 'pin-light',
    'hard mix': 'hard-mix',
    difference: 'difference',
    exclusion: 'exclusion',
    subtract: 'subtract',
    divide: 'divide',
    hue: 'hue',
    saturation: 'saturation',
    color: 'color',
    luminosity: 'luminosity',
  };
  return (raw && map[raw.toLowerCase()]) || 'normal';
}

function rgbColorToHex(c: unknown): string | undefined {
  if (!c || typeof c !== 'object') return undefined;
  const obj = c as Record<string, unknown>;
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  if (typeof obj.r === 'number' && typeof obj.g === 'number' && typeof obj.b === 'number') {
    return `#${hex(obj.r)}${hex(obj.g)}${hex(obj.b)}`;
  }
  if (typeof obj.fr === 'number' && typeof obj.fg === 'number' && typeof obj.fb === 'number') {
    return `#${hex(obj.fr * 255)}${hex(obj.fg * 255)}${hex(obj.fb * 255)}`;
  }
  if (typeof obj.c === 'number' && typeof obj.m === 'number' && typeof obj.y === 'number' && typeof obj.k === 'number') {
    const c1 = obj.c > 1 ? obj.c / 255 : obj.c;
    const m1 = obj.m > 1 ? obj.m / 255 : obj.m;
    const y1 = obj.y > 1 ? obj.y / 255 : obj.y;
    const k1 = obj.k > 1 ? obj.k / 255 : obj.k;
    return `#${hex((1 - c1) * (1 - k1) * 255)}${hex((1 - m1) * (1 - k1) * 255)}${hex((1 - y1) * (1 - k1) * 255)}`;
  }
  if (typeof obj.k === 'number') {
    const gray = obj.k <= 1 ? (1 - obj.k) * 255 : 255 - obj.k;
    return `#${hex(gray)}${hex(gray)}${hex(gray)}`;
  }
  return undefined;
}

function applyLayerEffectsToCanvas(
  canvas: HTMLCanvasElement,
  effects: Layer['effects'],
  bx: number,
  by: number,
  bw: number,
  bh: number
): void {
  if (!effects || effects.disabled) return;
  const ctx = canvas.getContext('2d')!;
  const w = bw > 0 ? bw : canvas.width;
  const h = bh > 0 ? bh : canvas.height;
  const x = bw > 0 ? bx : 0;
  const y = bh > 0 ? by : 0;

  // 1. Gradient Overlay (渐变叠加)
  if (Array.isArray(effects.gradientOverlay)) {
    for (const go of effects.gradientOverlay) {
      if (!go || go.enabled === false || !go.gradient || go.gradient.type !== 'solid') continue;
      const stops = go.gradient.colorStops;
      if (!stops || stops.length === 0) continue;
      const angleDeg = typeof go.angle === 'number' ? go.angle : 90;
      // Photoshop angle: 0° = left->right, 90° = bottom->top
      const rad = (-angleDeg * Math.PI) / 180;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const halfLen = (Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad))) / 2;
      const x0 = cx - Math.cos(rad) * halfLen;
      const y0 = cy - Math.sin(rad) * halfLen;
      const x1 = cx + Math.cos(rad) * halfLen;
      const y1 = cy + Math.sin(rad) * halfLen;
      const grad = ctx.createLinearGradient(
        go.reverse ? x1 : x0,
        go.reverse ? y1 : y0,
        go.reverse ? x0 : x1,
        go.reverse ? y0 : y1
      );
      for (const s of stops) {
        const col = rgbColorToHex(s.color);
        if (!col) continue;
        const pos = Math.max(0, Math.min(1, s.location));
        grad.addColorStop(pos, col);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = typeof go.opacity === 'number' ? Math.max(0, Math.min(1, go.opacity)) : 1;
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  }

  // 2. Color Overlay (颜色叠加)
  if (Array.isArray(effects.solidFill)) {
    for (const sf of effects.solidFill) {
      if (!sf || sf.enabled === false) continue;
      const hex = rgbColorToHex(sf.color);
      if (!hex) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = typeof sf.opacity === 'number' ? Math.max(0, Math.min(1, sf.opacity)) : 1;
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  }
}

function applyEffectsToNodesRecursive(
  nodes: ParsedPsdLayerNode[],
  effects: Layer['effects'],
  docW: number,
  docH: number
): void {
  if (!effects || effects.disabled) return;
  for (const n of nodes) {
    if (n.isGroup) {
      applyEffectsToNodesRecursive(n.children, effects, docW, docH);
    } else if (n.canvas) {
      applyLayerEffectsToCanvas(n.canvas, effects, 0, 0, docW, docH);
      n.thumbUrl = makeThumbDataUrl(n.canvas);
    }
  }
}

function extractTextMeta(layer: Layer): PsdTextMeta | undefined {
  if (!layer.text || typeof layer.text.text !== 'string') return undefined;
  const t = layer.text;
  const style = t.style as Record<string, unknown> | undefined;
  const fontObj = style?.font as Record<string, unknown> | undefined;
  const para = t.paragraphStyle as Record<string, unknown> | undefined;
  const just = typeof para?.justification === 'string' ? para.justification : '';
  const align: 'left' | 'center' | 'right' =
    just.includes('center') ? 'center' : just.includes('right') ? 'right' : 'left';
  const tx = Array.isArray(t.transform) ? (t.transform as number[]) : null;
  const scaleY = tx && tx.length >= 4 ? Math.hypot(tx[2], tx[3]) || 1 : 1;
  const rawSize = typeof style?.fontSize === 'number' ? style.fontSize : undefined;
  const fontSizePx = rawSize ? Math.round(rawSize * scaleY) : undefined;
  const tracking = typeof style?.tracking === 'number' ? style.tracking : 0;
  const letterSpacingPx = fontSizePx && tracking ? Math.round((tracking / 1000) * fontSizePx) : undefined;
  const leading = typeof style?.leading === 'number' && rawSize ? style.leading / rawSize : undefined;
  const fontName = typeof fontObj?.name === 'string' ? fontObj.name : undefined;
  const lowerFont = (fontName || '').toLowerCase();
  const fontWeight =
    lowerFont.includes('black') || lowerFont.includes('heavy') ? 900 :
    lowerFont.includes('extrabold') ? 800 :
    lowerFont.includes('bold') || style?.fauxBold ? 700 :
    lowerFont.includes('semibold') ? 600 :
    lowerFont.includes('medium') ? 500 :
    lowerFont.includes('light') ? 300 : undefined;
  const vertical = t.orientation === 'vertical';
  return {
    text: t.text.replace(/\r/g, '\n'),
    fontSizePx,
    fontName,
    fontWeight,
    letterSpacingPx,
    lineHeight: leading && leading > 0.6 && leading < 3 ? Number(leading.toFixed(2)) : undefined,
    vertical,
    colorHex: rgbColorToHex(style?.fillColor),
    align,
  };
}

function makeThumbDataUrl(canvas: HTMLCanvasElement | null): string | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
  const maxDim = 56;
  const s = Math.min(maxDim / canvas.width, maxDim / canvas.height, 1);
  const tw = Math.max(1, Math.round(canvas.width * s));
  const th = Math.max(1, Math.round(canvas.height * s));
  const thumb = createCanvas(tw, th);
  const ctx = thumb.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0, tw, th);
  return thumb.toDataURL('image/png');
}

async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持 DecompressionStream，无法解码 16-bit 压缩 PSD');
  }
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  writer.write(new Uint8Array(bytes));
  writer.close();
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function decodePackBits(src: Uint8Array, expectedLen: number): Uint8Array {
  const out = new Uint8Array(expectedLen);
  let si = 0;
  let di = 0;
  while (si < src.length && di < expectedLen) {
    const n = src[si++];
    if (n <= 127) {
      const count = n + 1;
      for (let i = 0; i < count && si < src.length && di < expectedLen; i++) {
        out[di++] = src[si++];
      }
    } else if (n >= 129) {
      const count = 257 - n;
      const val = src[si++];
      for (let i = 0; i < count && di < expectedLen; i++) {
        out[di++] = val;
      }
    }
  }
  return out;
}

function parseLr16Layers(buffer: ArrayBuffer): RawLr16Layer[] | null {
  const dv = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const ascii = (pos: number, len: number) => {
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(bytes[pos + i]);
    return s;
  };

  if (buffer.byteLength < 26 || ascii(0, 4) !== '8BPS') return null;
  let off = 26;
  off += 4 + dv.getUint32(off); // color mode
  off += 4 + dv.getUint32(off); // image resources
  const layerMaskLen = dv.getUint32(off);
  const lmEnd = off + 4 + layerMaskLen;
  off += 4;
  off += 4 + dv.getUint32(off); // layer info
  off += 4 + dv.getUint32(off); // global mask

  while (off < lmEnd - 12) {
    const sig = ascii(off, 4);
    if (sig === '8BIM' || sig === '8B64') {
      const key = ascii(off + 4, 4);
      const len = dv.getUint32(off + 8);
      if (key === 'Lr16') {
        let p = off + 12;
        const count = Math.abs(dv.getInt16(p));
        p += 2;
        const headers: Array<{
          top: number;
          left: number;
          bottom: number;
          right: number;
          isDivider: boolean;
          sectionType: number;
          mask: RawLr16Mask | null;
          chs: Array<{ id: number; len: number }>;
        }> = [];

        for (let i = 0; i < count; i++) {
          const top = dv.getInt32(p);
          const left = dv.getInt32(p + 4);
          const bottom = dv.getInt32(p + 8);
          const right = dv.getInt32(p + 12);
          p += 16;
          const numCh = dv.getUint16(p);
          p += 2;
          const chs: Array<{ id: number; len: number }> = [];
          for (let c = 0; c < numCh; c++) {
            chs.push({ id: dv.getInt16(p), len: dv.getUint32(p + 2) });
            p += 6;
          }
          p += 12; // blend sig + key + opacity/clipping/flags/filler
          const extraLen = dv.getUint32(p);
          const extraStart = p + 4;
          const extraEnd = extraStart + extraLen;

          // Parse layer mask record at start of extraData
          let ep = extraStart;
          let mask: RawLr16Mask | null = null;
          const maskLen = dv.getUint32(ep);
          ep += 4;
          if (maskLen >= 20) {
            const mTop = dv.getInt32(ep);
            const mLeft = dv.getInt32(ep + 4);
            const mBottom = dv.getInt32(ep + 8);
            const mRight = dv.getInt32(ep + 12);
            const defaultColor = dv.getUint8(ep + 16);
            const flags = dv.getUint8(ep + 17);
            mask = {
              top: mTop,
              left: mLeft,
              bottom: mBottom,
              right: mRight,
              defaultColor,
              disabled: (flags & 2) !== 0,
              invert: (flags & 4) !== 0,
            };
            // When maskLen >= 36, PSD also stores real user mask (channel -3) after flags+padding
            if (maskLen >= 36) {
              const realFlags = dv.getUint8(ep + 18);
              const realDefaultColor = dv.getUint8(ep + 19);
              mask.realTop = dv.getInt32(ep + 20);
              mask.realLeft = dv.getInt32(ep + 24);
              mask.realBottom = dv.getInt32(ep + 28);
              mask.realRight = dv.getInt32(ep + 32);
              mask.realDefaultColor = realDefaultColor;
              mask.realDisabled = (realFlags & 2) !== 0;
              mask.realInvert = (realFlags & 4) !== 0;
            }
          }
          ep += maskLen;

          // Skip blending ranges
          if (ep + 4 <= extraEnd) {
            const rangesLen = dv.getUint32(ep);
            ep += 4 + rangesLen;
          }
          // Skip pascal layer name (padded to 4 bytes)
          if (ep < extraEnd) {
            const nameLen = bytes[ep];
            const padded = ((nameLen + 1 + 3) & ~3);
            ep += padded;
          }
          // Scan additional layer info blocks for lsct / lsdk (section divider = group start/end)
          let isDivider = false;
          let sectionType = 0;
          while (ep + 12 <= extraEnd) {
            const bSig = ascii(ep, 4);
            if (bSig !== '8BIM' && bSig !== '8B64') break;
            const bKey = ascii(ep + 4, 4);
            const bLen = dv.getUint32(ep + 8);
            if (bKey === 'lsct' || bKey === 'lsdk') {
              isDivider = true;
              if (bLen >= 4) {
                sectionType = dv.getUint32(ep + 12);
              }
            }
            ep += 12 + ((bLen + 3) & ~3);
          }

          p = extraEnd;
          headers.push({ top, left, bottom, right, isDivider, sectionType, mask, chs });
        }

        const out: RawLr16Layer[] = [];
        for (const h of headers) {
          const channels: RawLr16Channel[] = [];
          for (const c of h.chs) {
            channels.push({ id: c.id, dataOffset: p, dataLength: c.len });
            p += c.len;
          }
          out.push({
            top: h.top,
            left: h.left,
            bottom: h.bottom,
            right: h.right,
            isDivider: h.isDivider,
            sectionType: h.sectionType,
            mask: h.mask,
            channels,
          });
        }
        return out;
      }
      off += 12 + ((len + 3) & ~3);
    } else {
      off++;
    }
  }
  return null;
}

async function decode16BitChannelTo8Bit(
  buffer: ArrayBuffer,
  ch: RawLr16Channel,
  w: number,
  h: number
): Promise<Uint8Array> {
  const dv = new DataView(buffer, ch.dataOffset, ch.dataLength);
  const comp = dv.getUint16(0);
  const rawBytes = new Uint8Array(buffer, ch.dataOffset + 2, Math.max(0, ch.dataLength - 2));
  const pixelCount = w * h;
  const expected16 = pixelCount * 2;
  let data16: Uint8Array;

  if (comp === 0) {
    data16 = rawBytes;
  } else if (comp === 1) {
    const rowCountsSize = h * 2;
    const packed = rawBytes.subarray(rowCountsSize);
    data16 = decodePackBits(packed, expected16);
  } else if (comp === 2 || comp === 3) {
    data16 = await inflateZlib(rawBytes);
    if (comp === 3) {
      const u16 = new Uint16Array(pixelCount);
      for (let y = 0; y < h; y++) {
        let acc = 0;
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
          const idx = (rowOff + x) * 2;
          const val = (data16[idx] << 8) | data16[idx + 1];
          acc = (acc + val) & 0xffff;
          u16[rowOff + x] = acc;
        }
      }
      const out8 = new Uint8Array(pixelCount);
      for (let i = 0; i < pixelCount; i++) out8[i] = u16[i] >> 8;
      return out8;
    }
  } else {
    return new Uint8Array(pixelCount);
  }

  const out8 = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    out8[i] = data16[i * 2] ?? 0;
  }
  return out8;
}

function buildMaskCanvasFromGrayscale(
  gray: Uint8Array,
  mw: number,
  mh: number,
  mLeft: number,
  mTop: number,
  defaultColor: number,
  docW: number,
  docH: number
): HTMLCanvasElement {
  const fullMask = createCanvas(docW, docH);
  const fctx = fullMask.getContext('2d')!;
  if (defaultColor >= 128) {
    fctx.fillStyle = '#ffffff';
    fctx.fillRect(0, 0, docW, docH);
  }
  if (mw > 0 && mh > 0) {
    const rectCanvas = createCanvas(mw, mh);
    const rctx = rectCanvas.getContext('2d')!;
    const img = rctx.createImageData(mw, mh);
    const d = img.data;
    for (let i = 0; i < mw * mh; i++) {
      const p = i * 4;
      d[p] = 255;
      d[p + 1] = 255;
      d[p + 2] = 255;
      d[p + 3] = gray[i] ?? 255;
    }
    rctx.putImageData(img, 0, 0);

    if (defaultColor >= 128) {
      fctx.clearRect(mLeft, mTop, mw, mh);
    }
    fctx.drawImage(rectCanvas, mLeft, mTop);
  }
  return fullMask;
}

function build8BitMaskCanvas(
  maskCanvasSrc: HTMLCanvasElement,
  mLeft: number,
  mTop: number,
  defaultColor: number,
  docW: number,
  docH: number
): HTMLCanvasElement {
  const mw = maskCanvasSrc.width;
  const mh = maskCanvasSrc.height;
  const tmp = createCanvas(mw, mh);
  const tctx = tmp.getContext('2d')!;
  tctx.drawImage(maskCanvasSrc, 0, 0);
  const imgData = tctx.getImageData(0, 0, mw, mh);
  const gray = new Uint8Array(mw * mh);
  for (let i = 0; i < mw * mh; i++) {
    gray[i] = imgData.data[i * 4]; // grayscale R channel
  }
  return buildMaskCanvasFromGrayscale(gray, mw, mh, mLeft, mTop, defaultColor, docW, docH);
}

function renderVectorMaskToCanvas(
  vectorMask: NonNullable<Layer['vectorMask']>,
  docW: number,
  docH: number
): HTMLCanvasElement | null {
  const paths = vectorMask.paths;
  if (!paths || paths.length === 0) return null;
  const out = createCanvas(docW, docH);
  const ctx = out.getContext('2d')!;
  const startsFilled = vectorMask.fillStartsWithAllPixels === true;
  if (startsFilled) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, docW, docH);
  }

  for (const subpath of paths) {
    const knots = subpath.knots;
    if (!knots || knots.length < 2) continue;
    const p2d = new Path2D();
    const first = knots[0];
    p2d.moveTo(first.points[2], first.points[3]);
    for (let i = 1; i < knots.length; i++) {
      const prev = knots[i - 1];
      const cur = knots[i];
      p2d.bezierCurveTo(
        prev.points[4],
        prev.points[5],
        cur.points[0],
        cur.points[1],
        cur.points[2],
        cur.points[3]
      );
    }
    if (!subpath.open) {
      const last = knots[knots.length - 1];
      p2d.bezierCurveTo(
        last.points[4],
        last.points[5],
        first.points[0],
        first.points[1],
        first.points[2],
        first.points[3]
      );
      p2d.closePath();
    }

    const op = subpath.operation;
    if (op === 'subtract') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#ffffff';
      ctx.fill(p2d);
    } else if (op === 'intersect') {
      const sub = createCanvas(docW, docH);
      const sctx = sub.getContext('2d')!;
      sctx.fillStyle = '#ffffff';
      sctx.fill(p2d);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(sub, 0, 0);
    } else if (op === 'exclude') {
      ctx.globalCompositeOperation = 'xor';
      ctx.fillStyle = '#ffffff';
      ctx.fill(p2d);
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#ffffff';
      ctx.fill(p2d);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  if (vectorMask.invert) {
    const inv = createCanvas(docW, docH);
    const ictx = inv.getContext('2d')!;
    ictx.fillStyle = '#ffffff';
    ictx.fillRect(0, 0, docW, docH);
    ictx.globalCompositeOperation = 'destination-out';
    ictx.drawImage(out, 0, 0);
    return inv;
  }
  return out;
}

function postProcessMaskCanvas(
  maskCanvas: HTMLCanvasElement,
  invert?: boolean,
  density?: number,
  featherPx?: number
): HTMLCanvasElement {
  let out = maskCanvas;
  const w = out.width;
  const h = out.height;
  const needInvert = Boolean(invert);
  const needDensity = typeof density === 'number' && density >= 0 && density < 0.999;
  if (needInvert || needDensity) {
    const c = createCanvas(w, h);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(out, 0, 0);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const dens = needDensity ? density! : 1;
    for (let i = 0; i < d.length; i += 4) {
      let a = d[i + 3];
      if (needInvert) a = 255 - a;
      if (needDensity) a = Math.round(255 * (1 - dens) + a * dens);
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = a;
    }
    ctx.putImageData(img, 0, 0);
    out = c;
  }
  if (typeof featherPx === 'number' && featherPx > 0.2) {
    const blurred = createCanvas(w, h);
    const bctx = blurred.getContext('2d')!;
    bctx.filter = `blur(${Math.min(80, featherPx).toFixed(1)}px)`;
    bctx.drawImage(out, 0, 0);
    bctx.filter = 'none';
    out = blurred;
  }
  return out;
}

function intersectMaskCanvases(
  a: HTMLCanvasElement | null,
  b: HTMLCanvasElement | null,
  docW: number,
  docH: number
): HTMLCanvasElement | null {
  if (!a) return b;
  if (!b) return a;
  const out = createCanvas(docW, docH);
  const ctx = out.getContext('2d')!;
  ctx.drawImage(a, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(b, 0, 0);
  return out;
}

function applyMaskToNodesRecursive(
  nodes: ParsedPsdLayerNode[],
  groupMask: HTMLCanvasElement,
  docW: number,
  docH: number
): void {
  for (const n of nodes) {
    if (n.isGroup) {
      applyMaskToNodesRecursive(n.children, groupMask, docW, docH);
      continue;
    }
    n.maskCanvas = intersectMaskCanvases(n.maskCanvas, groupMask, docW, docH);
    n.hasPixelMask = true;
    if (n.canvas) {
      const fctx = n.canvas.getContext('2d')!;
      fctx.save();
      fctx.globalCompositeOperation = 'destination-in';
      fctx.drawImage(groupMask, 0, 0);
      fctx.restore();
      n.thumbUrl = makeThumbDataUrl(n.canvas);
    }
  }
}

export async function parseFullPsdDocument(file: File): Promise<ParsedPsdDocument> {
  const buffer = await file.arrayBuffer();
  const metaPsd = readPsd(buffer, {
    skipLayerImageData: true,
    skipCompositeImageData: true,
    skipThumbnail: true,
  });

  const docW = metaPsd.width;
  const docH = metaPsd.height;
  const bits = metaPsd.bitsPerChannel || 8;

  // Map embedded smart object files (lnk2/lnkE) by ID for direct vector extraction
  const linkedFilesMap = new Map<string, Uint8Array>();
  for (const lf of metaPsd.linkedFiles ?? []) {
    if (lf.id && lf.data && lf.data.byteLength > 0) {
      linkedFilesMap.set(lf.id, new Uint8Array(lf.data));
    }
  }

  const is16Bit = bits === 16;
  let full8Psd = metaPsd;
  let lr16Nodes: RawLr16Layer[] = [];

  if (is16Bit) {
    const allLr16 = parseLr16Layers(buffer);
    if (allLr16) {
      // Exclude only bounding section dividers (sectionType === 3); keep leaves (0) and group headers (1/2)
      lr16Nodes = allLr16.filter((l) => l.sectionType !== 3);
    }
  } else {
    full8Psd = readPsd(buffer, {
      skipCompositeImageData: true,
      skipThumbnail: true,
    });
  }

  const decode16BitMask = async (raw: RawLr16Layer, layerMeta: Layer): Promise<HTMLCanvasElement | null> => {
    const m = raw.mask;
    if (!m || m.disabled) return null;
    // Prefer real user mask (channel -3) when present alongside vector mask, else channel -2
    const chReal = raw.channels.find((c) => c.id === -3);
    const chStd = raw.channels.find((c) => c.id === -2);
    let maskCanvas: HTMLCanvasElement | null = null;
    if (chReal && m.realTop !== undefined && m.realLeft !== undefined && m.realBottom !== undefined && m.realRight !== undefined && !m.realDisabled) {
      const mw = Math.max(0, m.realRight - m.realLeft);
      const mh = Math.max(0, m.realBottom - m.realTop);
      const m8 = mw > 0 && mh > 0 ? await decode16BitChannelTo8Bit(buffer, chReal, mw, mh) : new Uint8Array(0);
      maskCanvas = buildMaskCanvasFromGrayscale(m8, mw, mh, m.realLeft, m.realTop, m.realDefaultColor ?? 255, docW, docH);
      maskCanvas = postProcessMaskCanvas(maskCanvas, m.realInvert, layerMeta.mask?.userMaskDensity, layerMeta.mask?.userMaskFeather);
    } else if (chStd) {
      const mw = Math.max(0, m.right - m.left);
      const mh = Math.max(0, m.bottom - m.top);
      const m8 = mw > 0 && mh > 0 ? await decode16BitChannelTo8Bit(buffer, chStd, mw, mh) : new Uint8Array(0);
      maskCanvas = buildMaskCanvasFromGrayscale(m8, mw, mh, m.left, m.top, m.defaultColor, docW, docH);
      maskCanvas = postProcessMaskCanvas(maskCanvas, m.invert, layerMeta.mask?.userMaskDensity, layerMeta.mask?.userMaskFeather);
    }
    return maskCanvas;
  };

  const decode8BitMask = (layer: Layer): HTMLCanvasElement | null => {
    if (!layer.mask || layer.mask.disabled) return null;
    let maskCanvas: HTMLCanvasElement;
    if (layer.mask.canvas && layer.mask.canvas.width > 0 && layer.mask.canvas.height > 0) {
      maskCanvas = build8BitMaskCanvas(
        layer.mask.canvas,
        layer.mask.left ?? 0,
        layer.mask.top ?? 0,
        layer.mask.defaultColor ?? 255,
        docW,
        docH
      );
    } else {
      // Solid defaultColor mask (e.g. defaultColor === 0 hides entire layer)
      maskCanvas = buildMaskCanvasFromGrayscale(
        new Uint8Array(0),
        0,
        0,
        0,
        0,
        layer.mask.defaultColor ?? 255,
        docW,
        docH
      );
    }
    return postProcessMaskCanvas(
      maskCanvas,
      (layer.mask as unknown as { invert?: boolean }).invert,
      layer.mask.userMaskDensity,
      layer.mask.userMaskFeather
    );
  };

  let idSeq = 1;
  let lr16Idx = 0;

  const walk = async (layers: Layer[] | undefined): Promise<ParsedPsdLayerNode[]> => {
    if (!layers) return [];
    const nodes: ParsedPsdLayerNode[] = [];

    for (const layer of layers) {
      const id = `psd-layer-${idSeq++}`;
      const name = layer.name || `图层 ${idSeq}`;
      const isGroup = Array.isArray(layer.children);

      if (isGroup) {
        const children = await walk(layer.children);
        let groupMask: HTMLCanvasElement | null = null;
        if (is16Bit) {
          const rawGroup = lr16Nodes[lr16Idx++];
          if (rawGroup) {
            groupMask = await decode16BitMask(rawGroup, layer);
          }
        } else {
          groupMask = decode8BitMask(layer);
        }
        if (layer.vectorMask && !layer.vectorMask.disable) {
          const vMask = renderVectorMaskToCanvas(layer.vectorMask, docW, docH);
          groupMask = intersectMaskCanvases(groupMask, vMask, docW, docH);
        }
        if (groupMask) {
          applyMaskToNodesRecursive(children, groupMask, docW, docH);
        }
        if (layer.effects && !layer.effects.disabled) {
          applyEffectsToNodesRecursive(children, layer.effects, docW, docH);
        }
        if (layer.hidden) {
          const hideAll = (arr: ParsedPsdLayerNode[]) => {
            for (const c of arr) {
              c.hidden = true;
              if (c.children.length) hideAll(c.children);
            }
          };
          hideAll(children);
        }
        nodes.push({
          id,
          name,
          isGroup: true,
          hidden: Boolean(layer.hidden),
          left: 0,
          top: 0,
          width: docW,
          height: docH,
          opacity: typeof layer.opacity === 'number' ? layer.opacity : 1,
          blendMode: mapBlendMode(layer.blendMode),
          clipping: Boolean(layer.clipping),
          isSmartObject: false,
          hasPixelMask: Boolean(layer.mask),
          hasVectorMask: Boolean(layer.vectorMask),
          canvas: null,
          maskCanvas: groupMask,
          thumbUrl: null,
          children,
        });
        continue;
      }

      const left = layer.left ?? 0;
      const top = layer.top ?? 0;
      const right = layer.right ?? left;
      const bottom = layer.bottom ?? top;
      const w = Math.max(0, right - left);
      const h = Math.max(0, bottom - top);

      let fullCanvas: HTMLCanvasElement | null = null;
      let maskCanvas: HTMLCanvasElement | null = null;

      if (is16Bit) {
        const raw = lr16Nodes[lr16Idx++];
        if (raw) {
          const rw = Math.max(0, raw.right - raw.left);
          const rh = Math.max(0, raw.bottom - raw.top);
          if (rw > 0 && rh > 0) {
            const chR = raw.channels.find((c) => c.id === 0);
            const chG = raw.channels.find((c) => c.id === 1);
            const chB = raw.channels.find((c) => c.id === 2);
            const chA = raw.channels.find((c) => c.id === -1);
            if (chR && chG && chB) {
              const [r8, g8, b8, a8] = await Promise.all([
                decode16BitChannelTo8Bit(buffer, chR, rw, rh),
                decode16BitChannelTo8Bit(buffer, chG, rw, rh),
                decode16BitChannelTo8Bit(buffer, chB, rw, rh),
                chA ? decode16BitChannelTo8Bit(buffer, chA, rw, rh) : Promise.resolve(null),
              ]);
              const rectCanvas = createCanvas(rw, rh);
              const rctx = rectCanvas.getContext('2d')!;
              const imgData = rctx.createImageData(rw, rh);
              const d = imgData.data;
              for (let i = 0; i < rw * rh; i++) {
                const p = i * 4;
                d[p] = r8[i];
                d[p + 1] = g8[i];
                d[p + 2] = b8[i];
                d[p + 3] = a8 ? a8[i] : 255;
              }
              rctx.putImageData(imgData, 0, 0);
              fullCanvas = createCanvas(docW, docH);
              fullCanvas.getContext('2d')!.drawImage(rectCanvas, raw.left, raw.top);
            }
          }
          maskCanvas = await decode16BitMask(raw, layer);
        }
      } else {
        if (layer.canvas && layer.canvas.width > 0 && layer.canvas.height > 0) {
          fullCanvas = createCanvas(docW, docH);
          fullCanvas.getContext('2d')!.drawImage(layer.canvas, left, top);
        }
        maskCanvas = decode8BitMask(layer);
      }

      if (layer.vectorMask && !layer.vectorMask.disable) {
        const vMask = renderVectorMaskToCanvas(layer.vectorMask, docW, docH);
        maskCanvas = intersectMaskCanvases(maskCanvas, vMask, docW, docH);
      }

      if (fullCanvas && layer.effects && !layer.effects.disabled) {
        applyLayerEffectsToCanvas(fullCanvas, layer.effects, left, top, w, h);
      }

      if (fullCanvas && maskCanvas) {
        const fctx = fullCanvas.getContext('2d')!;
        fctx.save();
        fctx.globalCompositeOperation = 'destination-in';
        fctx.drawImage(maskCanvas, 0, 0);
        fctx.restore();
      }

      let vectorElements: VectorElement[] | undefined;
      const placedId = layer.placedLayer?.id;
      const placedTransform = Array.isArray(layer.placedLayer?.transform)
        ? [...layer.placedLayer.transform]
        : undefined;
      if (placedId && linkedFilesMap.has(placedId)) {
        const embeddedBytes = linkedFilesMap.get(placedId)!;
        if (isPdfCompatibleBytes(embeddedBytes)) {
          try {
            const parsedEls = await parsePdfVectorElements(embeddedBytes, {
              left,
              top,
              width: w > 0 ? w : docW,
              height: h > 0 ? h : docH,
              transform: placedTransform,
            });
            if (parsedEls.length > 0) {
              vectorElements = parsedEls;
            }
          } catch (vecErr) {
            console.warn('Embedded AI vector parse failed:', name, vecErr);
          }
        }
      }

      nodes.push({
        id,
        name,
        isGroup: false,
        hidden: Boolean(layer.hidden),
        left,
        top,
        width: w,
        height: h,
        opacity: typeof layer.opacity === 'number' ? layer.opacity : 1,
        blendMode: mapBlendMode(layer.blendMode),
        clipping: Boolean(layer.clipping),
        isSmartObject: Boolean(layer.placedLayer),
        hasPixelMask: Boolean(layer.mask),
        hasVectorMask: Boolean(layer.vectorMask),
        textMeta: extractTextMeta(layer),
        canvas: fullCanvas,
        maskCanvas,
        thumbUrl: makeThumbDataUrl(fullCanvas),
        placedTransform,
        vectorElements,
        children: [],
      });
    }

    return nodes;
  };

  const rootLayers = await walk(full8Psd.children);
  return {
    fileName: file.name,
    width: docW,
    height: docH,
    bitsPerChannel: bits,
    layers: rootLayers,
  };
}

export async function renderAiOrVectorFileToCanvas(
  file: File,
  targetWidth: number,
  targetHeight: number
): Promise<HTMLCanvasElement> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.svg')) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`SVG 解码失败：${file.name}`));
        el.src = url;
      });
      const out = createCanvas(targetWidth, targetHeight);
      out.getContext('2d')!.drawImage(img, 0, 0, targetWidth, targetHeight);
      return out;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const buffer = await file.arrayBuffer();
  const headerBytes = new Uint8Array(buffer, 0, Math.min(1024, buffer.byteLength));
  let headerStr = '';
  for (let i = 0; i < headerBytes.length; i++) {
    headerStr += String.fromCharCode(headerBytes[i]);
  }
  if (!headerStr.includes('%PDF-')) {
    throw new Error(
      `「${file.name}」未包含 PDF 兼容流，请在 Illustrator 保存时勾选“创建 PDF 兼容文件”或导出为 SVG`
    );
  }

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(1);
  const baseVp = page.getViewport({ scale: 1 });
  const scaleX = targetWidth / Math.max(1, baseVp.width);
  const scaleY = targetHeight / Math.max(1, baseVp.height);
  const scale = Math.max(scaleX, scaleY);
  const vp = page.getViewport({ scale });

  const renderCanvas = createCanvas(Math.round(vp.width), Math.round(vp.height));
  const rctx = renderCanvas.getContext('2d')!;
  await page.render({
    canvasContext: rctx,
    viewport: vp,
    canvas: renderCanvas,
    background: 'rgba(0,0,0,0)',
  }).promise;

  const out = createCanvas(targetWidth, targetHeight);
  out.getContext('2d')!.drawImage(renderCanvas, 0, 0, targetWidth, targetHeight);
  await loadingTask.destroy();
  return out;
}

function collectLeafNodes(nodes: ParsedPsdLayerNode[], acc: ParsedPsdLayerNode[] = []): ParsedPsdLayerNode[] {
  for (const n of nodes) {
    if (n.isGroup) collectLeafNodes(n.children, acc);
    else acc.push(n);
  }
  return acc;
}

export async function matchSidecarVectorFiles(
  doc: ParsedPsdDocument,
  files: File[]
): Promise<{ matched: string[]; unmatched: string[] }> {
  const leaves = collectLeafNodes(doc.layers);
  const matched: string[] = [];
  const unmatched: string[] = [];

  for (const file of files) {
    const stem = file.name.replace(/\.[^.]+$/, '').trim().toLowerCase();
    const target =
      leaves.find((l) => l.isSmartObject && l.name.trim().toLowerCase() === stem) ||
      leaves.find((l) => l.name.trim().toLowerCase() === stem);

    if (!target) {
      unmatched.push(file.name);
      continue;
    }

    const w = target.width > 0 ? target.width : doc.width;
    const h = target.height > 0 ? target.height : doc.height;
    const rendered = await renderAiOrVectorFileToCanvas(file, w, h);

    const fullCanvas = createCanvas(doc.width, doc.height);
    fullCanvas.getContext('2d')!.drawImage(rendered, target.left, target.top, w, h);
    if (target.maskCanvas) {
      const fctx = fullCanvas.getContext('2d')!;
      fctx.save();
      fctx.globalCompositeOperation = 'destination-in';
      fctx.drawImage(target.maskCanvas, 0, 0);
      fctx.restore();
    }

    target.canvas = fullCanvas;
    target.thumbUrl = makeThumbDataUrl(fullCanvas);
    target.sidecarFileName = file.name;
    if (/\.(ai|pdf)$/i.test(file.name)) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const parsedEls = await parsePdfVectorElements(bytes, {
          left: target.left,
          top: target.top,
          width: w,
          height: h,
          transform: target.placedTransform,
        });
        if (parsedEls.length > 0) {
          target.vectorElements = parsedEls;
        }
      } catch {
        // ignore vector parse failure on sidecar
      }
    }
    matched.push(`${file.name} → ${target.name}`);
  }

  return { matched, unmatched };
}

export async function canvasToTrimmedPngBytes(
  canvas: HTMLCanvasElement,
  fullW: number,
  fullH: number
): Promise<{ pngBytes: Uint8Array; bounds: { x: number; y: number; w: number; h: number } } | null> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const w = canvas.width;
  const h = canvas.height;
  const data = ctx.getImageData(0, 0, w, h).data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const trimmed = createCanvas(tw, th);
  trimmed.getContext('2d')!.drawImage(canvas, minX, minY, tw, th, 0, 0, tw, th);

  const blob = await new Promise<Blob | null>((resolve) => trimmed.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  const buf = await blob.arrayBuffer();

  return {
    pngBytes: new Uint8Array(buf),
    bounds: {
      x: Math.round((minX / w) * fullW),
      y: Math.round((minY / h) * fullH),
      w: Math.round((tw / w) * fullW),
      h: Math.round((th / h) * fullH),
    },
  };
}
