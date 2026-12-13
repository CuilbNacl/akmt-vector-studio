import { getProcessedFrontCanvas } from './alphaLevels';
import { findCustomFaction, loadCustomFactionImage } from './customLibrary';
import { applyPortraitMaskInPlace } from './maskEngine';
import FACTION_LOGOS from '../templates/factions.json';
import { FLOPPY_ARTBOARD, TEMPLATES } from './templates';
import { cardHeight, cardWidth, CardConfig, ImageTransform, LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded } from './vectorRenderer';

const W_PT = FLOPPY_ARTBOARD.w; // 266.457
const H_PT = FLOPPY_ARTBOARD.h; // 277.795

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

function mirrorCanvasX(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = createCanvas(src.width, src.height);
  const ctx = out.getContext('2d')!;
  ctx.translate(src.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  return out;
}

function drawStickerPortrait(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  transform: ImageTransform,
  W: number,
  H: number
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;
  // Fit nicely inside the bottom sticker area (x: 260..1959, y: 968..2315)
  const stickerH = H - (968 / 2315) * H;
  const baseScale = (stickerH * 1.15) / sh;
  const finalScale = baseScale * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = (W - dw) / 2 + transform.x;
  const dy = (968 / 2315) * H + (stickerH - dh) / 2 + transform.y;
  ctx.drawImage(source, dx, dy, dw, dh);
}

async function ensureNorthwellLoaded() {
  await ensureFontsLoaded();
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.load('400 120px "Northwell"');
    } catch {
      // ignore font load errors
    }
  }
}

