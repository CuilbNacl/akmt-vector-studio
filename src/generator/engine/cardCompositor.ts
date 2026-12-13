import { getProcessedFrontCanvas } from './alphaLevels';
import { drawHorizontalCode128 } from './code128';
import { findCustomFaction, loadCustomFactionImage } from './customLibrary';
import FACTION_LOGOS from '../templates/factions.json';
import { cardHeight, cardWidth, CardConfig, LoadedAssets, PrintLayersResult } from './types';
import { ensureFontsLoaded, renderSvgToCanvas } from './vectorRenderer';

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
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

function fontStack(family: string): string {
  const clean = (family || 'MiSansVF').trim();
  return `"${clean}", "MiSansVF", "MiSans", "Microsoft YaHei", sans-serif`;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  offsetX: number,
  offsetY: number,
  scale: number
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;

  const cover = Math.max(boxW / sw, boxH / sh) * scale;
  const dw = sw * cover;
  const dh = sh * cover;
  const dx = boxX + (boxW - dw) / 2 + offsetX;
  const dy = boxY + (boxH - dh) / 2 + offsetY;
  ctx.drawImage(source, dx, dy, dw, dh);
}

export async function renderCardPrintLayers(
  config: CardConfig,
  assets: LoadedAssets
): Promise<PrintLayersResult> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const sx = W / 238.11;
  const sy = H / 153.071;
  const px = W / 1984;
  const py = H / 1276;

  const ink = '#111418';
  const fam = fontStack(config.fontFamily);
  const colTop = config.colorTop;
  const colBot = config.solidColorMode ? config.colorTop : config.colorBottom;

  // ---- 1. 人物层: Full-bleed theme gradient (matching PSD 图层2) + front portrait ----
  const character = createCanvas(W, H);
  {
    const ctx = character.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, colTop);
    grad.addColorStop(1, colBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const polyPt: Array<[number, number]> = [
      [25.812, 126.32],
      [25.812, 89.622],
      [13.478, 80.312],
      [13.478, 35.543],
      [35.447, 13.574],
      [61.32, 13.574],
      [61.32, 128.908],
      [28.4, 128.908],
    ];
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(polyPt[0][0] * sx, polyPt[0][1] * sy);
    for (let i = 1; i < polyPt.length; i++) {
      ctx.lineTo(polyPt[i][0] * sx, polyPt[i][1] * sy);
    }
    ctx.closePath();
    ctx.clip();

    if (assets.frontSource) {
      const src = config.frontImage.alphaLevels.enabled
        ? getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels, false)
        : assets.frontSource;
      drawCoverImage(
        ctx,
        src,
        112 * px,
        113 * py,
        400 * px,
        962 * py,
        config.frontImage.x * px,
        config.frontImage.y * py,
        config.frontImage.scale
      );
    }
    ctx.restore();

    // White chamfered frame on top of portrait inside `人物层`
    const frameCanvas = await renderSvgToCanvas(
      assets.cardFrontFrameSvg,
      colTop,
      colBot,
      '#000000',
      W,
      H
    );
    ctx.drawImage(frameCanvas, 0, 0);

    // Selectable & movable Faction Logo belongs to `人物层` (beneath top-surface `文字层` & signature)
    {
      const logoCx = 193.7 * sx + config.logo.x * px;
      const logoCy = 98.4 * sy + config.logo.y * py;
      const logoScale = config.logo.scale;
      const sel = config.cardFactionLogo || 'rhodes-default';

      if (sel === 'custom' && assets.customLogoSource) {
        const src = assets.customLogoSource;
        const sw = src.naturalWidth || src.width;
        const sh = src.naturalHeight || src.height;
        if (sw && sh) {
          const targetH = 60 * sy * logoScale;
          const targetW = (sw / sh) * targetH;
          ctx.save();
          ctx.translate(logoCx, logoCy);
          ctx.drawImage(src, -targetW / 2, -targetH / 2, targetW, targetH);
          ctx.restore();
        }
      } else if (sel.startsWith('user-faction-')) {
        const entry = findCustomFaction(sel);
        const fImg = await loadCustomFactionImage(sel);
        if (fImg && entry) {
          const aspect =
            entry.w && entry.h
              ? entry.w / entry.h
              : (fImg.naturalWidth || 1) / (fImg.naturalHeight || 1);
          const targetH = 60 * sy * logoScale;
          const targetW = aspect * targetH;
          ctx.save();
          ctx.translate(logoCx, logoCy);
          ctx.drawImage(fImg, -targetW / 2, -targetH / 2, targetW, targetH);
          ctx.restore();
        }
      } else if (sel !== 'rhodes-default' && sel.startsWith('faction-')) {
        const entry = FACTION_LOGOS.find((f) => f.id === sel);
        const fImg = await loadFactionImage(sel);
        if (fImg && entry) {
          const aspect =
            entry.w && entry.h
              ? entry.w / entry.h
              : (fImg.naturalWidth || 1) / (fImg.naturalHeight || 1);
          const targetH = 60 * sy * logoScale;
          const targetW = aspect * targetH;
          ctx.save();
          ctx.translate(logoCx, logoCy);
          ctx.drawImage(fImg, -targetW / 2, -targetH / 2, targetW, targetH);
          ctx.restore();
        }
      } else if (assets.cardLogoRhodesSvg) {
        const crestCanvas = await renderSvgToCanvas(
          assets.cardLogoRhodesSvg,
          colTop,
          colBot,
          '#000000',
          W,
          H
        );
        ctx.save();
        ctx.translate(logoCx, logoCy);
        ctx.scale(logoScale, logoScale);
        ctx.drawImage(crestCanvas, -193.7 * sx, -98.4 * sy, W, H);
        ctx.restore();
      }
    }
  }

  // ---- 2. 文字层-彩: Unused in 3-layer card print (kept empty so top surface is pure `文字层`) ----
  const textColor = createCanvas(W, H);

  // ---- 3. 文字层-白: Front decorations + dynamic text + signature + barcode ----
  const textWhite = createCanvas(W, H);
  {
    const ctx = textWhite.getContext('2d')!;
    const deco = await renderSvgToCanvas(assets.cardFrontDecoSvg, colTop, colBot, '#000000', W, H);
    ctx.drawImage(deco, 0, 0);

    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const displayFont = `"Bebas Neue", "BebasNeueBold", "DIN Condensed", "Impact", "Arial Narrow", ${fam}`;
    const metaFont = `"Gilroy-SemiBold", "Gilroy", "Montserrat", ${fam}`;

    // Top tag (UNK)
    ctx.font = `700 ${Math.round(5.4 * sy)}px ${displayFont}`;
    ctx.fillText(config.cardTag || 'UNK', 70.9 * sx, 31.2 * sy);

    // Large codename (MAKOTO YUKI) + optional alter sub-name + adaptive `⌝` bracket & double horizontal rules
    const engText = config.englishName || 'MAKOTO YUKI';
    const alterSub = (config.passAlterSubName || '').trim();
    const displayEngText = alterSub ? `${engText} ${alterSub}` : engText;
    let engSize = 13.8 * sy * config.textScale.englishName;
    ctx.font = `700 ${engSize}px ${displayFont}`;
    const maxEngW = 128 * sx;
    let measuredEngW = ctx.measureText(displayEngText).width;
    if (measuredEngW > maxEngW && measuredEngW > 0) {
      engSize *= maxEngW / measuredEngW;
      ctx.font = `700 ${engSize}px ${displayFont}`;
      measuredEngW = ctx.measureText(displayEngText).width;
    }
    ctx.fillText(displayEngText, 83.2 * sx, 55.2 * sy);

    const ruleRightX = Math.max(125 * sx, Math.min(220 * sx, 83.2 * sx + measuredEngW + 10 * sx));
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.85 * sy;
    ctx.beginPath();
    ctx.moveTo(70.9 * sx, 58.4 * sy);
    ctx.lineTo(ruleRightX, 58.4 * sy);
    ctx.moveTo(70.9 * sx, 61.4 * sy);
    ctx.lineTo(ruleRightX, 61.4 * sy);
    ctx.stroke();

    // Adaptive `⌝` corner bracket
    const brX = ruleRightX - 4.1 * sx;
    const brY = 45.6 * sy;
    ctx.fillStyle = ink;
    ctx.fillRect(brX, brY, 4.1 * sx, 1.15 * sy);
    ctx.fillRect(ruleRightX - 1.15 * sx, brY, 1.15 * sx, 4.1 * sy);
    ctx.restore();

    // Class & Sub-class
    ctx.font = `600 ${Math.round(4.0 * sy)}px ${metaFont}`;
    ctx.fillText(config.classText || 'SPECIALIST', 76.4 * sx, 70.1 * sy);
    ctx.fillText(config.cardSubClass || 'DOLLKEEPER', 106.7 * sx, 70.1 * sy);

    // Handwritten signature in customizable color
    ctx.save();
    ctx.translate(93 * sx, 127 * sy);
    ctx.rotate(-0.04);
    ctx.fillStyle = config.cardSignatureColor || colTop;
    ctx.font = `500 ${Math.round(18.5 * sy)}px "Segoe Script", "SegoeScript", "Brush Script MT", cursive`;
    ctx.fillText(config.cardSignature || 'Makoto Yuki', 0, 0);
    ctx.restore();

    // Bottom-left horizontal Code128 barcode
    const barcodeStr = config.barcodeSyncEnglish ? engText : config.barcodeText;
    drawHorizontalCode128(
      ctx,
      barcodeStr || 'MAKOTO YUKI',
      25.6 * sx,
      134.1 * sy,
      66.7 * sx,
      19.0 * sy,
      '#000000'
    );
  }

  // ---- 4. 背面白墨: Solid black alpha mask ----
  const whiteInkBack = createCanvas(W, H);
  {
    const ctx = whiteInkBack.getContext('2d')!;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
  }

  // ---- 5. 背面 (印刷用水平镜像) ----
  const backReadable = await renderCardBackUnmirrored(config, assets);
  const back = createCanvas(W, H);
  {
    const ctx = back.getContext('2d')!;
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(backReadable, 0, 0);
  }

  return { whiteInkBack, back, character, textColor, textWhite };
}

