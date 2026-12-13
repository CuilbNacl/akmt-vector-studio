import { getProcessedFrontCanvas } from './alphaLevels';
import { drawHorizontalCode39 } from './code39';
import { findCustomFaction, loadCustomFactionImage } from './customLibrary';
import { applyPortraitMaskInPlace } from './maskEngine';
import FACTION_LOGOS from '../templates/factions.json';
import { cardHeight, cardWidth, CardConfig, ImageTransform, LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded, renderSvgToCanvas } from './vectorRenderer';

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function mirrorCanvasX(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = createCanvas(src.width, src.height);
  const ctx = out.getContext('2d')!;
  ctx.translate(src.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  return out;
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return [110, 157, 65];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function fontStack(family: string): string {
  const clean = (family || 'MiSansVF').trim();
  return `"${clean}", "MiSansVF", "MiSans", "Microsoft YaHei", sans-serif`;
}

const factionImgCache = new Map<string, HTMLImageElement>();
async function loadFactionImage(id: string): Promise<HTMLImageElement | null> {
  const cached = factionImgCache.get(id);
  if (cached) return cached;
  const entry = FACTION_LOGOS.find((f) => f.id === id);
  if (!entry) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = entry.file;
    });
    factionImgCache.set(id, img);
    return img;
  } catch {
    return null;
  }
}

let noiseBwImgCache: HTMLImageElement | null = null;
async function loadNoiseBwImg(): Promise<HTMLImageElement | null> {
  if (noiseBwImgCache) return noiseBwImgCache;
  try {
    noiseBwImgCache = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = './templates/pass1-noise-bw.png';
    });
    return noiseBwImgCache;
  } catch {
    return null;
  }
}

async function drawNoiseBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colTop: string,
  colMid: string,
  colBot: string
) {
  const bw = Math.max(1, Math.round(w));
  const bh = Math.max(1, Math.round(h));
  const bar = createCanvas(bw, bh);
  const bCtx = bar.getContext('2d')!;

  const grad = bCtx.createLinearGradient(0, 0, 0, bh);
  grad.addColorStop(0.0, colTop);
  grad.addColorStop(0.5, colMid);
  grad.addColorStop(1.0, colBot);
  bCtx.fillStyle = grad;
  bCtx.fillRect(0, 0, bw, bh);

  const bwImg = await loadNoiseBwImg();
  if (bwImg) {
    bCtx.globalCompositeOperation = 'overlay';
    bCtx.drawImage(bwImg, 0, 0, bw, bh);
    bCtx.globalCompositeOperation = 'source-over';
  }

  ctx.drawImage(bar, x, y, w, h);
}

function drawTransformedPortrait(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  transform: ImageTransform,
  W: number,
  H: number
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;
  const baseScale = (H * 0.88) / sh;
  const finalScale = baseScale * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = (W - dw) / 2 + transform.x;
  const dy = H - dh + transform.y;
  ctx.drawImage(source, dx, dy, dw, dh);
}

/**
 * Draws the exact `透色渐变` from `渐变透色.ai`:
 *   - Clip rect: y = 828..2457 px (full width)
 *   - Vector: (13, 854) -> (1260, 2427) (mirrored horizontally on back)
 *   - Exact alpha stops: 0 -> 0.5885 transparent, 0.5885 -> 0.9914 ramp to `opacity`
 */
export function drawEliteTranslucentGradient(
  ctx: CanvasRenderingContext2D,
  config: CardConfig,
  W: number,
  H: number,
  mirrorX = false
) {
  const opacity = typeof config.pass1GradOpacity === 'number' ? config.pass1GradOpacity : 0.7;
  if (opacity <= 0) return;
  const px = W / 1275;
  const py = H / 2457;
  const splitY = Math.round(828 * py);
  const [r, g, b] = hexToRgb(config.pass1GradColorBottom || '#6e9d41');
  const a = Math.max(0, Math.min(1, opacity));

  const grad = mirrorX
    ? ctx.createLinearGradient(W - 13 * px, 854 * py, W - 1260 * px, 2427 * py)
    : ctx.createLinearGradient(13 * px, 854 * py, 1260 * px, 2427 * py);
  grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, 0)`);
  grad.addColorStop(0.5885, `rgba(${r}, ${g}, ${b}, 0)`);
  grad.addColorStop(0.9914, `rgba(${r}, ${g}, ${b}, ${a})`);
  grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, ${a})`);

  ctx.save();
  ctx.fillStyle = grad;
  ctx.fillRect(0, splitY, W, H - splitY);
  ctx.restore();
}

