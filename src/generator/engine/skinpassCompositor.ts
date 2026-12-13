import { getProcessedFrontCanvas } from './alphaLevels';
import { encodeCode128 } from './code128';
import { applyPortraitMaskInPlace } from './maskEngine';
import OUTFIT_BRANDS from '../templates/outfitBrands.json';
import { cardHeight, cardWidth, CardConfig, ImageTransform, LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded } from './vectorRenderer';

function drawHorizontalCode128(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  color = '#ffffff'
) {
  const widths = encodeCode128((text || "Kal'tsit").trim() || 'ARKNIGHTS');
  if (!widths.length) return;
  const totalModules = widths.reduce((sum, v) => sum + v, 0);
  if (totalModules <= 0) return;
  const unitW = w / totalModules;
  ctx.save();
  ctx.fillStyle = color;
  let curX = x;
  for (let i = 0; i < widths.length; i++) {
    const bw = widths[i] * unitW;
    if (i % 2 === 0) {
      ctx.fillRect(curX, y, Math.max(0.5, bw), h);
    }
    curX += bw;
  }
  ctx.restore();
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const imgCache = new Map<string, HTMLImageElement>();
async function loadCachedImage(url: string): Promise<HTMLImageElement | null> {
  const cached = imgCache.get(url);
  if (cached) return cached;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    imgCache.set(url, img);
    return img;
  } catch {
    return null;
  }
}

function drawTintedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLCanvasElement,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  const tmp = createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  const tCtx = tmp.getContext('2d')!;
  tCtx.drawImage(img, 0, 0, tmp.width, tmp.height);
  tCtx.globalCompositeOperation = 'source-in';
  tCtx.fillStyle = color;
  tCtx.fillRect(0, 0, tmp.width, tmp.height);
  ctx.drawImage(tmp, x, y, w, h);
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

async function ensureSerifFontLoaded() {
  await ensureFontsLoaded();
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.load('700 120px "SourceHanSerifSCBold"');
    } catch {
      // ignore font load errors
    }
  }
}

async function resolveBrandImage(
  config: CardConfig,
  assets: LoadedAssets
): Promise<{ img: HTMLImageElement; w: number; h: number } | null> {
  const sel = config.skinpassBrandLogo || 'brand-11';
  if (sel === 'custom' && assets.customBrandLogoSource) {
    const img = assets.customBrandLogoSource;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    return w > 0 && h > 0 ? { img, w, h } : null;
  }
  const entry = OUTFIT_BRANDS.find((b) => b.id === sel) || OUTFIT_BRANDS[0];
  if (!entry) return null;
  const img = await loadCachedImage(entry.file);
  if (!img) return null;
  const w = entry.w || img.naturalWidth || 400;
  const h = entry.h || img.naturalHeight || 120;
  return { img, w, h };
}

