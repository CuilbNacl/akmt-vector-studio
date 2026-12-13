import { getProcessedFrontCanvas } from './alphaLevels';
import { cardHeight, cardWidth, CardConfig, ImageTransform, LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded, renderSvgToCanvas } from './vectorRenderer';

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function drawBadgePortrait(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  transform: ImageTransform,
  W: number,
  H: number
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;
  const finalScale = (H / sh) * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = (W - dw) / 2 + transform.x;
  const dy = (H - dh) / 2 + transform.y;
  ctx.drawImage(source, dx, dy, dw, dh);
}

const badgeClassIconCache = new Map<string, HTMLImageElement>();
function normalizeClass(classText: string): string {
  const cls = (classText || 'MEDIC').trim().toUpperCase();
  if (cls === 'SUPPORT' || cls === 'SUPPORTER') return 'SUPPORTER';
  const valid = ['SNIPER', 'CASTER', 'SPECIALIST', 'VANGUARD', 'MEDIC', 'DEFENDER', 'SUPPORTER', 'GUARD'];
  return valid.includes(cls) ? cls : 'MEDIC';
}

async function loadClassIconSvgImg(classText: string): Promise<HTMLImageElement | null> {
  const cls = normalizeClass(classText);
  const cached = badgeClassIconCache.get(cls);
  if (cached) return cached;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = `./templates/pass1-class-${cls}.svg`;
    });
    badgeClassIconCache.set(cls, img);
    return img;
  } catch {
    return null;
  }
}

async function ensureBadgeFontsLoaded() {
  await ensureFontsLoaded();
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.load('800 80px "GilroyExtraBold"');
    } catch {
      // ignore font load errors
    }
  }
}

/**
 * Measures CODENAME + optional Alter sub-name (`6pt` = 50px @ 600DPI, separated by one main-size space).
 */
function measureCodenameWithAlter(
  ctx: CanvasRenderingContext2D,
  fontFam: string,
  mainText: string,
  subText: string,
  mainSize: number,
  subSize: number
) {
  ctx.font = `800 ${mainSize}px ${fontFam}`;
  const wMain = ctx.measureText(mainText).width;
  if (!subText) return { totalW: wMain, wMain, wSpace: 0 };
  const wSpace = ctx.measureText(' ').width;
  ctx.font = `800 ${subSize}px ${fontFam}`;
  const wSub = ctx.measureText(subText).width;
  return { totalW: wMain + wSpace + wSub, wMain, wSpace };
}

/**
 * Renders the 4-layer Print PSD for `干员工牌` (`1370 × 2150` @ 600 DPI):
 *   1. `背面`: horizontally mirrored readable back (solid theme color + fixed grid/watermark + back vectors + 8-class icon + DATA NO. + CODENAME)
 *   2. `人物层`: front `bj` (white grid + vertical RHODES ISLAND) + front portrait
 *   3. `文字层-彩`: front right slant bar + black OPERATOR ROSTER bar + onboarding frame + bottom theme bar + dynamic divider bar
 *   4. `文字层-白`: front white `DATA NO.` + `CODENAME` (+ optional Alter sub-name; auto-stacks DATA NO. above CODENAME with horizontal divider when long)
 */
