import { getProcessedFrontCanvas } from './alphaLevels';
import {
  cardHeight,
  cardWidth,
  CardConfig,
  EndfieldBlendMode,
  ImageTransform,
  LoadedAssets,
  PrintLayersResult,
} from './types';
import { ensureFontsLoaded, renderSvgToCanvas } from './vectorRenderer';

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
  const finalScale = (H / sh) * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = (W - dw) / 2 + transform.x;
  const dy = (H - dh) / 2 + transform.y;
  ctx.drawImage(source, dx, dy, dw, dh);
}

const NATIVE_BLEND_OPS = new Set<string>([
  'darken',
  'multiply',
  'color-burn',
  'lighten',
  'screen',
  'color-dodge',
  'overlay',
  'soft-light',
  'hard-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
]);

/**
 * Applies any Photoshop blend mode (`mode`) of `blendCanvas` onto `baseCanvas`,
 * strictly clipped to `baseCanvas`'s existing alpha (Photoshop clipping mask).
 */
export function applyPhotoshopBlendClipped(
  baseCanvas: HTMLCanvasElement,
  blendCanvas: HTMLCanvasElement,
  mode: EndfieldBlendMode
) {
  const W = baseCanvas.width;
  const H = baseCanvas.height;

  // Fast native Canvas 2D path for natively supported blend modes (preserving base alpha strictly)
  if (mode === 'normal' || NATIVE_BLEND_OPS.has(mode)) {
    const maskCopy = createCanvas(W, H);
    maskCopy.getContext('2d')!.drawImage(baseCanvas, 0, 0);

    const ctx = baseCanvas.getContext('2d')!;
    ctx.save();
    ctx.globalCompositeOperation = mode === 'normal' ? 'source-atop' : (mode as GlobalCompositeOperation);
    ctx.drawImage(blendCanvas, 0, 0);
    if (mode !== 'normal') {
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(maskCopy, 0, 0);
    }
    ctx.restore();
    return;
  }

  // Exact pixel-level Photoshop formulas for modes not built into Canvas 2D
  const baseCtx = baseCanvas.getContext('2d')!;
  const blendCtx = blendCanvas.getContext('2d')!;
  const baseImg = baseCtx.getImageData(0, 0, W, H);
  const blendImg = blendCtx.getImageData(0, 0, W, H);
  const bd = baseImg.data;
  const sd = blendImg.data;

  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

  const chBlend = (b: number, s: number): number => {
    switch (mode) {
      case 'linear-burn':
        return Math.max(0, b + s - 255);
      case 'linear-dodge':
        return Math.min(255, b + s);
      case 'vivid-light':
        if (s <= 128) {
          return s === 0 ? 0 : Math.max(0, 255 - ((255 - b) * 255) / (2 * s));
        }
        return s === 255 ? 255 : Math.min(255, (b * 255) / (2 * (255 - s)));
      case 'linear-light':
        return clamp(b + 2 * s - 255);
      case 'pin-light':
        return s <= 128 ? Math.min(b, 2 * s) : Math.max(b, 2 * (s - 128));
      case 'hard-mix':
        return b + s >= 255 ? 255 : 0;
      case 'subtract':
        return Math.max(0, b - s);
      case 'divide':
        return s === 0 ? 255 : Math.min(255, (b * 255) / s);
      default:
        return s;
    }
  };

  for (let i = 0; i < bd.length; i += 4) {
    const ba = bd[i + 3];
    if (ba === 0) continue;
    const sa = sd[i + 3];
    if (sa === 0) continue;

    let r: number;
    let g: number;
    let b: number;
    if (mode === 'darker-color') {
      const lumB = 0.299 * bd[i] + 0.587 * bd[i + 1] + 0.114 * bd[i + 2];
      const lumS = 0.299 * sd[i] + 0.587 * sd[i + 1] + 0.114 * sd[i + 2];
      if (lumS < lumB) {
        r = sd[i]; g = sd[i + 1]; b = sd[i + 2];
      } else {
        r = bd[i]; g = bd[i + 1]; b = bd[i + 2];
      }
    } else if (mode === 'lighter-color') {
      const lumB = 0.299 * bd[i] + 0.587 * bd[i + 1] + 0.114 * bd[i + 2];
      const lumS = 0.299 * sd[i] + 0.587 * sd[i + 1] + 0.114 * sd[i + 2];
      if (lumS > lumB) {
        r = sd[i]; g = sd[i + 1]; b = sd[i + 2];
      } else {
        r = bd[i]; g = bd[i + 1]; b = bd[i + 2];
      }
    } else {
      r = chBlend(bd[i], sd[i]);
      g = chBlend(bd[i + 1], sd[i + 1]);
      b = chBlend(bd[i + 2], sd[i + 2]);
    }

    if (sa === 255) {
      bd[i] = clamp(r);
      bd[i + 1] = clamp(g);
      bd[i + 2] = clamp(b);
    } else {
      const a = sa / 255;
      bd[i] = clamp(bd[i] * (1 - a) + r * a);
      bd[i + 1] = clamp(bd[i + 1] * (1 - a) + g * a);
      bd[i + 2] = clamp(bd[i + 2] * (1 - a) + b * a);
    }
  }
  baseCtx.putImageData(baseImg, 0, 0);
}