function buildCharacterLayer(
  config: CardConfig,
  assets: LoadedAssets,
  W: number,
  H: number,
  transformOverride?: ImageTransform
): HTMLCanvasElement {
  const tr = transformOverride ?? config.frontImage;
  const character = createCanvas(W, H);
  const ctx = character.getContext('2d')!;

  // 1. Optional background illustration clipped cleanly inside the exact PSD arch window (`矢量智能对象2`)
  if (assets.pass2BgSource) {
    const bgCanvas = createCanvas(W, H);
    const bCtx = bgCanvas.getContext('2d')!;
    drawFullBleedPortrait(bCtx, assets.pass2BgSource, tr, W, H);
    if (assets.skinpassArchMaskImg) {
      bCtx.globalCompositeOperation = 'destination-in';
      bCtx.drawImage(assets.skinpassArchMaskImg, 0, 0, W, H);
      bCtx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(bgCanvas, 0, 0);
  }

  // 2. Foreground character cutout (NEVER clipped to arch — pops out cleanly, and if only 1 image is uploaded it stays foreground!)
  if (assets.frontSource) {
    const src = config.frontImage.alphaLevels.enabled
      ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
      : assets.frontSource;
    const charCanvas = createCanvas(W, H);
    drawFullBleedPortrait(charCanvas.getContext('2d')!, src, tr, W, H);
    if (config.frontImage.mask?.enabled) {
      applyPortraitMaskInPlace(charCanvas, config.frontImage.mask);
    }
    ctx.drawImage(charCanvas, 0, 0);
  }

  return character;
}

export async function renderSkinpassBackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureSerifFontLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1275;
  const py = H / 2457;
  const pxPerCm = (600 / 2.54) * px;
  const colLight = config.colorTop || '#dce16a';
  const colDark = config.solidColorMode ? colLight : config.colorBottom || '#5b9028';

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;

  // 1. Unmirrored back character silhouette filled with vertical theme gradient + adjustable opacity portrait clipped inside
  //    Uses `config.backImage` (x, y, scale) so the back portrait can be freely moved & scaled without mirroring!
  const backCharLayer = buildCharacterLayer(config, assets, W, H, config.backImage);
  {
    const sil = createCanvas(W, H);
    const sCtx = sil.getContext('2d')!;
    sCtx.drawImage(backCharLayer, 0, 0);

    // Fill silhouette with vertical theme gradient
    sCtx.globalCompositeOperation = 'source-in';
    const grad = sCtx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, colLight);
    grad.addColorStop(1, colDark);
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, W, H);

    // Overlay unmirrored portrait at adjustable opacity (default 30%) clipped to silhouette
    const op = Math.max(0, Math.min(1, config.skinpassBackPortraitOpacity ?? 0.3));
    if (op > 0) {
      sCtx.save();
      sCtx.globalCompositeOperation = 'source-atop';
      sCtx.globalAlpha = op;
      sCtx.drawImage(backCharLayer, 0, 0);
      sCtx.restore();
    }
    ctx.drawImage(sil, 0, 0);
  }

  // 2. Static back white elements (top-right L, left track/RHODES ISLAND INC./FLOT, NOT FOR OFFICIAL PURPOSES)
  //    Erase baked static barcode zone (65..790, 2145..2235) and draw dynamic full-width Code 128!
  if (assets.skinpassBackStaticImg) {
    const st = createCanvas(W, H);
    const stCtx = st.getContext('2d')!;
    stCtx.drawImage(assets.skinpassBackStaticImg, 0, 0, W, H);
    stCtx.clearRect(65 * px, 2145 * py, 725 * px, 90 * py);
    ctx.drawImage(st, 0, 0);
  }
  const barcodeStr = (config.cardSignature || config.englishName || "Kal'tsit").trim();
  drawHorizontalCode128(ctx, barcodeStr, 79 * px, 2157 * py, 693 * px, 68 * py, '#ffffff');

  // 3. Back Outfit Brand Logo: ALWAYS left-aligned to barcode left edge (79px), strictly proportional (maxW=693px, maxH<=2.55cm!)
  const brand = await resolveBrandImage(config, assets);
  if (brand) {
    const maxW = 693 * px;
    const maxH = 2.55 * pxPerCm;
    const fit = Math.min(maxW / brand.w, maxH / brand.h);
    const dw = brand.w * fit;
    const dh = brand.h * fit;
    const leftX = 79 * px;
    const bottomY = 2115 * py;
    drawTintedImage(ctx, brand.img, leftX, bottomY - dh, dw, dh, '#ffffff');
  }

  // 4. Bottom solid two-block bar (left small cap x<71 = solid colLight, main bar x>=71 = solid colDark, NO gradient, NO translucent veil!)
  const backCapW = Math.round(71 * px);
  if (assets.skinpassBackBarMaskImg) {
    const bar = createCanvas(W, H);
    const bCtx = bar.getContext('2d')!;
    bCtx.fillStyle = colLight;
    bCtx.fillRect(0, 2338 * py, backCapW, H - 2338 * py);
    bCtx.fillStyle = colDark;
    bCtx.fillRect(backCapW, 2338 * py, W - backCapW, H - 2338 * py);
    bCtx.globalCompositeOperation = 'destination-in';
    bCtx.drawImage(assets.skinpassBackBarMaskImg, 0, 0, W, H);
    ctx.drawImage(bar, 0, 0);
  }
  if (assets.skinpassBackBarWhiteImg) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(backCapW, 0, W - backCapW, H);
    ctx.clip();
    ctx.drawImage(assets.skinpassBackBarWhiteImg, 0, 0, W, H);
    ctx.restore();
  }

  return canvas;
}