export async function renderBadgePrintLayers(
  config: CardConfig,
  assets: LoadedAssets
): Promise<PrintLayersResult> {
  await ensureBadgeFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1370;
  const py = H / 2150;
  const colTop = config.badgeThemeColor || '#6e9d41';
  const inkColor = config.badgeInkColor || '#000000';

  const dataNo = (config.badgeDataNo || 'R003').trim().toUpperCase();
  const codename = (config.englishName || 'MON3TR').trim().toUpperCase();
  const alterSub = (config.passAlterSubName || '').trim().toUpperCase();
  const fontFam = `"GilroyExtraBold", "Gilroy-ExtraBold", "MiSansVF", "Arial Black", sans-serif`;

  // ---- 1. 人物层: `bj` white grid background + portrait ----
  const character = createCanvas(W, H);
  {
    const ctx = character.getContext('2d')!;
    if (assets.badgeFrontBjImg) {
      ctx.drawImage(assets.badgeFrontBjImg, 0, 0, W, H);
    }
    if (assets.frontSource) {
      const src = config.frontImage.alphaLevels.enabled
        ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
        : assets.frontSource;
      drawBadgePortrait(ctx, src, config.frontImage, W, H);
    }
  }

  // Decide front side-by-side vs stacked layout (Figure 1):
  // Side-by-side CODENAME starts at x = 360 * px and must clear the right onboarding card at x = 1015 * px (available = 655 * px).
  // If an Alter sub-name is present OR CODENAME exceeds 640 * px, stack DATA NO. above CODENAME with a horizontal divider!
  const probeCtx = createCanvas(10, 10).getContext('2d')!;
  const baseMainSize = 80.4 * py * (config.textScale.englishName || 1); // 9.649 pt @ 600 DPI
  const baseSubSize = 50.0 * py * (config.textScale.englishName || 1);  // exact 6 pt @ 600 DPI
  const baseLabelSize = 29.36 * py; // 3.5232 pt @ 600 DPI
  const sideMeasure = measureCodenameWithAlter(probeCtx, fontFam, codename, alterSub, baseMainSize, baseSubSize);
  const useStacked = Boolean(alterSub) || sideMeasure.totalW > 640 * px;

  // ---- 2. 文字层-彩: Front vector frame + dynamic theme-colored divider (vertical or horizontal) ----
  const textColor = createCanvas(W, H);
  {
    const ctx = textColor.getContext('2d')!;
    if (assets.badgeFrontDecoSvg) {
      const deco = await renderSvgToCanvas(assets.badgeFrontDecoSvg, colTop, colTop, inkColor, W, H);
      ctx.drawImage(deco, 0, 0);
    }

    ctx.save();
    ctx.strokeStyle = colTop;
    ctx.lineWidth = 8.33 * px; // exact 1 pt @ 600 DPI
    ctx.lineCap = 'butt';
    ctx.beginPath();
    if (useStacked) {
      // Horizontal divider below DATA NO. (Figure 1)
      probeCtx.font = `800 ${baseMainSize}px ${fontFam}`;
      const dataW = probeCtx.measureText(dataNo).width;
      const lineW = Math.max(175 * px, dataW + 16 * px);
      const yLine = 1846 * py;
      ctx.moveTo(80.6 * px, yLine);
      ctx.lineTo(80.6 * px + lineW, yLine);
    } else {
      // Original vertical divider between DATA NO. and CODENAME (`x=37.948pt, y=228.67..239.702pt`)
      ctx.moveTo(316.2 * px, 1905.6 * py);
      ctx.lineTo(316.2 * px, 1997.5 * py);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ---- 3. 文字层-白: Front white `DATA NO.` + `CODENAME` (+ optional Alter sub-name) ----
  const textWhite = createCanvas(W, H);
  {
    const ctx = textWhite.getContext('2d')!;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    if (useStacked) {
      // Stacked layout (Figure 1): DATA NO. on top, horizontal divider in middle, CODENAME + Alter sub-name on bottom
      ctx.font = `800 ${baseLabelSize}px ${fontFam}`;
      ctx.fillText('DATA NO.', 83.7 * px, 1750 * py);
      ctx.font = `800 ${baseMainSize}px ${fontFam}`;
      ctx.fillText(dataNo, 80.6 * px, 1822 * py);

      ctx.font = `800 ${baseLabelSize}px ${fontFam}`;
      ctx.fillText('CODENAME', 83.7 * px, 1924 * py);

      const maxStackedW = 925 * px; // x=80.6 .. 1005, clears right onboarding card cleanly
      let mSize = baseMainSize;
      let sSize = baseSubSize;
      let m = measureCodenameWithAlter(ctx, fontFam, codename, alterSub, mSize, sSize);
      if (m.totalW > maxStackedW && m.totalW > 0) {
        const fit = maxStackedW / m.totalW;
        mSize *= fit;
        sSize *= fit;
        m = measureCodenameWithAlter(ctx, fontFam, codename, alterSub, mSize, sSize);
      }
      ctx.font = `800 ${mSize}px ${fontFam}`;
      ctx.fillText(codename, 80.6 * px, 1996.8 * py);
      if (alterSub) {
        ctx.font = `800 ${sSize}px ${fontFam}`;
        ctx.fillText(alterSub, 80.6 * px + m.wMain + m.wSpace, 1996.8 * py);
      }
    } else {
      // Exact AI side-by-side coordinates (164.409 x 257.953 pt -> 1370 x 2150 px)
      // DATA NO.: x=10.0435pt (83.7px), y=257.953-26.7671=231.186pt (1926.9px)
      // R003:     x=9.6758pt  (80.6px), y=257.953-18.3857=239.567pt (1996.8px)
      // CODENAME: x=43.5674pt (363.1px), y=1926.9px
      // MON3TR:   x=43.1997pt (360.0px), y=1996.8px
      ctx.font = `800 ${baseLabelSize}px ${fontFam}`;
      ctx.fillText('DATA NO.', 83.7 * px, 1926.9 * py);

      // Auto-fit DATA NO. if wider than divider column (~220px)
      let dSize = baseMainSize;
      ctx.font = `800 ${dSize}px ${fontFam}`;
      const dW = ctx.measureText(dataNo).width;
      if (dW > 220 * px && dW > 0) {
        dSize *= (220 * px) / dW;
        ctx.font = `800 ${dSize}px ${fontFam}`;
      }
      ctx.fillText(dataNo, 80.6 * px, 1996.8 * py);

      ctx.font = `800 ${baseLabelSize}px ${fontFam}`;
      ctx.fillText('CODENAME', 363.1 * px, 1926.9 * py);
      ctx.font = `800 ${baseMainSize}px ${fontFam}`;
      ctx.fillText(codename, 360.0 * px, 1996.8 * py);
    }

    ctx.restore();
  }

  // ---- 4. 背面 (印刷用水平镜像，满版实心，无背面白墨) ----
  const backReadable = await renderBadgeBackUnmirrored(config, assets);
  const back = createCanvas(W, H);
  {
    const ctx = back.getContext('2d')!;
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(backReadable, 0, 0);
  }

  const whiteInkBack = createCanvas(W, H); // Unused in 4-layer badge PSD; empty placeholder for PrintLayersResult
  return { whiteInkBack, back, character, textColor, textWhite };
}

export async function renderBadgeBackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureBadgeFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1370;
  const py = H / 2150;
  const colTop = config.badgeThemeColor || '#6e9d41';
  const inkColor = config.badgeInkColor || '#000000';

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;

  // 1. Solid theme color background
  ctx.fillStyle = colTop;
  ctx.fillRect(0, 0, W, H);

  // 2. Fixed grid & dark Rhodes Island rook watermark (`图层 3` from `Mon3tr-工牌.psd`)
  if (assets.badgeBackWatermarkImg) {
    ctx.drawImage(assets.badgeBackWatermarkImg, 0, 0, W, H);
  }

  // 3. Back vector elements (`矢量智能对象2.ai`)
  if (assets.badgeBackDecoSvg) {
    const newOpColor = config.badgeNewOpColor || '#ffffff';
    const logoColor = config.badgeLogoColor || '#000000';
    const patchedSvg = assets.badgeBackDecoSvg
      .replace(/\{\{BADGE_NEWOP_COLOR\}\}/g, newOpColor)
      .replace(/\{\{BADGE_LOGO_COLOR\}\}/g, logoColor);
    const deco = await renderSvgToCanvas(patchedSvg, colTop, colTop, inkColor, W, H);
    ctx.drawImage(deco, 0, 0);
  }

  // 4. Dynamic 8-class icon box (`[18.662, 165.985, 30.080, 177.385]` -> `155.5, 1383.2, 95.15, 95.0 px`)
  // Cutout is transparent so back theme color shows through naturally!
  const classImg = await loadClassIconSvgImg(config.classText || 'MEDIC');
  if (classImg) {
    const iconBox = createCanvas(166, 166);
    const iCtx = iconBox.getContext('2d')!;
    iCtx.drawImage(classImg, 274, 2052, 165, 165, 0, 0, 166, 166);
    iCtx.globalCompositeOperation = 'source-in';
    iCtx.fillStyle = inkColor;
    iCtx.fillRect(0, 0, 166, 166);
    ctx.drawImage(iconBox, 155.5 * px, 1383.2 * py, 95.15 * px, 95.0 * py);
  }

  // 5. Dynamic back `DATA NO.` + `CODENAME` (+ optional Alter sub-name at 6pt)
  // Exact AI coordinates from `矢量智能对象2.ai`:
  //   DATA NO.: x=34.1768pt (284.8px), y=257.953-89.3369=168.616pt (1405.4px), size=3.6858pt (30.7px)
  //   R003:     x=33.792pt  (281.6px), y=257.953-80.5684=177.385pt (1478.5px), size=10.0944pt (84.1px)
  //   CODENAME: x=34.582pt  (288.2px), y=257.953-71.3228=186.630pt (1555.6px), size=3.5232pt (29.4px)
  //   MON3TR:   x=34.2144pt (285.1px), y=257.953-62.9414=195.012pt (1625.4px), size=9.649pt (80.4px)
  const dataNo = (config.badgeDataNo || 'R003').trim().toUpperCase();
  const codename = (config.englishName || 'MON3TR').trim().toUpperCase();
  const alterSub = (config.passAlterSubName || '').trim().toUpperCase();
  const fontFam = `"GilroyExtraBold", "Gilroy-ExtraBold", "MiSansVF", "Arial Black", sans-serif`;

  ctx.save();
  ctx.fillStyle = inkColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.font = `800 ${30.7 * py}px ${fontFam}`;
  ctx.fillText('DATA NO.', 284.8 * px, 1405.4 * py);
  ctx.font = `800 ${84.1 * py}px ${fontFam}`;
  ctx.fillText(dataNo, 281.6 * px, 1478.5 * py);

  ctx.font = `800 ${29.4 * py}px ${fontFam}`;
  ctx.fillText('CODENAME', 288.2 * px, 1555.6 * py);

  const maxBackNameW = 995 * px; // x=285..1280
  let mSize = 80.4 * py * (config.textScale.englishName || 1);
  let sSize = 50.0 * py * (config.textScale.englishName || 1); // exact 6 pt @ 600 DPI
  let m = measureCodenameWithAlter(ctx, fontFam, codename, alterSub, mSize, sSize);
  if (m.totalW > maxBackNameW && m.totalW > 0) {
    const fit = maxBackNameW / m.totalW;
    mSize *= fit;
    sSize *= fit;
    m = measureCodenameWithAlter(ctx, fontFam, codename, alterSub, mSize, sSize);
  }
  ctx.font = `800 ${mSize}px ${fontFam}`;
  ctx.fillText(codename, 285.1 * px, 1625.4 * py);
  if (alterSub) {
    ctx.font = `800 ${sSize}px ${fontFam}`;
    ctx.fillText(alterSub, 285.1 * px + m.wMain + m.wSpace, 1625.4 * py);
  }
  ctx.restore();

  return canvas;
}
