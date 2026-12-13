import { cardHeight, cardWidth, CardConfig, LoadedAssets } from './types';
import { getTemplate } from './templates';

// Points -> pixels for the active template.
const ptW = () => getTemplate().artboardW;
const ptH = () => getTemplate().artboardH;
const scaleX = () => cardWidth() / ptW();
const scaleY = () => cardHeight() / ptH();

const svgImageCache = new Map<string, HTMLImageElement>();
const svgCanvasCache = new Map<string, HTMLCanvasElement>();

function buildFontStack(family: string): string {
  const clean = family.trim() || 'MiSansVF';
  const quoted = clean.includes(' ') || clean.includes(',') ? `"${clean}"` : `"${clean}"`;
  return `${quoted}, "MiSansVF", "MiSans", "Microsoft YaHei", sans-serif`;
}

function hexLuminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export async function renderSvgToCanvas(
  svgTemplate: string,
  colorTop: string,
  colorBottom: string,
  barInkColor = '#ffffff',
  width = cardWidth(),
  height = cardHeight()
): Promise<HTMLCanvasElement> {
  const svgText = svgTemplate
    .replaceAll('{{COLOR_TOP}}', colorTop)
    .replaceAll('{{COLOR_BOTTOM}}', colorBottom)
    .replaceAll('{{BAR_INK}}', barInkColor);

  const canvasKey = `${svgText}|${width}|${height}`;
  const cachedCanvas = svgCanvasCache.get(canvasKey);
  if (cachedCanvas) return cachedCanvas;

  let img = svgImageCache.get(svgText);
  if (!img) {
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        URL.revokeObjectURL(url);
        resolve(el);
      };
      el.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      el.src = url;
    });
    if (svgImageCache.size > 40) {
      const firstKey = svgImageCache.keys().next().value;
      if (firstKey) svgImageCache.delete(firstKey);
    }
    svgImageCache.set(svgText, img);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, width, height);

  if (svgCanvasCache.size > 40) {
    const firstKey = svgCanvasCache.keys().next().value;
    if (firstKey) svgCanvasCache.delete(firstKey);
  }
  svgCanvasCache.set(canvasKey, canvas);
  return canvas;
}

let fontsReadyPromise: Promise<void> | null = null;
export function ensureFontsLoaded(): Promise<void> {
  if (!fontsReadyPromise) {
    fontsReadyPromise = document.fonts.ready.then(() => undefined);
  }
  return fontsReadyPromise;
}

