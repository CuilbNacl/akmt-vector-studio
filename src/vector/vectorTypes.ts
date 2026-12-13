export type VectorToolId =
  | 'select'       // V: Selection tool (move/scale/rotate/marquee)
  | 'directSelect' // A: Direct selection (Bezier anchor & handle editing)
  | 'pen'          // P: Cubic Bezier pen tool
  | 'rect'         // M: Rectangle / Rounded Rectangle
  | 'ellipse'      // L: Ellipse / Circle
  | 'polygon'      // Y: Polygon / Star
  | 'line'         // \: Line segment
  | 'text'         // T: Type tool
  | 'gradient'     // G: Interactive on-canvas gradient tool
  | 'eyedropper'   // I: Eyedropper
  | 'vectorPick'   // S: AKMT PSD smart-object element picker
  | 'rectSplit'    // K: AKMT raster slice / cutout / barcode marquee
  | 'hand'         // H: Hand pan
  | 'zoom';        // Z: Zoom tool

export interface Vec2 {
  x: number;
  y: number;
}

export interface VectorRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VectorAnchor {
  x: number;
  y: number;
  /** Incoming cubic handle in absolute document coordinates (null = straight corner) */
  inHandle: Vec2 | null;
  /** Outgoing cubic handle in absolute document coordinates (null = straight corner) */
  outHandle: Vec2 | null;
  pointType: 'corner' | 'smooth' | 'symmetric';
}

export interface VectorSubpath {
  closed: boolean;
  anchors: VectorAnchor[];
}

export interface GradientStop {
  offset: number; // 0..1
  color: string;  // #rrggbb
  alpha: number;  // 0..1
}

export type VectorPaint =
  | { type: 'none' }
  | { type: 'solid'; color: string; alpha?: number }
  | {
      type: 'linearGradient';
      /** Normalized 0..1 coordinates relative to object bbox, or absolute doc coords when absolute=true */
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stops: GradientStop[];
    }
  | {
      type: 'radialGradient';
      cx: number; // 0..1 relative to bbox
      cy: number; // 0..1 relative to bbox
      r: number;  // 0..1 relative to max(w, h)
      stops: GradientStop[];
    };

export interface VectorStroke {
  paint: VectorPaint;
  width: number;
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'miter' | 'round' | 'bevel';
  dashArray: number[];
}

export type VectorBlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type VectorAkmtRole =
  | 'static'
  | 'solidTint'
  | 'gradientFill'
  | 'imageSlot'
  | 'text'
  | 'barcode'
  | 'icon'
  | 'ignore';

export interface VectorAkmtMeta {
  role: VectorAkmtRole;
  fieldKey?: string;
  fieldLabel?: string;
  noiseOverlay?: boolean;
  psdGroupName?: string;
  acrylic3dSlot?: 'top' | 'mid' | 'back' | 'translucent';
  includeInWhiteInk?: boolean;
  // Adaptive text extras
  maxWidthPx?: number;
  uppercase?: boolean;
  alterSuffixEnabled?: boolean;
  alterSuffixText?: string;
  alterSuffixScale?: number;
  // Barcode extras
  barcodeFormat?: 'code128' | 'code39';
  barcodeOrientation?: 'horizontal' | 'vertical';
  barcodeFitMode?: 'adaptive' | 'stretch';
  // Icon extras
  iconKind?: 'faction' | 'class' | 'branch' | 'brand';
}

export interface VectorObjectBase {
  id: string;
  name: string;
  side: 'front' | 'back';
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..1
  blendMode: VectorBlendMode;
  rotationDeg: number;
  fill: VectorPaint;
  stroke: VectorStroke;
  fillRule?: 'nonzero' | 'evenodd';
  groupId?: string | null;
  akmt?: VectorAkmtMeta;
}

export interface VectorPathObject extends VectorObjectBase {
  kind: 'path';
  subpaths: VectorSubpath[];
}

export interface VectorRectObject extends VectorObjectBase {
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  cornerRadius: number;
}

export interface VectorEllipseObject extends VectorObjectBase {
  kind: 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VectorPolygonObject extends VectorObjectBase {
  kind: 'polygon';
  cx: number;
  cy: number;
  radius: number;
  sides: number;
  isStar: boolean;
  innerRatio: number; // 0.15..0.9 for stars
}

export interface VectorLineObject extends VectorObjectBase {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface VectorTextObject extends VectorObjectBase {
  kind: 'text';
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  fontFamily: string;
  fontSizePx: number;
  fontWeight: number;
  fontStretch: string;
  letterSpacingPx: number;
  lineHeight: number;
  textAlign: 'left' | 'center' | 'right';
  vertical: boolean;
}

export type VectorObject =
  | VectorPathObject
  | VectorRectObject
  | VectorEllipseObject
  | VectorPolygonObject
  | VectorLineObject
  | VectorTextObject;

export type BooleanOp = 'unite' | 'subtract' | 'intersect' | 'exclude';

export type AlignMode =
  | 'left'
  | 'centerH'
  | 'right'
  | 'top'
  | 'centerV'
  | 'bottom'
  | 'distributeH'
  | 'distributeV';

export interface SmartGuideLine {
  orientation: 'v' | 'h';
  pos: number;
  from: number;
  to: number;
}

export interface AnchorSelection {
  objectId: string;
  subpathIndex: number;
  anchorIndex: number;
}

export function createDefaultStroke(width = 0, color = '#000000'): VectorStroke {
  return {
    paint: width > 0 ? { type: 'solid', color, alpha: 1 } : { type: 'none' },
    width,
    lineCap: 'butt',
    lineJoin: 'miter',
    dashArray: [],
  };
}