async function ensureEndfieldFontsLoaded() {
  await ensureFontsLoaded();
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await Promise.all([
        document.fonts.load('800 100px "GilroyExtraBold"'),
        document.fonts.load('700 37px "NovecentowideBold"'),
      ]);
    } catch {
      // ignore font load errors
    }
  }
}

/**
 * Renders the 5-layer Print PSD + 3D split for `通行证·终末地` (`1275 × 2457` @ 600 DPI):
 *   1. `背面白墨`: pure black alpha mask of `背面` (keeps ONLY character cutout + vector frame; NO background)
 *   2. `背面`: horizontally mirrored readable back (silhouette + clipped Linear Burn `bg` + clipped Overlay `logo` + back vector frame)
 *   3. `人物层`: complete front art (background + character cutout); also exports `characterOpaque` & `characterNoWhiteInk` for 3D
 *   4. `文字层-彩`: fixed black/yellow strip, arrows, bottom dark grey bar, 4-color rainbow bar
 *   5. `文字层-白`: fixed white logos/text + dynamic adaptive English name, auto-stretching white rule, `[ 中文名 ]`, and fixed `*TALOS-II`
 */
export async function renderEndfieldPrintLayers(
  config: CardConfig,
  assets: LoadedAssets
): Promise<PrintLayersResult> {
  await ensureEndfieldFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1275;
  const py = H / 2457;
  const colTop = config.colorTop;

  // ---- 1. 人物层 (full art for print PSD) + 3D opaque/no-white-ink split ----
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

  // ---- 2. 文字层-彩 (fixed black/yellow strip, arrows, bottom dark grey bar, 4-color rainbow bar) ----
  const textColor = createCanvas(W, H);
  if (assets.endfieldFrontColorSvg) {
    const decoColor = await renderSvgToCanvas(assets.endfieldFrontColorSvg, colTop, colTop, '#ffffff', W, H);
    textColor.getContext('2d')!.drawImage(decoColor, 0, 0);
  }

  // ---- 3. 文字层-白 (fixed white logos/text + dynamic Image 4 adaptive text block) ----
  const textWhite = createCanvas(W, H);
  {
    const ctx = textWhite.getContext('2d')!;
    if (assets.endfieldFrontWhiteSvg) {
      const decoWhite = await renderSvgToCanvas(assets.endfieldFrontWhiteSvg, colTop, colTop, '#ffffff', W, H);
      ctx.drawImage(decoWhite, 0, 0);
    }

    // Exact AI coordinates (153.071 x 294.803 pt -> 1275 x 2457 px):
    //   English name (`SI`): x = 9.6035 pt (80.0 px), baseline y = 294.803 - 98.5566 = 196.246 pt (1635.7 px), size = 12 pt (100 px)
    //   White rule: x = 10.01 pt (83.4 px), y = 199.145 pt (1659.8 px), lineWidth = 0.5 pt (4.17 px), minW = 21.406 pt (178.4 px)
    //   Chinese name (`[ 祀 ]`): x = 10.01 pt (83.4 px), baseline y = 294.803 - 87.0889 = 207.714 pt (1731.3 px), size = 7.3968 pt (61.6 px)
    //   Fixed `*TALOS-II`: x = 10.01 pt (83.4 px), baseline y = 294.803 - 80.2764 = 214.527 pt (1788.0 px), size = 4.4471 pt (37.1 px)
    const engText = (config.englishName || 'SI').trim().toUpperCase();
    const zhRaw = (config.characterName || '祀').trim();
    const zhDisplay = `[ ${zhRaw} ]`;
    const maxTextW = 540 * px; // Safely fits left-bottom block without colliding with right strip

    const engFontFam = `"GilroyExtraBold", "Gilroy-ExtraBold", "MiSansVF", "Arial Black", sans-serif`;
    const zhFontFam = `"${(config.fontFamily || 'MiSansVF').trim()}", "MiSansVF", "MiSans", "Microsoft YaHei", sans-serif`;
    const talosFontFam = `"NovecentowideBold", "Novecento wide", "GilroyExtraBold", "MiSansVF", sans-serif`;

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Measure & auto-fit English name
    let engSize = 100 * py * (config.textScale.englishName || 1);
    ctx.font = `800 ${engSize}px ${engFontFam}`;
    let engW = ctx.measureText(engText).width;
    if (engW > maxTextW && engW > 0) {
      engSize *= maxTextW / engW;
      ctx.font = `800 ${engSize}px ${engFontFam}`;
      engW = ctx.measureText(engText).width;
    }
    ctx.fillText(engText, 80 * px, 1635.7 * py);

    // Measure & auto-fit Chinese name `[ 祀 ]`
    let zhSize = 61.6 * py * (config.textScale.characterName || 1);
    ctx.font = `700 ${zhSize}px ${zhFontFam}`;
    let zhW = ctx.measureText(zhDisplay).width;
    if (zhW > maxTextW && zhW > 0) {
      zhSize *= maxTextW / zhW;
      ctx.font = `700 ${zhSize}px ${zhFontFam}`;
      zhW = ctx.measureText(zhDisplay).width;
    }
    ctx.fillText(zhDisplay, 83.4 * px, 1731.3 * py);

    // Auto-stretching white horizontal rule between English name and `[ 中文名 ]` (with clean right overhang)
    const ruleOverhang = 42 * px;
    const ruleW = Math.min(maxTextW + ruleOverhang, Math.max(178.4 * px, Math.max(engW, zhW) + ruleOverhang));
    const ruleX = 83.4 * px;
    const ruleY = 1659.8 * py;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, 4.17 * py);
    ctx.beginPath();
    ctx.moveTo(ruleX, ruleY);
    ctx.lineTo(ruleX + ruleW, ruleY);
    ctx.stroke();

    // Fixed `*TALOS-II`
    ctx.font = `700 ${37.1 * py}px ${talosFontFam}`;
    ctx.fillText('*TALOS-II', 83.4 * px, 1788 * py);
    ctx.restore();
  }

  // ---- 4. 背面 (印刷用水平镜像) ----
  const backReadable = await renderEndfieldBackUnmirrored(config, assets);
  const back = createCanvas(W, H);
  {
    const ctx = back.getContext('2d')!;
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(backReadable, 0, 0);
  }

  // ---- 5. 背面白墨 (纯黑 Alpha 遮罩，仅保留人物剪影 + 矢量边框，无背景) ----
  const whiteInkBack = createCanvas(W, H);
  {
    const ctx = whiteInkBack.getContext('2d')!;
    ctx.drawImage(back, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
  }

  return { whiteInkBack, back, character, characterOpaque, characterNoWhiteInk, textColor, textWhite };
}

