import { Layer, Psd, writePsd } from 'ag-psd';
import { getActiveTemplateId } from './templates';
import { CARD_DPI, cardHeight, cardWidth, PrintLayersResult } from './types';

function trimLayerCanvas(
  canvas: HTMLCanvasElement,
  name: string,
  fixedRect?: { left: number; top: number; width: number; height: number }
): Layer {
  if (fixedRect) {
    const sub = document.createElement('canvas');
    sub.width = fixedRect.width;
    sub.height = fixedRect.height;
    const sCtx = sub.getContext('2d')!;
    sCtx.drawImage(
      canvas,
      fixedRect.left,
      fixedRect.top,
      fixedRect.width,
      fixedRect.height,
      0,
      0,
      fixedRect.width,
      fixedRect.height
    );
    return {
      name,
      left: fixedRect.left,
      top: fixedRect.top,
      canvas: sub,
    };
  }

  return {
    name,
    left: 0,
    top: 0,
    canvas,
  };
}

export function buildPrintPsdBuffer(layers: PrintLayersResult): ArrayBuffer {
  const tid = getActiveTemplateId();

  let children: Layer[];
  if (tid === 'ram') {
    children = [
      trimLayerCanvas(layers.whiteInkBack, '背面白墨'),
      trimLayerCanvas(layers.back, '背面'),
      trimLayerCanvas(layers.character, '人物层'),
      trimLayerCanvas(layers.textColor, '文字层-彩', {
        left: 0,
        top: 0,
        width: 196,
        height: cardHeight(),
      }),
      trimLayerCanvas(layers.textWhite, '文字层-白', {
        left: 196,
        top: 0,
        width: 807,
        height: cardHeight(),
      }),
    ];
  } else if (tid === 'nameplate') {
    // Operator Nameplate print PSD: exact 3 layers (`背面`, `背景层`, `文字人物层`, NO whiteInkBack)
    children = [
      trimLayerCanvas(layers.back, '背面'),
      trimLayerCanvas(layers.textColor, '背景层'),
      trimLayerCanvas(layers.character, '文字人物层'),
    ];
  } else if (tid === 'floppy') {
    // Floppy Disk Keychain print PSD: exact 4 layers (`背面白墨`, `背面`, `背景层`, `文字人物层`)
    children = [
      trimLayerCanvas(layers.whiteInkBack, '背面白墨'),
      trimLayerCanvas(layers.back, '背面'),
      trimLayerCanvas(layers.textColor, '背景层'),
      trimLayerCanvas(layers.character, '文字人物层'),
    ];
  } else if (tid === 'hangtag') {
    // Outfit Hangtag print PSD: exact 3 layers (`背面`, `人物层`, `文字层`, NO whiteInkBack)
    children = [
      trimLayerCanvas(layers.back, '背面'),
      trimLayerCanvas(layers.character, '人物层'),
      trimLayerCanvas(layers.textWhite, '文字层'),
    ];
  } else if (tid === 'badge' || tid === 'skinpass') {
    // Operator Badge / Outfit Pass print PSD: exact 4 layers (`背面`, `人物层`, `文字层-彩`, `文字层-白`, NO whiteInkBack)
    children = [
      trimLayerCanvas(layers.back, '背面'),
      trimLayerCanvas(layers.character, '人物层'),
      trimLayerCanvas(layers.textColor, '文字层-彩'),
      trimLayerCanvas(layers.textWhite, '文字层-白'),
    ];
  } else if (tid === 'endfield' || tid === 'as25') {
    // Endfield / 25 Ambience Synesthesia Pass print PSD: exact 5 layers (`背面白墨`, `背面`, `人物层`, `文字层-彩`, `文字层-白`)
    children = [
      trimLayerCanvas(layers.whiteInkBack, '背面白墨'),
      trimLayerCanvas(layers.back, '背面'),
      trimLayerCanvas(layers.character, '人物层'),
      trimLayerCanvas(layers.textColor, '文字层-彩'),
      trimLayerCanvas(layers.textWhite, '文字层-白'),
    ];
  } else if (tid === 'pass1' || tid === 'pass2' || tid === 'elite') {
    // E1 Pass print PSD: exact 6 layers matching `通行证精一模板-印刷文件.psd`
    const topLayer = layers.textOverlay ?? layers.textWhite;
    children = [
      trimLayerCanvas(layers.whiteInkBack, '背面白墨'),
      trimLayerCanvas(layers.back, '背面'),
      trimLayerCanvas(layers.character, '人物层'),
      trimLayerCanvas(layers.textColor, '文字层-彩'),
      trimLayerCanvas(layers.textWhite, '文字层-白'),
      trimLayerCanvas(topLayer, '文字层'),
    ];
  } else {
    // Business card print PSD: exact 3 layers (`背面`, `人物层`, `文字层`)
    const mergedChar = document.createElement('canvas');
    mergedChar.width = cardWidth();
    mergedChar.height = cardHeight();
    const mCtx = mergedChar.getContext('2d')!;
    mCtx.drawImage(layers.character, 0, 0);
    mCtx.drawImage(layers.textColor, 0, 0);

    children = [
      trimLayerCanvas(layers.back, '背面'),
      trimLayerCanvas(mergedChar, '人物层'),
      trimLayerCanvas(layers.textWhite, '文字层'),
    ];
  }

  const psd: Psd = {
    width: cardWidth(),
    height: cardHeight(),
    channels: 3,
    bitsPerChannel: 8,
    colorMode: 3, // RGB
    imageResources: {
      resolutionInfo: {
        horizontalResolution: CARD_DPI,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Centimeters',
        verticalResolution: CARD_DPI,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Centimeters',
      },
    },
    children,
  };

  return writePsd(psd);
}

export function buildCustomPrintPsdBuffer(
  groups: Array<{ name: string; canvas: HTMLCanvasElement }>,
  width: number,
  height: number,
  dpi = CARD_DPI
): ArrayBuffer {
  const children: Layer[] = groups.map((g) => trimLayerCanvas(g.canvas, g.name));
  const psd: Psd = {
    width,
    height,
    channels: 3,
    bitsPerChannel: 8,
    colorMode: 3,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Centimeters',
        verticalResolution: dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Centimeters',
      },
    },
    children,
  };
  return writePsd(psd);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode PNG'));
    }, 'image/png');
  });
}