function drawTintedWhiteImage(
  ctx: CanvasRenderingContext2D,
  src: HTMLImageElement | HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const off = createCanvas(Math.max(1, Math.round(dw)), Math.max(1, Math.round(dh)));
  const oCtx = off.getContext('2d')!;
  oCtx.drawImage(src, 0, 0, off.width, off.height);
  oCtx.globalCompositeOperation = 'source-in';
  oCtx.fillStyle = '#ffffff';
  oCtx.fillRect(0, 0, off.width, off.height);
  ctx.drawImage(off, dx, dy, dw, dh);
}

/**
 * Renders the back view (unmirrored, readable left-to-right).
 * Returns both `backFull` (with translucent gradient) and `backOpaque` (without translucent gradient, for white ink).
 */
async function renderEliteBackParts(
  config: CardConfig,
  assets: LoadedAssets
): Promise<{ backFull: HTMLCanvasElement; backOpaque: HTMLCanvasElement }> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1275;
  const py = H / 2457;
  const splitY = Math.round(828 * py);
  const colTop = config.colorTop;
  const topStripCol = config.eliteTopStripColor || '#82bf25';
  const stripTop = config.pass1StripColorTop || '#6e9d41';
  const stripMid = config.pass1StripColorMid || '#dce16a';
  const stripBot = config.pass1StripColorBottom || '#ffff37';

  // Bottom layer of back: solid theme panel + mirrored character silhouette
  const backBase = createCanvas(W, H);
  const baseCtx = backBase.getContext('2d')!;

  // 1. Solid theme panel (y = 828..2457)
  baseCtx.fillStyle = colTop;
  baseCtx.fillRect(0, splitY, W, H - splitY);

  // 2. Mirrored character silhouette tinted to theme color
  const silSource = assets.frontSource
    ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels)
    : null;
  if (silSource) {
    const silTransform: ImageTransform = config.backSilhouette.syncWithFront
      ? {
          x: -config.frontImage.x,
          y: config.frontImage.y,
          scale: config.frontImage.scale,
        }
      : {
          x: config.backSilhouette.x,
          y: config.backSilhouette.y,
          scale: config.backSilhouette.scale,
        };
    const silCanvas = createCanvas(W, H);
    const sCtx = silCanvas.getContext('2d')!;
    sCtx.save();
    sCtx.translate(W, 0);
    sCtx.scale(-1, 1);
    drawTransformedPortrait(
      sCtx,
      silSource,
      { x: -silTransform.x, y: silTransform.y, scale: silTransform.scale },
      W,
      H
    );
    sCtx.restore();
    sCtx.globalCompositeOperation = 'source-in';
    sCtx.fillStyle = colTop;
    sCtx.fillRect(0, 0, W, H);
    baseCtx.drawImage(silCanvas, 0, 0);
  }

  // Top layer of back (sits ABOVE translucent gradient so white elements are never tinted/obscured)
  const backTop = createCanvas(W, H);
  const ctx = backTop.getContext('2d')!;

  // 3. Top-right colored strip + noise bar (mirrored from front top-left [0..94, 0..874] & [70..95, 0..875])
  ctx.fillStyle = topStripCol;
  ctx.fillRect(W - 94 * px, 0, 94 * px, 874 * py);
  await drawNoiseBar(ctx, 1180 * px, 0, 25 * px, 875 * py, stripTop, stripMid, stripBot);

  // 4. Static back template vectors (already horizontally mirrored into back-view coordinates)
  if (assets.eliteBackDecoSvg) {
    const deco = await renderSvgToCanvas(assets.eliteBackDecoSvg, colTop, colTop, '#ffffff', W, H);
    ctx.drawImage(deco, 0, 0);
  }

  // 5. `STAFF only` text (exact AI coord: x=270.3 px, y=1208.4 px, 28.4 px)
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.font = `500 ${28.4 * py}px "Dubai", ${fontStack(config.fontFamily)}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('STAFF only', 270.3 * px, 1208.4 * py);
  ctx.restore();

  // 6. Dynamic Faction Logo centered in exact /Im0 box (cx=388, cy=1607.4, box=397 px)
  {
    const logoCx = 388 * px + config.logo.x * px;
    const logoCy = 1607.4 * py + config.logo.y * py;
    const logoScale = config.logo.scale;
    const baseBox = 397 * py * logoScale;
    const sel = config.cardFactionLogo || 'rhodes-default';

    if (sel === 'custom' && assets.customLogoSource) {
      const src = assets.customLogoSource;
      const sw = src.naturalWidth || src.width;
      const sh = src.naturalHeight || src.height;
      if (sw && sh) {
        const fit = baseBox / Math.max(sw, sh);
        const dw = sw * fit;
        const dh = sh * fit;
        if (config.logo.tintImage) {
          drawTintedWhiteImage(ctx, src, logoCx - dw / 2, logoCy - dh / 2, dw, dh);
        } else {
          ctx.drawImage(src, logoCx - dw / 2, logoCy - dh / 2, dw, dh);
        }
      }
    } else if (sel.startsWith('user-faction-')) {
      const entry = findCustomFaction(sel);
      const fImg = await loadCustomFactionImage(sel);
      if (fImg && entry) {
        const sw = entry.w || fImg.naturalWidth || 1;
        const sh = entry.h || fImg.naturalHeight || 1;
        const fit = baseBox / Math.max(sw, sh);
        const dw = sw * fit;
        const dh = sh * fit;
        drawTintedWhiteImage(ctx, fImg, logoCx - dw / 2, logoCy - dh / 2, dw, dh);
      }
    } else if (sel !== 'rhodes-default' && sel.startsWith('faction-')) {
      const entry = FACTION_LOGOS.find((f) => f.id === sel);
      const fImg = await loadFactionImage(sel);
      if (fImg && entry) {
        const sw = entry.w || fImg.naturalWidth || 1;
        const sh = entry.h || fImg.naturalHeight || 1;
        const fit = baseBox / Math.max(sw, sh);
        const dw = sw * fit;
        const dh = sh * fit;
        drawTintedWhiteImage(ctx, fImg, logoCx - dw / 2, logoCy - dh / 2, dw, dh);
      }
    } else if (assets.eliteBackRhodesImg) {
      ctx.drawImage(
        assets.eliteBackRhodesImg,
        logoCx - baseBox / 2,
        logoCy - baseBox / 2,
        baseBox,
        baseBox
      );
    }
  }

  // Opaque back (for white ink): base + top (NO translucent gradient)
  const backOpaque = createCanvas(W, H);
  {
    const oCtx = backOpaque.getContext('2d')!;
    oCtx.drawImage(backBase, 0, 0);
    oCtx.drawImage(backTop, 0, 0);
  }

  // Full back: base -> translucent gradient -> top (white elements stay crisp on top!)
  const backFull = createCanvas(W, H);
  {
    const fCtx = backFull.getContext('2d')!;
    fCtx.drawImage(backBase, 0, 0);
    drawEliteTranslucentGradient(fCtx, config, W, H, true);
    fCtx.drawImage(backTop, 0, 0);
  }

  return { backFull, backOpaque };
}

export async function renderEliteBackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  const { backFull } = await renderEliteBackParts(config, assets);
  return backFull;
}

export async function renderElitePrintLayers(
  config: CardConfig,
  assets: LoadedAssets
): Promise<PrintLayersResult> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const sx = W / 153.071;
  const sy = H / 294.803;
  const px = W / 1275;
  const py = H / 2457;
  const colTop = config.colorTop;
  const topStripCol = config.eliteTopStripColor || '#82bf25';
  const splitY = Math.round(828 * py);
  const stripTop = config.pass1StripColorTop || '#6e9d41';
  const stripMid = config.pass1StripColorMid || '#dce16a';
  const stripBot = config.pass1StripColorBottom || '#ffff37';

  // ---- 1. Back & Back White Ink (mirrored for printing) ----
  const { backFull, backOpaque } = await renderEliteBackParts(config, assets);
  const back = mirrorCanvasX(backFull);

  const whiteInkBack = mirrorCanvasX(backOpaque);
  {
    const wCtx = whiteInkBack.getContext('2d')!;
    wCtx.globalCompositeOperation = 'source-in';
    wCtx.fillStyle = '#000000';
    wCtx.fillRect(0, 0, W, H);
  }

  // ---- 2. 人物层 (solid theme lower panel y=828..2457 + front character portrait cutout on top) ----
  const character = createCanvas(W, H);
  {
    const cCtx = character.getContext('2d')!;
    cCtx.fillStyle = colTop;
    cCtx.fillRect(0, splitY, W, H - splitY);
    if (assets.frontSource) {
      const processed = getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels);
      if (config.frontImage.mask?.enabled) {
        const portLayer = createCanvas(W, H);
        drawTransformedPortrait(portLayer.getContext('2d')!, processed, config.frontImage, W, H);
        applyPortraitMaskInPlace(portLayer, config.frontImage.mask);
        cCtx.drawImage(portLayer, 0, 0);
      } else {
        drawTransformedPortrait(cCtx, processed, config.frontImage, W, H);
      }
    }
  }

  // ---- 3. 文字层-彩 (right black strip + top-left independent strip + top-left noise bar) ----
  const textColor = createCanvas(W, H);
  {
    const ctx = textColor.getContext('2d')!;
    if (assets.eliteFrontColorSvg) {
      const decoColor = await renderSvgToCanvas(assets.eliteFrontColorSvg, colTop, colTop, '#ffffff', W, H);
      ctx.drawImage(decoColor, 0, 0);
    }
    ctx.fillStyle = topStripCol;
    ctx.fillRect(0, 0, 94 * px, 874 * py);
    await drawNoiseBar(ctx, 70 * px, 0, 25 * px, 875 * py, stripTop, stripMid, stripBot);
  }

  // ---- 4. 文字层-白 (static white vectors + masked codename/alter + STAFF code + horizontal Code 39) ----
  const textWhite = createCanvas(W, H);
  {
    const ctx = textWhite.getContext('2d')!;
    if (assets.eliteFrontWhiteSvg) {
      const decoWhite = await renderSvgToCanvas(assets.eliteFrontWhiteSvg, colTop, colTop, '#ffffff', W, H);
      ctx.drawImage(decoWhite, 0, 0);
    }

    if (typeof document !== 'undefined' && document.fonts) {
      try {
        await Promise.all([
          document.fonts.load('ultra-condensed 800 178px "AcuminVariableConcept"'),
          document.fonts.load('700 83px "BebasNeueBold"'),
        ]);
      } catch {
        // ignore font load errors
      }
    }

    // Main codename + optional Alter sub-name with transparency cutout mask
    const engText = (config.englishName || 'MON3TR').trim().toUpperCase();
    const subText = (config.passAlterSubName || '').trim().toUpperCase();
    const mainX = 62.3623 * sx; // 519.4 px
    const mainY = (294.803 - 184.9438) * sy; // 915.6 px
    // Right black strip left edge is 137.48 pt (1145.1 px); reserve exact 1.2 mm (3.4016 pt = 28.35 px)
    const maxRightX = (137.48 - 3.4016) * sx; // 1116.8 px
    const maxMainW = maxRightX - mainX;

    const mainFontFam = `"AcuminVariableConcept", "Acumin Variable Concept", "BebasNeueBold", ${fontStack(config.fontFamily)}`;
    const subFontFam = `"BebasNeueBold", "Bebas Neue", "AcuminVariableConcept", ${fontStack(config.fontFamily)}`;

    let mainSizePx = 21.3941 * sy * (config.textScale?.englishName ?? 1);
    const nameCanvas = createCanvas(W, H);
    const nCtx = nameCanvas.getContext('2d')!;
    nCtx.fillStyle = '#ffffff';
    nCtx.textAlign = 'left';
    nCtx.textBaseline = 'alphabetic';
    nCtx.font = `ultra-condensed 800 ${mainSizePx}px ${mainFontFam}`;
    const rawMainW = nCtx.measureText(engText).width;
    if (rawMainW > maxMainW && rawMainW > 0) {
      mainSizePx *= maxMainW / rawMainW;
      nCtx.font = `ultra-condensed 800 ${mainSizePx}px ${mainFontFam}`;
    }
    nCtx.fillText(engText, mainX, mainY);

    if (subText) {
      // Alter sub-name: Bebas Neue Bold, 10pt (83.34 px), right-aligned 1.2mm from black strip, auto-shrink if too long
      let subSizePx = 10 * sy;
      const maxSubW = maxMainW * 0.84; // keep left portion of main codename visible
      ctx.save();
      ctx.font = `700 ${subSizePx}px ${subFontFam}`;
      let subW = ctx.measureText(subText).width;
      if (subW > maxSubW && subW > 0) {
        subSizePx *= maxSubW / subW;
        ctx.font = `700 ${subSizePx}px ${subFontFam}`;
        subW = ctx.measureText(subText).width;
      }
      const subMetrics = ctx.measureText(subText);
      const subAscent = subMetrics.actualBoundingBoxAscent || subSizePx * 0.72;
      const subDescent = subMetrics.actualBoundingBoxDescent || 4 * py;
      const subLeft = maxRightX - subW;
      const subTop = mainY - subAscent;

      // Punch clean rectangular transparency mask out of the main codename (matching Illustrator opacity mask)
      const padLeft = 10 * px;
      const padTop = 8 * py;
      const padRight = 24 * px;
      const padBottom = 20 * py;
      nCtx.globalCompositeOperation = 'destination-out';
      nCtx.fillStyle = '#000000';
      nCtx.fillRect(
        subLeft - padLeft,
        subTop - padTop,
        subW + padLeft + padRight,
        subAscent + subDescent + padTop + padBottom
      );
      nCtx.globalCompositeOperation = 'source-over';

      // Composite masked main codename, then draw crisp Alter sub-name in the cutout
      ctx.drawImage(nameCanvas, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(subText, maxRightX, mainY);
      ctx.restore();
    } else {
      ctx.drawImage(nameCanvas, 0, 0);
    }

    // `STAFF - {code}` (exact AI coord: x=62.3623 pt, y=121.969 pt, 3.5058 pt MiSansVF)
    const staffNo = (config.badgeDataNo || 'R003').trim();
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 ${3.5058 * sy}px ${fontStack(config.fontFamily)}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`STAFF - ${staffNo}`, 62.3623 * sx, (294.803 - 172.834) * sy);
    ctx.restore();

    // Dynamic horizontal white Code 39 barcode (exact AI coord: x=62.49 pt, y=123.31 pt, h=3.96 pt)
    const barcodeStr = (config.barcodeSyncEnglish ? config.englishName : config.barcodeText) || 'MON3TR';
    drawHorizontalCode39(
      ctx,
      barcodeStr,
      62.49 * sx,
      123.31 * sy,
      3.96 * sy,
      3.8 * px,
      maxRightX - 62.49 * sx,
      '#ffffff',
      {
        ratio: config.passBarcodeRatio ?? 3.0,
        startStop: config.passBarcodeStartStop ?? false,
        edgeStroke: config.passBarcodeEdgeStroke ?? -0.25,
      }
    );
  }

  // ---- 5. 文字层 (6th layer: 透色渐变 + 文字层-彩 + 文字层-白) ----
  const textOverlay = createCanvas(W, H);
  {
    const oCtx = textOverlay.getContext('2d')!;
    drawEliteTranslucentGradient(oCtx, config, W, H, false);
    oCtx.drawImage(textColor, 0, 0);
    oCtx.drawImage(textWhite, 0, 0);
  }

  return {
    whiteInkBack,
    back,
    character,
    textColor,
    textWhite,
    textOverlay,
  };
}
