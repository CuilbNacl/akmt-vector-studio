import {
  sampleGradientFromCanvas,
  sampleTextInkColor,
  VectorElement,
} from '../engine/aiVectorParser';
import {
  AkmtFieldDef,
  AkmtGradientValue,
  AkmtLayer,
} from '../engine/akmtTypes';
import { canvasToTrimmedPngBytes } from '../engine/fullPsdLoader';
import { commandsToSubpaths, getObjectBBox } from './bezierOps';
import { renderSingleVectorObject } from './vectorCanvasRenderer';
import {
  createDefaultStroke,
  VectorObject,
  VectorPathObject,
  VectorTextObject,
} from './vectorTypes';

let bridgeSeq = 1;

/**
 * Losslessly converts a parsed PDF/AI smart-object VectorElement into a live editable VectorObject
 * with real Bezier anchors/handles, native gradient fills, or editable typography.
 */
export function convertSmartVectorElementToVectorObject(
  el: VectorElement,
  parentCanvas: HTMLCanvasElement | null,
  side: 'front' | 'back'
): VectorObject {
  const id = `ai-vec-${bridgeSeq++}-${Date.now().toString(36).slice(-3)}`;

  if (el.kind === 'text') {
    const inkColor =
      (el.fillColor && el.fillColor !== '#000000' ? el.fillColor : null) ||
      (parentCanvas ? sampleTextInkColor(parentCanvas, el.bbox) : null) ||
      el.fillColor ||
      '#ffffff';
    const txtObj: VectorTextObject = {
      id,
      name: el.label || `文字：${(el.text || 'TEXT').slice(0, 14)}`,
      side,
      visible: !el.hidden,
      locked: Boolean(el.locked),
      opacity: 1,
      blendMode: 'source-over',
      rotationDeg: el.rotationDeg || 0,
      fill: { type: 'solid', color: inkColor, alpha: 1 },
      stroke: createDefaultStroke(0),
      groupId: el.groupName || null,
      kind: 'text',
      x: el.bbox.x,
      y: el.bbox.y,
      w: el.bbox.w,
      h: el.bbox.h,
      text: el.text || 'TEXT',
      fontFamily: el.fontFamily || 'MiSansVF',
      fontSizePx: el.fontSizePx || 48,
      fontWeight: el.fontWeight || 700,
      fontStretch: el.fontStretch || 'normal',
      letterSpacingPx: el.letterSpacingPx || 0,
      lineHeight: 1.15,
      textAlign: 'left',
      vertical: Boolean(el.vertical),
      akmt: {
        role: 'text',
        fieldKey: `text_${bridgeSeq}`,
        fieldLabel: el.text?.slice(0, 16) || '文字',
        maxWidthPx: Math.round(el.vertical ? el.bbox.h : el.bbox.w),
        alterSuffixEnabled: Boolean(el.alterSuffixText),
        alterSuffixText: el.alterSuffixText,
        alterSuffixScale: el.alterSuffixScale,
      },
    };
    return txtObj;
  }

  let subpaths = commandsToSubpaths(el.commands);
  if (subpaths.length === 0) {
    const b = el.bbox;
    subpaths = [
      {
        closed: true,
        anchors: [
          { x: b.x, y: b.y, inHandle: null, outHandle: null, pointType: 'corner' },
          { x: b.x + b.w, y: b.y, inHandle: null, outHandle: null, pointType: 'corner' },
          { x: b.x + b.w, y: b.y + b.h, inHandle: null, outHandle: null, pointType: 'corner' },
          { x: b.x, y: b.y + b.h, inHandle: null, outHandle: null, pointType: 'corner' },
        ],
      },
    ];
  }

  if (el.kind === 'shading') {
    const sg = el.shadingGradient;
    let fillPaint: VectorPathObject['fill'];
    if (sg && sg.stops.length >= 2) {
      if (sg.type === 'radial') {
        fillPaint = {
          type: 'radialGradient',
          cx: Math.max(0, Math.min(1, sg.x1)),
          cy: Math.max(0, Math.min(1, sg.y1)),
          r: Math.max(0.1, Math.min(1.5, Math.hypot(sg.x2 - sg.x1, sg.y2 - sg.y1))),
          stops: sg.stops.map((s) => ({ offset: s.offset, color: s.color, alpha: s.alpha ?? 1 })),
        };
      } else {
        fillPaint = {
          type: 'linearGradient',
          x1: sg.x1,
          y1: sg.y1,
          x2: sg.x2,
          y2: sg.y2,
          stops: sg.stops.map((s) => ({ offset: s.offset, color: s.color, alpha: s.alpha ?? 1 })),
        };
      }
    } else {
      const sampled = parentCanvas
        ? sampleGradientFromCanvas(parentCanvas, el.bbox)
        : { angleDeg: 0, startColor: '#0eb1f4', endColor: '#1e3a8a' };
      const isH = sampled.angleDeg === 90;
      fillPaint = {
        type: 'linearGradient',
        x1: 0,
        y1: 0,
        x2: isH ? 1 : 0,
        y2: isH ? 0 : 1,
        stops: [
          { offset: 0, color: sampled.startColor, alpha: 1 },
          { offset: 1, color: sampled.endColor, alpha: 1 },
        ],
      };
    }
    const obj: VectorPathObject = {
      id,
      name: el.label || `渐变路径 #${bridgeSeq}`,
      side,
      visible: !el.hidden,
      locked: Boolean(el.locked),
      opacity: 1,
      blendMode: 'source-over',
      rotationDeg: 0,
      fill: fillPaint,
      stroke: createDefaultStroke(0),
      fillRule: el.fillRule || 'nonzero',
      groupId: el.groupName || null,
      kind: 'path',
      subpaths,
      akmt: {
        role: 'gradientFill',
        fieldKey: `grad_${bridgeSeq}`,
        fieldLabel: el.label || '主题渐变',
      },
    };
    return obj;
  }

  const isStroke = Boolean(el.isStrokeOnly);
  const pathObj: VectorPathObject = {
    id,
    name: el.label || `矢量路径 #${bridgeSeq}`,
    side,
    visible: !el.hidden,
    locked: Boolean(el.locked),
    opacity: 1,
    blendMode: 'source-over',
    rotationDeg: 0,
    fill: isStroke ? { type: 'none' } : { type: 'solid', color: el.fillColor || '#ffffff', alpha: 1 },
    stroke: isStroke
      ? createDefaultStroke(Math.max(1, el.strokeWidthPx || 2), el.strokeColor || '#ffffff')
      : createDefaultStroke(0),
    fillRule: el.fillRule || 'nonzero',
    groupId: el.groupName || null,
    kind: 'path',
    subpaths,
    akmt: { role: 'static' },
  };
  return pathObj;
}