export async function renderSkinpassPrintLayers(
  config: CardConfig,
  assets: LoadedAssets,
  frontOnly = false
): Promise<PrintLayersResult> {
  await ensureSerifFontLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1275;
  const py = H / 2457;
  const pxPerCm = (600 / 2.54) * px;
  const pxPerPt = (600 / 72) * py;
  const colLight = config.colorTop || '#dce16a';
  const colDark = config.solidColorMode ? colLight : config.colorBottom || '#5b9028';
  const serifFont = `"SourceHanSerifSCBold", "Source Han Serif SC", "Noto Serif CJK SC", "SimSun", serif`;

  // ---- 1. 人物层 ----
  const character = buildCharacterLayer(config, assets, W, H);

  // ---- 2. 文字层-彩 (bottom solid two-block bar: main x<1205 solid colDark + right small cap x>=1205 solid colLight, NO gradient, NO translucent veil!) ----
  const textColor = createCanvas(W, H);
  {
    const ctx = textColor.getContext('2d')!;
    const frontSplitX = Math.round(1205 * px);
    if (assets.skinpassFrontBarMaskImg) {
      const bar = createCanvas(W, H);
      const bCtx = bar.getContext('2d')!;
      bCtx.fillStyle = colDark;
      bCtx.fillRect(0, 2338 * py, frontSplitX, H - 2338 * py);
      bCtx.fillStyle = colLight;
      bCtx.fillRect(frontSplitX, 2338 * py, W - frontSplitX, H - 2338 * py);
      bCtx.globalCompositeOperation = 'destination-in';
      bCtx.drawImage(assets.skinpassFrontBarMaskImg, 0, 0, W, H);
      ctx.drawImage(bar, 0, 0);
    }
    if (assets.skinpassFrontBarWhiteImg) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, frontSplitX, H);
      ctx.clip();
      ctx.drawImage(assets.skinpassFrontBarWhiteImg, 0, 0, W, H);
      ctx.restore();
    }
  }

  // ---- 3. 文字层-白 (static white deco + half-width dynamic Code 128 + boolean cutout name + ARKNIGHTS code + front brand logo) ----
  const textWhite = createCanvas(W, H);
  {
    const ctx = textWhite.getContext('2d')!;
    if (assets.skinpassFrontStaticImg) {
      const st = createCanvas(W, H);
      const stCtx = st.getContext('2d')!;
      stCtx.drawImage(assets.skinpassFrontStaticImg, 0, 0, W, H);
      // Erase baked static top barcode (210..620, 210..300) and draw half-width dynamic Code 128!
      stCtx.clearRect(210 * px, 210 * py, 410 * px, 90 * py);
      ctx.drawImage(st, 0, 0);
    }
    const frontBarcodeStr = (config.cardSignature || config.englishName || "Kal'tsit").trim();
    // Exact half-width (693 / 2 = 346.5 px) compressed Code 128 matching user's Figure 3!
    drawHorizontalCode128(ctx, frontBarcodeStr, 220 * px, 224 * py, 346.5 * px, 56 * py, '#ffffff');

    // 3a. Exact Boolean Cutout Name Block:
    // - Chinese name: SourceHanSerifSCBold 20pt, vertically centered on white bar, `destination-out` (subtract)
    // - English name: SourceHanSerifSCBold 10pt (preserves case), half inside white bar, baseline `a` bottom 0.04cm above bar bottom, `xor` (difference)
    // - Left margin before Chinese = 0.40cm; gap between Chinese & English = 0.20cm
    // - If total width exceeds safe width (1135px), scale white bar + Chinese + English proportionally while keeping bar top fixed at 1780px;
    //   `ARKNIGHTS - [code]` moves up automatically to stay 0.05cm below the white bar bottom!
    const cnName = (config.characterName || '凯尔希').trim();
    const enMain = (config.cardSignature || "Kal'tsit").trim();
    const enSub = (config.passAlterSubName || '').trim();
    const enName = enMain && enSub ? `${enMain} ${enSub}` : enMain || enSub;

    const cnSize0 = 20 * pxPerPt;
    const enSize0 = 10 * pxPerPt;
    const padLeft0 = 0.4 * pxPerCm;
    const gapCnEn0 = 0.2 * pxPerCm;
    const enBottom0 = 0.04 * pxPerCm;
    const barTopY = 1780 * py;
    const barH0 = 131 * py;

    ctx.font = `700 ${cnSize0}px ${serifFont}`;
    const cnW0 = cnName ? ctx.measureText(cnName).width : 0;
    ctx.font = `700 ${enSize0}px ${serifFont}`;
    const enW0 = enName ? ctx.measureText(enName).width : 0;

    const totalW0 =
      padLeft0 +
      cnW0 +
      (cnName && enName ? gapCnEn0 + enW0 : enName ? enW0 : padLeft0);
    const maxNameW = 1135 * px;
    const fitScale = totalW0 > maxNameW && totalW0 > 0 ? maxNameW / totalW0 : 1;

    const cnSize = cnSize0 * fitScale;
    const enSize = enSize0 * fitScale;
    const padLeft = padLeft0 * fitScale;
    const gapCnEn = gapCnEn0 * fitScale;
    const enBottom = enBottom0 * fitScale;
    const barH = barH0 * fitScale;
    const cnW = cnW0 * fitScale;
    const enW = enW0 * fitScale;

    const barW =
      padLeft +
      cnW +
      (enName ? (cnName ? gapCnEn : 0) + enW * 0.5 : padLeft);

    const nameCanvas = createCanvas(W, H);
    const nCtx = nameCanvas.getContext('2d')!;
    // Base white rectangle
    nCtx.fillStyle = '#ffffff';
    nCtx.fillRect(0, barTopY, barW, barH);

    // Subtract Chinese name (vertically centered by actual glyph bbox inside white bar)
    if (cnName) {
      nCtx.save();
      nCtx.globalCompositeOperation = 'destination-out';
      nCtx.fillStyle = '#000000';
      nCtx.font = `700 ${cnSize}px ${serifFont}`;
      nCtx.textAlign = 'left';
      nCtx.textBaseline = 'alphabetic';
      const m = nCtx.measureText(cnName);
      const asc = m.actualBoundingBoxAscent || cnSize * 0.78;
      const desc = m.actualBoundingBoxDescent || cnSize * 0.14;
      const cnBaselineY = barTopY + barH / 2 + (asc - desc) / 2;
      nCtx.fillText(cnName, padLeft, cnBaselineY);
      nCtx.restore();
    }

    // Difference (XOR) English name: baseline (`a` bottom) strictly 0.04cm above bar bottom!
    if (enName) {
      nCtx.save();
      nCtx.globalCompositeOperation = 'xor';
      nCtx.fillStyle = '#ffffff';
      nCtx.font = `700 ${enSize}px ${serifFont}`;
      nCtx.textAlign = 'left';
      nCtx.textBaseline = 'alphabetic';
      const enX = padLeft + cnW + (cnName ? gapCnEn : 0);
      const enBaselineY = barTopY + barH - enBottom;
      nCtx.fillText(enName, enX, enBaselineY);
      nCtx.restore();
    }

    ctx.drawImage(nameCanvas, 0, 0);

    // 3b. `ARKNIGHTS - [编号]` strictly 0.05cm below white bar bottom (auto-moves up when bar shrinks!)
    const codeSuffix = (config.badgeDataNo || 'B003').trim().toUpperCase();
    const codeGap = 0.05 * pxPerCm;
    const codeTopY = barTopY + barH + codeGap;
    const prefixSize = 7.4 * pxPerPt;
    const suffixSize = 6.2 * pxPerPt;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${prefixSize}px ${serifFont}`;
    const pm = ctx.measureText('ARKNIGHTS - ');
    const codeBaselineY = codeTopY + (pm.actualBoundingBoxAscent || prefixSize * 0.75);
    ctx.fillText('ARKNIGHTS - ', 68 * px, codeBaselineY);
    const prefixW = pm.width;
    ctx.font = `700 ${suffixSize}px ${serifFont}`;
    ctx.fillText(codeSuffix, 68 * px + prefixW, codeBaselineY);
    ctx.restore();

    // 3c. Front bottom-right white Outfit Brand Logo (freely scalable & movable!)
    const brand = await resolveBrandImage(config, assets);
    if (brand) {
      const ft = config.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 };
      const maxW = 444 * px * (ft.scale || 1);
      const maxH = 240 * py * (ft.scale || 1);
      const fit = Math.min(maxW / brand.w, maxH / brand.h);
      const dw = brand.w * fit;
      const dh = brand.h * fit;
      const cx = 964 * px + ft.x * px;
      const cy = 2199 * py + ft.y * py;
      drawTintedImage(ctx, brand.img, cx - dw / 2, cy - dh / 2, dw, dh, '#ffffff');
    }
  }

  // ---- 4. 背面 (horizontally mirrored for printing; NO whiteInkBack for 4-layer PSD!) ----
  const back = createCanvas(frontOnly ? 1 : W, frontOnly ? 1 : H);
  const whiteInkBack = createCanvas(1, 1);
  if (!frontOnly) {
    const backReadable = await renderSkinpassBackUnmirrored(config, assets);
    const bCtx = back.getContext('2d')!;
    bCtx.translate(W, 0);
    bCtx.scale(-1, 1);
    bCtx.drawImage(backReadable, 0, 0);
  }

  return {
    whiteInkBack,
    back,
    character,
    textColor,
    textWhite,
  };
}