/**
 * Renders the readable (unmirrored) back side of `通行证·终末地`:
 *   1. Mirrored front character cutout silhouette filled with theme color (`config.colorTop`)
 *   2. Clipped `endfield-back-bg.png` (topographic contour lines) with exact `Linear Burn`
 *   3. Clipped `endfield-back-logo.png` (`ENDFIELD INDUSTRIES`) with exact `Overlay`
 *   4. Mirrored `endfield-back-deco.svg` (black/yellow strip on left, bottom dark grey bar, `© HYPERGRYPH`, `NOT FOR OFFICIAL PURPOSES`, 4-color rainbow bar)
 */
export async function renderEndfieldBackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureEndfieldFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const colTop = config.colorTop;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;

  // 1. Mirrored front character silhouette filled with theme color + clipped Linear Burn `bg` + clipped Overlay `logo`
  if (assets.frontSource) {
    const silSource = config.frontImage.alphaLevels.enabled
      ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
      : assets.frontSource;

    const silCanvas = createCanvas(W, H);
    const sCtx = silCanvas.getContext('2d')!;
    sCtx.translate(W, 0);
    sCtx.scale(-1, 1);
    drawFullBleedPortrait(sCtx, silSource, config.frontImage, W, H);
    sCtx.setTransform(1, 0, 0, 1, 0, 0);
    sCtx.globalCompositeOperation = 'source-in';
    sCtx.fillStyle = colTop;
    sCtx.fillRect(0, 0, W, H);
    sCtx.globalCompositeOperation = 'source-over';

    // Clipped `bg` (unmirrored: already in readable back orientation)
    if (assets.endfieldBackBgImg) {
      const bgLayer = createCanvas(W, H);
      bgLayer.getContext('2d')!.drawImage(assets.endfieldBackBgImg, 0, 0, W, H);
      applyPhotoshopBlendClipped(silCanvas, bgLayer, config.endfieldBgBlend || 'linear-burn');
    }

    // Clipped `logo` (unmirrored: reads left-to-right on readable back, mirrors automatically on print PSD `背面`)
    if (assets.endfieldBackLogoImg) {
      const logoLayer = createCanvas(W, H);
      logoLayer.getContext('2d')!.drawImage(assets.endfieldBackLogoImg, 0, 0, W, H);
      applyPhotoshopBlendClipped(silCanvas, logoLayer, config.endfieldLogoBlend || 'overlay');
    }

    ctx.drawImage(silCanvas, 0, 0);
  }

  // 2. Back vector frame (`矢量智能对象2.ai`, mirrored horizontally to match readable back)
  if (assets.endfieldBackDecoSvg) {
    const backDeco = await renderSvgToCanvas(assets.endfieldBackDecoSvg, colTop, colTop, '#ffffff', W, H);
    ctx.save();
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(backDeco, 0, 0);
    ctx.restore();
  }

  return canvas;
}
