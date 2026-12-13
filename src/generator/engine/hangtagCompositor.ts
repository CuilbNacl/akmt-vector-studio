import { getProcessedFrontCanvas } from './alphaLevels';
import { applyPortraitMaskInPlace } from './maskEngine';
import OUTFIT_BRANDS from '../templates/outfitBrands.json';
import { HANGTAG_ARTBOARD, TEMPLATES } from './templates';
import { cardHeight, cardWidth, CardConfig, ImageTransform, LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded } from './vectorRenderer';

const W_PT = HANGTAG_ARTBOARD.w; // 252.283
const H_PT = HANGTAG_ARTBOARD.h; // 294.803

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
  const baseScale = Math.max(W / sw, H / sh);
  const finalScale = baseScale * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = (W - dw) / 2 + transform.x;
  const dy = (H - dh) / 2 + transform.y;
  ctx.drawImage(source, dx, dy, dw, dh);
}

function drawMultilineBlock(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: string,
  x: number,
  labelY: number,
  valueY: number,
  _labelSize: number,
  valueSize: number,
  labelFont: string,
  valueFont: string
) {
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = labelFont;
  ctx.fillText(label, x, labelY);

  const lines = (value || '').split(/\r?\n/);
  const lineStep = valueSize * 1.24;
  ctx.font = valueFont;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (ln) ctx.fillText(ln, x, valueY + i * lineStep);
  }
}

export async function renderHangtagBackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 2102;
  const py = H / 2457;
  const colTop = config.colorTop || '#0eb1f4';
  const colBackBot = config.hangtagBackGradBottom || '#ffffff';
  const backInk = config.hangtagBackInkColor || '#000000';

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;

  // 1. Vertical linear gradient (`图层 1`: top theme color -> bottom white / custom)
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, colTop);
  grad.addColorStop(1, colBackBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 2. Front portrait synced directly (no mirror) blended in `soft-light` (100% opacity)
  if (assets.frontSource) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    drawFullBleedPortrait(ctx, assets.frontSource, config.frontImage, W, H);
    ctx.restore();
  }

  // 3. Subtle full-card grid overlay (`矢量智能对象3`)
  if (assets.hangtagBackGridImg) {
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.drawImage(assets.hangtagBackGridImg, 0, 0, W, H);
    ctx.restore();
  }

  // 4. Static back editorial typography (`矢量智能对象2`, tintable to pure black or pure white)
  if (assets.hangtagBackStaticImg) {
    if (backInk === '#000000') {
      ctx.drawImage(assets.hangtagBackStaticImg, 0, 0, W, H);
    } else {
      drawTintedImage(ctx, assets.hangtagBackStaticImg, 0, 0, W, H, backInk);
    }
  }

  // 5. Dynamic Outfit Brand Logo (24 built-in SVGs or custom uploaded SVG/PNG, adjustable x/y/scale, tinted to backInk)
  const bt = config.hangtagBrandTransform || { x: 0, y: 0, scale: 1 };
  const logoCx = 1102 * px + bt.x * px;
  const logoCy = 1835 * py + bt.y * py;
  const maxBoxW = 680 * px * (bt.scale || 1);
  const maxBoxH = 340 * py * (bt.scale || 1);
  const sel = config.hangtagBrandLogo || 'brand-14';

  let brandImg: HTMLImageElement | null = null;
  let bw = 0;
  let bh = 0;
  if (sel === 'custom' && assets.customBrandLogoSource) {
    brandImg = assets.customBrandLogoSource;
    bw = brandImg.naturalWidth || brandImg.width;
    bh = brandImg.naturalHeight || brandImg.height;
  } else {
    const entry = OUTFIT_BRANDS.find((b) => b.id === sel) || OUTFIT_BRANDS[0];
    if (entry) {
      brandImg = await loadCachedImage(entry.file);
      bw = entry.w || brandImg?.naturalWidth || 400;
      bh = entry.h || brandImg?.naturalHeight || 120;
    }
  }

  if (brandImg && bw > 0 && bh > 0) {
    const fit = Math.min(maxBoxW / bw, maxBoxH / bh);
    const dw = bw * fit;
    const dh = bh * fit;
    drawTintedImage(ctx, brandImg, logoCx - dw / 2, logoCy - dh / 2, dw, dh, backInk);
  }

  return canvas;
}

