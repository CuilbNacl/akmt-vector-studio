import {
  AkmtGradientValue,
  AkmtLayer,
  ExternalTemplateRuntimeState,
  LoadedExternalTemplate,
} from './akmtTypes';
import { getPreviewProxy, getProcessedFrontCanvas } from './alphaLevels';
import {
  drawHorizontalCode128,
  drawVerticalCode128Fitted,
  drawVerticalCode128FromBottom,
} from './code128';
import { drawHorizontalCode39, drawVerticalCode39FromBottom } from './code39';
import { findCustomSubClassIcon, loadCustomFactionImage } from './customLibrary';
import { applyPhotoshopBlendClipped } from './endfieldCompositor';
import { applyPortraitMaskInPlace } from './maskEngine';
import { LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded } from './vectorRenderer';
import FACTION_LOGOS from '../templates/factions.json';
import BRANCH_ICONS from '../templates/branchIcons.json';
import OUTFIT_BRANDS from '../templates/outfitBrands.json';

export interface ExternalPrintBundle {
  printLayers: PrintLayersResult;
  psdGroups: Array<{ name: string; canvas: HTMLCanvasElement }>;
  backUnmirrored: HTMLCanvasElement;
  acrylic3d: {
    topCanvas: HTMLCanvasElement;
    midCanvas: HTMLCanvasElement;
    backCanvas: HTMLCanvasElement;
    translucentCanvas: HTMLCanvasElement | null;
  };
}

const iconCache = new Map<string, Promise<HTMLImageElement | null>>();

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function mirrorCanvasX(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = createCanvas(src.width, src.height);
  const ctx = out.getContext('2d')!;
  ctx.translate(out.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  return out;
}

function hexToRgba(hex: string, alpha = 1): string {
  const clean = (hex || '#ffffff').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function loadCachedUrlImage(url: string): Promise<HTMLImageElement | null> {
  const existing = iconCache.get(url);
  if (existing) return existing;
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  iconCache.set(url, promise);
  return promise;
}

async function loadIconImage(
  iconKind: 'faction' | 'class' | 'branch' | 'brand',
  key: string
): Promise<HTMLImageElement | null> {
  if (!key) return null;
  if (iconKind === 'faction') {
    if (key.startsWith('custom-')) {
      return loadCustomFactionImage(key);
    }
    const entry = (FACTION_LOGOS as Array<{ id: string; file: string }>).find((f) => f.id === key);
    if (!entry) return null;
    return loadCachedUrlImage(`./templates/factions/${entry.file}`);
  }
  if (iconKind === 'brand') {
    const entry = (OUTFIT_BRANDS as Array<{ id: string; file: string }>).find((b) => b.id === key);
    if (!entry) return null;
    return loadCachedUrlImage(`./templates/brands/${entry.file}`);
  }
  if (iconKind === 'class') {
    const cls = key.trim().toUpperCase();
    return loadCachedUrlImage(`./templates/pass1-class-${cls}.svg`);
  }
  if (iconKind === 'branch') {
    const customUrl = findCustomSubClassIcon(key);
    if (customUrl) return loadCachedUrlImage(customUrl);
    const map = BRANCH_ICONS as Record<string, string>;
    const path = map[key];
    return path ? loadCachedUrlImage(path) : null;
  }
  return null;
}

function resolveColor(
  state: ExternalTemplateRuntimeState,
  fieldId?: string,
  fixedColor?: string,
  fallback = '#ffffff'
): string {
  if (fieldId) {
    const val = state.values[fieldId];
    if (typeof val === 'string' && val.trim()) return val;
  }
  return fixedColor || fallback;
}

function resolveGradient(
  state: ExternalTemplateRuntimeState,
  fieldId?: string,
  fixed?: AkmtGradientValue
): AkmtGradientValue {
  if (fieldId) {
    const val = state.values[fieldId];
    if (val && typeof val === 'object' && 'stops' in val) {
      return val;
    }
  }
  return fixed || {
    angleDeg: 0,
    solidMode: false,
    stops: [
      { offset: 0, color: '#0eb1f4', alpha: 1 },
      { offset: 1, color: '#1b263b', alpha: 1 },
    ],
  };
}

function buildLinearGradient(
  ctx: CanvasRenderingContext2D,
  grad: AkmtGradientValue,
  x: number,
  y: number,
  w: number,
  h: number
): CanvasGradient {
  // angleDeg: 0 = top->bottom, 90 = left->right
  const rad = ((grad.angleDeg + 90) * Math.PI) / 180;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const halfLen = (Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad))) / 2;
  const dx = Math.cos(rad) * halfLen;
  const dy = Math.sin(rad) * halfLen;
  const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  const stops = grad.stops.length > 0 ? grad.stops : [{ offset: 0, color: '#ffffff', alpha: 1 }];
  const solidColor = stops[0].color;
  for (const s of stops) {
    const col = grad.solidMode ? solidColor : s.color;
    g.addColorStop(Math.max(0, Math.min(1, s.offset)), hexToRgba(col, s.alpha ?? 1));
  }
  return g;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function isLayerVisible(layer: AkmtLayer, state: ExternalTemplateRuntimeState): boolean {
  if (!layer.visible) return false;
  if (layer.visibleWhen) {
    return state.values[layer.visibleWhen.fieldId] === layer.visibleWhen.equals;
  }
  return true;
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  line: string,
  x: number,
  y: number,
  letterSpacingPx: number,
  align: 'left' | 'center' | 'right',
  stroke: boolean
) {
  if (!letterSpacingPx || Math.abs(letterSpacingPx) < 0.01) {
    ctx.textAlign = align;
    if (stroke) ctx.strokeText(line, x, y);
    else ctx.fillText(line, x, y);
    return;
  }
  const chars = Array.from(line);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + letterSpacingPx * Math.max(0, chars.length - 1);
  let curX = align === 'center' ? x - totalW / 2 : align === 'right' ? x - totalW : x;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    if (stroke) ctx.strokeText(chars[i], curX, y);
    else ctx.fillText(chars[i], curX, y);
    curX += widths[i] + letterSpacingPx;
  }
}

