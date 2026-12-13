import promoLayout from '../templates/promoLayout.json';
import { getPreviewProxy, getProcessedFrontCanvas } from './alphaLevels';
import { drawVerticalCode128 } from './code128';
import { getTemplate } from './templates';
import { renderCardBackUnmirrored, renderCardPrintLayers } from './cardCompositor';
import {
  drawPass1TranslucentGradient,
  renderPass1BackUnmirrored,
  renderPass1PrintLayers,
} from './pass1Compositor';
import { renderEndfieldBackUnmirrored, renderEndfieldPrintLayers } from './endfieldCompositor';
import {
  drawEliteTranslucentGradient,
  renderEliteBackUnmirrored,
  renderElitePrintLayers,
} from './eliteCompositor';
import { renderBadgeBackUnmirrored, renderBadgePrintLayers } from './badgeCompositor';
import {
  drawFrontPortraitInFrame,
  renderNameplateBackUnmirrored,
  renderNameplatePrintLayers,
  renderNameplatePromoCanvas,
} from './nameplateCompositor';
import {
  renderFloppyBackUnmirrored,
  renderFloppyPrintLayers,
  renderFloppyPromoCanvas,
} from './floppyCompositor';
import {
  renderHangtagBackUnmirrored,
  renderHangtagPrintLayers,
  renderHangtagPromoCanvas,
} from './hangtagCompositor';
import { renderAs25BackUnmirrored, renderAs25PrintLayers } from './as25Compositor';
import { renderSkinpassBackUnmirrored, renderSkinpassPrintLayers } from './skinpassCompositor';
import {
  cardHeight,
  cardWidth,
  CardConfig,
  ImageTransform,
  LoadedAssets,
  PrintLayersResult,
} from './types';
import {
  drawBackWatermark,
  drawColorBarBottomText,
  drawColorBarTopText,
  drawLogo,
  drawWhiteLayerText,
  ensureFontsLoaded,
  renderSvgToCanvas,
} from './vectorRenderer';

// Artboard size in points for the ACTIVE template (varies per product).
const ptW = () => getTemplate().artboardW;
const ptH = () => getTemplate().artboardH;

// Points -> pixels for the active template. These were module constants, which
// baked in the RAM-stick size and broke the moment the card was selected.
const scaleX = () => cardWidth() / ptW();
const scaleY = () => cardHeight() / ptH();
// Base offsets in points, converted to pixels at use time so switching
// templates re-derives them instead of freezing the RAM-stick layout.
const BARCODE_W_PX_BASE = 17.916;
const FRONT_BARCODE_X_BASE = 102.277;
const FRONT_BARCODE_Y_BASE = 328.471;
const BACK_BARCODE_X_BASE = 120.217;
const BACK_BARCODE_Y_BASE = 328.439;

function getBarcodeText(config: CardConfig): string {
  return config.barcodeSyncEnglish ? config.englishName : config.barcodeText;
}

function createCanvas(w?: number, h?: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w ?? cardWidth();
  c.height = h ?? cardHeight();
  return c;
}

function drawTransformedImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  transform: ImageTransform
) {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;

  const baseScale = cardHeight() / sh;
  const finalScale = baseScale * transform.scale;
  const dw = sw * finalScale;
  const dh = sh * finalScale;
  const dx = (cardWidth() - dw) / 2 + transform.x;
  const dy = (cardHeight() - dh) / 2 + transform.y;

  ctx.drawImage(source, dx, dy, dw, dh);
}

function createGradientFill(
  ctx: CanvasRenderingContext2D,
  colorTop: string,
  colorBottom: string
): CanvasGradient {
  const grad = ctx.createLinearGradient(0, 0, 0, cardHeight());
  grad.addColorStop(0, colorTop);
  grad.addColorStop(1, colorBottom);
  return grad;
}

function withPreviewProxies(assets: LoadedAssets, forPreview: boolean): LoadedAssets {
  if (!forPreview) return assets;
  return {
    ...assets,
    frontSource: assets.frontSource ? (getPreviewProxy(assets.frontSource) as unknown as HTMLImageElement) : null,
    backSource: assets.backSource ? (getPreviewProxy(assets.backSource) as unknown as HTMLImageElement) : null,
    pass2BgSource: assets.pass2BgSource ? (getPreviewProxy(assets.pass2BgSource) as unknown as HTMLImageElement) : null,
    customLogoSource: assets.customLogoSource ? (getPreviewProxy(assets.customLogoSource) as unknown as HTMLImageElement) : null,
  };
}

