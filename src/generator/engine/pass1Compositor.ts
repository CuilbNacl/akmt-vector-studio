import { getProcessedFrontCanvas } from './alphaLevels';
import { drawVerticalCode39FromBottom } from './code39';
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

function drawTransformedPortrait(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  transform: ImageTransform,
  W: number,
  H: number,
  fullBleed = false
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;
  const baseScale = fullBleed ? H / sh : (H * 0.72) / sh;
  const finalScale = baseScale * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = (W - dw) / 2 + transform.x;
  const dy = (fullBleed ? (H - dh) / 2 : (H * 0.62 - dh) / 2) + transform.y;
  ctx.drawImage(source, dx, dy, dw, dh);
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

/**
 * Draws the exact `色条.psd` 2-layer clipped strip:
 *   Bottom (`杂色 拷贝 2`, normal): independent 3-stop vertical gradient (`colTop` -> `colMid` -> `colBot`)
 *   Top (`杂色`, clipping mask, blend: `overlay`): exact 16-bit grayscale stripe texture (`pass1-noise-bw.png`)
 */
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

  // 1. Bottom gradient layer (`杂色 拷贝 2`, normal)
  const grad = bCtx.createLinearGradient(0, 0, 0, bh);
  grad.addColorStop(0.0, colTop);
  grad.addColorStop(0.5, colMid);
  grad.addColorStop(1.0, colBot);
  bCtx.fillStyle = grad;
  bCtx.fillRect(0, 0, bw, bh);

  // 2. Top grayscale stripe layer (`杂色`, clipping mask ↓, blend: overlay)
  const bwImg = await loadNoiseBwImg();
  if (bwImg) {
    bCtx.globalCompositeOperation = 'overlay';
    bCtx.drawImage(bwImg, 0, 0, bw, bh);
    bCtx.globalCompositeOperation = 'source-over';
  }

  ctx.drawImage(bar, x, y, w, h);
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return [28, 43, 89];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Draws the exact `渐变透色` layer from `通行证精一模板.psd`:
 *   - Diagonal gradient from top-left `(27, 1416)` to bottom-right `(1275, 2457)`
 *   - Exact 3-stop alpha ramp from `渐变透色.ai`: 0% -> 40% fully transparent (0), 40% -> 100% ramps to `opacity`
 *   - Single-color `颜色叠加` (Color Overlay) tinted to `config.pass1GradColorBottom`
 */
export function drawPass1TranslucentGradient(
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
  const splitY = Math.round(1417 * py);
  const panelH = H - splitY;
  const [r, g, b] = hexToRgb(config.pass1GradColorBottom || '#1c2b59');
  const a = Math.max(0, Math.min(1, opacity));

  const grad = mirrorX
    ? ctx.createLinearGradient(W - 27 * px, 1416 * py, 0, H)
    : ctx.createLinearGradient(27 * px, 1416 * py, W, H);
  grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, 0)`);
  grad.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, 0)`);
  grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, ${a})`);
  ctx.save();
  ctx.fillStyle = grad;
  if (mirrorX) {
    ctx.fillRect(0, splitY, Math.round(1024 * px), panelH);
  } else {
    ctx.fillRect(Math.round(225 * px), splitY, W - Math.round(225 * px), panelH);
  }
  ctx.restore();
}

const pass1ClassIconCache = new Map<string, HTMLImageElement>();
function normalizePass1Class(classText: string): string {
  const cls = (classText || 'GUARD').trim().toUpperCase();
  if (cls === 'SUPPORT' || cls === 'SUPPORTER') return 'SUPPORTER';
  const valid = ['SNIPER', 'CASTER', 'SPECIALIST', 'VANGUARD', 'MEDIC', 'DEFENDER', 'SUPPORTER', 'GUARD'];
  return valid.includes(cls) ? cls : 'GUARD';
}
async function loadPass1ClassIcon(classText: string): Promise<HTMLImageElement | null> {
  const cls = normalizePass1Class(classText);
  const cached = pass1ClassIconCache.get(cls);
  if (cached) return cached;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = `./templates/pass1-class-${cls}.svg`;
    });
    pass1ClassIconCache.set(cls, img);
    return img;
  } catch {
    return null;
  }
}

/** Splits `pass1-front-deco.svg` into exact color/black elements (`文字层-彩`) vs pure white elements (`文字层-白`) */
function splitPass1FrontDecoSvg(svgText: string): { colorSvg: string; whiteSvg: string } {
  const lines = svgText.split(/\r?\n/);
  const header: string[] = [];
  const colorLines: string[] = [];
  const whiteLines: string[] = [];
  let inChevronGroup = false;

  for (const ln of lines) {
    const trimmed = ln.trim();
    if (trimmed.startsWith('<svg') || trimmed.startsWith('<defs')) {
      header.push(ln);
      continue;
    }
    if (trimmed === '</svg>') continue;

    // 5 white chevron arrows on the right black strip belong to `文字层-彩`
    if (trimmed.startsWith('<g ') && trimmed.includes('pass1-chevron-clip')) {
      inChevronGroup = true;
      colorLines.push(ln);
      continue;
    }
    if (inChevronGroup) {
      colorLines.push(ln);
      if (trimmed === '</g>') inChevronGroup = false;
      continue;
    }

    // Left vertical barcode white bar & right-strip vertical `RHODES ISLAND INC.` belong to `文字层-彩`
    if (
      trimmed.includes('M27.213 294.803L0 294.803L0 170.079L27.213 170.079Z') ||
      /^<path d="M1(38|39|40|41)\.\d+\s+1[2-6]\d\./.test(trimmed)
    ) {
      colorLines.push(ln);
      continue;
    }

    if (trimmed.includes('fill="#ffffff"') || trimmed.includes('stroke="#ffffff"')) {
      whiteLines.push(ln);
    } else if (trimmed.startsWith('<path')) {
      colorLines.push(ln);
    }
  }

  return {
    colorSvg: `${header.join('\n')}\n${colorLines.join('\n')}\n</svg>`,
    whiteSvg: `${header.join('\n')}\n${whiteLines.join('\n')}\n</svg>`,
  };
}

export async function renderPass1PrintLayers(
  config: CardConfig,
  assets: LoadedAssets,
  variant: 'pass1' | 'pass2' = 'pass1'
): Promise<PrintLayersResult> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1275;
  const py = H / 2457;
  const fam = fontStack(config.fontFamily);
  const colTop = config.colorTop;
  const colBot = config.solidColorMode ? config.colorTop : config.colorBottom;
  const splitY = Math.round(1417 * py);
  const engText = (config.englishName || 'KESTREL').toUpperCase();
  const metaFont = `"MiSansVF", "MiSans", "Gilroy-SemiBold", "Microsoft YaHei", sans-serif`;
  const { colorSvg, whiteSvg } = assets.pass1FrontDecoSvg
    ? splitPass1FrontDecoSvg(assets.pass1FrontDecoSvg)
    : { colorSvg: '', whiteSvg: '' };

  // ---- 1. 人物层: Front character portrait (+ lower theme color panel & faction watermark for pass1 ONLY; + full background for pass2) ----
  const isPass2 = variant === 'pass2';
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
      drawTransformedPortrait(charCutout.getContext('2d')!, src, config.frontImage, W, H, isPass2);
      if (config.frontImage.mask?.enabled) {
        applyPortraitMaskInPlace(charCutout, config.frontImage.mask);
      }
    }

    if (isPass2 && assets.pass2BgSource) {
      // Print PSD `人物层` keeps BOTH full background and character cutout
      drawTransformedPortrait(ctx, assets.pass2BgSource, config.frontImage, W, H, true);
      ctx.drawImage(charCutout, 0, 0);

      // 3D split: opaque character (with white ink) vs translucent background (no white ink)
      characterOpaque = charCutout;
      const bgOnly = createCanvas(W, H);
      const bCtx = bgOnly.getContext('2d')!;
      drawTransformedPortrait(bCtx, assets.pass2BgSource, config.frontImage, W, H, true);
      if (assets.frontSource) {
        bCtx.globalCompositeOperation = 'destination-out';
        bCtx.drawImage(charCutout, 0, 0);
        bCtx.globalCompositeOperation = 'source-over';
      }
      characterNoWhiteInk = bgOnly;
    } else {
      ctx.drawImage(charCutout, 0, 0);
    }

    if (variant === 'pass1') {
      // Full-width lower solid theme color panel (0..W, splitY..H; NO gradient here — gradient comes from `渐变透色`)
      ctx.fillStyle = colTop;
      ctx.fillRect(0, splitY, W, H - splitY);

      // Dark faction emblem watermark inside lower color panel
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, splitY, W, H - splitY);
      ctx.clip();
      ctx.globalAlpha = 0.24;
      const logoCx = 715 * px + config.logo.x * px;
      const logoCy = 1945 * py + config.logo.y * py;
      const logoScale = config.logo.scale;
      const sel = config.cardFactionLogo || 'rhodes-default';

      if (sel === 'custom' && assets.customLogoSource) {
        const src = assets.customLogoSource;
        const sw = src.naturalWidth || src.width;
        const sh = src.naturalHeight || src.height;
        if (sw && sh) {
          const targetH = 880 * py * logoScale;
          const targetW = (sw / sh) * targetH;
          ctx.drawImage(src, logoCx - targetW / 2, logoCy - targetH / 2, targetW, targetH);
        }
      } else if (sel.startsWith('user-faction-')) {
        const entry = findCustomFaction(sel);
        const fImg = await loadCustomFactionImage(sel);
        if (fImg && entry) {
          const aspect = entry.w && entry.h ? entry.w / entry.h : 1;
          const targetH = 880 * py * logoScale;
          const targetW = aspect * targetH;
          ctx.drawImage(fImg, logoCx - targetW / 2, logoCy - targetH / 2, targetW, targetH);
        }
      } else if (sel !== 'rhodes-default' && sel.startsWith('faction-')) {
        const entry = FACTION_LOGOS.find((f) => f.id === sel);
        const fImg = await loadFactionImage(sel);
        if (fImg && entry) {
          const aspect = entry.w && entry.h ? entry.w / entry.h : 1;
          const targetH = 880 * py * logoScale;
          const targetW = aspect * targetH;
          ctx.drawImage(fImg, logoCx - targetW / 2, logoCy - targetH / 2, targetW, targetH);
        }
      } else if (assets.cardLogoRhodesSvg) {
        const crest = await renderSvgToCanvas(assets.cardLogoRhodesSvg, colTop, colBot, '#000000', 1984, 1276);
        const drawW = 1984 * 1.38 * px * logoScale;
        const drawH = 1276 * 1.38 * px * logoScale;
        ctx.save();
        ctx.translate(logoCx, logoCy);
        ctx.drawImage(crest, -drawW * (193.7 / 238.11), -drawH * (98.4 / 153.071), drawW, drawH);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // ---- 2. 文字层-彩: Black L-brackets + right blue/gold/black strip + left white bar + barcode + noise bar (NO white text, NO lower color panel) ----
  const textColor = createCanvas(W, H);
  {
    const ctx = textColor.getContext('2d')!;
    if (colorSvg) {
      const decoColor = await renderSvgToCanvas(colorSvg, colTop, colBot, '#ffffff', W, H);
      ctx.drawImage(decoColor, 0, 0);
    }

    // Independent noise strip (`色条.psd`: 3-stop gradient + grayscale overlay clipping mask, exact 225,1419..251,2457)
    await drawNoiseBar(
      ctx,
      225 * px,
      1419 * py,
      26 * px,
      1038 * py,
      config.pass1StripColorTop || '#bc4d40',
      config.pass1StripColorMid || '#fed072',
      config.pass1StripColorBottom || '#fafafb'
    );

    // Dynamic bottom-left vertical Code 128 barcode & code text (pure black for pass2; theme/custom for pass1)
    const barcodeInk =
      variant === 'pass2'
        ? '#000000'
        : (config.pass1BarcodeSyncTheme ?? true)
          ? colTop
          : config.pass1BarcodeColor || colTop;
    const barcodeStr = config.barcodeSyncEnglish ? engText : config.barcodeText || engText;
    const barcodeBottomY = 2386 * py;
    // Top limit reaches the exact top edge of the white bar (y=1418 -> maxHeight = 2386 - 1418 = 968)
    drawVerticalCode39FromBottom(ctx, barcodeStr, 0, barcodeBottomY, 165 * px, 6.8 * py, 968 * py, barcodeInk, {
      ratio: config.passBarcodeRatio ?? 3.0,
      startStop: config.passBarcodeStartStop ?? false,
      edgeStroke: config.passBarcodeEdgeStroke ?? -0.25,
    });
    ctx.save();
    ctx.translate(195 * px, barcodeBottomY);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = barcodeInk;
    ctx.font = `700 ${Math.round(29 * px)}px ${metaFont}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(config.codeText || 'ARKNIGHTS - SG12', 0, 0);
    ctx.restore();
  }

  // ---- 3. 文字层-白: Pure white elements ONLY (RHODES ISLAND, chevrons, RHODES ISLAND INC., codename, code, STAFF, lines, class icon, meta text, Arknights logo) ----
  const textWhite = createCanvas(W, H);
  {
    const ctx = textWhite.getContext('2d')!;

    if (whiteSvg) {
      const decoWhite = await renderSvgToCanvas(whiteSvg, colTop, colBot, '#ffffff', W, H);
      ctx.drawImage(decoWhite, 0, 0);
    }

    // Dynamic codename (exact AI spec: Acumin Variable Concept ExtraCondensed Black -> fvar wght=800, wdth=50% [ultra-condensed],
    // main = 20.5pt [171px], optional alter sub-name = 12.5pt [104px] separated by one 20.5pt space, tracking -31; auto-fits within maxNameW)
    if (typeof document !== 'undefined' && document.fonts) {
      try {
        await document.fonts.load('ultra-condensed 800 171px "AcuminVariableConcept"');
      } catch {
        // ignore font load errors
      }
    }
    const subText = (config.passAlterSubName || '').trim().toUpperCase();
    const codenameFontFamily = `"AcuminVariableConcept", "Acumin Variable Concept", "Bebas Neue", "DIN Condensed", ${fam}`;
    const setLetterSpacing = (pxVal: number) => {
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${pxVal.toFixed(2)}px`;
      }
    };

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    let mainSizePx = 171 * py * config.textScale.englishName;
    let subSizePx = 104.17 * py * config.textScale.englishName; // exact 12.5pt @ 600 DPI
    const maxNameW = 910 * px; // x=274..1184, safely inside the white rule & right black bevel

    const measureTotal = (mSz: number, sSz: number) => {
      ctx.font = `ultra-condensed 800 ${mSz}px ${codenameFontFamily}`;
      setLetterSpacing(-0.031 * mSz);
      const wMain = ctx.measureText(engText).width;
      if (!subText) return { totalW: wMain, wMain, wSpace: 0 };
      const wSpace = ctx.measureText(' ').width;
      ctx.font = `ultra-condensed 800 ${sSz}px ${codenameFontFamily}`;
      setLetterSpacing(-0.031 * sSz);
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

    const baseX = 274 * px;
    const baseY = 1552 * py;
    ctx.font = `ultra-condensed 800 ${mainSizePx}px ${codenameFontFamily}`;
    setLetterSpacing(-0.031 * mainSizePx);
    ctx.fillText(engText, baseX, baseY);

    if (subText) {
      ctx.font = `ultra-condensed 800 ${subSizePx}px ${codenameFontFamily}`;
      setLetterSpacing(-0.031 * subSizePx);
      ctx.fillText(subText, baseX + m.wMain + m.wSpace, baseY);
    }
    ctx.restore();

    // Dynamic code text (exact AI pos: x=274, y=1599, size=29px) & STAFF label (x=274, y=1650)
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${Math.round(29 * py)}px ${metaFont}`;
    ctx.fillText(config.codeText || 'ARKNIGHTS - SG12', 274 * px, 1599 * py);
    ctx.font = `700 ${Math.round(30 * py)}px ${metaFont}`;
    ctx.fillText('STAFF', 274 * px, 1650 * py);

    // Exact AI vector class icon (`职业图标` from `矢量智能对象1.ai`, absolute full-canvas placement)
    const classIconImg = await loadPass1ClassIcon(config.classText || 'GUARD');
    if (classIconImg) {
      ctx.drawImage(classIconImg, 0, 0, W, H);
    }

    // Dynamic middle meta line (`Operator of Rhodes Island` & `©HYPERGRYPH` are exact AI vectors in pass1-front-deco.svg)
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `300 ${Math.round(34 * py)}px ${metaFont}`;
    ctx.fillText(`${config.classText || 'GUARD'} / ${config.factionText || 'RHODES ISLAND'}`, 274 * px, 2338 * py);
  }

  // ---- 4. 文字层 (第 6 层): Combined front overlay WITH `渐变透色` (matches top layer `文字层` in `通行证精一模板-印刷文件.psd`) ----
  const textOverlay = createCanvas(W, H);
  {
    const ctx = textOverlay.getContext('2d')!;
    drawPass1TranslucentGradient(ctx, config, W, H);
    ctx.drawImage(textColor, 0, 0);
    ctx.drawImage(textWhite, 0, 0);
  }

  // ---- 5. 背面 (印刷用水平镜像) ----
  const backReadable = await renderPass1BackUnmirrored(config, assets, variant);
  const back = createCanvas(W, H);
  {
    const ctx = back.getContext('2d')!;
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(backReadable, 0, 0);
  }

  // ---- 6. 背面白墨 (纯黑 Alpha 遮罩) ----
  const whiteInkBack = createCanvas(W, H);
  {
    const ctx = whiteInkBack.getContext('2d')!;
    ctx.drawImage(back, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
  }

  return { whiteInkBack, back, character, characterOpaque, characterNoWhiteInk, textColor, textWhite, textOverlay };
}

export async function renderPass1BackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets,
  variant: 'pass1' | 'pass2' = 'pass1'
): Promise<HTMLCanvasElement> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1275;
  const py = H / 2457;
  const colTop = config.colorTop;
  const splitY = Math.round(1417 * py);

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;

  // 1. Mirrored front character silhouette filled with theme color
  if (assets.frontSource) {
    const silSource = config.frontImage.alphaLevels.enabled
      ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
      : assets.frontSource;
    const silMask = createCanvas(W, H);
    const mCtx = silMask.getContext('2d')!;
    mCtx.translate(W, 0);
    mCtx.scale(-1, 1);
    drawTransformedPortrait(mCtx, silSource, config.frontImage, W, H, variant === 'pass2');
    mCtx.globalCompositeOperation = 'source-in';
    mCtx.fillStyle = colTop;
    mCtx.fillRect(0, 0, W, H);
    ctx.drawImage(silMask, 0, 0);
  }

  // 2. Lower solid theme color block + synced mirrored translucent gradient (`渐变透色`) — pass1 ONLY
  if (variant === 'pass1') {
    ctx.fillStyle = colTop;
    ctx.fillRect(0, splitY, 1024 * px, H - splitY);
    drawPass1TranslucentGradient(ctx, config, W, H, true);
  }

  // 3. Right white strip + independent noise bar (`色条.psd`, exact 1024,1419..1050,2457)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(1050 * px, splitY, W - 1050 * px, H - splitY);
  await drawNoiseBar(
    ctx,
    1024 * px,
    1419 * py,
    26 * px,
    1038 * py,
    config.pass1StripColorTop || '#bc4d40',
    config.pass1StripColorMid || '#fed072',
    config.pass1StripColorBottom || '#fafafb'
  );

  // 4. Pixel-exact back decorations (pass2 omits the 2 horizontal lines & fixed text)
  const backDecoSvg = variant === 'pass2' ? assets.pass2BackDecoSvg : assets.pass1BackDecoSvg;
  if (backDecoSvg) {
    const backDeco = await renderSvgToCanvas(backDecoSvg, colTop, colTop, '#ffffff', W, H);
    ctx.save();
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(backDeco, 0, 0);
    ctx.restore();
  }

  // 5. Back 3-line meta text
  const metaFont = `"MiSansVF", "MiSans", "Gilroy-SemiBold", "Microsoft YaHei", sans-serif`;
  if (variant === 'pass2') {
    // Freely movable & scalable 3-line vector text block (default PSD rect: [292, 1209, 930, 1306])
    const bt = config.pass2BackText || { x: 0, y: 0, scale: 1 };
    const blockW = 603 * px;
    const blockH = 97 * py;
    const cx = (292 + 301.5 + bt.x) * px;
    const cy = (1209 + 48.5 + bt.y) * py;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(bt.scale, bt.scale);
    ctx.translate(-blockW / 2, -blockH / 2);
    if (assets.pass2BackTextSvg) {
      const vecText = await renderSvgToCanvas(assets.pass2BackTextSvg, colTop, colTop, '#ffffff', 603, 97);
      ctx.drawImage(vecText, 0, 0, blockW, blockH);
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `300 ${Math.round(34 * py)}px ${metaFont}`;
    ctx.fillText(`${config.classText || 'VANGUARD'} / ${config.factionText || 'RHODES ISLAND'}`, 0, 61.5 * py);
    ctx.restore();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `300 ${Math.round(34 * py)}px ${metaFont}`;
    ctx.fillText(`${config.classText || 'VANGUARD'} / ${config.factionText || 'RHODES ISLAND'}`, 80.3 * px, 1720 * py);
  }

  // 6. Bottom-right vertical Code 128 barcode & code text (pure black for pass2; theme/custom for pass1)
  const barcodeInk =
    variant === 'pass2'
      ? '#000000'
      : (config.pass1BarcodeSyncTheme ?? true)
        ? colTop
        : config.pass1BarcodeColor || colTop;
  const engText = (config.englishName || 'KESTREL').toUpperCase();
  const barcodeStr = config.barcodeSyncEnglish ? engText : config.barcodeText || engText;
  const barcodeBottomY = 2386 * py;
  drawVerticalCode39FromBottom(ctx, barcodeStr, W - 165 * px, barcodeBottomY, 165 * px, 6.8 * py, 968 * py, barcodeInk, {
    ratio: config.passBarcodeRatio ?? 3.0,
    startStop: config.passBarcodeStartStop ?? false,
    edgeStroke: config.passBarcodeEdgeStroke ?? -0.25,
  });
  ctx.save();
  ctx.translate(1080 * px, barcodeBottomY);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = barcodeInk;
  ctx.font = `700 ${Math.round(29 * px)}px ${metaFont}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(config.codeText || 'ARKNIGHTS - SG12', 0, 0);
  ctx.restore();

  return canvas;
}
