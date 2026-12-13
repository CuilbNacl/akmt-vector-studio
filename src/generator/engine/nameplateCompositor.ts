import { getProcessedFrontCanvas } from './alphaLevels';
import { findCustomFaction, findCustomSubClassIcon, loadCustomFactionImage } from './customLibrary';
import { applyPortraitMaskInPlace } from './maskEngine';
import BRANCH_ICONS from '../templates/branchIcons.json';
import FACTION_LOGOS from '../templates/factions.json';
import { cardHeight, cardWidth, CardConfig, ImageTransform, LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded, renderSvgToCanvas } from './vectorRenderer';

const W_PT = 253.984;
const H_PT = 164.409;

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

function fontStack(family: string): string {
  const clean = (family || 'MiSansVF').trim();
  return `"${clean}", "MiSansVF", "MiSans", "Microsoft YaHei", sans-serif`;
}

const imgCache = new Map<string, HTMLImageElement>();
async function loadCachedImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return null;
  const cached = imgCache.get(src);
  if (cached) return cached;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = src;
    });
    imgCache.set(src, img);
    return img;
  } catch {
    return null;
  }
}

function normalizeClassName(classText: string): string {
  const cls = (classText || 'GUARD').trim().toUpperCase();
  if (cls === 'SUPPORT' || cls === 'SUPPORTER') return 'SUPPORTER';
  const valid = ['SNIPER', 'CASTER', 'SPECIALIST', 'VANGUARD', 'MEDIC', 'DEFENDER', 'SUPPORTER', 'GUARD'];
  return valid.includes(cls) ? cls : 'GUARD';
}

function resolveBranchIconSrc(subClass: string): string | null {
  const key = (subClass || '').trim().toUpperCase();
  if (!key) return null;
  // 1. User-uploaded custom branch icon takes priority
  const custom = findCustomSubClassIcon(key);
  if (custom) return custom;
  // 2. Exact match in built-in 65 branch SVGs
  const map = BRANCH_ICONS as Record<string, string>;
  if (map[key]) return map[key];
  // 3. Common Arknights EN aliases
  if (key === 'JUGGERNAUT' && map['JUGGERNAUT DEFENDER']) return map['JUGGERNAUT DEFENDER'];
  if (key === 'AMBUSHER' && map['STALKER']) return map['STALKER'];
  return null;
}

function drawTintedImage(
  ctx: CanvasRenderingContext2D,
  src: HTMLImageElement | HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  color: string
) {
  const off = createCanvas(Math.max(1, Math.round(dw)), Math.max(1, Math.round(dh)));
  const oCtx = off.getContext('2d')!;
  oCtx.drawImage(src, 0, 0, off.width, off.height);
  oCtx.globalCompositeOperation = 'source-in';
  oCtx.fillStyle = color;
  oCtx.fillRect(0, 0, off.width, off.height);
  ctx.drawImage(off, dx, dy, dw, dh);
}

function getBgImage(config: CardConfig, assets: LoadedAssets): HTMLImageElement {
  const v = config.nameplateBgVariant || 1;
  if (v === 2 && assets.nameplateBg2Img) return assets.nameplateBg2Img;
  if (v === 3 && assets.nameplateBg3Img) return assets.nameplateBg3Img;
  return assets.nameplateBg1Img;
}

export function drawFrontPortraitInFrame(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  transform: ImageTransform,
  W: number,
  H: number
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;
  const px = W / 2117;
  const py = H / 1370;
  // Default fit inside left portrait zone (x=214..875, height=1370, head can poke above y=260)
  const frameCx = 544 * px;
  const baseScale = (H * 0.96) / sh;
  const finalScale = baseScale * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = frameCx - dw / 2 + transform.x * px;
  const dy = H - dh + transform.y * py;
  ctx.drawImage(source, dx, dy, dw, dh);
}

function drawBackPortrait(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  transform: ImageTransform,
  W: number,
  H: number
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;
  const px = W / 2117;
  const py = H / 1370;
  // Default fit covering right/bottom L-shape area
  const baseScale = (H * 0.95) / sh;
  const finalScale = baseScale * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = W * 0.72 - dw / 2 + transform.x * px;
  const dy = (H - dh) / 2 + transform.y * py;
  ctx.drawImage(source, dx, dy, dw, dh);
}