export async function renderHangtagPrintLayers(
  config: CardConfig,
  assets: LoadedAssets,
  frontOnly = false
): Promise<PrintLayersResult> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 2102;
  const py = H / 2457;
  const sx = W / W_PT;
  const sy = H / H_PT;

  const colTop = config.colorTop || '#0eb1f4';
  const colFrontBot = config.solidColorMode ? colTop : config.colorBottom || '#5066a0';

  // ---- 1. 背面 (horizontally mirrored for printing; skipped during front-only preview) ----
  const back = frontOnly ? createCanvas(1, 1) : mirrorCanvasX(await renderHangtagBackUnmirrored(config, assets));
  const whiteInkBack = createCanvas(1, 1); // 3-layer PSD (no whiteInkBack)

  // ---- 2. 人物层 (`图层 2` gradient backdrop + full-bleed front portrait) ----
  const character = createCanvas(W, H);
  {
    const ctx = character.getContext('2d')!;
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, colTop);
    bgGrad.addColorStop(1, colFrontBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    if (assets.frontSource) {
      const processed = config.frontImage.alphaLevels.enabled
        ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
        : assets.frontSource;
      const portCanvas = createCanvas(W, H);
      drawFullBleedPortrait(portCanvas.getContext('2d')!, processed, config.frontImage, W, H);
      if (config.frontImage.mask?.enabled) {
        applyPortraitMaskInPlace(portCanvas, config.frontImage.mask);
      }
      ctx.drawImage(portCanvas, 0, 0);
    }
  }

  // ---- 3. 文字层 (pure white `#ffffff` static frame + dynamic operator/skin/BRAND/THEME/KEYWORDS) ----
  const textWhite = createCanvas(W, H);
  {
    const ctx = textWhite.getContext('2d')!;
    if (assets.hangtagFrontStaticImg) {
      ctx.drawImage(assets.hangtagFrontStaticImg, 0, 0, W, H);
    }

    const opName = (config.characterName || '结城理').trim();
    const skinName = (config.hangtagSkinName || '见证荣光').trim();
    const brandVal = config.hangtagBrand ?? 'CROSSOVER';
    const themeVal = config.hangtagTheme ?? '女神异闻录3\nRELOAD';
    const keywordsVal = config.hangtagKeywords ?? 'FRIENDSHIP';
    const layoutMode = config.hangtagLayoutMode || '3col';

    const cjkFont = `"MiSansVF", "MiSans", "Microsoft YaHei", sans-serif`;
    const latinFont = `"GilroyExtraBold", "MiSansVF", "Microsoft YaHei", sans-serif`;

    // 3a. Operator name + Skin title + 45° white slash
    const opX = 42.52 * sx;
    const opY = (H_PT - 86.2236) * sy; // ~1738 px
    const opSize = 6.8356 * sy; // ~57 px
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `500 ${opSize}px ${cjkFont}`;
    ctx.fillText(opName, opX, opY);

    const skinSize = 11.4 * sy; // ~95 px
    const skinY = opY + 114 * py;
    ctx.font = `800 ${skinSize}px ${cjkFont}`;
    const skinW = ctx.measureText(skinName).width;
    const lastChar = skinName.length > 0 ? skinName[skinName.length - 1] : '';
    const lastCharW = lastChar ? ctx.measureText(lastChar).width : skinSize;

    // 45° diagonal slash passing through the bottom-right ~1/3 of the last character
    // Anchor point on the slash right where it slices the bottom-right corner of the last char
    const cutX = opX + Math.max(skinSize * 0.5, skinW - lastCharW * 0.34);
    const cutY = skinY - skinSize * 0.14;
    const slashHalfLen = 122 * py;
    const slashX1 = cutX + slashHalfLen;
    const slashY1 = cutY - slashHalfLen;
    const slashX2 = cutX - slashHalfLen;
    const slashY2 = cutY + slashHalfLen;

    // Draw skin title onto temp canvas and apply 45° inverted mask (`destination-out` on bottom-right side of slash)
    if (skinName) {
      const skinCanvas = createCanvas(W, H);
      const sCtx = skinCanvas.getContext('2d')!;
      sCtx.fillStyle = '#ffffff';
      sCtx.textAlign = 'left';
      sCtx.textBaseline = 'alphabetic';
      sCtx.font = `800 ${skinSize}px ${cjkFont}`;
      sCtx.fillText(skinName, opX, skinY);

      // Mask out everything on the bottom-right side of the 45° slash (exact Illustrator inverted opacity mask)
      sCtx.save();
      sCtx.globalCompositeOperation = 'destination-out';
      sCtx.beginPath();
      // Line equation: x + y = cutX + cutY; bottom-right side is x + y >= cutX + cutY - tiny seam
      const maskShift = 4 * px;
      const mx1 = slashX1 + 260 * px;
      const my1 = slashY1 - 260 * py;
      const mx2 = slashX2 - 260 * px;
      const my2 = slashY2 + 260 * py;
      sCtx.moveTo(mx1 - maskShift, my1 - maskShift);
      sCtx.lineTo(mx2 - maskShift, my2 - maskShift);
      sCtx.lineTo(mx2 + 800 * px, my2 + 800 * py);
      sCtx.lineTo(mx1 + 800 * px, my1 + 800 * py);
      sCtx.closePath();
      sCtx.fill();
      sCtx.restore();

      ctx.drawImage(skinCanvas, 0, 0);
    }

    // 45° white diagonal slash sitting cleanly along the cut edge
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6 * px;
    ctx.beginPath();
    ctx.moveTo(slashX1, slashY1);
    ctx.lineTo(slashX2, slashY2);
    ctx.stroke();
    ctx.restore();

    const labelSize = 4.65 * sy; // ~38.7 px
    const valueSize = 7.9373 * sy; // ~66.1 px
    const labelFont = `800 ${labelSize}px ${latinFont}`;
    const valueFont = `800 ${valueSize}px ${latinFont}`;

    const measureBlockWidth = (label: string, val: string): number => {
      ctx.font = labelFont;
      let maxW = ctx.measureText(label).width;
      ctx.font = valueFont;
      for (const ln of (val || '').split(/\r?\n/)) {
        const w = ctx.measureText(ln).width;
        if (w > maxW) maxW = w;
      }
      return maxW;
    };

    if (layoutMode === 'brandTop') {
      // Mode B: `BRAND` moved to upper-right row, left-aligned strictly with lower-right `KEYWORDS`!
      const rightColX = 1068 * px;
      drawMultilineBlock(
        ctx,
        'BRAND',
        brandVal,
        rightColX,
        1732 * py,
        1812 * py,
        labelSize,
        valueSize,
        labelFont,
        valueFont
      );

      // Lower-left vertical divider bar + THEME
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(358 * px, 2024 * py, 5 * px, 110 * py);
      drawMultilineBlock(
        ctx,
        'THEME',
        themeVal,
        415 * px,
        (H_PT - 48.66) * sy,
        (H_PT - 40.0) * sy,
        labelSize,
        valueSize,
        labelFont,
        valueFont
      );

      // Lower-right vertical divider bar + KEYWORDS (left edge === rightColX === BRAND left edge!)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(1012 * px, 2024 * py, 5 * px, 110 * py);
      drawMultilineBlock(
        ctx,
        'KEYWORDS',
        keywordsVal,
        rightColX,
        (H_PT - 48.66) * sy,
        (H_PT - 40.0) * sy,
        labelSize,
        valueSize,
        labelFont,
        valueFont
      );
    } else {
      // Mode A: Standard 3-column layout with dynamic equal spacing across BRAND | THEME | KEYWORDS
      const labelY = (H_PT - 48.66) * sy;
      const valueY = (H_PT - 40.04) * sy;
      const leftX = 43.0 * sx; // ~358 px
      const rightEdge = 1939 * px; // aligned with `© HYPERGRYPH` right edge
      const divW = 5 * px;

      const w1 = measureBlockWidth('BRAND', brandVal);
      const w2 = measureBlockWidth('THEME', themeVal);
      const w3 = measureBlockWidth('KEYWORDS', keywordsVal);

      // 4 equal gaps: BRAND -> gap -> div1 -> gap -> THEME -> gap -> div2 -> gap -> KEYWORDS
      const minGap = 24 * px;
      const rawGap = (rightEdge - leftX - (w1 + w2 + w3) - 2 * divW) / 4;
      const gap = Math.max(minGap, rawGap);

      const x1 = leftX;
      const div1X = x1 + w1 + gap;
      const x2 = div1X + divW + gap;
      const div2X = x2 + w2 + gap;
      const x3 = div2X + divW + gap;

      drawMultilineBlock(ctx, 'BRAND', brandVal, x1, labelY, valueY, labelSize, valueSize, labelFont, valueFont);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(div1X, 2028 * py, divW, 102 * py);
      drawMultilineBlock(ctx, 'THEME', themeVal, x2, labelY, valueY, labelSize, valueSize, labelFont, valueFont);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(div2X, 2028 * py, divW, 102 * py);
      drawMultilineBlock(ctx, 'KEYWORDS', keywordsVal, x3, labelY, valueY, labelSize, valueSize, labelFont, valueFont);
    }
  }

  const textColor = createCanvas(1, 1);

  return {
    whiteInkBack,
    back,
    character,
    textColor,
    textWhite,
  };
}

/**
 * Renders the 4205 x 2457 dual-card promo (left = front, right = back) clipped to exact rounded hangtag contour + hanging hole.
 */
export function renderHangtagPromoCanvas(
  front: HTMLCanvasElement,
  backUnmirrored: HTMLCanvasElement,
  config: CardConfig
): HTMLCanvasElement {
  const W = 2102;
  const H = 2457;
  const PW = 4205;
  const PH = 2457;
  const sx = W / W_PT;
  const sy = H / H_PT;

  const promo = createCanvas(PW, PH);
  const ctx = promo.getContext('2d')!;
  ctx.fillStyle = config.promoBgColor || '#282828';
  ctx.fillRect(0, 0, PW, PH);

  const tmpl = TEMPLATES.hangtag;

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
    ctx.drawImage(src, offsetX, 0, W, H);
    // Subtle diagonal acrylic sheen matching `结城理-时装吊牌1-宣传图.psd`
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
  drawClippedCard(backUnmirrored, 2103, true);
  return promo;
}