function setTextStyle(
  ctx: CanvasRenderingContext2D,
  sizePt: number,
  weight: number,
  letterSpacingPx = 0,
  fontFamily = 'MiSansVF'
) {
  const fontSize = sizePt * scaleY();
  ctx.font = `${weight} ${fontSize}px ${buildFontStack(fontFamily)}`;
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${letterSpacingPx}px`;
  }
}

function drawRotatedTextPx(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  sizePt: number,
  weight: number,
  letterSpacingPx = 0,
  color = '#ffffff',
  fontFamily = 'MiSansVF'
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = color;
  setTextStyle(ctx, sizePt, weight, letterSpacingPx, fontFamily);
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawRotatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  xPt: number,
  yPt: number,
  sizePt: number,
  weight: number,
  letterSpacingPx = 0,
  color = '#ffffff',
  fontFamily = 'MiSansVF'
) {
  drawRotatedTextPx(
    ctx,
    text,
    xPt * scaleX(),
    (ptH() - yPt) * scaleY(),
    sizePt,
    weight,
    letterSpacingPx,
    color,
    fontFamily
  );
}

/**
 * Renders the top half of the left colored bar (`RHODES ISLAND INC.`, y < 1400).
 */
export function drawColorBarTopText(ctx: CanvasRenderingContext2D, config: CardConfig) {
  const startX = 17.5 * scaleX();
  const startY = (ptH() - 301) * scaleY();
  const sizePt = 4.6;
  const color = config.barTopTextColor;

  ctx.save();
  ctx.translate(startX, startY);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';

  setTextStyle(ctx, sizePt, 750, 1.2, config.fontFamily);
  const boldPart = config.sideLabelBold;
  ctx.fillText(boldPart, 0, 0);
  const boldW = boldPart ? ctx.measureText(boldPart + ' ').width : 0;

  setTextStyle(ctx, sizePt, 350, 1.2, config.fontFamily);
  ctx.fillText(config.sideLabelLight, boldW, 0);
  ctx.restore();
}

/**
 * Renders the bottom half of the left colored bar (`© HYPERGRYPH`, `SPECIALIST`, `RHODES ISLAND`, y >= 1400).
 */
export function drawColorBarBottomText(ctx: CanvasRenderingContext2D, config: CardConfig) {
  const color = config.barBottomTextColor;
  drawRotatedText(ctx, config.copyrightText, 10.2, 145, 4.1, 600, 1.2, color, config.fontFamily);
  drawRotatedText(ctx, config.classText, 15.5, 64.75, 4.8031, 600, 0.8, color, config.fontFamily);
  drawRotatedText(ctx, config.factionText, 10.333, 64.9746, 4.8031, 700, 0.8, color, config.fontFamily);
}

/**
 * Renders the editable white text belonging to `文字层-白` (x >= 196),
 * plus the dynamic vertical white lines that adapt to name/code length.
 */
export function drawWhiteLayerText(ctx: CanvasRenderingContext2D, config: CardConfig) {
  const ff = config.fontFamily;
  // Top labels: SECRET / OPERATION
  drawRotatedText(ctx, config.topLabel1, 32.5957, 328.3901, 5.132, 650, 0.8, '#ffffff', ff);
  drawRotatedText(ctx, config.topLabel2, 28.4736, 328.5435, 3.3976, 500, 1.2, '#ffffff', ff);

  // Character name in brackets: [ 结城理 ]
  const nameSize = 7.1252 * config.textScale.characterName;
  drawRotatedText(ctx, `[ ${config.characterName} ]`, 28.4023, 306.8579, nameSize, 650, 1.5, '#ffffff', ff);

  // Dynamic layout for English name, operator code, and the 2 vertical white lines
  const xLeftPx = 28.4026 * scaleX();
  const xRightPx = 32.5954 * scaleX();
  const lineWidthPx = 0.5 * scaleX();
  const defaultLinesTopY = (ptH() - 157.1673) * scaleY();
  const linesBottomY = (ptH() - (157.1673 - 123.623)) * scaleY();
  const codeGapPx = 10;
  const minLinesTopY = 580;

  const codeSizePt = 3.5426;
  ctx.save();
  setTextStyle(ctx, codeSizePt, 600, 0.8, ff);
  const codeLen = ctx.measureText(config.codeText).width;
  ctx.restore();
  const codeTopY = linesBottomY - codeLen;

  const alterSub = (config.passAlterSubName || '').trim();
  const displayEngName = alterSub ? `${config.englishName} ${alterSub}` : config.englishName;
  const engSizePt = 12 * config.textScale.englishName;
  ctx.save();
  setTextStyle(ctx, engSizePt, 650, 2.5, ff);
  const nameLen = ctx.measureText(displayEngName).width;
  ctx.restore();

  const maxNameBottomY = codeTopY + codeLen / 3;
  const linesTopY = Math.max(
    minLinesTopY,
    Math.min(defaultLinesTopY, maxNameBottomY - nameLen)
  );
  const nameTopY = linesTopY;

  const rightLineBottomY = Math.max(linesTopY, codeTopY - codeGapPx);
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = lineWidthPx;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(xLeftPx, linesTopY);
  ctx.lineTo(xLeftPx, linesBottomY);
  ctx.moveTo(xRightPx, linesTopY);
  ctx.lineTo(xRightPx, rightLineBottomY);
  ctx.stroke();
  ctx.restore();

  drawRotatedTextPx(ctx, displayEngName, 35.1426 * scaleX(), nameTopY, engSizePt, 650, 2.5, '#ffffff', ff);
  drawRotatedTextPx(ctx, config.codeText, 29.8809 * scaleX(), codeTopY, codeSizePt, 600, 0.8, '#ffffff', ff);
}

/**
 * Renders the front or back Logo (default Arknights vector, custom uploaded image, or custom text).
 * Assumes ctx is scaled to full 1205x2929 coordinate space.
 */
export async function drawLogo(
  ctx: CanvasRenderingContext2D,
  config: CardConfig,
  assets: LoadedAssets,
  side: 'front' | 'back'
) {
  const { logo, logoColor, colorTop, colorBottom, solidColorMode } = config;
  const botColor = solidColorMode ? colorTop : colorBottom;
  const cx = side === 'front' ? 1029 : 176;
  const cy = 2630;

  if (logo.mode === 'default') {
    const logoCanvas = await renderSvgToCanvas(assets.logoArknightsSvg, colorTop, botColor, logoColor);
    ctx.save();
    ctx.translate(cx + logo.x, cy + logo.y);
    ctx.rotate((logo.rotation * Math.PI) / 180);
    ctx.scale(logo.scale, logo.scale);
    if (side === 'back') {
      // Mirror horizontally around center so the right-side logo maps to the left 353px bar
      ctx.translate(1029 - cardWidth() / 2, -cy);
      ctx.scale(-1, 1);
      ctx.translate(-cardWidth() / 2, 0);
    } else {
      ctx.translate(-cx, -cy);
    }
    ctx.drawImage(logoCanvas, 0, 0);
    ctx.restore();
    return;
  }

  if (logo.mode === 'image' && assets.customLogoSource) {
    const img = assets.customLogoSource;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const fit = Math.min(220 / iw, 380 / ih) * logo.scale;
    const dw = iw * fit;
    const dh = ih * fit;

    let src: HTMLImageElement | HTMLCanvasElement = img;
    if (logo.tintImage) {
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.round(dw));
      tmp.height = Math.max(1, Math.round(dh));
      const tCtx = tmp.getContext('2d')!;
      tCtx.drawImage(img, 0, 0, tmp.width, tmp.height);
      tCtx.globalCompositeOperation = 'source-in';
      tCtx.fillStyle = logoColor;
      tCtx.fillRect(0, 0, tmp.width, tmp.height);
      src = tmp;
    }

    ctx.save();
    ctx.translate(cx + logo.x, cy + logo.y);
    ctx.rotate((logo.rotation * Math.PI) / 180);
    ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    return;
  }

  if (logo.mode === 'text' && logo.text.trim()) {
    ctx.save();
    ctx.translate(cx + logo.x, cy + logo.y);
    ctx.rotate(Math.PI / 2 + (logo.rotation * Math.PI) / 180);
    ctx.fillStyle = logoColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = 72 * logo.scale;
    ctx.font = `700 ${fontSize}px ${buildFontStack(logo.fontFamily)}`;
    ctx.fillText(logo.text, 0, 0);
    ctx.restore();
  }
}

/**
 * Renders the dynamic hatched + gradient-masked Back Watermark inside the 353px left bar.
 * Uses direct continuous vector lines (no tile pattern seams or blur).
 * Accepts `renderScale` so live preview renders 4x faster while export renders at full 600 DPI.
 */
export function drawBackWatermark(
  ctx: CanvasRenderingContext2D,
  config: CardConfig,
  renderScale = 1
) {
  const wm = config.watermark;
  if (!wm.text.trim() || wm.opacity <= 0) return;

  const w = Math.max(1, Math.round(353 * renderScale));
  const h = Math.max(1, Math.round(cardHeight() * renderScale));
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const oCtx = off.getContext('2d')!;

  const drawTextTransform = () => {
    if (renderScale !== 1) oCtx.scale(renderScale, renderScale);
    oCtx.translate(200 + wm.x, cardHeight() / 2 + wm.y);
    if (wm.mirror) {
      oCtx.scale(-1, 1);
    }
    oCtx.rotate(Math.PI / 2);
    oCtx.textAlign = 'center';
    oCtx.textBaseline = 'middle';
    const fontSize = 440 * wm.scale;
    oCtx.font = `800 ${fontSize}px ${buildFontStack(wm.fontFamily)}`;
    if ('letterSpacing' in oCtx) {
      (oCtx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${wm.letterSpacing}px`;
    }
  };

  // Pass 1: Razor-sharp solid text alpha silhouette
  oCtx.save();
  drawTextTransform();
  oCtx.fillStyle = wm.color;
  oCtx.fillText(wm.text, 0, 0);
  oCtx.restore();

  // Pass 2: Seamless 45-degree vector pinstripes clipped to the text silhouette
  if (wm.hatched) {
    oCtx.save();
    oCtx.globalCompositeOperation = 'source-in';
    if (renderScale !== 1) oCtx.scale(renderScale, renderScale);
    const step = Math.max(4, wm.stripeSpacing);
    const dy = step * Math.SQRT2;
    oCtx.beginPath();
    for (let y = -353; y <= cardHeight() + 353; y += dy) {
      oCtx.moveTo(0, y);
      oCtx.lineTo(353, y - 353);
    }
    oCtx.strokeStyle = wm.color;
    oCtx.lineWidth = wm.stripeWidth;
    oCtx.stroke();
    oCtx.restore();

    if (wm.outline) {
      oCtx.save();
      drawTextTransform();
      oCtx.strokeStyle = wm.color;
      oCtx.lineWidth = 3.5;
      oCtx.strokeText(wm.text, 0, 0);
      oCtx.restore();
    }
  }

  // Pass 3: Dynamic Illustrator-equivalent gradient luminance opacity mask
  const topLum = hexLuminance(config.colorTop);
  const botLum = hexLuminance(config.solidColorMode ? config.colorTop : config.colorBottom);
  const maskGrad = oCtx.createLinearGradient(0, 0, 0, h);
  maskGrad.addColorStop(0, `rgba(0, 0, 0, ${Math.min(1, topLum * wm.opacity)})`);
  maskGrad.addColorStop(1, `rgba(0, 0, 0, ${Math.min(1, botLum * wm.opacity)})`);

  oCtx.globalCompositeOperation = 'destination-in';
  oCtx.fillStyle = maskGrad;
  oCtx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 353, cardHeight());
  ctx.clip();
  ctx.drawImage(off, 0, 0, 353, cardHeight());
  ctx.restore();
}
