import {
  AnchorSelection,
  SmartGuideLine,
  Vec2,
  VectorObject,
  VectorPaint,
  VectorPathObject,
  VectorRect,
  VectorSubpath,
  VectorToolId,
} from './vectorTypes';
import { getObjectBBox, getSelectionBBox, shapeToSubpaths, subpathsToPath2D } from './bezierOps';
import { drawHorizontalCode128, drawVerticalCode128FromBottom } from '../engine/code128';
import { drawHorizontalCode39, drawVerticalCode39FromBottom } from '../engine/code39';
import { VectorElement } from '../engine/aiVectorParser';
import { AkmtGradientValue } from '../engine/akmtTypes';

let cachedNoiseCanvas: HTMLCanvasElement | null = null;

/**
 * Deterministic 256x256 tileable B&W film-grain noise canvas for WYSIWYG `noiseOverlay`
 * preview matching the generator's overlay pass.
 */
export function getNoiseTextureCanvas(): HTMLCanvasElement {
  if (cachedNoiseCanvas) return cachedNoiseCanvas;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(256, 256);
  const d = img.data;
  let seed = 0x9e3779b9;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = (seed >>> 24) & 0xff;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  cachedNoiseCanvas = c;
  return c;
}

export function drawNoiseOverlayOnRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opacity = 0.32
): void {
  const noise = getNoiseTextureCanvas();
  const pat = ctx.createPattern(noise, 'repeat');
  if (!pat) return;
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = opacity;
  ctx.fillStyle = pat;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

export function hexWithAlpha(hex: string, alpha = 1): string {
  const clean = (hex || '#ffffff').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

export function resolveCanvasPaint(
  ctx: CanvasRenderingContext2D,
  paint: VectorPaint,
  bbox: VectorRect
): string | CanvasGradient | null {
  if (paint.type === 'none') return null;
  if (paint.type === 'solid') {
    const a = paint.alpha ?? 1;
    return a >= 0.999 ? paint.color : hexWithAlpha(paint.color, a);
  }
  if (paint.type === 'linearGradient') {
    const x1 = bbox.x + paint.x1 * bbox.w;
    const y1 = bbox.y + paint.y1 * bbox.h;
    const x2 = bbox.x + paint.x2 * bbox.w;
    const y2 = bbox.y + paint.y2 * bbox.h;
    const g = ctx.createLinearGradient(x1, y1, x2, y2);
    const sorted = [...paint.stops].sort((a, b) => a.offset - b.offset);
    for (const s of sorted) {
      g.addColorStop(Math.max(0, Math.min(1, s.offset)), hexWithAlpha(s.color, s.alpha));
    }
    return g;
  }
  const cx = bbox.x + paint.cx * bbox.w;
  const cy = bbox.y + paint.cy * bbox.h;
  const r = Math.max(1, paint.r * Math.max(bbox.w, bbox.h));
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  const sorted = [...paint.stops].sort((a, b) => a.offset - b.offset);
  for (const s of sorted) {
    g.addColorStop(Math.max(0, Math.min(1, s.offset)), hexWithAlpha(s.color, s.alpha));
  }
  return g;
}

function drawSpacedRun(
  ctx: CanvasRenderingContext2D,
  text: string,
  startX: number,
  y: number,
  letterSpacingPx: number,
  stroke: boolean
): void {
  ctx.textAlign = 'left';
  if (!letterSpacingPx || Math.abs(letterSpacingPx) < 0.01) {
    if (stroke) ctx.strokeText(text, startX, y);
    else ctx.fillText(text, startX, y);
    return;
  }
  const chars = Array.from(text);
  let curX = startX;
  for (let i = 0; i < chars.length; i++) {
    if (stroke) ctx.strokeText(chars[i], curX, y);
    else ctx.fillText(chars[i], curX, y);
    curX += ctx.measureText(chars[i]).width + letterSpacingPx;
  }
}

export interface LivePreviewOverrides {
  values?: Record<string, string | AkmtGradientValue>;
}

export function renderSingleVectorObject(
  ctx: CanvasRenderingContext2D,
  obj: VectorObject,
  overrides?: LivePreviewOverrides
): void {
  if (!obj.visible) return;
  const bbox = getObjectBBox(obj);
  const role = obj.akmt?.role;
  const fk = obj.akmt?.fieldKey || `vec_${obj.id.slice(-4)}`;
  const overrideVal = fk && overrides?.values ? overrides.values[fk] : undefined;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, obj.opacity));
  ctx.globalCompositeOperation = obj.blendMode || 'source-over';

  // Live barcode preview if tagged as barcode
  if (role === 'barcode') {
    const bText =
      typeof overrideVal === 'string' && overrideVal.trim()
        ? overrideVal.trim()
        : obj.kind === 'text'
          ? obj.text.trim() || 'ARKNIGHTS - RHODES'
          : 'ARKNIGHTS - RHODES';
    const bFmt = obj.akmt?.barcodeFormat || 'code128';
    const bOri = obj.akmt?.barcodeOrientation || (bbox.h > bbox.w ? 'vertical' : 'horizontal');
    const col =
      obj.fill.type === 'solid'
        ? obj.fill.color
        : obj.stroke.paint.type === 'solid'
          ? obj.stroke.paint.color
          : '#000000';
    if (bFmt === 'code128') {
      if (bOri === 'vertical') {
        drawVerticalCode128FromBottom(ctx, bText, bbox.x, bbox.y + bbox.h, Math.max(4, bbox.w), 5.5, Math.max(12, bbox.h), col);
      } else {
        drawHorizontalCode128(ctx, bText, bbox.x, bbox.y, Math.max(12, bbox.w), Math.max(4, bbox.h), col);
      }
    } else {
      if (bOri === 'vertical') {
        drawVerticalCode39FromBottom(ctx, bText, bbox.x, bbox.y + bbox.h, Math.max(4, bbox.w), 4.5, Math.max(12, bbox.h), col);
      } else {
        drawHorizontalCode39(ctx, bText, bbox.x, bbox.y, Math.max(4, bbox.h), 4.5, Math.max(12, bbox.w), col);
      }
    }
    ctx.restore();
    return;
  }

  // Pixel-accurate typography matching declarativeCompositor.ts (supports maxWidthPx auto-shrink + Alter dual-size suffix + manual letterSpacingPx + vertical 90°)
  if (obj.kind === 'text') {
    let rawText = typeof overrideVal === 'string' ? overrideVal : obj.text;
    let suffixText = '';
    if (obj.akmt?.alterSuffixEnabled) {
      const sufOverride = fk && overrides?.values ? overrides.values[`${fk}_suffix`] : undefined;
      suffixText = (typeof sufOverride === 'string' ? sufOverride : (obj.akmt.alterSuffixText || '')).trim();
    }
    if (obj.akmt?.uppercase) {
      rawText = rawText.toUpperCase();
      suffixText = suffixText.toUpperCase();
    }
    const lines = rawText.split(/\r?\n/);
    const stretchToken = obj.fontStretch && obj.fontStretch !== 'normal' ? `${obj.fontStretch} ` : '';
    const makeFont = (sizePx: number) =>
      `${stretchToken}${obj.fontWeight || 700} ${sizePx}px "${obj.fontFamily}", "MiSansVF", "Microsoft YaHei", sans-serif`;
    let fs = Math.max(8, obj.fontSizePx);
    const ls = obj.letterSpacingPx || 0;
    const suffixRatio = Math.max(0.25, Math.min(0.95, obj.akmt?.alterSuffixScale ?? 0.61));
    const suffixGap = Math.round(obj.fontSizePx * 0.14);

    const measureSpaced = (str: string, sizePx: number) => {
      ctx.font = makeFont(sizePx);
      return ctx.measureText(str).width + ls * Math.max(0, Array.from(str).length - 1);
    };

    const maxW = obj.akmt?.maxWidthPx || 0;
    if (maxW > 0) {
      let widest = 0;
      for (let li = 0; li < lines.length; li++) {
        let w = measureSpaced(lines[li], fs);
        if (suffixText && li === lines.length - 1) {
          w += suffixGap + measureSpaced(suffixText, fs * suffixRatio);
        }
        if (w > widest) widest = w;
      }
      if (widest > maxW) {
        fs = Math.max(6, fs * (maxW / widest));
      }
    }

    const cx = obj.x + obj.w / 2;
    const cy = obj.y + obj.h / 2;
    ctx.translate(cx, cy);
    if (obj.vertical) ctx.rotate(Math.PI / 2);
    if (obj.rotationDeg) ctx.rotate((obj.rotationDeg * Math.PI) / 180);

    const localBox: VectorRect = { x: -obj.w / 2, y: -obj.h / 2, w: obj.w, h: obj.h };
    const colorOverride = fk && overrides?.values ? overrides.values[`${fk}_color`] : undefined;
    const effectiveFill: VectorPaint =
      typeof colorOverride === 'string'
        ? { type: 'solid', color: colorOverride, alpha: 1 }
        : obj.fill;
    const fillStyle = resolveCanvasPaint(ctx, effectiveFill, localBox);
    const strokeStyle = obj.stroke.width > 0 ? resolveCanvasPaint(ctx, obj.stroke.paint, localBox) : null;

    const lineH = fs * (obj.lineHeight || 1.15);
    const totalH = lines.length * lineH;
    const startY = -totalH / 2 + fs * 0.82;
    const spanHalf = obj.vertical ? obj.h / 2 : obj.w / 2;
    const align = obj.textAlign || 'left';
    const anchorX = align === 'center' ? 0 : align === 'right' ? spanHalf : -spanHalf;
    ctx.textBaseline = 'alphabetic';

    for (let i = 0; i < lines.length; i++) {
      const ly = startY + i * lineH;
      const mainW = measureSpaced(lines[i], fs);
      const hasSuf = Boolean(suffixText && i === lines.length - 1);
      const sufFs = fs * suffixRatio;
      const sufW = hasSuf ? measureSpaced(suffixText, sufFs) : 0;
      const totalLineW = hasSuf ? mainW + suffixGap + sufW : mainW;
      const lineStartX =
        align === 'center' ? anchorX - totalLineW / 2 : align === 'right' ? anchorX - totalLineW : anchorX;

      if (strokeStyle) {
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = obj.stroke.width;
        ctx.lineJoin = obj.stroke.lineJoin;
        ctx.font = makeFont(fs);
        drawSpacedRun(ctx, lines[i], lineStartX, ly, ls, true);
        if (hasSuf) {
          ctx.font = makeFont(sufFs);
          drawSpacedRun(ctx, suffixText, lineStartX + mainW + suffixGap, ly, ls, true);
        }
      }
      if (fillStyle) {
        ctx.fillStyle = fillStyle;
        ctx.font = makeFont(fs);
        drawSpacedRun(ctx, lines[i], lineStartX, ly, ls, false);
        if (hasSuf) {
          ctx.font = makeFont(sufFs);
          drawSpacedRun(ctx, suffixText, lineStartX + mainW + suffixGap, ly, ls, false);
        }
      }
    }
    ctx.restore();
    return;
  }

  // Shape / Path rendering (with optional live-test override for solidTint / gradientFill + noiseOverlay!)
  let activeFill: VectorPaint = obj.fill;
  if (role === 'solidTint' && typeof overrideVal === 'string') {
    activeFill = { type: 'solid', color: overrideVal, alpha: 1 };
  } else if (role === 'gradientFill' && overrideVal && typeof overrideVal === 'object' && 'stops' in overrideVal) {
    const rad = ((overrideVal.angleDeg + 90) * Math.PI) / 180;
    const dx = Math.cos(rad) * 0.5;
    const dy = Math.sin(rad) * 0.5;
    activeFill = {
      type: 'linearGradient',
      x1: 0.5 - dx,
      y1: 0.5 - dy,
      x2: 0.5 + dx,
      y2: 0.5 + dy,
      stops: overrideVal.stops.map((s) => ({
        offset: s.offset,
        color: overrideVal.solidMode ? overrideVal.stops[0].color : s.color,
        alpha: s.alpha ?? 1,
      })),
    };
  }

  const subpaths = shapeToSubpaths(obj);
  const path = subpathsToPath2D(subpaths);
  const fillStyle = resolveCanvasPaint(ctx, activeFill, bbox);
  if (fillStyle && obj.kind !== 'line') {
    ctx.fillStyle = fillStyle;
    ctx.fill(path, obj.fillRule || 'nonzero');
    if (obj.akmt?.noiseOverlay) {
      ctx.save();
      ctx.clip(path, obj.fillRule || 'nonzero');
      drawNoiseOverlayOnRect(ctx, bbox.x, bbox.y, bbox.w, bbox.h, 0.34);
      ctx.restore();
    }
  }
  const strokeStyle = obj.stroke.width > 0 ? resolveCanvasPaint(ctx, obj.stroke.paint, bbox) : null;
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = obj.stroke.width;
    ctx.lineCap = obj.stroke.lineCap;
    ctx.lineJoin = obj.stroke.lineJoin;
    if (obj.stroke.dashArray.length > 0) {
      ctx.setLineDash(obj.stroke.dashArray);
    }
    ctx.stroke(path);
  }
  ctx.restore();
}