export async function renderLayerToCanvas(
  layer: AkmtLayer,
  tpl: LoadedExternalTemplate,
  state: ExternalTemplateRuntimeState,
  W: number,
  H: number,
  scale: number,
  _sharedAssets?: LoadedAssets
): Promise<HTMLCanvasElement> {
  const out = createCanvas(W, H);
  const ctx = out.getContext('2d')!;
  const bx = layer.bounds.x * scale;
  const by = layer.bounds.y * scale;
  const bw = layer.bounds.w * scale;
  const bh = layer.bounds.h * scale;

  switch (layer.type) {
    case 'static': {
      const img = tpl.assets.get(layer.asset);
      if (img) ctx.drawImage(img, bx, by, bw, bh);
      break;
    }

    case 'solidTint': {
      const img = tpl.assets.get(layer.asset);
      if (img) {
        const tmp = createCanvas(W, H);
        const tctx = tmp.getContext('2d')!;
        tctx.drawImage(img, bx, by, bw, bh);
        tctx.globalCompositeOperation = 'source-in';
        tctx.fillStyle = resolveColor(state, layer.colorFieldId, layer.fixedColor);
        tctx.fillRect(0, 0, W, H);
        ctx.drawImage(tmp, 0, 0);
      }
      break;
    }

    case 'gradientFill': {
      const gradVal = resolveGradient(state, layer.gradientFieldId, layer.fixedGradient);
      const tmp = createCanvas(W, H);
      const tctx = tmp.getContext('2d')!;
      tctx.fillStyle = buildLinearGradient(tctx, gradVal, bx, by, bw, bh);
      tctx.fillRect(bx, by, bw, bh);

      if (layer.noiseOverlay) {
        const noiseImg = await loadCachedUrlImage('./templates/pass1-noise-bw.png');
        if (noiseImg) {
          tctx.save();
          tctx.globalCompositeOperation = 'overlay';
          tctx.globalAlpha = layer.noiseOpacity ?? 0.35;
          tctx.drawImage(noiseImg, bx, by, bw, bh);
          tctx.restore();
        }
      }

      if (layer.asset) {
        const maskImg = tpl.assets.get(layer.asset);
        if (maskImg) {
          tctx.globalCompositeOperation = 'destination-in';
          tctx.drawImage(maskImg, bx, by, bw, bh);
        }
      }
      ctx.drawImage(tmp, 0, 0);
      break;
    }

    case 'imageSlot': {
      const slot = state.slots[layer.slotFieldId];
      if (!slot || !slot.image) break;

      let source: HTMLImageElement | HTMLCanvasElement = slot.image;
      if (layer.useAlphaLevels !== false && slot.alphaLevels.enabled) {
        source = getProcessedFrontCanvas(slot.image, slot.alphaLevels);
      }
      if (scale < 0.99 && source instanceof HTMLImageElement) {
        source = getPreviewProxy(source, 1600);
      }

      const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
      const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
      if (!sw || !sh) break;

      let baseScale = bh / sh;
      if (layer.fit === 'cover') {
        baseScale = Math.max(bw / sw, bh / sh);
      } else if (layer.fit === 'contain') {
        baseScale = Math.min(bw / sw, bh / sh);
      }
      const finalScale = baseScale * slot.transform.scale;
      const dw = sw * finalScale;
      const dh = sh * finalScale;
      const dx = bx + (bw - dw) / 2 + slot.transform.x * scale;
      const dy = by + (bh - dh) / 2 + slot.transform.y * scale;

      const tmp = createCanvas(W, H);
      const tctx = tmp.getContext('2d')!;
      tctx.save();
      tctx.beginPath();
      tctx.rect(bx, by, bw, bh);
      tctx.clip();
      if (layer.mirrorX) {
        tctx.translate(W, 0);
        tctx.scale(-1, 1);
        const mDx = W - (dx + dw);
        tctx.drawImage(source, mDx, dy, dw, dh);
      } else {
        tctx.drawImage(source, dx, dy, dw, dh);
      }
      tctx.restore();

      if (layer.usePenMask !== false && slot.portraitMask.enabled && slot.portraitMask.shapes.length > 0) {
        applyPortraitMaskInPlace(tmp, slot.portraitMask, { x: bx, y: by, w: bw, h: bh });
      }

      if (layer.tintColorFieldId || layer.tintFixedColor) {
        tctx.globalCompositeOperation = 'source-in';
        tctx.fillStyle = resolveColor(state, layer.tintColorFieldId, layer.tintFixedColor, '#000000');
        tctx.fillRect(0, 0, W, H);
      }
      ctx.drawImage(tmp, 0, 0);
      break;
    }

    case 'text': {
      const rawText = state.values[layer.textFieldId];
      let text = typeof rawText === 'string' ? rawText : '';
      if (!text) break;
      if (layer.uppercase) text = text.toUpperCase();

      const family = state.fonts[layer.textFieldId] || layer.fontFamily || 'MiSansVF';
      const weight = layer.fontWeight ?? 700;
      const stretchPrefix = layer.fontStretch && layer.fontStretch !== 'normal' ? `${layer.fontStretch} ` : '';
      const makeFont = (sizePx: number) =>
        `${stretchPrefix}${weight} ${sizePx}px "${family}", "MiSansVF", "Microsoft YaHei", sans-serif`;
      let fontSize = (layer.fontSizePx || 48) * scale;
      const letterSpacing = (layer.letterSpacingPx || 0) * scale;
      const align = layer.align || 'left';
      const lines = text.split(/\r?\n/);

      let suffixText = '';
      if (layer.alterSuffix?.enabled) {
        const rawSuf = layer.alterSuffix.suffixFieldId
          ? state.values[layer.alterSuffix.suffixFieldId]
          : layer.alterSuffix.defaultSuffix;
        suffixText = typeof rawSuf === 'string' ? rawSuf.trim() : (layer.alterSuffix.defaultSuffix || '').trim();
        if (layer.uppercase) suffixText = suffixText.toUpperCase();
      }
      const suffixRatio = Math.max(0.25, Math.min(0.95, layer.alterSuffix?.scaleRatio ?? 0.61));
      const suffixGap = (layer.alterSuffix?.gapPx ?? 16) * scale;

      const measureRun = (str: string, sizePx: number) => {
        ctx.font = makeFont(sizePx);
        return ctx.measureText(str).width + letterSpacing * Math.max(0, Array.from(str).length - 1);
      };

      ctx.save();
      ctx.font = makeFont(fontSize);

      const maxW = (layer.maxWidthPx || (layer.vertical ? layer.bounds.h : layer.bounds.w)) * scale;
      if (maxW > 0) {
        let widest = 0;
        for (let li = 0; li < lines.length; li++) {
          let w = measureRun(lines[li], fontSize);
          if (suffixText && li === lines.length - 1) {
            w += suffixGap + measureRun(suffixText, fontSize * suffixRatio);
          }
          if (w > widest) widest = w;
        }
        if (widest > maxW) {
          fontSize = Math.max(8 * scale, fontSize * (maxW / widest));
          ctx.font = makeFont(fontSize);
        }
      }

      const cx = bx + bw / 2;
      const cy = by + bh / 2;
      ctx.translate(cx, cy);
      if (layer.vertical) ctx.rotate(Math.PI / 2);
      if (layer.rotationDeg) ctx.rotate((layer.rotationDeg * Math.PI) / 180);

      const lineH = fontSize * (layer.lineHeight || 1.15);
      const totalH = lines.length * lineH;
      const startY = -totalH / 2 + fontSize * 0.82;
      const spanHalf = layer.vertical ? bh / 2 : bw / 2;
      const anchorX = align === 'center' ? 0 : align === 'right' ? spanHalf : -spanHalf;

      if (layer.gradientFieldId) {
        const gradVal = resolveGradient(state, layer.gradientFieldId);
        ctx.fillStyle = buildLinearGradient(ctx, gradVal, -bw / 2, -bh / 2, bw, bh);
      } else {
        ctx.fillStyle = resolveColor(state, layer.colorFieldId, layer.fixedColor, '#ffffff');
      }

      ctx.textBaseline = 'alphabetic';
      let renderedWidest = 0;
      for (let i = 0; i < lines.length; i++) {
        const ly = startY + i * lineH;
        const mainW = measureRun(lines[i], fontSize);
        const hasSuf = Boolean(suffixText && i === lines.length - 1);
        const sufFs = fontSize * suffixRatio;
        const sufW = hasSuf ? measureRun(suffixText, sufFs) : 0;
        const totalLineW = hasSuf ? mainW + suffixGap + sufW : mainW;
        if (totalLineW > renderedWidest) renderedWidest = totalLineW;
        const lineStartX =
          align === 'center'
            ? anchorX - totalLineW / 2
            : align === 'right'
              ? anchorX - totalLineW
              : anchorX;

        if (layer.strokeWidthPx && layer.strokeWidthPx > 0) {
          ctx.lineWidth = layer.strokeWidthPx * scale;
          ctx.strokeStyle = layer.strokeColor || '#000000';
          ctx.lineJoin = 'round';
          ctx.font = makeFont(fontSize);
          drawSpacedText(ctx, lines[i], lineStartX, ly, letterSpacing, 'left', true);
          if (hasSuf) {
            ctx.font = makeFont(sufFs);
            drawSpacedText(ctx, suffixText, lineStartX + mainW + suffixGap, ly, letterSpacing, 'left', true);
          }
        }
        ctx.font = makeFont(fontSize);
        drawSpacedText(ctx, lines[i], lineStartX, ly, letterSpacing, 'left', false);
        if (hasSuf) {
          ctx.font = makeFont(sufFs);
          drawSpacedText(ctx, suffixText, lineStartX + mainW + suffixGap, ly, letterSpacing, 'left', false);
        }
      }

      if (layer.autoRule?.enabled && renderedWidest > 0) {
        const rule = layer.autoRule;
        const gap = (rule.gapPx ?? 12) * scale;
        const thick = Math.max(1, (rule.thicknessPx ?? 4) * scale);
        const extra = (rule.extraWidthPx ?? 0) * scale;
        const ruleLen = renderedWidest + extra * 2;
        const ruleStartX =
          align === 'center'
            ? -ruleLen / 2
            : align === 'right'
              ? spanHalf - ruleLen + extra
              : -spanHalf - extra;
        ctx.fillStyle = rule.color || (typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '#ffffff');
        if (rule.position === 'bottom') {
          ctx.fillRect(ruleStartX, startY + (lines.length - 1) * lineH + gap, ruleLen, thick);
        } else if (rule.position === 'top') {
          ctx.fillRect(ruleStartX, startY - fontSize * 0.85 - gap - thick, ruleLen, thick);
        } else if (rule.position === 'left') {
          ctx.fillRect(ruleStartX - gap - thick, -totalH / 2, thick, totalH);
        } else if (rule.position === 'right') {
          ctx.fillRect(ruleStartX + ruleLen + gap, -totalH / 2, thick, totalH);
        }
      }
      ctx.restore();
      break;
    }

    case 'barcode': {
      const rawText = state.values[layer.textFieldId];
      const text = typeof rawText === 'string' ? rawText.trim() : '';
      if (!text) break;
      const color = resolveColor(state, layer.colorFieldId, layer.fixedColor, '#000000');
      if (layer.format === 'code128') {
        if (layer.orientation === 'vertical') {
          if (layer.fitMode === 'stretch') {
            drawVerticalCode128Fitted(ctx, text, bx, by, bw, bh, color);
          } else {
            drawVerticalCode128FromBottom(ctx, text, bx, by + bh, bw, Math.max(1, 5 * scale), bh, color);
          }
        } else {
          drawHorizontalCode128(ctx, text, bx, by, bw, bh, color);
        }
      } else {
        if (layer.orientation === 'vertical') {
          drawVerticalCode39FromBottom(ctx, text, bx, by + bh, bw, Math.max(1, 4 * scale), bh, color);
        } else {
          drawHorizontalCode39(ctx, text, bx, by, bh, Math.max(1, 4 * scale), bw, color);
        }
      }
      break;
    }

    case 'icon': {
      const rawVal = state.values[layer.iconFieldId];
      const key = typeof rawVal === 'string' ? rawVal : '';
      const img = await loadIconImage(layer.iconKind, key);
      if (!img) break;
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      if (!iw || !ih) break;
      const s = Math.min(bw / iw, bh / ih);
      const dw = iw * s;
      const dh = ih * s;
      const dx = bx + (bw - dw) / 2;
      const dy = by + (bh - dh) / 2;
      const tmp = createCanvas(W, H);
      const tctx = tmp.getContext('2d')!;
      tctx.drawImage(img, dx, dy, dw, dh);
      if (layer.colorFieldId || layer.fixedColor) {
        tctx.globalCompositeOperation = 'source-in';
        tctx.fillStyle = resolveColor(state, layer.colorFieldId, layer.fixedColor, '#ffffff');
        tctx.fillRect(0, 0, W, H);
      }
      ctx.drawImage(tmp, 0, 0);
      break;
    }

    case 'rect': {
      ctx.fillStyle = resolveColor(state, layer.colorFieldId, layer.fixedColor, '#000000');
      if (layer.cornerRadiusPx && layer.cornerRadiusPx > 0) {
        drawRoundedRectPath(ctx, bx, by, bw, bh, layer.cornerRadiusPx * scale);
        ctx.fill();
      } else {
        ctx.fillRect(bx, by, bw, bh);
      }
      break;
    }
  }

  if (layer.clipMaskAsset) {
    const maskImg = tpl.assets.get(layer.clipMaskAsset);
    if (maskImg) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      const isFullCanvas =
        Math.abs(maskImg.naturalWidth - tpl.manifest.canvas.width) <= 2 &&
        Math.abs(maskImg.naturalHeight - tpl.manifest.canvas.height) <= 2;
      if (isFullCanvas) {
        ctx.drawImage(maskImg, 0, 0, W, H);
      } else {
        ctx.drawImage(maskImg, bx, by, bw, bh);
      }
      ctx.restore();
    }
  }

  if (layer.opacity < 0.999) {
    const faded = createCanvas(W, H);
    const fctx = faded.getContext('2d')!;
    fctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
    fctx.drawImage(out, 0, 0);
    return faded;
  }

  return out;
}

