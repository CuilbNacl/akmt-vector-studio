import { getProcessedFrontCanvas } from './alphaLevels';
import { applyPortraitMaskInPlace } from './maskEngine';
import { PASS1_ARTBOARD } from './templates';
import { cardHeight, cardWidth, CardConfig, ImageTransform, LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded } from './vectorRenderer';

const W_PT = PASS1_ARTBOARD.w; // 153.071
const H_PT = PASS1_ARTBOARD.h; // 294.803

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function drawFullBleedPortrait(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  transform: ImageTransform,
  W: number,
  H: number
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;
  const baseScale = H / sh;
  const finalScale = baseScale * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = (W - dw) / 2 + transform.x;
  const dy = (H - dh) / 2 + transform.y;
  ctx.drawImage(source, dx, dy, dw, dh);
}

function drawMaskedVerticalGradient(
  ctx: CanvasRenderingContext2D,
  maskImg: HTMLImageElement,
  colTop: string,
  colBot: string,
  W: number,
  H: number
) {
  const tmp = createCanvas(W, H);
  const tCtx = tmp.getContext('2d')!;
  const grad = tCtx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, colTop);
  grad.addColorStop(1, colBot);
  tCtx.fillStyle = grad;
  tCtx.fillRect(0, 0, W, H);
  tCtx.globalCompositeOperation = 'destination-in';
  tCtx.drawImage(maskImg, 0, 0, W, H);
  ctx.drawImage(tmp, 0, 0);
}

export async function renderAs25BackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const colDark = config.colorBottom || '#5b9028';
  const colLight = config.solidColorMode ? colDark : config.colorTop || '#dce16a';

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;

  // 1. Mirrored front character silhouette filled with vertical theme gradient (top dark -> bottom light, matching PSD)
  if (assets.frontSource) {
    const silSource = config.frontImage.alphaLevels.enabled
      ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
      : assets.frontSource;
    const silMask = createCanvas(W, H);
    const mCtx = silMask.getContext('2d')!;
    mCtx.translate(W, 0);
    mCtx.scale(-1, 1);
    drawFullBleedPortrait(mCtx, silSource, config.frontImage, W, H);
    if (config.frontImage.mask?.enabled) {
      // Mask was drawn in front coordinates; apply mirrored
      const frontClipped = createCanvas(W, H);
      drawFullBleedPortrait(frontClipped.getContext('2d')!, silSource, config.frontImage, W, H);
      applyPortraitMaskInPlace(frontClipped, config.frontImage.mask);
      mCtx.setTransform(1, 0, 0, 1, 0, 0);
      mCtx.clearRect(0, 0, W, H);
      mCtx.translate(W, 0);
      mCtx.scale(-1, 1);
      mCtx.drawImage(frontClipped, 0, 0);
    }
    mCtx.setTransform(1, 0, 0, 1, 0, 0);
    mCtx.globalCompositeOperation = 'source-in';
    const grad = mCtx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, colDark);
    grad.addColorStop(1, colLight);
    mCtx.fillStyle = grad;
    mCtx.fillRect(0, 0, W, H);
    ctx.drawImage(silMask, 0, 0);
  }

  // 2. Top-left theme cap
  if (assets.as25BackThemeMaskImg) {
    drawMaskedVerticalGradient(ctx, assets.as25BackThemeMaskImg, colDark, colLight, W, H);
  }

  // 3. Static back black bevel strip + chevrons + RHODES ISLAND INC. + bottom black bar
  if (assets.as25BackStaticImg) {
    ctx.drawImage(assets.as25BackStaticImg, 0, 0, W, H);
  }

  // 4. Bottom-right white `2025 AMBIENCE SYNESTHESIA / SPECIAL GUESTS / NOT FOR OFFICIAL PURPOSES` (freely movable & scalable!)
  if (assets.as25BackBadgeImg) {
    const bb = config.as25BackBadge || { x: 0, y: 0, scale: 1 };
    const px = W / 1275;
    const py = H / 2457;
    const cx = 968.5 * px;
    const cy = 2027.5 * py;
    ctx.save();
    ctx.translate(cx + bb.x * px, cy + bb.y * py);
    ctx.scale(bb.scale || 1, bb.scale || 1);
    ctx.translate(-cx, -cy);
    ctx.drawImage(assets.as25BackBadgeImg, 0, 0, W, H);
    ctx.restore();
  }

  return canvas;
}

