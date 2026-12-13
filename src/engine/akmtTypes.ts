import {
  AlphaLevelsConfig,
  EndfieldBlendMode,
  ImageTransform,
} from './types';
import {
  ExternalTemplateId,
  Loop,
  TEMPLATES,
  TemplateDef,
  TemplateId,
} from './templates';
import { DEFAULT_PORTRAIT_MASK, PortraitMaskConfig } from './maskEngine';

export interface AkmtHoleSpec {
  kind: 'circle' | 'capsule';
  /** Center X in canvas px (top-left origin) */
  cx: number;
  /** Center Y in canvas px (top-left origin) */
  cy: number;
  /** Radius in px (for circle) or half-height (for capsule) */
  r: number;
  /** Total width in px (for capsule only, must be >= 2*r) */
  width?: number;
}

export type AkmtCutlineSpec =
  | {
      mode: 'rect';
      cornerRadiusPx: number;
      holes?: AkmtHoleSpec[];
    }
  | {
      mode: 'preset';
      presetId: TemplateId;
    }
  | {
      mode: 'custom';
      outer: Loop;
      holes: Loop[];
    };

export interface AkmtGradientStopValue {
  offset: number; // 0..1
  color: string;  // hex #rrggbb
  alpha?: number; // 0..1, default 1
}

export interface AkmtGradientValue {
  angleDeg: number; // 0 = top-to-bottom, 90 = left-to-right, etc.
  solidMode?: boolean;
  stops: AkmtGradientStopValue[];
}

export type AkmtFieldDef =
  | {
      id: string;
      type: 'imageSlot';
      label: string;
      group?: string;
      defaultAlphaLevels?: AlphaLevelsConfig;
      allowPenMask?: boolean;
    }
  | {
      id: string;
      type: 'color';
      label: string;
      group?: string;
      defaultValue: string;
    }
  | {
      id: string;
      type: 'gradient';
      label: string;
      group?: string;
      defaultValue: AkmtGradientValue;
      allowNoise?: boolean;
    }
  | {
      id: string;
      type: 'text';
      label: string;
      group?: string;
      defaultValue: string;
      multiline?: boolean;
      allowFontPick?: boolean;
      defaultFont?: string;
    }
  | {
      id: string;
      type: 'icon';
      label: string;
      group?: string;
      iconKind: 'faction' | 'class' | 'branch' | 'brand';
      defaultValue: string;
    }
  | {
      id: string;
      type: 'select';
      label: string;
      group?: string;
      options: Array<{ value: string; label: string }>;
      defaultValue: string;
    }
  | {
      id: string;
      type: 'toggle';
      label: string;
      group?: string;
      defaultValue: boolean;
    };

export interface AkmtCondition {
  fieldId: string;
  equals: string | boolean;
}

export interface AkmtRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AkmtLayerBase {
  id: string;
  name: string;
  visible: boolean;
  bounds: AkmtRect;
  opacity: number; // 0..1
  blendMode: EndfieldBlendMode;
  clipMaskAsset?: string; // relative path inside zip, e.g. "assets/mask_1.png"
  visibleWhen?: AkmtCondition;
}

export interface AkmtStaticLayer extends AkmtLayerBase {
  type: 'static';
  asset: string;
}

export interface AkmtSolidTintLayer extends AkmtLayerBase {
  type: 'solidTint';
  asset: string; // Alpha source PNG
  colorFieldId?: string;
  fixedColor?: string;
}

export interface AkmtGradientFillLayer extends AkmtLayerBase {
  type: 'gradientFill';
  asset?: string; // Optional Alpha source PNG; if omitted fills bounds rect
  gradientFieldId?: string;
  fixedGradient?: AkmtGradientValue;
  noiseOverlay?: boolean;
  noiseOpacity?: number;
}

export interface AkmtImageSlotLayer extends AkmtLayerBase {
  type: 'imageSlot';
  slotFieldId: string;
  /** Fit strategy inside bounds */
  fit: 'cover' | 'contain' | 'fullHeight';
  /** Mirror horizontally (e.g. back silhouette synced with front) */
  mirrorX?: boolean;
  /** Optional solid tint (e.g. turn portrait into colored silhouette) */
  tintColorFieldId?: string;
  tintFixedColor?: string;
  /** Optional blend with another slot or static asset */
  useAlphaLevels?: boolean;
  usePenMask?: boolean;
}

export interface AkmtTextLayer extends AkmtLayerBase {
  type: 'text';
  textFieldId: string;
  fontSizePx: number;
  fontWeight?: number | string;
  fontStretch?: string;
  fontFamily?: string;
  colorFieldId?: string;
  fixedColor?: string;
  gradientFieldId?: string;
  align?: 'left' | 'center' | 'right';
  letterSpacingPx?: number;
  lineHeight?: number;
  vertical?: boolean;
  rotationDeg?: number;
  maxWidthPx?: number;
  uppercase?: boolean;
  strokeWidthPx?: number;
  strokeColor?: string;
  knockout?: boolean;
  /** Optional adaptive decorative rule that stretches/shrinks with measured text width */
  autoRule?: {
    enabled: boolean;
    position: 'bottom' | 'top' | 'left' | 'right';
    gapPx: number;
    thicknessPx: number;
    color?: string;
    extraWidthPx?: number;
  };
  /** Optional Arknights Alter dual-size suffix (large main name + smaller baseline-aligned suffix) */
  alterSuffix?: {
    enabled: boolean;
    suffixFieldId?: string;
    defaultSuffix?: string;
    scaleRatio?: number;
    gapPx?: number;
  };
}