export function rasterizeVectorObjectToCanvas(
  obj: VectorObject,
  docW: number,
  docH: number,
  forceWhiteMask = false
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = docW;
  c.height = docH;
  const ctx = c.getContext('2d')!;
  if (forceWhiteMask) {
    const maskObj: VectorObject = {
      ...obj,
      opacity: 1,
      blendMode: 'source-over',
      fill: obj.fill.type === 'none' ? { type: 'none' } : { type: 'solid', color: '#ffffff', alpha: 1 },
      stroke:
        obj.stroke.width > 0 && obj.stroke.paint.type !== 'none'
          ? { ...obj.stroke, paint: { type: 'solid', color: '#ffffff', alpha: 1 } }
          : obj.stroke,
    };
    renderSingleVectorObject(ctx, maskObj);
  } else {
    renderSingleVectorObject(ctx, obj);
  }
  return c;
}

function vectorPaintToAkmtGradient(obj: VectorObject, bbox: { w: number; h: number }): AkmtGradientValue {
  if (obj.fill.type === 'linearGradient') {
    const dx = (obj.fill.x2 - obj.fill.x1) * Math.max(1, bbox.w);
    const dy = (obj.fill.y2 - obj.fill.y1) * Math.max(1, bbox.h);
    const angleDeg = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) - 90);
    return {
      angleDeg,
      solidMode: false,
      stops: obj.fill.stops.map((s) => ({ offset: s.offset, color: s.color, alpha: s.alpha })),
    };
  }
  if (obj.fill.type === 'radialGradient') {
    return {
      angleDeg: 0,
      solidMode: false,
      stops: obj.fill.stops.map((s) => ({ offset: s.offset, color: s.color, alpha: s.alpha })),
    };
  }
  const c = obj.fill.type === 'solid' ? obj.fill.color : '#0eb1f4';
  return {
    angleDeg: 0,
    solidMode: false,
    stops: [
      { offset: 0, color: c, alpha: 1 },
      { offset: 1, color: '#1e3a8a', alpha: 1 },
    ],
  };
}