export async function renderBackUnmirrored(
  config: CardConfig,
  rawAssets: LoadedAssets,
  renderScale = 1
): Promise<HTMLCanvasElement> {
  const assets = withPreviewProxies(rawAssets, renderScale < 1);
  if (getTemplate().id === 'card') {
    const backReadable = await renderCardBackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'pass1' || getTemplate().id === 'pass2') {
    const backReadable = await renderPass1BackUnmirrored(
      config,
      assets,
      getTemplate().id === 'pass2' ? 'pass2' : 'pass1'
    );
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'endfield') {
    const backReadable = await renderEndfieldBackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'elite') {
    const backReadable = await renderEliteBackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'badge') {
    const backReadable = await renderBadgeBackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'nameplate') {
    const backReadable = await renderNameplateBackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'floppy') {
    const backReadable = await renderFloppyBackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'hangtag') {
    const backReadable = await renderHangtagBackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'as25') {
    const backReadable = await renderAs25BackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'skinpass') {
    const backReadable = await renderSkinpassBackUnmirrored(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    out.getContext('2d')!.drawImage(backReadable, 0, 0, w, h);
    return out;
  }

  const colorTop = config.colorTop;
  const colorBottom = config.solidColorMode ? config.colorTop : config.colorBottom;
  const w = Math.round(cardWidth() * renderScale);
  const h = Math.round(cardHeight() * renderScale);
  const forPreview = renderScale < 1;

  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  if (renderScale !== 1) ctx.scale(renderScale, renderScale);

  // 1. Silhouette from front illustration (using alpha-levels cleaned version)
  if (assets.frontSource) {
    const silSource = getProcessedFrontCanvas(
      assets.frontSource,
      config.frontImage.alphaLevels,
      forPreview
    );
    const silTransform = config.backSilhouette.syncWithFront
      ? config.frontImage
      : config.backSilhouette;

    const silMask = createCanvas(w, h);
    const mCtx = silMask.getContext('2d')!;
    if (renderScale !== 1) mCtx.scale(renderScale, renderScale);
    mCtx.translate(cardWidth(), 0);
    mCtx.scale(-1, 1);
    drawTransformedImage(mCtx, silSource, silTransform);

    // Tint silhouette with theme gradient
    const tinted = createCanvas(w, h);
    const tCtx = tinted.getContext('2d')!;
    tCtx.drawImage(silMask, 0, 0);
    tCtx.save();
    tCtx.globalCompositeOperation = 'source-in';
    if (renderScale !== 1) tCtx.scale(renderScale, renderScale);
    tCtx.fillStyle = createGradientFill(tCtx, colorTop, colorBottom);
    tCtx.fillRect(0, 0, cardWidth(), cardHeight());
    tCtx.restore();

    // 2. Clipped Back Illustration 2 (NO alpha levels, luminosity blend mode)
    if (assets.backSource && config.backImage.opacity > 0) {
      const backBuf = createCanvas(w, h);
      const bCtx = backBuf.getContext('2d')!;
      bCtx.drawImage(tinted, 0, 0);

      const img2Layer = createCanvas(w, h);
      const i2Ctx = img2Layer.getContext('2d')!;
      if (renderScale !== 1) i2Ctx.scale(renderScale, renderScale);
      i2Ctx.globalAlpha = config.backImage.opacity;
      const backSrc = forPreview ? getPreviewProxy(assets.backSource) : assets.backSource;
      drawTransformedImage(i2Ctx, backSrc, config.backImage);

      bCtx.globalCompositeOperation = 'luminosity';
      bCtx.drawImage(img2Layer, 0, 0);

      bCtx.globalCompositeOperation = 'destination-in';
      bCtx.drawImage(silMask, 0, 0);

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = config.backSilhouette.opacity;
      ctx.drawImage(backBuf, 0, 0);
      ctx.restore();
    } else {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = config.backSilhouette.opacity;
      ctx.drawImage(tinted, 0, 0);
      ctx.restore();
    }
  }

  // 3. Draw ai3 gradient bar + dynamic watermark + barcode + logo (clipped to 353px)
  const ai3Canvas = await renderSvgToCanvas(
    assets.ai3Svg,
    colorTop,
    colorBottom,
    config.logoColor,
    w,
    h
  );
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(0, 0, 353 * renderScale, h);
  ctx.clip();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(ai3Canvas, 0, 0);
  ctx.restore();

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (renderScale !== 1) ctx.scale(renderScale, renderScale);
  drawBackWatermark(ctx, config, renderScale);
  drawVerticalCode128(
    ctx,
    getBarcodeText(config),
    cardWidth() - BACK_BARCODE_X_BASE * scaleX(),
    ((ptH() - BACK_BARCODE_Y_BASE) * scaleY()),
    BARCODE_W_PX_BASE * scaleX(),
    6,
    config.barcodeColor
  );
  await drawLogo(ctx, config, assets, 'back');
  ctx.restore();

  return canvas;
}

export async function renderPrintLayers(
  config: CardConfig,
  assets: LoadedAssets
): Promise<PrintLayersResult> {
  // The two products have unrelated layouts, so dispatch on the active template
  // rather than trying to parameterise one composition.
  if (getTemplate().id === 'card') {
    return renderCardPrintLayers(config, assets);
  }
  if (getTemplate().id === 'pass1' || getTemplate().id === 'pass2') {
    return renderPass1PrintLayers(config, assets, getTemplate().id === 'pass2' ? 'pass2' : 'pass1');
  }
  if (getTemplate().id === 'endfield') {
    return renderEndfieldPrintLayers(config, assets);
  }
  if (getTemplate().id === 'elite') {
    return renderElitePrintLayers(config, assets);
  }
  if (getTemplate().id === 'badge') {
    return renderBadgePrintLayers(config, assets);
  }
  if (getTemplate().id === 'nameplate') {
    return renderNameplatePrintLayers(config, assets);
  }
  if (getTemplate().id === 'floppy') {
    return renderFloppyPrintLayers(config, assets);
  }
  if (getTemplate().id === 'hangtag') {
    return renderHangtagPrintLayers(config, assets);
  }
  if (getTemplate().id === 'as25') {
    return renderAs25PrintLayers(config, assets);
  }
  if (getTemplate().id === 'skinpass') {
    return renderSkinpassPrintLayers(config, assets);
  }

  await ensureFontsLoaded();
  const colorTop = config.colorTop;
  const colorBottom = config.solidColorMode ? config.colorTop : config.colorBottom;

  const [
    ai1ColorCanvas,
    ai1BarTopDecoCanvas,
    ai1BarBottomDecoCanvas,
    ai1WhiteDecoCanvas,
    ai2Canvas,
    backUnmirrored,
  ] = await Promise.all([
    renderSvgToCanvas(assets.ai1ColorSvg, colorTop, colorBottom, '#ffffff'),
    renderSvgToCanvas(assets.ai1WhiteDecoSvg, colorTop, colorBottom, config.barTopTextColor),
    renderSvgToCanvas(assets.ai1WhiteDecoSvg, colorTop, colorBottom, config.barBottomTextColor),
    renderSvgToCanvas(assets.ai1WhiteDecoSvg, colorTop, colorBottom, '#ffffff'),
    renderSvgToCanvas(assets.ai2Svg, colorTop, colorBottom, config.logoColor),
    renderBackUnmirrored(config, assets),
  ]);

  // 1. 文字层-彩 (x < 196, split top/bottom at y = 1400)
  const textColor = createCanvas();
  {
    const ctx = textColor.getContext('2d')!;
    ctx.drawImage(ai1ColorCanvas, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 196, 1400);
    ctx.clip();
    ctx.drawImage(ai1BarTopDecoCanvas, 0, 0);
    drawColorBarTopText(ctx, config);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 1400, 196, cardHeight() - 1400);
    ctx.clip();
    ctx.drawImage(ai1BarBottomDecoCanvas, 0, 0);
    drawColorBarBottomText(ctx, config);
    ctx.restore();
  }

  // 2. 文字层-白 (x >= 196, always pure white including L-bracket)
  const textWhite = createCanvas();
  {
    const ctx = textWhite.getContext('2d')!;
    ctx.save();
    ctx.beginPath();
    ctx.rect(196, 0, cardWidth() - 196, cardHeight());
    ctx.clip();
    ctx.drawImage(ai1WhiteDecoCanvas, 0, 0);
    drawWhiteLayerText(ctx, config);
    ctx.restore();
  }

  // 3. 人物层 (ai2 + dynamic Code 128 barcode + logo + alpha-levels cleaned front illustration)
  const character = createCanvas();
  {
    const ctx = character.getContext('2d')!;
    ctx.drawImage(ai2Canvas, 0, 0);
    drawVerticalCode128(
      ctx,
      getBarcodeText(config),
      FRONT_BARCODE_X_BASE * scaleX(),
      (ptH() - FRONT_BARCODE_Y_BASE) * scaleY(),
      BARCODE_W_PX_BASE * scaleX(),
      6,
      config.barcodeColor
    );
    await drawLogo(ctx, config, assets, 'front');
    if (assets.frontSource) {
      const processedFront = getProcessedFrontCanvas(
        assets.frontSource,
        config.frontImage.alphaLevels
      );
      drawTransformedImage(ctx, processedFront, config.frontImage);
    }
  }

  // 4. 背面 (horizontally mirrored for UV acrylic back printing)
  const back = createCanvas();
  {
    const ctx = back.getContext('2d')!;
    ctx.save();
    ctx.translate(cardWidth(), 0);
    ctx.scale(-1, 1);
    ctx.drawImage(backUnmirrored, 0, 0);
    ctx.restore();
  }

  // 5. 背面白墨 (exact alpha mask of 背面 filled with pure #000000)
  const whiteInkBack = createCanvas();
  {
    const ctx = whiteInkBack.getContext('2d')!;
    ctx.drawImage(back, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, cardWidth(), cardHeight());
  }

  return {
    whiteInkBack,
    back,
    character,
    textColor,
    textWhite,
  };
}