export async function renderNameplateBackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const primary = config.nameplatePrimaryColor || '#5b9028';
  const secondary = config.nameplateSecondaryColor || '#a1e01a';

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;

  // 1. Background texture
  const bg = getBgImage(config, assets);
  if (bg) {
    ctx.drawImage(bg, 0, 0, W, H);
  } else {
    ctx.fillStyle = '#f2f3f5';
    ctx.fillRect(0, 0, W, H);
  }

  // 2. L-shaped chamfered `背面限制框` base block in independent back block color (visible even without back portrait, matching PSD!)
  if (assets.nameplateBackClipImg) {
    const backBlockCol = config.nameplateBackBlockColor || '#5b9028';
    drawTintedImage(ctx, assets.nameplateBackClipImg, 0, 0, W, H, backBlockCol);
  }

  // 3. Back portrait clipped by exact PSD `背面限制框` (`nameplate-back-clip.png`) — strictly independent upload (never falls back to frontSource)
  const backSrc = assets.backSource;
  if (backSrc) {
    const portCanvas = createCanvas(W, H);
    const pCtx = portCanvas.getContext('2d')!;
    drawBackPortrait(pCtx, backSrc, config.backImage, W, H);
    if (assets.nameplateBackClipImg) {
      pCtx.globalCompositeOperation = 'destination-in';
      pCtx.drawImage(assets.nameplateBackClipImg, 0, 0, W, H);
      pCtx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(portCanvas, 0, 0);
  }

  // 4. Static back vector deco (`明日方舟` logo, bottom white bar, diagonal stripes, copyright)
  if (assets.nameplateBackDecoSvg) {
    const deco = await renderSvgToCanvas(assets.nameplateBackDecoSvg, primary, secondary, '#000000', W, H);
    ctx.drawImage(deco, 0, 0);
  }

  return canvas;
}

