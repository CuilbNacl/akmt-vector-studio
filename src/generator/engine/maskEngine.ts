export type MaskBoolOp = 'add' | 'subtract' | 'intersect' | 'exclude';

export interface MaskAnchor {
  x: number;
  y: number;
  inX: number;
  inY: number;
  outX: number;
  outY: number;
}

export interface MaskShape {
  id: string;
  op: MaskBoolOp;
  closed: boolean;
  points: MaskAnchor[];
}

export interface PortraitMaskConfig {
  enabled: boolean;
  /** 'frame' = template default clip (e.g. nameplate portrait frame), 'full' = full canvas, 'empty' = transparent base */
  baseMode: 'frame' | 'full' | 'empty';
  featherPx: number;
  invert: boolean;
  shapes: MaskShape[];
}

export const DEFAULT_PORTRAIT_MASK: PortraitMaskConfig = {
  enabled: false,
  baseMode: 'frame',
  featherPx: 0,
  invert: false,
  shapes: [],
};

export function createEmptyMask(baseMode: 'frame' | 'full' | 'empty' = 'frame'): PortraitMaskConfig {
  return {
    enabled: false,
    baseMode,
    featherPx: 0,
    invert: false,
    shapes: [],
  };
}

/**
 * Traces a cubic Bezier / polygon MaskShape onto a 2D canvas context.
 */
export function traceMaskShape(
  ctx: CanvasRenderingContext2D,
  shape: MaskShape,
  scaleX = 1,
  scaleY = 1
): void {
  const pts = shape.points;
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x * scaleX, pts[0].y * scaleY);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    ctx.bezierCurveTo(
      prev.outX * scaleX,
      prev.outY * scaleY,
      curr.inX * scaleX,
      curr.inY * scaleY,
      curr.x * scaleX,
      curr.y * scaleY
    );
  }
  if (shape.closed && pts.length >= 3) {
    const last = pts[pts.length - 1];
    const first = pts[0];
    ctx.bezierCurveTo(
      last.outX * scaleX,
      last.outY * scaleY,
      first.inX * scaleX,
      first.inY * scaleY,
      first.x * scaleX,
      first.y * scaleY
    );
    ctx.closePath();
  }
}

/**
 * Renders the final boolean alpha mask canvas (opaque white = visible, transparent = hidden).
 * Supports Photoshop's 4 boolean ops: add (Union), subtract, intersect, exclude (XOR).
 */
export function renderPortraitMaskCanvas(
  mask: PortraitMaskConfig,
  W: number,
  H: number,
  defaultFrameRect?: { x: number; y: number; w: number; h: number }
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d')!;

  // 1. Base mask fill
  ctx.fillStyle = '#ffffff';
  if (mask.baseMode === 'full') {
    ctx.fillRect(0, 0, W, H);
  } else if (mask.baseMode === 'frame') {
    if (defaultFrameRect) {
      ctx.fillRect(defaultFrameRect.x, defaultFrameRect.y, defaultFrameRect.w, defaultFrameRect.h);
    } else {
      ctx.fillRect(0, 0, W, H);
    }
  }
  // 'empty' starts fully transparent

  // 2. Apply each closed vector shape with its Photoshop boolean operation
  const shapeCanvas = document.createElement('canvas');
  shapeCanvas.width = W;
  shapeCanvas.height = H;
  const sCtx = shapeCanvas.getContext('2d')!;

  for (const shape of mask.shapes) {
    if (!shape.closed || shape.points.length < 3) continue;
    sCtx.clearRect(0, 0, W, H);
    sCtx.fillStyle = '#ffffff';
    traceMaskShape(sCtx, shape, 1, 1);
    sCtx.fill();

    switch (shape.op) {
      case 'add':
        ctx.globalCompositeOperation = 'source-over';
        break;
      case 'subtract':
        ctx.globalCompositeOperation = 'destination-out';
        break;
      case 'intersect':
        ctx.globalCompositeOperation = 'destination-in';
        break;
      case 'exclude':
        ctx.globalCompositeOperation = 'xor';
        break;
    }
    ctx.drawImage(shapeCanvas, 0, 0);
  }
  ctx.globalCompositeOperation = 'source-over';

  // 3. Optional invert
  if (mask.invert) {
    ctx.globalCompositeOperation = 'xor';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }

  // 4. Optional soft feather
  const feather = Math.max(0, Math.min(30, mask.featherPx || 0));
  if (feather > 0.1) {
    const blurred = document.createElement('canvas');
    blurred.width = W;
    blurred.height = H;
    const bCtx = blurred.getContext('2d')!;
    bCtx.filter = `blur(${feather}px)`;
    bCtx.drawImage(out, 0, 0);
    bCtx.filter = 'none';
    return blurred;
  }

  return out;
}

/**
 * Applies a PortraitMaskConfig to an existing portrait canvas in-place using destination-in.
 */
export function applyPortraitMaskInPlace(
  portraitCanvas: HTMLCanvasElement,
  mask: PortraitMaskConfig | undefined,
  defaultFrameRect?: { x: number; y: number; w: number; h: number }
): void {
  if (!mask || !mask.enabled) return;
  const maskCanvas = renderPortraitMaskCanvas(
    mask,
    portraitCanvas.width,
    portraitCanvas.height,
    defaultFrameRect
  );
  const ctx = portraitCanvas.getContext('2d')!;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCanvas, 0, 0);
  ctx.restore();
}