function drawLayerOnto(
  target: HTMLCanvasElement,
  layer: AkmtLayer,
  layerCanvas: HTMLCanvasElement,
  hasBaseContent: boolean
): boolean {
  const ctx = target.getContext('2d')!;
  if (layer.type === 'text' && layer.knockout) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(layerCanvas, 0, 0);
    ctx.restore();
    return hasBaseContent;
  }
  if (layer.blendMode !== 'normal' && hasBaseContent) {
    applyPhotoshopBlendClipped(target, layerCanvas, layer.blendMode);
    return true;
  }
  ctx.drawImage(layerCanvas, 0, 0);
  return true;
}

async function compositeLayerList(
  layers: AkmtLayer[],
  tpl: LoadedExternalTemplate,
  state: ExternalTemplateRuntimeState,
  W: number,
  H: number,
  scale: number,
  _sharedAssets?: LoadedAssets
): Promise<HTMLCanvasElement> {
  const out = createCanvas(W, H);
  let hasContent = false;
  for (const layer of layers) {
    if (!isLayerVisible(layer, state)) continue;
    const lc = await renderLayerToCanvas(layer, tpl, state, W, H, scale, _sharedAssets);
    hasContent = drawLayerOnto(out, layer, lc, hasContent);
  }
  return out;
}