export async function renderNameplatePrintLayers(
  config: CardConfig,
  assets: LoadedAssets
): Promise<PrintLayersResult> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const sx = W / W_PT;
  const sy = H / H_PT;
  const px = W / 2117;
  const py = H / 1370;
  const primary = config.nameplatePrimaryColor || '#5b9028';
  const secondary = config.nameplateSecondaryColor || '#a1e01a';

  // ---- 1. 背面 (mirrored for printing) ----
  const backUnmirrored = await renderNameplateBackUnmirrored(config, assets);
  const back = mirrorCanvasX(backUnmirrored);
  const whiteInkBack = createCanvas(W, H); // Not exported for 3-layer nameplate

  // ---- 2. 背景层 (stored in `textColor` for 3-layer PSD export) ----
  const textColor = createCanvas(W, H);
  {
    const ctx = textColor.getContext('2d')!;
    const bg = getBgImage(config, assets);
    if (bg) {
      ctx.drawImage(bg, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#f2f3f5';
      ctx.fillRect(0, 0, W, H);
    }

    // Semi-transparent Faction Logo watermark behind top-right info zone (sized to match source PSD ~1040x580 px)
    {
      const logoCx = 1465 * px + config.logo.x * px;
      const logoCy = 505 * py + config.logo.y * py;
      const maxBoxW = 1040 * px * config.logo.scale;
      const maxBoxH = 600 * py * config.logo.scale;
      const sel = config.cardFactionLogo && config.cardFactionLogo !== 'rhodes-default' ? config.cardFactionLogo : 'faction-37';

      ctx.save();
      ctx.beginPath();
      ctx.rect(875 * px, 0, W - 875 * px, 784 * py);
      ctx.clip();
      ctx.globalAlpha = 0.16;

      if (sel === 'custom' && assets.customLogoSource) {
        const src = assets.customLogoSource;
        const sw = src.naturalWidth || src.width;
        const sh = src.naturalHeight || src.height;
        if (sw && sh) {
          const fit = Math.min(maxBoxW / sw, maxBoxH / sh);
          const dw = sw * fit;
          const dh = sh * fit;
          if (config.logo.tintImage) {
            drawTintedImage(ctx, src, logoCx - dw / 2, logoCy - dh / 2, dw, dh, '#4b5563');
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
          const fit = Math.min(maxBoxW / sw, maxBoxH / sh);
          const dw = sw * fit;
          const dh = sh * fit;
          drawTintedImage(ctx, fImg, logoCx - dw / 2, logoCy - dh / 2, dw, dh, '#4b5563');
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
          drawTintedImage(ctx, fImg, logoCx - dw / 2, logoCy - dh / 2, dw, dh, '#4b5563');
        }
      } else if (assets.eliteBackRhodesImg) {
        // Use full-bleed 510x510 triangle Rhodes Island emblem so 100% scale fills the watermark zone cleanly
        const size = maxBoxH;
        drawTintedImage(ctx, assets.eliteBackRhodesImg, logoCx - size / 2, logoCy - size / 2, size, size, '#4b5563');
      }
      ctx.restore();
    }

    // Front background deco (`明日方舟` logo, right vertical bar, notches, © HYPERGRYPH, bottom-right stripes)
    if (assets.nameplateFrontBgDecoSvg) {
      const bgDeco = await renderSvgToCanvas(assets.nameplateFrontBgDecoSvg, primary, secondary, '#000000', W, H);
      ctx.drawImage(bgDeco, 0, 0);
    }
  }

  // ---- 3. 文字人物层 (stored in `character` for 3-layer PSD export) ----
  const character = createCanvas(W, H);
  {
    const ctx = character.getContext('2d')!;

    if (typeof document !== 'undefined' && document.fonts) {
      try {
        await document.fonts.load('ultra-condensed 800 120px "AcuminVariableConcept"');
      } catch {
        // ignore
      }
    }

    // 3a. Front fg deco (black bar, divider, 3 primary squares, RHODES ISLAND, Morse/chevrons, bottom black stripes)
    if (assets.nameplateFrontFgDecoSvg) {
      const fgDeco = await renderSvgToCanvas(assets.nameplateFrontFgDecoSvg, primary, secondary, '#ffffff', W, H);
      ctx.drawImage(fgDeco, 0, 0);
    }

    // 3a-2. Left chamfered `人物框` (`[214..875, 260..1370]`, 45° chamfer top-left `(307,260)-(214,353)`)
    // Placed ABOVE the black bar so the black bar cleanly terminates at x=214 and x=875, matching official PSD!
    ctx.save();
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.moveTo(307 * px, 260 * py);
    ctx.lineTo(875 * px, 260 * py);
    ctx.lineTo(875 * px, H);
    ctx.lineTo(214 * px, H);
    ctx.lineTo(214 * px, 353 * py);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 3b. Front character portrait: use custom Pen Mask if enabled, otherwise default frame clip x=214..875
    if (assets.frontSource) {
      const processed = getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels);
      const defaultFrame = { x: 214 * px, y: 0, w: (875 - 214) * px, h: H };
      if (config.frontImage.mask?.enabled) {
        const portLayer = createCanvas(W, H);
        drawFrontPortraitInFrame(portLayer.getContext('2d')!, processed, config.frontImage, W, H);
        applyPortraitMaskInPlace(portLayer, config.frontImage.mask, defaultFrame);
        ctx.drawImage(portLayer, 0, 0);
      } else {
        ctx.save();
        ctx.beginPath();
        ctx.rect(defaultFrame.x, defaultFrame.y, defaultFrame.w, defaultFrame.h);
        ctx.clip();
        drawFrontPortraitInFrame(ctx, processed, config.frontImage, W, H);
        ctx.restore();
      }
    }

    // 3c. `< ARKNIGHTS >` and `OPERATOR` on black bar (exact AI coords, secondary color)
    const metaFont = fontStack(config.fontFamily);
    ctx.save();
    ctx.fillStyle = secondary;
    ctx.font = `700 ${3.7057 * sy}px ${metaFont}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('< ARKNIGHTS >', 118.0942 * sx, (H_PT - 59.1992) * sy);
    ctx.fillText('OPERATOR', (118.0942 + 0.141 * 3.7057) * sx, (H_PT - (59.1992 - 9.021 * 3.7057)) * sy);
    ctx.restore();

    // 3d. Large Class Icon box (exact AI box: pt=[225.90, 124.45 .. 240.07, 138.63])
    // Crops exact square (32.879..52.722, 246.204..266.047 pt) from pass1-class-{CLASS}.svg (which already has the icon punched out!)
    {
      const bx = 225.9 * sx;
      const by = 124.45 * sy;
      const bw = (240.07 - 225.9) * sx;
      const bh = (138.63 - 124.45) * sy;

      const cls = normalizeClassName(config.classText);
      const clsImg = await loadCachedImage(`./templates/pass1-class-${cls}.svg`);
      if (clsImg) {
        const iw = clsImg.naturalWidth || 1275;
        const ih = clsImg.naturalHeight || 2457;
        const srcX = (32.879 / 153.071) * iw;
        const srcY = (246.204 / 294.803) * ih;
        const srcW = ((52.722 - 32.879) / 153.071) * iw;
        const srcH = ((266.047 - 246.204) / 294.803) * ih;

        const off = createCanvas(Math.max(1, Math.round(bw)), Math.max(1, Math.round(bh)));
        const oCtx = off.getContext('2d')!;
        oCtx.drawImage(clsImg, srcX, srcY, srcW, srcH, 0, 0, off.width, off.height);
        oCtx.globalCompositeOperation = 'source-in';
        oCtx.fillStyle = secondary;
        oCtx.fillRect(0, 0, off.width, off.height);
        ctx.drawImage(off, bx, by, bw, bh);
      } else {
        ctx.fillStyle = secondary;
        ctx.fillRect(bx, by, bw, bh);
      }
    }

    // 3e. `CODE NAME` / `POST` / `BRANCH` labels (exact AI coords, primary color)
    ctx.save();
    ctx.fillStyle = primary;
    ctx.font = `500 ${4.6463 * sy}px ${metaFont}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const lblX = 126.4307 * sx;
    const lblY1 = (H_PT - 112.6909) * sy;
    const lblY2 = (H_PT - (112.6909 - 3.023 * 4.6463)) * sy;
    const lblY3 = (H_PT - (112.6909 - (3.023 + 2.962) * 4.6463)) * sy;
    ctx.fillText('CODE NAME', lblX, lblY1);
    ctx.fillText('POST', (126.4307 + 0.055 * 4.6463) * sx, lblY2);
    ctx.fillText('BRANCH', lblX, lblY3);
    ctx.restore();

    // 3f. Dynamic values (`TOGAWA SAKIKO`, `AVE MUJICA`, `LORD`) + dynamic Branch small icon
    const engFull = (config.englishName || 'MON3TR').trim().toUpperCase();
    const postVal = (config.cardTag || 'RHODES ISLAND').trim().toUpperCase();
    const branchVal = (config.cardSubClass || 'CHAIN MEDIC').trim().toUpperCase();
    const acuminFam = `"AcuminVariableConcept", "Acumin Variable Concept", "BebasNeueBold", ${metaFont}`;

    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const valX = 162.7573 * sx;
    const valSize = 8 * sy;
    const maxValW = (232 - 162.7573) * sx;
    const valY1 = (H_PT - 111.7124) * sy;
    const valY2 = (H_PT - (111.7124 - 1.755 * 8)) * sy;
    const valY3 = (H_PT - (111.7124 - (1.755 + 1.721) * 8)) * sy;

    const drawFitValue = (txt: string, y: number, maxW: number): number => {
      let sz = valSize;
      ctx.font = `ultra-condensed 800 ${sz}px ${acuminFam}`;
      const w = ctx.measureText(txt).width;
      if (w > maxW && w > 0) {
        sz *= maxW / w;
        ctx.font = `ultra-condensed 800 ${sz}px ${acuminFam}`;
      }
      ctx.fillText(txt, valX, y);
      return ctx.measureText(txt).width;
    };

    drawFitValue(engFull, valY1, maxValW);
    drawFitValue(postVal, valY2, maxValW);
    const branchIconSrc = resolveBranchIconSrc(branchVal);
    const branchIconSize = 7.08 * sy;
    const branchMaxW = branchIconSrc ? maxValW - branchIconSize - 4 * sx : maxValW;
    const branchW = drawFitValue(branchVal, valY3, branchMaxW);
    ctx.restore();

    if (branchIconSrc) {
      const bImg = await loadCachedImage(branchIconSrc);
      if (bImg) {
        const iconX = valX + branchW + 3.2 * sx;
        const iconY = valY3 - branchIconSize * 0.88;
        drawTintedImage(ctx, bImg, iconX, iconY, branchIconSize, branchIconSize, primary);
      }
    }

    // 3g. Left huge vertical 2-line English name (both lines independently editable: text, x, y, scale, color!)
    const l1 = config.nameplateLine1 || { text: engFull, x: 0, y: 0, scale: 1, color: primary };
    const l2 = config.nameplateLine2 || { text: '', x: 0, y: 0, scale: 1, color: primary };
    const line1Text = (l1.text ?? '').trim().toUpperCase();
    const line2Text = (l2.text ?? '').trim().toUpperCase();

    const drawVerticalNameLine = (
      txt: string,
      baseXPt: number,
      baseYPt: number,
      cfg: { x: number; y: number; scale: number; color: string }
    ) => {
      if (!txt) return;
      const sz = 30.372 * sy * (cfg.scale || 1);
      ctx.save();
      ctx.translate(baseXPt * sx + cfg.x * px, (H_PT - baseYPt) * sy + cfg.y * py);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = cfg.color || primary;
      ctx.font = `ultra-condensed 800 ${sz}px ${acuminFam}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(txt, 0, 0);
      ctx.restore();
    };

    const l1BaseX = line2Text ? 12.66 : 24.0;
    const l1BaseY = line2Text ? 117.2 : 112.0;
    const l2BaseX = 35.89;
    const l2BaseY = 76.0;
    if (line1Text) drawVerticalNameLine(line1Text, l1BaseX, l1BaseY, l1);
    if (line2Text) drawVerticalNameLine(line2Text, l2BaseX, l2BaseY, l2);
  }

  // Empty textWhite canvas (all front foreground lives in `character` = `文字人物层` for exact 3-layer PSD)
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
 * Renders the 2117 x 2740 dual-card promo (top = front, bottom = back) with optional top lanyard hole.
 */
export function renderNameplatePromoCanvas(
  front: HTMLCanvasElement,
  backUnmirrored: HTMLCanvasElement,
  config: CardConfig
): HTMLCanvasElement {
  const W = 2117;
  const H = 1370;
  const PW = 2117;
  const PH = 2740;
  const sx = W / W_PT;
  const sy = H / H_PT;

  const promo = createCanvas(PW, PH);
  const ctx = promo.getContext('2d')!;
  ctx.fillStyle = config.promoBgColor || '#282828';
  ctx.fillRect(0, 0, PW, PH);

  const traceCardShape = (c: CanvasRenderingContext2D, offsetY: number) => {
    const x0 = 5.67 * sx;
    const y0 = offsetY + (H_PT - 158.74) * sy;
    const w = (248.315 - 5.67) * sx;
    const h = (158.74 - 5.669) * sy;
    const r = 9.014 * sx;

    c.beginPath();
    c.moveTo(x0 + r, y0);
    c.lineTo(x0 + w - r, y0);
    c.arcTo(x0 + w, y0, x0 + w, y0 + r, r);
    c.lineTo(x0 + w, y0 + h - r);
    c.arcTo(x0 + w, y0 + h, x0 + w - r, y0 + h, r);
    c.lineTo(x0 + r, y0 + h);
    c.arcTo(x0, y0 + h, x0, y0 + h - r, r);
    c.lineTo(x0, y0 + r);
    c.arcTo(x0, y0, x0 + r, y0, r);
    c.closePath();

    if (config.nameplateHasHole !== false) {
      // Counter-clockwise capsule lanyard slot for even-odd punchout
      const hxL = 99.2127 * sx;
      const hxR = 154.7717 * sx;
      const hcy = offsetY + (H_PT - 148.6515) * sy;
      const hr = 4.819 * sx;
      c.moveTo(hxL, hcy - hr);
      c.arc(hxL, hcy, hr, -Math.PI / 2, Math.PI / 2, true);
      c.lineTo(hxR, hcy + hr);
      c.arc(hxR, hcy, hr, Math.PI / 2, -Math.PI / 2, true);
      c.closePath();
    }
  };

  const drawClippedCard = (src: HTMLCanvasElement, offsetY: number) => {
    ctx.save();
    traceCardShape(ctx, offsetY);
    ctx.clip('evenodd');
    ctx.drawImage(src, 0, offsetY, W, H);
    // Subtle diagonal acrylic sheen
    const sheen = ctx.createLinearGradient(0, offsetY, W, offsetY + H);
    sheen.addColorStop(0.0, 'rgba(255,255,255,0.08)');
    sheen.addColorStop(0.35, 'rgba(255,255,255,0.0)');
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.06)');
    sheen.addColorStop(1.0, 'rgba(0,0,0,0.04)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, offsetY, W, H);
    ctx.restore();
  };

  drawClippedCard(front, 0);
  drawClippedCard(backUnmirrored, H);
  return promo;
}