export async function renderFrontPreview(
  config: CardConfig,
  rawAssets: LoadedAssets,
  renderScale = 1
): Promise<HTMLCanvasElement> {
  const assets = withPreviewProxies(rawAssets, renderScale < 1);
  if (getTemplate().id === 'card') {
    const layers = await renderCardPrintLayers(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    // Front = artwork, then the colour wedge, then the data block.
    ctx.drawImage(layers.character, 0, 0, w, h);
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.textWhite, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'pass1' || getTemplate().id === 'pass2') {
    const layers = await renderPass1PrintLayers(
      config,
      assets,
      getTemplate().id === 'pass2' ? 'pass2' : 'pass1'
    );
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.character, 0, 0, w, h);
    drawPass1TranslucentGradient(ctx, config, w, h);
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.textWhite, 0, 0, w, h);
    return out;
  }

  if (getTemplate().id === 'endfield') {
    const layers = await renderEndfieldPrintLayers(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.character, 0, 0, w, h);
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.textWhite, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'elite') {
    const layers = await renderElitePrintLayers(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.character, 0, 0, w, h);
    drawEliteTranslucentGradient(ctx, config, w, h, false);
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.textWhite, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'badge') {
    const layers = await renderBadgePrintLayers(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.character, 0, 0, w, h);
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.textWhite, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'nameplate') {
    const layers = await renderNameplatePrintLayers(config, assets);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.character, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'floppy') {
    const layers = await renderFloppyPrintLayers(config, assets, true);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.character, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'hangtag') {
    const layers = await renderHangtagPrintLayers(config, assets, true);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.character, 0, 0, w, h);
    ctx.drawImage(layers.textWhite, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'as25') {
    const layers = await renderAs25PrintLayers(config, assets, true);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.character, 0, 0, w, h);
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.textWhite, 0, 0, w, h);
    return out;
  }
  if (getTemplate().id === 'skinpass') {
    const layers = await renderSkinpassPrintLayers(config, assets, true);
    const w = Math.round(cardWidth() * renderScale);
    const h = Math.round(cardHeight() * renderScale);
    const out = createCanvas(w, h);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(layers.character, 0, 0, w, h);
    ctx.drawImage(layers.textColor, 0, 0, w, h);
    ctx.drawImage(layers.textWhite, 0, 0, w, h);
    return out;
  }

  await ensureFontsLoaded();
  const colorTop = config.colorTop;
  const colorBottom = config.solidColorMode ? config.colorTop : config.colorBottom;
  const w = Math.round(cardWidth() * renderScale);
  const h = Math.round(cardHeight() * renderScale);
  const forPreview = renderScale < 1;

  const [
    ai1ColorCanvas,
    ai1BarTopDecoCanvas,
    ai1BarBottomDecoCanvas,
    ai1WhiteDecoCanvas,
    ai2Canvas,
  ] = await Promise.all([
    renderSvgToCanvas(assets.ai1ColorSvg, colorTop, colorBottom, '#ffffff', w, h),
    renderSvgToCanvas(assets.ai1WhiteDecoSvg, colorTop, colorBottom, config.barTopTextColor, w, h),
    renderSvgToCanvas(
      assets.ai1WhiteDecoSvg,
      colorTop,
      colorBottom,
      config.barBottomTextColor,
      w,
      h
    ),
    renderSvgToCanvas(assets.ai1WhiteDecoSvg, colorTop, colorBottom, '#ffffff', w, h),
    renderSvgToCanvas(assets.ai2Svg, colorTop, colorBottom, config.logoColor, w, h),
  ]);

  const front = createCanvas(w, h);
  const ctx = front.getContext('2d')!;
  ctx.drawImage(ai2Canvas, 0, 0);

  ctx.save();
  if (renderScale !== 1) ctx.scale(renderScale, renderScale);
  drawVerticalCode128(
    ctx,
    getBarcodeText(config),
    FRONT_BARCODE_X_BASE * scaleX(),
    (ptH() - FRONT_BARCODE_Y_BASE) * scaleY(),
    BARCODE_W_PX_BASE * scaleX(),
    6,
    config.barcodeColor
  );
  await drawLogo(ctx, config, assets, 'front');
  if (assets.frontSource) {
    const processedFront = getProcessedFrontCanvas(
      assets.frontSource,
      config.frontImage.alphaLevels,
      forPreview
    );
    drawTransformedImage(ctx, processedFront, config.frontImage);
  }
  ctx.restore();

  ctx.drawImage(ai1ColorCanvas, 0, 0);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 196 * renderScale, 1400 * renderScale);
  ctx.clip();
  ctx.drawImage(ai1BarTopDecoCanvas, 0, 0);
  if (renderScale !== 1) ctx.scale(renderScale, renderScale);
  drawColorBarTopText(ctx, config);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 1400 * renderScale, 196 * renderScale, h - 1400 * renderScale);
  ctx.clip();
  ctx.drawImage(ai1BarBottomDecoCanvas, 0, 0);
  if (renderScale !== 1) ctx.scale(renderScale, renderScale);
  drawColorBarBottomText(ctx, config);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(196 * renderScale, 0, w - 196 * renderScale, h);
  ctx.clip();
  ctx.drawImage(ai1WhiteDecoCanvas, 0, 0);
  if (renderScale !== 1) ctx.scale(renderScale, renderScale);
  drawWhiteLayerText(ctx, config);
  ctx.restore();
  return front;
}