function compositeFromCache(
  layerIds: string[],
  layerMap: Map<string, AkmtLayer>,
  canvasMap: Map<string, HTMLCanvasElement>,
  W: number,
  H: number
): HTMLCanvasElement {
  const out = createCanvas(W, H);
  let hasContent = false;
  for (const id of layerIds) {
    const layer = layerMap.get(id);
    const lc = canvasMap.get(id);
    if (!layer || !lc) continue;
    hasContent = drawLayerOnto(out, layer, lc, hasContent);
  }
  return out;
}

export async function renderExternalFrontPreview(
  tpl: LoadedExternalTemplate,
  state: ExternalTemplateRuntimeState,
  scale = 1,
  sharedAssets?: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureFontsLoaded();
  const W = Math.max(1, Math.round(tpl.manifest.canvas.width * scale));
  const H = Math.max(1, Math.round(tpl.manifest.canvas.height * scale));
  return compositeLayerList(tpl.manifest.sides.front, tpl, state, W, H, scale, sharedAssets);
}

export async function renderExternalBackUnmirrored(
  tpl: LoadedExternalTemplate,
  state: ExternalTemplateRuntimeState,
  scale = 1,
  sharedAssets?: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureFontsLoaded();
  const W = Math.max(1, Math.round(tpl.manifest.canvas.width * scale));
  const H = Math.max(1, Math.round(tpl.manifest.canvas.height * scale));
  return compositeLayerList(tpl.manifest.sides.back, tpl, state, W, H, scale, sharedAssets);
}