export async function exportVectorObjectToAkmtLayer(
  obj: VectorObject,
  layerId: string,
  docW: number,
  docH: number,
  fieldsMap: Map<string, AkmtFieldDef>,
  assetsMap: Map<string, Uint8Array>
): Promise<AkmtLayer | null> {
  if (!obj.visible) return null;
  const role = obj.akmt?.role ?? (obj.kind === 'text' ? 'text' : 'static');
  if (role === 'ignore') return null;

  const bbox = getObjectBBox(obj);
  const bounds = {
    x: Math.max(0, Math.round(bbox.x)),
    y: Math.max(0, Math.round(bbox.y)),
    w: Math.max(2, Math.round(bbox.w)),
    h: Math.max(2, Math.round(bbox.h)),
  };
  const blendMode = (obj.blendMode === 'source-over' ? 'normal' : obj.blendMode) as AkmtLayer['blendMode'];
  const solidHex =
    obj.fill.type === 'solid'
      ? obj.fill.color
      : obj.fill.type === 'linearGradient' || obj.fill.type === 'radialGradient'
        ? obj.fill.stops[0]?.color || '#0eb1f4'
        : obj.stroke.paint.type === 'solid'
          ? obj.stroke.paint.color
          : '#ffffff';

  if (role === 'static' || role === 'solidTint' || role === 'gradientFill') {
    const maskMode = role === 'solidTint' || role === 'gradientFill';
    const rendered = rasterizeVectorObjectToCanvas(obj, docW, docH, maskMode);
    const trimmed = await canvasToTrimmedPngBytes(rendered, docW, docH);
    if (!trimmed) return null;
    const assetPath = `assets/${layerId}.png`;
    assetsMap.set(assetPath, trimmed.pngBytes);

    if (role === 'static') {
      return {
        id: layerId,
        name: obj.name,
        type: 'static',
        visible: true,
        bounds: trimmed.bounds,
        opacity: obj.opacity,
        blendMode,
        asset: assetPath,
      };
    }
    if (role === 'solidTint') {
      const fid = obj.akmt?.fieldKey?.trim() || `color_${layerId}`;
      if (!fieldsMap.has(fid)) {
        fieldsMap.set(fid, {
          id: fid,
          type: 'color',
          label: obj.akmt?.fieldLabel || obj.name,
          group: '配色与渐变',
          defaultValue: solidHex,
        });
      }
      return {
        id: layerId,
        name: obj.name,
        type: 'solidTint',
        visible: true,
        bounds: trimmed.bounds,
        opacity: obj.opacity,
        blendMode,
        asset: assetPath,
        colorFieldId: fid,
      };
    }
    const fid = obj.akmt?.fieldKey?.trim() || `grad_${layerId}`;
    if (!fieldsMap.has(fid)) {
      fieldsMap.set(fid, {
        id: fid,
        type: 'gradient',
        label: obj.akmt?.fieldLabel || obj.name,
        group: '配色与渐变',
        defaultValue: vectorPaintToAkmtGradient(obj, bounds),
        allowNoise: Boolean(obj.akmt?.noiseOverlay),
      });
    }
    return {
      id: layerId,
      name: obj.name,
      type: 'gradientFill',
      visible: true,
      bounds: trimmed.bounds,
      opacity: obj.opacity,
      blendMode,
      asset: assetPath,
      gradientFieldId: fid,
      noiseOverlay: Boolean(obj.akmt?.noiseOverlay),
    };
  }

  if (role === 'imageSlot') {
    const fid = obj.akmt?.fieldKey?.trim() || `slot_${layerId}`;
    if (!fieldsMap.has(fid)) {
      fieldsMap.set(fid, {
        id: fid,
        type: 'imageSlot',
        label: obj.akmt?.fieldLabel || obj.name,
        group: '立绘与图片槽',
        allowPenMask: true,
      });
    }
    const maskCanvas = rasterizeVectorObjectToCanvas(obj, docW, docH, true);
    let clipMaskAsset: string | undefined;
    const blob = await new Promise<Blob | null>((r) => maskCanvas.toBlob(r, 'image/png'));
    if (blob) {
      clipMaskAsset = `assets/${layerId}_mask.png`;
      assetsMap.set(clipMaskAsset, new Uint8Array(await blob.arrayBuffer()));
    }
    return {
      id: layerId,
      name: obj.name,
      type: 'imageSlot',
      visible: true,
      bounds: { x: 0, y: 0, w: docW, h: docH },
      opacity: obj.opacity,
      blendMode,
      clipMaskAsset,
      slotFieldId: fid,
      fit: 'fullHeight',
      useAlphaLevels: true,
      usePenMask: true,
    };
  }

  if (role === 'text') {
    const tObj = obj.kind === 'text' ? obj : null;
    const fid = obj.akmt?.fieldKey?.trim() || `text_${layerId}`;
    const colorFid = `${fid}_color`;
    if (!fieldsMap.has(fid)) {
      fieldsMap.set(fid, {
        id: fid,
        type: 'text',
        label: obj.akmt?.fieldLabel || obj.name,
        group: '文字内容',
        defaultValue: tObj?.text || obj.name,
        multiline: Boolean(tObj?.text.includes('\n')),
        allowFontPick: true,
        defaultFont: tObj?.fontFamily || 'MiSansVF',
      });
    }
    if (!fieldsMap.has(colorFid)) {
      fieldsMap.set(colorFid, {
        id: colorFid,
        type: 'color',
        label: `${obj.akmt?.fieldLabel || obj.name}颜色`,
        group: '文字内容',
        defaultValue: solidHex,
      });
    }
    const suffixFid = `${fid}_suffix`;
    if (obj.akmt?.alterSuffixEnabled && !fieldsMap.has(suffixFid)) {
      fieldsMap.set(suffixFid, {
        id: suffixFid,
        type: 'text',
        label: `${obj.akmt?.fieldLabel || obj.name} · 异格后缀`,
        group: '文字内容',
        defaultValue: obj.akmt.alterSuffixText || '',
      });
    }
    return {
      id: layerId,
      name: obj.name,
      type: 'text',
      visible: true,
      bounds,
      opacity: obj.opacity,
      blendMode,
      textFieldId: fid,
      fontSizePx: tObj?.fontSizePx || 48,
      fontWeight: tObj?.fontWeight || 700,
      fontStretch: tObj?.fontStretch && tObj.fontStretch !== 'normal' ? tObj.fontStretch : undefined,
      fontFamily: tObj?.fontFamily || 'MiSansVF',
      colorFieldId: colorFid,
      align: tObj?.textAlign || 'left',
      letterSpacingPx: tObj?.letterSpacingPx || 0,
      lineHeight: tObj?.lineHeight || 1.15,
      vertical: Boolean(tObj?.vertical),
      rotationDeg: obj.rotationDeg,
      maxWidthPx: obj.akmt?.maxWidthPx || (tObj?.vertical ? bounds.h : bounds.w),
      uppercase: obj.akmt?.uppercase,
      strokeWidthPx: obj.stroke.width > 0 ? obj.stroke.width : undefined,
      strokeColor: obj.stroke.width > 0 && obj.stroke.paint.type === 'solid' ? obj.stroke.paint.color : undefined,
      alterSuffix: obj.akmt?.alterSuffixEnabled
        ? {
            enabled: true,
            suffixFieldId: suffixFid,
            defaultSuffix: obj.akmt.alterSuffixText || '',
            scaleRatio: obj.akmt.alterSuffixScale ?? 0.61,
            gapPx: Math.round((tObj?.fontSizePx || 48) * 0.14),
          }
        : undefined,
    };
  }

  if (role === 'barcode') {
    const fid = obj.akmt?.fieldKey?.trim() || `barcode_${layerId}`;
    if (!fieldsMap.has(fid)) {
      fieldsMap.set(fid, {
        id: fid,
        type: 'text',
        label: obj.akmt?.fieldLabel || '条形码内容',
        group: '文字内容',
        defaultValue: obj.kind === 'text' ? obj.text : 'RHODES-ISLAND',
      });
    }
    return {
      id: layerId,
      name: obj.name,
      type: 'barcode',
      visible: true,
      bounds,
      opacity: obj.opacity,
      blendMode,
      format: obj.akmt?.barcodeFormat || 'code128',
      textFieldId: fid,
      orientation: obj.akmt?.barcodeOrientation || (bounds.h > bounds.w ? 'vertical' : 'horizontal'),
      fixedColor: solidHex,
    };
  }

  if (role === 'icon') {
    const fid = obj.akmt?.fieldKey?.trim() || `icon_${layerId}`;
    const iconKind = obj.akmt?.iconKind || 'faction';
    if (!fieldsMap.has(fid)) {
      fieldsMap.set(fid, {
        id: fid,
        type: 'icon',
        label: obj.akmt?.fieldLabel || '图标选择',
        group: '图标与徽章',
        iconKind,
        defaultValue: iconKind === 'faction' ? 'faction-00' : iconKind === 'class' ? 'GUARD' : '',
      });
    }
    return {
      id: layerId,
      name: obj.name,
      type: 'icon',
      visible: true,
      bounds,
      opacity: obj.opacity,
      blendMode,
      iconFieldId: fid,
      iconKind,
      fixedColor: solidHex,
    };
  }

  return null;
}