export interface AkmtBarcodeLayer extends AkmtLayerBase {
  type: 'barcode';
  format: 'code128' | 'code39';
  textFieldId: string;
  orientation: 'horizontal' | 'vertical';
  colorFieldId?: string;
  fixedColor?: string;
}

export interface AkmtIconLayer extends AkmtLayerBase {
  type: 'icon';
  iconFieldId: string;
  iconKind: 'faction' | 'class' | 'branch' | 'brand';
  colorFieldId?: string;
  fixedColor?: string;
}

export interface AkmtRectLayer extends AkmtLayerBase {
  type: 'rect';
  cornerRadiusPx?: number;
  colorFieldId?: string;
  fixedColor?: string;
}

export type AkmtLayer =
  | AkmtStaticLayer
  | AkmtSolidTintLayer
  | AkmtGradientFillLayer
  | AkmtImageSlotLayer
  | AkmtTextLayer
  | AkmtBarcodeLayer
  | AkmtIconLayer
  | AkmtRectLayer;

export interface AkmtPsdGroupSpec {
  name: string;
  side: 'front' | 'back';
  kind: 'layers' | 'whiteInk';
  layerIds?: string[];
  whiteInkSourceIds?: string[];
  mirrored?: boolean;
}

export interface AkmtManifestV1 {
  schemaVersion: 1;
  meta: {
    id: string;
    name: string;
    author?: string;
    version: string;
    description?: string;
    thumbnail?: string;
  };
  canvas: {
    width: number;
    height: number;
    dpi: number;
    thicknessMm: number;
  };
  cutline: AkmtCutlineSpec;
  fonts?: Array<{ family: string; asset: string; weight?: string }>;
  fields: AkmtFieldDef[];
  sides: {
    front: AkmtLayer[];
    back: AkmtLayer[];
    backMirroredPrint: boolean;
  };
  outputs: {
    psd: {
      groups: AkmtPsdGroupSpec[];
    };
    acrylic3d: {
      topLayerIds: string[];
      midLayerIds: string[];
      backLayerIds: string[];
      translucentLayerIds?: string[];
      cameraDistance?: number;
    };
    promo: {
      layout: 'side-by-side' | 'stacked' | 'front-only';
      gapPx?: number;
      overlayAsset?: string;
      maskAsset?: string;
    };
  };
}

export interface ExternalImageSlotState {
  image: HTMLImageElement | null;
  fileName: string;
  transform: ImageTransform;
  alphaLevels: AlphaLevelsConfig;
  portraitMask: PortraitMaskConfig;
}

export interface ExternalTemplateRuntimeState {
  values: Record<string, string | boolean | AkmtGradientValue>;
  fonts: Record<string, string>;
  slots: Record<string, ExternalImageSlotState>;
}

export interface LoadedExternalTemplate {
  id: ExternalTemplateId;
  manifest: AkmtManifestV1;
  templateDef: TemplateDef;
  assets: Map<string, HTMLImageElement>;
  assetBytes: Map<string, Uint8Array>;
  thumbnailUrl: string | null;
  rawZipBytes: Uint8Array;
  source: 'indexeddb' | 'portable-folder';
  installedAt: number;
}

export function makeExternalId(rawId: string): ExternalTemplateId {
  const clean = rawId.replace(/^ext:/, '').replace(/[^a-zA-Z0-9_-]/g, '-');
  return `ext:${clean || 'custom'}`;
}

export function createDefaultExternalState(manifest: AkmtManifestV1): ExternalTemplateRuntimeState {
  const values: Record<string, string | boolean | AkmtGradientValue> = {};
  const fonts: Record<string, string> = {};
  const slots: Record<string, ExternalImageSlotState> = {};

  for (const field of manifest.fields) {
    if (field.type === 'imageSlot') {
      slots[field.id] = {
        image: null,
        fileName: '',
        transform: { x: 0, y: 0, scale: 1 },
        alphaLevels: field.defaultAlphaLevels
          ? { ...field.defaultAlphaLevels }
          : { enabled: false, black: 175, gamma: 1.0, white: 241 },
        portraitMask: { ...DEFAULT_PORTRAIT_MASK, shapes: [] },
      };
    } else if (field.type === 'gradient') {
      values[field.id] = {
        angleDeg: field.defaultValue.angleDeg,
        solidMode: Boolean(field.defaultValue.solidMode),
        stops: field.defaultValue.stops.map((s) => ({ ...s })),
      };
    } else {
      values[field.id] = field.defaultValue;
      if (field.type === 'text' && field.defaultFont) {
        fonts[field.id] = field.defaultFont;
      }
    }
  }

  return { values, fonts, slots };
}