export async function renderAs25PrintLayers(
  config: CardConfig,
  assets: LoadedAssets,
  frontOnly = false
): Promise<PrintLayersResult> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1275;
  const sx = W / W_PT;
  const sy = H / H_PT;
  const colDark = config.colorBottom || '#5b9028';
  const colLight = config.solidColorMode ? colDark : config.colorTop || '#dce16a';
  const metaFont = `"MiSansVF", "MiSans", "Microsoft YaHei", sans-serif`;

  // ---- 1. 人物层 (full background + character cutout for PSD; split into opaque vs no-white-ink for 3D just like pass2!) ----
  const character = createCanvas(W, H);
  let characterOpaque: HTMLCanvasElement | undefined;
  let characterNoWhiteInk: HTMLCanvasElement | undefined;
  {
    const ctx = character.getContext('2d')!;
    const charCutout = createCanvas(W, H);
    if (assets.frontSource) {
      const src = config.frontImage.alphaLevels.enabled
        ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
        : assets.frontSource;
      drawFullBleedPortrait(charCutout.getContext('2d')!, src, config.frontImage, W, H);
      if (config.frontImage.mask?.enabled) {
        applyPortraitMaskInPlace(charCutout, config.frontImage.mask);
      }
    }

    if (assets.pass2BgSource) {
      drawFullBleedPortrait(ctx, assets.pass2BgSource, config.frontImage, W, H);
      ctx.drawImage(charCutout, 0, 0);

      characterOpaque = charCutout;
      const bgOnly = createCanvas(W, H);
      const bCtx = bgOnly.getContext('2d')!;
      drawFullBleedPortrait(bCtx, assets.pass2BgSource, config.frontImage, W, H);
      if (assets.frontSource) {
        bCtx.globalCompositeOperation = 'destination-out';
        bCtx.drawImage(charCutout, 0, 0);
        bCtx.globalCompositeOperation = 'source-over';
      }
      characterNoWhiteInk = bgOnly;
    } else {
      ctx.drawImage(charCutout, 0, 0);
    }
  }

  // ---- 2. 文字层-彩 (upper theme mask = vertical gradient; bottom geometric block = independent horizontal gradient) ----
  const textColor = createCanvas(W, H);
  {
    const ctx = textColor.getContext('2d')!;
    if (assets.as25FrontThemeMaskImg) {
      const splitY = Math.round((1850 / 2457) * H);
      const botLeft = config.as25BottomColorLeft || colLight;
      const botRight = config.as25BottomColorRight || colDark;

      const tmp = createCanvas(W, H);
      const tCtx = tmp.getContext('2d')!;

      // Upper region (left RHODES ISLAND + top-right cap): vertical gradient
      const topGrad = tCtx.createLinearGradient(0, 0, 0, splitY);
      topGrad.addColorStop(0, colDark);
      topGrad.addColorStop(1, colLight);
      tCtx.fillStyle = topGrad;
      tCtx.fillRect(0, 0, W, splitY);

      // Lower region (bottom geometric triangles + footer bar): independent left-to-right gradient
      const botGrad = tCtx.createLinearGradient(0, splitY, W, H);
      botGrad.addColorStop(0, botLeft);
      botGrad.addColorStop(1, botRight);
      tCtx.fillStyle = botGrad;
      tCtx.fillRect(0, splitY, W, H - splitY);

      tCtx.globalCompositeOperation = 'destination-in';
      tCtx.drawImage(assets.as25FrontThemeMaskImg, 0, 0, W, H);
      ctx.drawImage(tmp, 0, 0);
    }
    if (assets.as25FrontStaticImg) {
      ctx.drawImage(assets.as25FrontStaticImg, 0, 0, W, H);
    }
  }

  // ---- 3. 文字层-白 (bottom-left 2025 emblem + rules + dynamic codename/alter + code + STAFF / FACTION) ----
  const textWhite = createCanvas(W, H);
  {
    const ctx = textWhite.getContext('2d')!;
    if (assets.as25FrontWhiteStaticImg) {
      ctx.drawImage(assets.as25FrontWhiteStaticImg, 0, 0, W, H);
    }

    if (typeof document !== 'undefined' && document.fonts) {
      try {
        await document.fonts.load('ultra-condensed 800 142px "AcuminVariableConcept"');
      } catch {
        // ignore font load errors
      }
    }

    const engText = (config.englishName || 'AMIYA').trim().toUpperCase();
    const subText = (config.passAlterSubName || '').trim().toUpperCase();
    const codenameFont = `"AcuminVariableConcept", "Acumin Variable Concept", "BebasNeueBold", ${metaFont}`;
    const setLetterSpacing = (pxVal: number) => {
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${pxVal.toFixed(2)}px`;
      }
    };

    // Exact AI spec: Main = 17pt tracking -59; Alter sub-name = 10pt tracking -20 (per user screenshot!)
    let mainSizePx = 17 * sy * config.textScale.englishName;
    let subSizePx = 10 * sy * config.textScale.englishName;
    const maxNameW = 1020 * px;

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const measureTotal = (mSz: number, sSz: number) => {
      ctx.font = `ultra-condensed 800 ${mSz}px ${codenameFont}`;
      setLetterSpacing(-0.059 * mSz);
      const wMain = ctx.measureText(engText).width;
      if (!subText) return { totalW: wMain, wMain, wSpace: 0 };
      const wSpace = ctx.measureText(' ').width;
      ctx.font = `ultra-condensed 800 ${sSz}px ${codenameFont}`;
      setLetterSpacing(-0.02 * sSz);
      const wSub = ctx.measureText(subText).width;
      return { totalW: wMain + wSpace + wSub, wMain, wSpace };
    };

    let m = measureTotal(mainSizePx, subSizePx);
    if (m.totalW > maxNameW && m.totalW > 0) {
      const fit = maxNameW / m.totalW;
      mainSizePx *= fit;
      subSizePx *= fit;
      m = measureTotal(mainSizePx, subSizePx);
    }

    const baseX = 13.417 * sx;
    const baseY = (H_PT - 36.8506) * sy;
    ctx.font = `ultra-condensed 800 ${mainSizePx}px ${codenameFont}`;
    setLetterSpacing(-0.059 * mainSizePx);
    ctx.fillText(engText, baseX, baseY);

    if (subText) {
      ctx.font = `ultra-condensed 800 ${subSizePx}px ${codenameFont}`;
      setLetterSpacing(-0.02 * subSizePx);
      ctx.fillText(subText, baseX + m.wMain + m.wSpace, baseY);
    }
    ctx.restore();

    // Dynamic Code line: fixed `ARKNIGHTS - ` + editable suffix (default `R001`)
    const codeSuffix = (config.badgeDataNo || 'R001').trim().toUpperCase();
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const codeSz = 3.7433 * sy;
    ctx.font = `600 ${codeSz}px ${metaFont}`;
    setLetterSpacing(-0.02 * codeSz);
    ctx.fillText(`ARKNIGHTS - ${codeSuffix}`, 13.5151 * sx, (H_PT - 30.5947) * sy);

    // Dynamic Faction line: fixed `STAFF / ` + editable faction (default `RHODES ISLAND`)
    const factionVal = (config.factionText || 'RHODES ISLAND').trim().toUpperCase();
    const facSz = 3.74 * sy;
    ctx.font = `400 ${facSz}px ${metaFont}`;
    setLetterSpacing(0);
    ctx.fillText(`STAFF / ${factionVal}`, 13.5483 * sx, (H_PT - 26.3818) * sy);
    ctx.restore();
  }

  // ---- 4. 背面 (horizontally mirrored) & 5. 背面白墨 (pure #000000 mask, NO background white ink like pass2!) ----
  const back = createCanvas(frontOnly ? 1 : W, frontOnly ? 1 : H);
  const whiteInkBack = createCanvas(frontOnly ? 1 : W, frontOnly ? 1 : H);
  if (!frontOnly) {
    const backReadable = await renderAs25BackUnmirrored(config, assets);
    const bCtx = back.getContext('2d')!;
    bCtx.translate(W, 0);
    bCtx.scale(-1, 1);
    bCtx.drawImage(backReadable, 0, 0);

    const wCtx = whiteInkBack.getContext('2d')!;
    wCtx.drawImage(back, 0, 0);
    wCtx.globalCompositeOperation = 'source-in';
    wCtx.fillStyle = '#000000';
    wCtx.fillRect(0, 0, W, H);
  }

  return {
    whiteInkBack,
    back,
    character,
    characterOpaque,
    characterNoWhiteInk,
    textColor,
    textWhite,
  };
}