export async function renderFloppyBackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureNorthwellLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 2220;
  const py = H / 2315;
  const sx = W / W_PT;
  const sy = H / H_PT;
  const colShutter = config.floppyShutterColor || '#a1e01a';

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;

  // 1. #f2f2f2 shell base + dynamic back Faction Logo watermark (clipped to back shell mask so the 2 top windows stay transparent!)
  {
    const shell = createCanvas(W, H);
    const sCtx = shell.getContext('2d')!;
    sCtx.fillStyle = '#f2f2f2';
    sCtx.fillRect(0, 0, W, H);

    // Adjustable back big faction watermark (default centered on lower-right/center matching source AI)
    const logoCx = 1360 * px + config.logo.x * px;
    const logoCy = 1520 * py + config.logo.y * py;
    const maxBoxW = 1950 * px * config.logo.scale;
    const maxBoxH = 1950 * py * config.logo.scale;
    const sel = config.cardFactionLogo || 'rhodes-default';

    sCtx.save();
    sCtx.globalAlpha = 0.14;
    if (sel === 'custom' && assets.customLogoSource) {
      const src = assets.customLogoSource;
      const sw = src.naturalWidth || src.width;
      const sh = src.naturalHeight || src.height;
      if (sw && sh) {
        const fit = Math.min(maxBoxW / sw, maxBoxH / sh);
        const dw = sw * fit;
        const dh = sh * fit;
        if (config.logo.tintImage) {
          drawTintedImage(sCtx, src, logoCx - dw / 2, logoCy - dh / 2, dw, dh, '#404040');
        } else {
          sCtx.drawImage(src, logoCx - dw / 2, logoCy - dh / 2, dw, dh);
        }
      }
    } else if (sel.startsWith('user-faction-')) {
      const entry = findCustomFaction(sel);
      const fImg = await loadCustomFactionImage(sel);
      if (fImg && entry) {
        const sw = entry.w || fImg.naturalWidth || 1;
        const sh = entry.h || fImg.naturalHeight || 1;
        const fit = Math.min(maxBoxW / sw, maxBoxH / sh);
        const dw = sw * fit;
        const dh = sh * fit;
        drawTintedImage(sCtx, fImg, logoCx - dw / 2, logoCy - dh / 2, dw, dh, '#404040');
      }
    } else if (sel !== 'rhodes-default' && sel.startsWith('faction-')) {
      const entry = FACTION_LOGOS.find((f) => f.id === sel);
      const fImg = entry ? await loadCachedImage(entry.file) : null;
      if (fImg && entry) {
        const sw = entry.w || fImg.naturalWidth || 1;
        const sh = entry.h || fImg.naturalHeight || 1;
        const fit = Math.min(maxBoxW / sw, maxBoxH / sh);
        const dw = sw * fit;
        const dh = sh * fit;
        drawTintedImage(sCtx, fImg, logoCx - dw / 2, logoCy - dh / 2, dw, dh, '#404040');
      }
    } else if (assets.eliteBackRhodesImg) {
      const size = maxBoxH;
      drawTintedImage(sCtx, assets.eliteBackRhodesImg, logoCx - size / 2, logoCy - size / 2, size, size, '#404040');
    }
    sCtx.restore();

    if (assets.floppyBackShellMaskImg) {
      sCtx.globalCompositeOperation = 'destination-in';
      sCtx.drawImage(assets.floppyBackShellMaskImg, 0, 0, W, H);
      sCtx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(shell, 0, 0);
  }

  // 2. Back shutter dynamic diagonal gradient (#ffffff -> floppyShutterColor) clipped to shutter mask
  if (assets.floppyBackShutterMaskImg) {
    const shCanvas = createCanvas(W, H);
    const shCtx = shCanvas.getContext('2d')!;
    const grad = shCtx.createLinearGradient(1667.2 * px, 6.3 * py, 585.3 * px, 795.5 * py);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, colShutter);
    shCtx.fillStyle = grad;
    shCtx.fillRect(0, 0, W, H);
    shCtx.globalCompositeOperation = 'destination-in';
    shCtx.drawImage(assets.floppyBackShutterMaskImg, 0, 0, W, H);
    ctx.drawImage(shCanvas, 0, 0);
  }

  // 3. Static back shell details (hub, bottom WRITE/ECRITURE box, © HYPERGRYPH, holes, ticks, shutter text/logos/borders)
  if (assets.floppyBackOverlayImg) {
    ctx.drawImage(assets.floppyBackOverlayImg, 0, 0, W, H);
  }

  // 4. Dynamic black handwritten signature (`Northwell`, preserves case, independent x/y/scale)
  // Exact AI matrix: 43.1831 9.2004 -9.2004 43.1831 19.2379 64.871 Tm
  const sigText = (config.cardSignature || config.characterName || 'Mon3tr').trim();
  if (sigText) {
    const sig = config.floppyBackSig || { x: 0, y: 0, scale: 1 };
    const fontSize = Math.hypot(43.1831, 9.2004) * sy * (sig.scale || 1);
    const angle = -Math.atan2(9.2004, 43.1831);
    const anchorX = 19.2379 * sx + sig.x * px;
    const anchorY = (H_PT - 64.871) * sy + sig.y * py;
    ctx.save();
    ctx.translate(anchorX, anchorY);
    ctx.rotate(angle);
    ctx.fillStyle = '#000000';
    ctx.font = `400 ${fontSize}px "Northwell", cursive`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(sigText, 0, 0);
    ctx.restore();
  }

  return canvas;
}