export async function renderExternalPrintBundle(
  tpl: LoadedExternalTemplate,
  state: ExternalTemplateRuntimeState,
  sharedAssets?: LoadedAssets
): Promise<ExternalPrintBundle> {
  await ensureFontsLoaded();
  const W = tpl.manifest.canvas.width;
  const H = tpl.manifest.canvas.height;

  const layerMap = new Map<string, AkmtLayer>();
  const canvasMap = new Map<string, HTMLCanvasElement>();

  const allLayers = [...tpl.manifest.sides.front, ...tpl.manifest.sides.back];
  for (const layer of allLayers) {
    layerMap.set(layer.id, layer);
    if (!isLayerVisible(layer, state)) continue;
    const lc = await renderLayerToCanvas(layer, tpl, state, W, H, 1, sharedAssets);
    canvasMap.set(layer.id, lc);
  }

  const frontIds = tpl.manifest.sides.front.map((l) => l.id);
  const backIds = tpl.manifest.sides.back.map((l) => l.id);

  const backUnmirrored = compositeFromCache(backIds, layerMap, canvasMap, W, H);
  const backPrint = tpl.manifest.sides.backMirroredPrint ? mirrorCanvasX(backUnmirrored) : backUnmirrored;

  const psdGroups: Array<{ name: string; canvas: HTMLCanvasElement }> = [];
  let backWhiteInk = createCanvas(W, H);

  for (const g of tpl.manifest.outputs.psd.groups) {
    if (g.kind === 'whiteInk') {
      const srcIds = g.whiteInkSourceIds && g.whiteInkSourceIds.length > 0 ? g.whiteInkSourceIds : backIds;
      const merged = compositeFromCache(srcIds, layerMap, canvasMap, W, H);
      const wctx = merged.getContext('2d')!;
      wctx.globalCompositeOperation = 'source-in';
      wctx.fillStyle = '#ffffff';
      wctx.fillRect(0, 0, W, H);
      const finalCanvas = g.mirrored ? mirrorCanvasX(merged) : merged;
      psdGroups.push({ name: g.name, canvas: finalCanvas });
      if (g.side === 'back') backWhiteInk = finalCanvas;
    } else {
      const ids = g.layerIds || [];
      const merged = compositeFromCache(ids, layerMap, canvasMap, W, H);
      const finalCanvas = g.mirrored ? mirrorCanvasX(merged) : merged;
      psdGroups.push({ name: g.name, canvas: finalCanvas });
    }
  }

  const a3d = tpl.manifest.outputs.acrylic3d;
  const topCanvas = compositeFromCache(
    a3d.topLayerIds.length > 0 ? a3d.topLayerIds : frontIds,
    layerMap,
    canvasMap,
    W,
    H
  );
  const midCanvas = compositeFromCache(a3d.midLayerIds, layerMap, canvasMap, W, H);
  const backCanvas3d = a3d.backLayerIds.length > 0
    ? compositeFromCache(a3d.backLayerIds, layerMap, canvasMap, W, H)
    : backUnmirrored;
  const translucentCanvas =
    a3d.translucentLayerIds && a3d.translucentLayerIds.length > 0
      ? compositeFromCache(a3d.translucentLayerIds, layerMap, canvasMap, W, H)
      : null;

  const printLayers: PrintLayersResult = {
    whiteInkBack: backWhiteInk,
    back: backPrint,
    character: midCanvas,
    characterOpaque: midCanvas,
    characterNoWhiteInk: translucentCanvas ?? undefined,
    textColor: topCanvas,
    textWhite: createCanvas(W, H),
    textOverlay: topCanvas,
  };

  return {
    printLayers,
    psdGroups,
    backUnmirrored,
    acrylic3d: {
      topCanvas,
      midCanvas,
      backCanvas: backCanvas3d,
      translucentCanvas,
    },
  };
}