export async function renderPromoCanvas(
  config: CardConfig,
  assets: LoadedAssets
): Promise<HTMLCanvasElement> {
  const [front, backUnmirrored] = await Promise.all([
    renderFrontPreview(config, assets),
    renderBackUnmirrored(config, assets),
  ]);

  const tmpl = getTemplate();
  if (tmpl.id === 'card') {
    // Exact 1-to-1 composition matching `结城理-亚克力名片-宣传图.psd` (1983x2551)
    const PW = assets.cardPromoMask.naturalWidth || 1983;
    const PH = assets.cardPromoMask.naturalHeight || 2551;
    const promo = createCanvas(PW, PH);
    const ctx = promo.getContext('2d')!;
    ctx.fillStyle = config.promoBgColor || '#282828';
    ctx.fillRect(0, 0, PW, PH);

    // Clipped Front (top) + Back (bottom) strictly inside exact PSD `card-promo-mask.png` (includes slanted lanyard holes & bottom bevel)
    const cardsLayer = createCanvas(PW, PH);
    const cCtx = cardsLayer.getContext('2d')!;
    cCtx.drawImage(front, 0, 0);
    cCtx.drawImage(backUnmirrored, 0, 1275);
    cCtx.globalCompositeOperation = 'destination-in';
    cCtx.drawImage(assets.cardPromoMask, 0, 0, PW, PH);
    ctx.drawImage(cardsLayer, 0, 0);

    // Exact original PSD glossy acrylic sheen (`card-promo-overlay.png`)
    ctx.drawImage(assets.cardPromoOverlay, 0, 0, PW, PH);
    return promo;
  }

  if (tmpl.id === 'badge') {
    // Exact 1-to-1 composition matching `Mon3tr-工牌-宣传图.psd` (2740x2150)
    const PW = assets.badgePromoMask.naturalWidth || 2740;
    const PH = assets.badgePromoMask.naturalHeight || 2150;
    const promo = createCanvas(PW, PH);
    const ctx = promo.getContext('2d')!;
    ctx.fillStyle = config.promoBgColor || '#282828';
    ctx.fillRect(0, 0, PW, PH);

    const cardsLayer = createCanvas(PW, PH);
    const cCtx = cardsLayer.getContext('2d')!;
    cCtx.drawImage(front, 0, 0);
    cCtx.drawImage(backUnmirrored, 1370, 0);
    cCtx.globalCompositeOperation = 'destination-in';
    cCtx.drawImage(assets.badgePromoMask, 0, 0, PW, PH);
    ctx.drawImage(cardsLayer, 0, 0);

    // Exact original PSD glossy acrylic sheen (`badge-promo-overlay.png`)
    ctx.drawImage(assets.badgePromoOverlay, 0, 0, PW, PH);
    return promo;
  }

  if (tmpl.id === 'nameplate') {
    return renderNameplatePromoCanvas(front, backUnmirrored, config);
  }
  if (tmpl.id === 'floppy') {
    return renderFloppyPromoCanvas(front, backUnmirrored, config);
  }
  if (tmpl.id === 'hangtag') {
    return renderHangtagPromoCanvas(front, backUnmirrored, config);
  }

  if (tmpl.id === 'pass1' || tmpl.id === 'pass2' || tmpl.id === 'endfield' || tmpl.id === 'elite' || tmpl.id === 'as25' || tmpl.id === 'skinpass') {
    // Exact 1-to-1 composition matching `通行证精一模板-宣传图.psd` (2551x2457)
    const PW = assets.pass1PromoMask.naturalWidth || 2551;
    const PH = assets.pass1PromoMask.naturalHeight || 2457;
    const promo = createCanvas(PW, PH);
    const ctx = promo.getContext('2d')!;
    ctx.fillStyle = config.promoBgColor || '#282828';
    ctx.fillRect(0, 0, PW, PH);

    // Subtle translucent acrylic base inside exact PSD `pass1-promo-mask.png`
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.drawImage(assets.pass1PromoMask, 0, 0, PW, PH);
    ctx.restore();

    // Clipped Front (left) + Back (right) strictly inside exact PSD `pass1-promo-mask.png` (includes 3 holes & side notches)
    const cardsLayer = createCanvas(PW, PH);
    const cCtx = cardsLayer.getContext('2d')!;
    cCtx.drawImage(front, 0, 0);
    if ((tmpl.id === 'pass2' || tmpl.id === 'endfield' || tmpl.id === 'as25') && assets.pass2BgSource) {
      // Mirrored translucent background visible through the clear acrylic on the promo back
      const bgSrc = assets.pass2BgSource;
      const sw = bgSrc.naturalWidth || bgSrc.width;
      const sh = bgSrc.naturalHeight || bgSrc.height;
      if (sw && sh) {
        const W = cardWidth();
        const H = cardHeight();
        const finalScale = (H / sh) * config.frontImage.scale;
        const dw = sw * finalScale;
        const dh = sh * finalScale;
        const dx = (W - dw) / 2 + config.frontImage.x;
        const dy = (H - dh) / 2 + config.frontImage.y;
        cCtx.save();
        cCtx.beginPath();
        cCtx.rect(1276, 0, W, H);
        cCtx.clip();
        cCtx.globalAlpha = Math.max(0.1, Math.min(1, config.pass2BgOpacity ?? 0.7));
        cCtx.translate(1276 + W, 0);
        cCtx.scale(-1, 1);
        cCtx.drawImage(bgSrc, dx, dy, dw, dh);
        cCtx.restore();
      }
    }
    cCtx.drawImage(backUnmirrored, 1276, 0);
    cCtx.globalCompositeOperation = 'destination-in';
    cCtx.drawImage(assets.pass1PromoMask, 0, 0, PW, PH);
    ctx.drawImage(cardsLayer, 0, 0);

    // Exact original PSD glossy acrylic sheen (`pass1-promo-overlay.png`)
    ctx.drawImage(assets.pass1PromoOverlay, 0, 0, PW, PH);
    return promo;
  }

  const promo = createCanvas(promoLayout.width, promoLayout.height);
  const ctx = promo.getContext('2d')!;

  // 1. Customizable solid promo background (default #282828)
  ctx.fillStyle = config.promoBgColor || '#282828';
  ctx.fillRect(0, 0, promoLayout.width, promoLayout.height);

  // 2. Acrylic card base (dark translucent acrylic + diagonal glossy stripes)
  ctx.drawImage(assets.promoMask, 0, 0);

  // 3. Vivid Front (left) and Back (right) cards clipped to the acrylic cutout silhouette
  const cardsLayer = createCanvas(promoLayout.width, promoLayout.height);
  const cCtx = cardsLayer.getContext('2d')!;
  cCtx.drawImage(front, 0, 0);
  cCtx.drawImage(backUnmirrored, 1204, 0);
  cCtx.globalCompositeOperation = 'destination-in';
  cCtx.drawImage(assets.promoOverlay, 0, 0);

  ctx.drawImage(cardsLayer, 0, 0);

  // 4. Subtle diagonal acrylic gloss sheen on top without washing out colors
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.14;
  ctx.drawImage(assets.promoMask, 0, 0);
  ctx.restore();

  return promo;
}