export async function renderFloppyPrintLayers(
  config: CardConfig,
  assets: LoadedAssets,
  frontOnly = false
): Promise<PrintLayersResult> {
  await ensureNorthwellLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 2220;
  const py = H / 2315;
  const sx = W / W_PT;
  const sy = H / H_PT;

  const colLight = config.colorTop || '#dce16a';
  const colDark = config.solidColorMode ? colLight : config.colorBottom || '#537a4a';
  const colShutter = config.floppyShutterColor || '#a1e01a';

  // ---- 1. 背面 & 2. 背面白墨 (skipped during front-only preview for 2x drag speed) ----
  const back = frontOnly ? createCanvas(1, 1) : mirrorCanvasX(await renderFloppyBackUnmirrored(config, assets));
  const whiteInkBack = createCanvas(frontOnly ? 1 : W, frontOnly ? 1 : H);
  if (!frontOnly) {
    const ctx = whiteInkBack.getContext('2d')!;
    ctx.drawImage(back, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
  }

  // ---- 3. 背景层 (stored in `textColor` for 4-layer PSD export) ----
  // Shell #f2f2f2 + top recess gradient (colDark -> colLight) + bottom sticker gradient (colLight -> colDark) + 立绘 2 (luminosity)
  const textColor = createCanvas(W, H);
  {
    const ctx = textColor.getContext('2d')!;
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, W, H);

    // Top recess rounded rectangle (x: 266..1654, y: 0..804, bottom radius ~42)
    ctx.save();
    const rx0 = 266 * px;
    const rx1 = 1654 * px;
    const ry1 = 804 * py;
    const rr = 42 * px;
    ctx.beginPath();
    ctx.moveTo(rx0, 0);
    ctx.lineTo(rx1, 0);
    ctx.lineTo(rx1, ry1 - rr);
    ctx.arcTo(rx1, ry1, rx1 - rr, ry1, rr);
    ctx.lineTo(rx0 + rr, ry1);
    ctx.arcTo(rx0, ry1, rx0, ry1 - rr, rr);
    ctx.closePath();
    ctx.clip();

    // `图层 2` gradient: left dark -> right light
    const recGrad = ctx.createLinearGradient(0, 0, W, 0);
    recGrad.addColorStop(0, colDark);
    recGrad.addColorStop(1, colLight);
    ctx.fillStyle = recGrad;
    ctx.fillRect(0, 0, W, ry1);
    ctx.restore();

    // Bottom sticker area (`图层 1` diagonal gradient + `立绘 2` luminosity) clipped to exact `floppyStickerMaskImg`
    const stickerCanvas = createCanvas(W, H);
    const sCtx = stickerCanvas.getContext('2d')!;
    const stGrad = sCtx.createLinearGradient(0, 878 * py, W, H);
    stGrad.addColorStop(0, colLight);
    stGrad.addColorStop(1, colDark);
    sCtx.fillStyle = stGrad;
    sCtx.fillRect(0, 878 * py, W, H - 878 * py);

    if (assets.backSource) {
      sCtx.save();
      sCtx.globalCompositeOperation = 'luminosity';
      sCtx.globalAlpha = Math.max(0, Math.min(1, config.backImage.opacity ?? 0.3));
      drawStickerPortrait(sCtx, assets.backSource, config.backImage, W, H);
      sCtx.restore();
    }

    if (assets.floppyStickerMaskImg) {
      sCtx.globalCompositeOperation = 'destination-in';
      sCtx.drawImage(assets.floppyStickerMaskImg, 0, 0, W, H);
      sCtx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(stickerCanvas, 0, 0);
  }

  // ---- 4. 文字人物层 (stored in `character` for 4-layer PSD export) ----
  // Front character (`立绘 1` clipped inside sticker frame) + front shutter gradient + front shell/deco overlay + white signature
  const character = createCanvas(W, H);
  {
    const ctx = character.getContext('2d')!;

    // 4a. Front portrait (`立绘 1`) clipped cleanly inside the bottom sticker frame
    if (assets.frontSource) {
      const processed = config.frontImage.alphaLevels.enabled
        ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
        : assets.frontSource;
      const charCanvas = createCanvas(W, H);
      const cCtx = charCanvas.getContext('2d')!;
      drawStickerPortrait(cCtx, processed, config.frontImage, W, H);
      if (config.frontImage.mask?.enabled) {
        applyPortraitMaskInPlace(charCanvas, config.frontImage.mask);
      }
      if (assets.floppyStickerMaskImg) {
        cCtx.globalCompositeOperation = 'destination-in';
        cCtx.drawImage(assets.floppyStickerMaskImg, 0, 0, W, H);
        cCtx.globalCompositeOperation = 'source-over';
      }
      ctx.drawImage(charCanvas, 0, 0);
    }

    // 4b. Front shutter dynamic diagonal gradient (#ffffff -> floppyShutterColor) clipped to shutter mask
    if (assets.floppyFrontShutterMaskImg) {
      const shCanvas = createCanvas(W, H);
      const shCtx = shCanvas.getContext('2d')!;
      const grad = shCtx.createLinearGradient(553.4 * px, 6.5 * py, 1635.0 * px, 795.9 * py);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(1, colShutter);
      shCtx.fillStyle = grad;
      shCtx.fillRect(0, 0, W, H);
      shCtx.globalCompositeOperation = 'destination-in';
      shCtx.drawImage(assets.floppyFrontShutterMaskImg, 0, 0, W, H);
      ctx.drawImage(shCanvas, 0, 0);
    }

    // 4c. Front shell & shutter static deco (arrows, HD, ticks, STAFF, © HYPERGRYPH, fixed barcode, RHODES ISLAND INC., shutter logos & Rhodes watermark)
    if (assets.floppyFrontOverlayImg) {
      ctx.drawImage(assets.floppyFrontOverlayImg, 0, 0, W, H);
    }

    // 4d. Dynamic white handwritten signature (`Northwell`, preserves case, independent x/y/scale)
    // Exact AI matrix: 48.8341 10.7445 -10.7445 48.8341 121.7029 73.2266 Tm
    const sigText = (config.cardSignature || config.characterName || 'Mon3tr').trim();
    if (sigText) {
      const sig = config.floppyFrontSig || { x: 0, y: 0, scale: 1 };
      const fontSize = Math.hypot(48.8341, 10.7445) * sy * (sig.scale || 1);
      const angle = -Math.atan2(10.7445, 48.8341);
      const anchorX = 121.7029 * sx + sig.x * px;
      const anchorY = (H_PT - 73.2266) * sy + sig.y * py;
      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.rotate(angle);
      ctx.fillStyle = '#ffffff';
      ctx.font = `400 ${fontSize}px "Northwell", cursive`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(sigText, 0, 0);
      ctx.restore();
    }
  }

  const textWhite = createCanvas(W, H);

  return {
    whiteInkBack,
    back,
    character,
    textColor,
    textWhite,
  };
}

/**
 * Renders the 4441 x 2315 dual-card promo (left = front, right = back) clipped to exact `软盘挂件 刀线.ai`.
 */
export function renderFloppyPromoCanvas(
  front: HTMLCanvasElement,
  backUnmirrored: HTMLCanvasElement,
  config: CardConfig
): HTMLCanvasElement {
  const W = 2220;
  const H = 2315;
  const PW = 4441;
  const PH = 2315;
  const sx = W / W_PT;
  const sy = H / H_PT;

  const promo = createCanvas(PW, PH);
  const ctx = promo.getContext('2d')!;
  ctx.fillStyle = config.promoBgColor || '#282828';
  ctx.fillRect(0, 0, PW, PH);

  const tmpl = TEMPLATES.floppy;

  const traceLoop = (c: CanvasRenderingContext2D, loop: Array<[number, number]>, offsetX: number, mirror: boolean) => {
    if (!loop.length) return;
    for (let i = 0; i < loop.length; i++) {
      const [ptX, ptY] = loop[i];
      const cx = offsetX + (mirror ? (W_PT - ptX) * sx : ptX * sx);
      const cy = (H_PT - ptY) * sy;
      if (i === 0) c.moveTo(cx, cy);
      else c.lineTo(cx, cy);
    }
    c.closePath();
  };

  const drawClippedCard = (src: HTMLCanvasElement, offsetX: number, mirror: boolean) => {
    ctx.save();
    ctx.beginPath();
    traceLoop(ctx, tmpl.outer, offsetX, mirror);
    for (const hLoop of tmpl.holes) {
      traceLoop(ctx, hLoop, offsetX, mirror);
    }
    ctx.clip('evenodd');
    // Dark recessed acrylic base visible through the transparent back shutter windows
    ctx.fillStyle = '#333638';
    ctx.fillRect(offsetX, 0, W, H);
    ctx.drawImage(src, offsetX, 0, W, H);
    // Subtle diagonal acrylic sheen matching `Mon3rt-软盘挂件-宣传图.psd`
    const sheen = ctx.createLinearGradient(offsetX, 0, offsetX + W, H);
    sheen.addColorStop(0.0, 'rgba(255,255,255,0.08)');
    sheen.addColorStop(0.35, 'rgba(255,255,255,0.0)');
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.06)');
    sheen.addColorStop(1.0, 'rgba(0,0,0,0.04)');
    ctx.fillStyle = sheen;
    ctx.fillRect(offsetX, 0, W, H);
    ctx.restore();
  };

  drawClippedCard(front, 0, false);
  drawClippedCard(backUnmirrored, 2221, true);
  return promo;
}