export async function renderExternalPromoCanvas(
  tpl: LoadedExternalTemplate,
  state: ExternalTemplateRuntimeState,
  sharedAssets?: LoadedAssets
): Promise<HTMLCanvasElement> {
  const W = tpl.manifest.canvas.width;
  const H = tpl.manifest.canvas.height;
  const promo = tpl.manifest.outputs.promo;
  const gap = promo.gapPx ?? 0;

  const front = await renderExternalFrontPreview(tpl, state, 1, sharedAssets);
  const back = promo.layout === 'front-only' ? null : await renderExternalBackUnmirrored(tpl, state, 1, sharedAssets);

  let outW = W;
  let outH = H;
  if (promo.layout === 'side-by-side') {
    outW = W * 2 + gap;
    outH = H;
  } else if (promo.layout === 'stacked') {
    outW = W;
    outH = H * 2 + gap;
  }

  const out = createCanvas(outW, outH);
  const ctx = out.getContext('2d')!;
  ctx.drawImage(front, 0, 0);
  if (back) {
    if (promo.layout === 'side-by-side') {
      ctx.drawImage(back, W + gap, 0);
    } else if (promo.layout === 'stacked') {
      ctx.drawImage(back, 0, H + gap);
    }
  }

  if (promo.maskAsset) {
    const maskImg = tpl.assets.get(promo.maskAsset);
    if (maskImg) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(maskImg, 0, 0, outW, outH);
      ctx.restore();
    }
  }

  if (promo.overlayAsset) {
    const overlayImg = tpl.assets.get(promo.overlayAsset);
    if (overlayImg) {
      ctx.drawImage(overlayImg, 0, 0, outW, outH);
    }
  }

  return out;
}