/**
 * Prepares the reference background (card without front portrait) and unclipped
 * front portrait canvas for the Photoshop-style Pen Mask Editor modal.
 */
export async function renderMaskEditorContext(
  config: CardConfig,
  assets: LoadedAssets
): Promise<{
  bgCanvas: HTMLCanvasElement;
  portraitCanvas: HTMLCanvasElement | null;
  defaultFrameRect?: { x: number; y: number; w: number; h: number };
}> {
  const tmpl = getTemplate();
  const W = cardWidth();
  const H = cardHeight();

  const bgCanvas = await renderFrontPreview(config, { ...assets, frontSource: null }, 1);
  let portraitCanvas: HTMLCanvasElement | null = null;

  if (assets.frontSource) {
    const processed = getProcessedFrontCanvas(assets.frontSource, config.frontImage.alphaLevels);
    portraitCanvas = createCanvas(W, H);
    const pCtx = portraitCanvas.getContext('2d')!;
    if (tmpl.id === 'nameplate') {
      drawFrontPortraitInFrame(pCtx, processed, config.frontImage, W, H);
    } else if (tmpl.id === 'floppy') {
      const sw = processed.width;
      const sh = processed.height;
      const stickerH = H - (968 / 2315) * H;
      const finalScale = ((stickerH * 1.15) / sh) * config.frontImage.scale;
      const dw = sw * finalScale;
      const dh = sh * finalScale;
      pCtx.drawImage(
        processed,
        (W - dw) / 2 + config.frontImage.x,
        (968 / 2315) * H + (stickerH - dh) / 2 + config.frontImage.y,
        dw,
        dh
      );
    } else if (tmpl.id === 'elite') {
      const sw = processed.width;
      const sh = processed.height;
      const finalScale = ((H * 0.88) / sh) * config.frontImage.scale;
      const dw = sw * finalScale;
      const dh = sh * finalScale;
      pCtx.drawImage(processed, (W - dw) / 2 + config.frontImage.x, H - dh + config.frontImage.y, dw, dh);
    } else if (tmpl.id === 'pass1') {
      const sw = processed.width;
      const sh = processed.height;
      const finalScale = ((H * 0.72) / sh) * config.frontImage.scale;
      const dw = sw * finalScale;
      const dh = sh * finalScale;
      pCtx.drawImage(processed, (W - dw) / 2 + config.frontImage.x, (H * 0.62 - dh) / 2 + config.frontImage.y, dw, dh);
    } else {
      drawTransformedImage(pCtx, processed, config.frontImage);
    }
  }

  const defaultFrameRect =
    tmpl.id === 'nameplate'
      ? { x: Math.round((214 / 2117) * W), y: 0, w: Math.round(((875 - 214) / 2117) * W), h: H }
      : undefined;

  return { bgCanvas, portraitCanvas, defaultFrameRect };
}