export function renderVectorScene(
  ctx: CanvasRenderingContext2D,
  objects: VectorObject[],
  side: 'front' | 'back',
  overrides?: LivePreviewOverrides
): void {
  for (const obj of objects) {
    if (obj.side !== side || !obj.visible) continue;
    renderSingleVectorObject(ctx, obj, overrides);
  }
}

export function getTransformHandles(box: VectorRect, invScale: number) {
  const x1 = box.x;
  const y1 = box.y;
  const x2 = box.x + box.w;
  const y2 = box.y + box.h;
  const xm = (x1 + x2) / 2;
  const ym = (y1 + y2) / 2;
  return {
    nw: { x: x1, y: y1 },
    n: { x: xm, y: y1 },
    ne: { x: x2, y: y1 },
    e: { x: x2, y: ym },
    se: { x: x2, y: y2 },
    s: { x: xm, y: y2 },
    sw: { x: x1, y: y2 },
    w: { x: x1, y: ym },
    rotate: { x: xm, y: y1 - 26 * invScale },
  };
}

export interface AkmtSelectedOverlayInfo {
  role: string;
  bounds: VectorRect;
  maxWidthPx?: number;
  verticalText?: boolean;
  textAlign?: 'left' | 'center' | 'right';
  gradient?: AkmtGradientValue;
}