function makeRoundedRectLoopPt(wPt: number, hPt: number, rPt: number): Loop {
  const r = Math.max(0, Math.min(rPt, wPt / 2, hPt / 2));
  if (r <= 0.01) {
    return [
      [0, 0],
      [wPt, 0],
      [wPt, hPt],
      [0, hPt],
    ];
  }
  const segs = 6;
  const pts: Loop = [];
  const corners: Array<{ cx: number; cy: number; a0: number; a1: number }> = [
    { cx: wPt - r, cy: r, a0: -Math.PI / 2, a1: 0 },
    { cx: wPt - r, cy: hPt - r, a0: 0, a1: Math.PI / 2 },
    { cx: r, cy: hPt - r, a0: Math.PI / 2, a1: Math.PI },
    { cx: r, cy: r, a0: Math.PI, a1: Math.PI * 1.5 },
  ];
  for (const c of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / segs;
      pts.push([c.cx + r * Math.cos(a), c.cy + r * Math.sin(a)]);
    }
  }
  return pts;
}

function makeHoleLoopPt(hole: AkmtHoleSpec, hPt: number, pxToPt: number): Loop {
  const cx = hole.cx * pxToPt;
  const cy = hPt - hole.cy * pxToPt; // PDF y-up
  const r = Math.max(1, hole.r * pxToPt);
  const segs = 24;
  if (hole.kind === 'capsule') {
    const halfSpan = Math.max(0, ((hole.width ?? hole.r * 2) * pxToPt) / 2 - r);
    const pts: Loop = [];
    for (let i = 0; i <= 12; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / 12;
      pts.push([cx + halfSpan + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / 12;
      pts.push([cx - halfSpan + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }
  const pts: Loop = [];
  for (let i = 0; i < segs; i++) {
    const a = (Math.PI * 2 * i) / segs;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

export function buildTemplateDefFromManifest(manifest: AkmtManifestV1): TemplateDef {
  const dpi = manifest.canvas.dpi || 600;
  const pxToPt = 72 / dpi;
  const artboardW = manifest.canvas.width * pxToPt;
  const artboardH = manifest.canvas.height * pxToPt;
  const id = makeExternalId(manifest.meta.id);

  let outer: Loop;
  let holes: Loop[] = [];
  let originX = artboardW / 2;
  let originY = artboardH / 2;

  if (manifest.cutline.mode === 'preset') {
    const preset = TEMPLATES[manifest.cutline.presetId] || TEMPLATES.pass1;
    const sx = artboardW / preset.artboardW;
    const sy = artboardH / preset.artboardH;
    outer = preset.outer.map(([x, y]) => [x * sx, y * sy]);
    holes = preset.holes.map((h) => h.map(([x, y]) => [x * sx, y * sy]));
    originX = preset.originX * sx;
    originY = preset.originY * sy;
  } else if (manifest.cutline.mode === 'custom') {
    outer = manifest.cutline.outer;
    holes = manifest.cutline.holes || [];
  } else {
    const rPt = (manifest.cutline.cornerRadiusPx || 0) * pxToPt;
    outer = makeRoundedRectLoopPt(artboardW, artboardH, rPt);
    holes = (manifest.cutline.holes || []).map((h) => makeHoleLoopPt(h, artboardH, pxToPt));
  }

  return {
    id,
    label: manifest.meta.name,
    width: manifest.canvas.width,
    height: manifest.canvas.height,
    artboardW,
    artboardH,
    thicknessMm: manifest.canvas.thicknessMm || 3,
    outer,
    holes,
    originX,
    originY,
  };
}

export function validateAkmtManifest(raw: unknown): { ok: true; manifest: AkmtManifestV1 } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'manifest.json 不是有效的 JSON 对象' };
  }
  const m = raw as Partial<AkmtManifestV1>;
  if (m.schemaVersion !== 1) {
    return { ok: false, error: `不支持的模板协议版本：${String(m.schemaVersion)}` };
  }
  if (!m.meta?.id || !m.meta?.name) {
    return { ok: false, error: 'manifest.meta 缺少 id 或 name' };
  }
  if (!m.canvas?.width || !m.canvas?.height || m.canvas.width < 32 || m.canvas.height < 32) {
    return { ok: false, error: 'manifest.canvas 宽高无效' };
  }
  if (!Array.isArray(m.fields)) {
    return { ok: false, error: 'manifest.fields 必须为数组' };
  }
  if (!m.sides || !Array.isArray(m.sides.front) || !Array.isArray(m.sides.back)) {
    return { ok: false, error: 'manifest.sides.front / back 必须为数组' };
  }
  if (!m.outputs?.psd || !Array.isArray(m.outputs.psd.groups)) {
    return { ok: false, error: 'manifest.outputs.psd.groups 缺失' };
  }
  return { ok: true, manifest: m as AkmtManifestV1 };
}