export async function renderCardBackUnmirrored(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  await ensureFontsLoaded();
  const W = cardWidth();
  const H = cardHeight();
  const px = W / 1984;
  const py = H / 1276;
  const colTop = config.colorTop;
  const colBot = config.solidColorMode ? config.colorTop : config.colorBottom;

  const back = createCanvas(W, H);
  const ctx = back.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  const backPoly: Array<[number, number]> = [
    [272, 118],
    [1771, 118],
    [1771, 1051],
    [1206, 1051],
    [1158, 1002],
    [660, 1002],
    [595, 933],
    [314, 933],
    [262, 881],
    [262, 749],
    [179, 666],
    [179, 211],
  ];

  const traceBackPoly = (targetCtx: CanvasRenderingContext2D, sxScale = px, syScale = py) => {
    targetCtx.beginPath();
    targetCtx.moveTo(backPoly[0][0] * sxScale, backPoly[0][1] * syScale);
    for (let i = 1; i < backPoly.length; i++) {
      targetCtx.lineTo(backPoly[i][0] * sxScale, backPoly[i][1] * syScale);
    }
    targetCtx.closePath();
  };

  ctx.save();
  traceBackPoly(ctx);
  ctx.clip();

  // Pure white base inside the chamfered window
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(179 * px, 118 * py, 1593 * px, 933 * py);

  if (assets.backSource) {
    drawCoverImage(
      ctx,
      assets.backSource,
      179 * px,
      118 * py,
      1593 * px,
      933 * py,
      config.backImage.x * px,
      config.backImage.y * py,
      config.backImage.scale
    );

    // Pure soft white inner glow (inverted mask blurred on 1/2-res offscreen canvas — no hard edge!)
    const gw = Math.round(W / 2);
    const gh = Math.round(H / 2);
    const invMask = createCanvas(gw, gh);
    const iCtx = invMask.getContext('2d')!;
    iCtx.fillStyle = '#ffffff';
    iCtx.fillRect(0, 0, gw, gh);
    iCtx.globalCompositeOperation = 'destination-out';
    traceBackPoly(iCtx, gw / 1984, gh / 1276);
    iCtx.fill();

    const blurredGlow = createCanvas(gw, gh);
    const bCtx = blurredGlow.getContext('2d')!;
    bCtx.filter = `blur(${Math.max(10, Math.round(36 * (gw / 992)))}px)`;
    bCtx.drawImage(invMask, 0, 0);
    bCtx.filter = 'none';

    ctx.save();
    ctx.globalAlpha = 0.62;
    ctx.drawImage(blurredGlow, 0, 0, W, H);
    ctx.restore();
  }
  ctx.restore();

  // Bottom-right horizontal Code128 barcode centered on "POWERD BY RHODES ISLAND" (center x = 1474)
  const barcodeStr = config.barcodeSyncEnglish
    ? config.englishName || 'MAKOTO YUKI'
    : config.barcodeText || 'MAKOTO YUKI';
  drawHorizontalCode128(
    ctx,
    barcodeStr,
    1244 * px,
    1118 * py,
    460 * px,
    158 * py,
    '#000000'
  );
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(1294 * px, 1110 * py, 360 * px, 44 * py);

  // cardBackDecoSvg is mirrored in the print AI file; flip horizontally so preview/promo/3D read normally
  const backDeco = await renderSvgToCanvas(assets.cardBackDecoSvg, colTop, colBot, '#000000', W, H);
  ctx.save();
  ctx.translate(W, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(backDeco, -30 * px, 0);
  ctx.restore();

  return back;
}