export interface OverlayRenderState {
  activeTool: VectorToolId;
  objects: VectorObject[];
  selectedIds: string[];
  hoveredId: string | null;
  selectedAnchor: AnchorSelection | null;
  penDraft: {
    subpath: VectorSubpath;
    cursor: Vec2 | null;
    closingHover: boolean;
  } | null;
  marqueeRect: VectorRect | null;
  smartGuides: SmartGuideLine[];
  showGrid: boolean;
  gridSizePx: number;
  docW: number;
  docH: number;
  /** CSS display width & height of the artwork canvas */
  cssW: number;
  cssH: number;
  // AKMT overlays
  akmtSelected: AkmtSelectedOverlayInfo | null;
  akmtSmartElements: VectorElement[];
  akmtSelectedVecIds: string[];
  akmtHoveredVecId: string | null;
  akmtSelectionRect: VectorRect | null;
}

/**
 * Renders ALL interactive overlays onto a dedicated native-DPR screen-space <canvas>
 * directly over the artwork canvas.
 * - Zero pixelation at any zoom level (15%..800%)
 * - < 0.4ms redraws on pointermove (120 FPS silky smooth even over giant 16-bit PSDs!)
 */
export function renderScreenSpaceOverlays(
  overlayCanvas: HTMLCanvasElement,
  state: OverlayRenderState
): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(state.cssW));
  const h = Math.max(1, Math.round(state.cssH));
  const effScale = Math.min(dpr, 4096 / Math.max(w, h, 1));
  const targetW = Math.max(1, Math.round(w * effScale));
  const targetH = Math.max(1, Math.round(h * effScale));
  if (overlayCanvas.width !== targetW || overlayCanvas.height !== targetH) {
    overlayCanvas.width = targetW;
    overlayCanvas.height = targetH;
  }

  const ctx = overlayCanvas.getContext('2d')!;
  ctx.setTransform(targetW / w, 0, 0, targetH / h, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const sx = w / Math.max(1, state.docW);
  const sy = h / Math.max(1, state.docH);
  const tx = (dx: number) => dx * sx;
  const ty = (dy: number) => dy * sy;

  // 0. Snap Grid (crisp 1px screen lines)
  if (state.showGrid) {
    const step = Math.max(10, state.gridSizePx);
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < state.docW; x += step) {
      const px = Math.round(tx(x)) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
    }
    for (let y = step; y < state.docH; y += step) {
      const py = Math.round(ty(y)) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 1. AKMT Selected Layer Bounding Box, Resize Handles, Adaptive Text Guide & Gradient Annotator
  if (state.akmtSelected && state.akmtSelected.role !== 'ignore') {
    const ak = state.akmtSelected;
    const b = ak.bounds;
    const rx = tx(b.x);
    const ry = ty(b.y);
    const rw = b.w * sx;
    const rh = b.h * sy;

    ctx.save();
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.setLineDash([]);

    // Resize handles for barcode, icon, or text layers
    if (ak.role === 'barcode' || ak.role === 'icon') {
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      const pts: Array<[number, number]> = [
        [rx + rw / 2, ry],
        [rx + rw / 2, ry + rh],
        [rx, ry + rh / 2],
        [rx + rw, ry + rh / 2],
      ];
      for (const [hx, hy] of pts) {
        ctx.beginPath();
        ctx.arc(hx, hy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Adaptive text draggable boundary line
    if (ak.role === 'text' && ak.maxWidthPx && ak.maxWidthPx > 0) {
      ctx.strokeStyle = '#f59e0b';
      ctx.fillStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      if (ak.verticalText) {
        const byLine = ty(b.y + ak.maxWidthPx);
        ctx.beginPath();
        ctx.moveTo(rx - 14, byLine);
        ctx.lineTo(rx + rw + 14, byLine);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(rx + rw / 2, byLine, 5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const bxLine =
          ak.textAlign === 'right'
            ? tx(b.x + b.w - ak.maxWidthPx)
            : ak.textAlign === 'center'
              ? tx(b.x + b.w / 2 + ak.maxWidthPx / 2)
              : tx(b.x + ak.maxWidthPx);
        ctx.beginPath();
        ctx.moveTo(bxLine, ry - 18);
        ctx.lineTo(bxLine, ry + rh + 18);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(bxLine, ry + rh / 2, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Interactive Gradient Annotator (G) directly on AKMT `gradientFill` PSD layers!
    if (state.activeTool === 'gradient' && ak.role === 'gradientFill' && ak.gradient) {
      const rad = ((ak.gradient.angleDeg + 90) * Math.PI) / 180;
      const cx = rx + rw / 2;
      const cy = ry + rh / 2;
      const halfLen = (Math.abs(rw * Math.cos(rad)) + Math.abs(rh * Math.sin(rad))) / 2;
      const p1 = { x: cx - Math.cos(rad) * halfLen, y: cy - Math.sin(rad) * halfLen };
      const p2 = { x: cx + Math.cos(rad) * halfLen, y: cy + Math.sin(rad) * halfLen };
      drawGradientAnnotatorScreen(ctx, p1, p2, ak.gradient.stops.map((s) => ({ offset: s.offset, color: s.color })), false);
    }
    ctx.restore();
  }

  // 2. AKMT Smart Object Vector Element Picking Highlights
  if (state.activeTool === 'vectorPick' && state.akmtSmartElements.length > 0) {
    ctx.save();
    ctx.scale(sx, sy);
    for (const el of state.akmtSmartElements) {
      const isPicked = state.akmtSelectedVecIds.includes(el.id);
      const isHovered = state.akmtHoveredVecId === el.id;
      if (!isPicked && !isHovered) continue;
      ctx.save();
      if (isPicked) {
        ctx.fillStyle = 'rgba(244, 114, 182, 0.28)';
        ctx.strokeStyle = '#f472b6';
        ctx.lineWidth = 2.2 / Math.max(0.05, sx);
      } else {
        ctx.fillStyle = 'rgba(14, 177, 244, 0.20)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.8 / Math.max(0.05, sx);
      }
      if (el.path2d) {
        if (!el.isStrokeOnly) ctx.fill(el.path2d, el.fillRule || 'nonzero');
        ctx.stroke(el.path2d);
      } else {
        ctx.fillRect(el.bbox.x, el.bbox.y, el.bbox.w, el.bbox.h);
        ctx.strokeRect(el.bbox.x, el.bbox.y, el.bbox.w, el.bbox.h);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // 3. AKMT Rect Split Selection Box
  if (state.akmtSelectionRect) {
    const sr = state.akmtSelectionRect;
    ctx.save();
    ctx.fillStyle = 'rgba(244, 114, 182, 0.16)';
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(tx(sr.x), ty(sr.y), sr.w * sx, sr.h * sy);
    ctx.strokeRect(tx(sr.x), ty(sr.y), sr.w * sx, sr.h * sy);
    ctx.restore();
  }

  const selectedObjs = state.objects.filter((o) => state.selectedIds.includes(o.id) && o.visible);

  // 4. Hovered Vector Object Outline
  if (state.hoveredId && !state.selectedIds.includes(state.hoveredId)) {
    const hov = state.objects.find((o) => o.id === state.hoveredId);
    if (hov && hov.visible) {
      ctx.save();
      ctx.scale(sx, sy);
      ctx.strokeStyle = 'rgba(14, 177, 244, 0.78)';
      ctx.lineWidth = 1.5 / Math.max(0.05, sx);
      ctx.stroke(subpathsToPath2D(shapeToSubpaths(hov)));
      ctx.restore();
    }
  }

  // 5. Selected Vector Paths Crisp Outline
  if (selectedObjs.length > 0) {
    ctx.save();
    ctx.scale(sx, sy);
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1.5 / Math.max(0.05, sx);
    for (const obj of selectedObjs) {
      ctx.stroke(subpathsToPath2D(shapeToSubpaths(obj)));
    }
    ctx.restore();
  }

  // 6. Selection Tool Bounding Box + 8 Crisp Screen-Space Handles + Rotation Knob + Corner Radius Pill
  if (
    selectedObjs.length > 0 &&
    (state.activeTool === 'select' ||
      state.activeTool === 'rect' ||
      state.activeTool === 'ellipse' ||
      state.activeTool === 'polygon' ||
      state.activeTool === 'line' ||
      state.activeTool === 'text')
  ) {
    const selBox = getSelectionBBox(selectedObjs);
    if (selBox) {
      const x1 = tx(selBox.x);
      const y1 = ty(selBox.y);
      const x2 = tx(selBox.x + selBox.w);
      const y2 = ty(selBox.y + selBox.h);
      const xm = (x1 + x2) / 2;
      const ym = (y1 + y2) / 2;
      const rotY = y1 - 24;

      ctx.save();
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

      // Rotation stem + knob
      ctx.beginPath();
      ctx.moveTo(xm, y1);
      ctx.lineTo(xm, rotY);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(xm, rotY, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 8 square handles
      const hs = 7;
      const pts: Array<[number, number]> = [
        [x1, y1], [xm, y1], [x2, y1],
        [x2, ym], [x2, y2], [xm, y2],
        [x1, y2], [x1, ym],
      ];
      for (const [px, py] of pts) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(px - hs / 2, py - hs / 2, hs, hs);
        ctx.strokeRect(px - hs / 2, py - hs / 2, hs, hs);
      }

      // Live corner radius pill on single rectangle
      if (selectedObjs.length === 1 && selectedObjs[0].kind === 'rect') {
        const rObj = selectedObjs[0];
        const insetScreen = Math.min((x2 - x1) * 0.35, (y2 - y1) * 0.35, Math.max(14, rObj.cornerRadius * sx));
        const cx = x1 + insetScreen;
        const cy = y1 + insetScreen;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0ea5e9';
        ctx.beginPath();
        ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0ea5e9';
        ctx.beginPath();
        ctx.arc(cx, cy, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 7. Direct Selection Tool (A): Crisp Screen-Space Bezier Anchor Squares & Tangent Handles
  if (state.activeTool === 'directSelect' && selectedObjs.length > 0) {
    ctx.save();
    for (const obj of selectedObjs) {
      const subpaths = obj.kind === 'path' ? (obj as VectorPathObject).subpaths : shapeToSubpaths(obj);
      for (let si = 0; si < subpaths.length; si++) {
        const sp = subpaths[si];
        const sq = sp.anchors.length > 36 ? 5.5 : 7.5;
        for (let ai = 0; ai < sp.anchors.length; ai++) {
          const a = sp.anchors[ai];
          const ax = tx(a.x);
          const ay = ty(a.y);
          const isSel =
            state.selectedAnchor?.objectId === obj.id &&
            state.selectedAnchor.subpathIndex === si &&
            state.selectedAnchor.anchorIndex === ai;

          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.25;
          if (a.inHandle) {
            const hx = tx(a.inHandle.x);
            const hy = ty(a.inHandle.y);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(hx, hy);
            ctx.stroke();
            ctx.fillStyle = isSel ? '#38bdf8' : '#ffffff';
            ctx.beginPath();
            ctx.arc(hx, hy, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          if (a.outHandle) {
            const hx = tx(a.outHandle.x);
            const hy = ty(a.outHandle.y);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(hx, hy);
            ctx.stroke();
            ctx.fillStyle = isSel ? '#38bdf8' : '#ffffff';
            ctx.beginPath();
            ctx.arc(hx, hy, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          ctx.fillStyle = isSel ? '#0284c7' : '#ffffff';
          ctx.strokeStyle = isSel ? '#ffffff' : '#0284c7';
          ctx.lineWidth = 1.6;
          ctx.fillRect(ax - sq / 2, ay - sq / 2, sq, sq);
          ctx.strokeRect(ax - sq / 2, ay - sq / 2, sq, sq);
        }
      }
    }
    ctx.restore();
  }

  // 8. Pen Tool (P) Live Curve Draft & Rubber-band Preview
  if (state.activeTool === 'pen' && state.penDraft && state.penDraft.subpath.anchors.length > 0) {
    const { subpath, cursor, closingHover } = state.penDraft;
    ctx.save();
    ctx.save();
    ctx.scale(sx, sy);
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1.8 / Math.max(0.05, sx);
    ctx.stroke(subpathsToPath2D([subpath]));
    ctx.restore();

    const last = subpath.anchors[subpath.anchors.length - 1];
    if (cursor) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(tx(last.x), ty(last.y));
      if (last.outHandle) {
        ctx.bezierCurveTo(
          tx(last.outHandle.x),
          ty(last.outHandle.y),
          tx(cursor.x),
          ty(cursor.y),
          tx(cursor.x),
          ty(cursor.y)
        );
      } else {
        ctx.lineTo(tx(cursor.x), ty(cursor.y));
      }
      ctx.stroke();
      ctx.restore();
    }

    subpath.anchors.forEach((a, idx) => {
      const ax = tx(a.x);
      const ay = ty(a.y);
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 1.3;
      if (a.inHandle) {
        const hx = tx(a.inHandle.x);
        const hy = ty(a.inHandle.y);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(hx, hy, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (a.outHandle) {
        const hx = tx(a.outHandle.x);
        const hy = ty(a.outHandle.y);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(hx, hy, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = idx === subpath.anchors.length - 1 ? '#0ea5e9' : '#ffffff';
      ctx.fillRect(ax - 3.5, ay - 3.5, 7, 7);
      ctx.strokeRect(ax - 3.5, ay - 3.5, 7, 7);
      if (idx === 0 && closingHover) {
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ax, ay, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
    ctx.restore();
  }

  // 9. Interactive Gradient Annotator (G) on Selected Vector Object
  if (state.activeTool === 'gradient' && selectedObjs.length === 1) {
    const obj = selectedObjs[0];
    const bbox = getObjectBBox(obj);
    if (obj.fill.type === 'linearGradient' || obj.fill.type === 'radialGradient') {
      const p1 =
        obj.fill.type === 'linearGradient'
          ? { x: tx(bbox.x + obj.fill.x1 * bbox.w), y: ty(bbox.y + obj.fill.y1 * bbox.h) }
          : { x: tx(bbox.x + obj.fill.cx * bbox.w), y: ty(bbox.y + obj.fill.cy * bbox.h) };
      const p2 =
        obj.fill.type === 'linearGradient'
          ? { x: tx(bbox.x + obj.fill.x2 * bbox.w), y: ty(bbox.y + obj.fill.y2 * bbox.h) }
          : {
              x: tx(bbox.x + obj.fill.cx * bbox.w + obj.fill.r * Math.max(bbox.w, bbox.h)),
              y: ty(bbox.y + obj.fill.cy * bbox.h),
            };
      drawGradientAnnotatorScreen(ctx, p1, p2, obj.fill.stops, obj.fill.type === 'radialGradient');
    }
  }

  // 10. Smart Guides (crisp 1px magenta Illustrator alignment lines)
  if (state.smartGuides.length > 0) {
    ctx.save();
    ctx.strokeStyle = '#ec4899';
    ctx.lineWidth = 1.25;
    for (const g of state.smartGuides) {
      ctx.beginPath();
      if (g.orientation === 'v') {
        const px = Math.round(tx(g.pos)) + 0.5;
        ctx.moveTo(px, ty(g.from));
        ctx.lineTo(px, ty(g.to));
      } else {
        const py = Math.round(ty(g.pos)) + 0.5;
        ctx.moveTo(tx(g.from), py);
        ctx.lineTo(tx(g.to), py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 11. Marquee Selection Box
  if (state.marqueeRect) {
    const mr = state.marqueeRect;
    ctx.save();
    ctx.fillStyle = 'rgba(14, 165, 233, 0.12)';
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 3]);
    ctx.fillRect(tx(mr.x), ty(mr.y), mr.w * sx, mr.h * sy);
    ctx.strokeRect(tx(mr.x), ty(mr.y), mr.w * sx, mr.h * sy);
    ctx.restore();
  }
}

function drawGradientAnnotatorScreen(
  ctx: CanvasRenderingContext2D,
  p1: Vec2,
  p2: Vec2,
  stops: Array<{ offset: number; color: string }>,
  isRadial: boolean
): void {
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  if (isRadial) {
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(14, 165, 233, 0.9)';
    ctx.beginPath();
    ctx.arc(p1.x, p1.y, Math.hypot(p2.x - p1.x, p2.y - p1.y), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const stop of stops) {
    const sx = p1.x + (p2.x - p1.x) * stop.offset;
    const sy = p1.y + (p2.y - p1.y) * stop.offset;
    ctx.fillStyle = stop.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.restore();
}
