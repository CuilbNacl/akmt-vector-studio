import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Crop,
  Download,
  Eye,
  FileDown,
  Hand,
  Layers,
  Maximize2,
  MousePointer2,
  Move,
  PenTool,
  RotateCcw,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { writePsd } from 'ag-psd';
import { CanvasGuide, CanvasGuidesOverlay, snapToGuides } from './CanvasGuidesOverlay';
import {
  MaskAnchor,
  MaskBoolOp,
  MaskShape,
  PortraitMaskConfig,
  renderPortraitMaskCanvas,
  traceMaskShape,
} from '../engine/maskEngine';
import { downloadBlob } from '../engine/psdExporter';
import { loadFlattenedPsdAsImage } from '../engine/psdLoader';
import { CARD_DPI } from '../engine/types';

interface CutoutStudioViewProps {
  canvasW: number;
  canvasH: number;
  templateLabel: string;
  supportsBgLayer: boolean;
  /** Optional non-destructive template reference overlay layers (like PS guide layers) */
  templateOverlayLayers?: {
    textWhite?: HTMLCanvasElement | null;
    textColor?: HTMLCanvasElement | null;
    textOverlay?: HTMLCanvasElement | null;
  } | null;
  onApplyToTemplate: (result: {
    characterDataUrl: string;
    backgroundDataUrl: string;
    fileName: string;
    includeBackground: boolean;
  }) => void;
  showToast: (msg: string) => void;
}

const BOOL_META: Record<MaskBoolOp, { label: string; short: string; color: string; desc: string }> = {
  add: { label: '合并', short: '+', color: '#22c55e', desc: '相加（保留人物区域）' },
  subtract: { label: '减去', short: '−', color: '#ef4444', desc: '从选区中挖空去除' },
  intersect: { label: '交叉', short: '∩', color: '#38bdf8', desc: '仅保留重叠交集' },
  exclude: { label: '排除', short: '⊕', color: '#f59e0b', desc: '去除重叠区域 (XOR)' },
};

function cloneMask(m: PortraitMaskConfig): PortraitMaskConfig {
  return {
    ...m,
    shapes: m.shapes.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p })),
    })),
  };
}

function snapAngle45(ox: number, oy: number, tx: number, ty: number): { x: number; y: number } {
  const dx = tx - ox;
  const dy = ty - oy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return { x: ox, y: oy };
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return { x: ox + Math.cos(snapped) * len, y: oy + Math.sin(snapped) * len };
}

function shapeToSvgD(shape: MaskShape, previewPt?: { x: number; y: number } | null): string {
  const pts = shape.points;
  if (pts.length === 0) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    d += ` C ${prev.outX.toFixed(1)} ${prev.outY.toFixed(1)}, ${curr.inX.toFixed(1)} ${curr.inY.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  if (shape.closed && pts.length >= 3) {
    const last = pts[pts.length - 1];
    const first = pts[0];
    d += ` C ${last.outX.toFixed(1)} ${last.outY.toFixed(1)}, ${first.inX.toFixed(1)} ${first.inY.toFixed(1)}, ${first.x.toFixed(1)} ${first.y.toFixed(1)} Z`;
  } else if (previewPt && pts.length >= 1) {
    const last = pts[pts.length - 1];
    d += ` C ${last.outX.toFixed(1)} ${last.outY.toFixed(1)}, ${previewPt.x.toFixed(1)} ${previewPt.y.toFixed(1)}, ${previewPt.x.toFixed(1)} ${previewPt.y.toFixed(1)}`;
  }
  return d;
}

/**
 * Builds a progressive mipmap pyramid ONCE on image load so dragging/scaling
 * huge 10240x10240 artwork runs at instant 60 FPS with high-quality resampling.
 */
function buildMipmapPyramid(source: HTMLImageElement | HTMLCanvasElement): Array<HTMLImageElement | HTMLCanvasElement> {
  const levels: Array<HTMLImageElement | HTMLCanvasElement> = [source];
  let cur: HTMLImageElement | HTMLCanvasElement = source;
  let cw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  let ch = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  while (cw > 1200 || ch > 1200) {
    const nw = Math.max(1, Math.round(cw * 0.5));
    const nh = Math.max(1, Math.round(ch * 0.5));
    const step = document.createElement('canvas');
    step.width = nw;
    step.height = nh;
    const sCtx = step.getContext('2d')!;
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.drawImage(cur, 0, 0, nw, nh);
    levels.push(step);
    cur = step;
    cw = nw;
    ch = nh;
  }
  return levels;
}

function getSourceDims(src: HTMLImageElement | HTMLCanvasElement): { w: number; h: number } {
  return src instanceof HTMLImageElement
    ? { w: src.naturalWidth || src.width, h: src.naturalHeight || src.height }
    : { w: src.width, h: src.height };
}

/**
 * Draws the best pre-built mipmap level directly onto `ctx` (zero canvas allocation per frame!).
 * When `interactiveFast` is true, caps source mip to <= 2600px so 10K+ images drag/zoom at 60 FPS.
 */
function drawFromMipmapsToCtx(
  ctx: CanvasRenderingContext2D,
  mipmaps: Array<HTMLImageElement | HTMLCanvasElement>,
  origW: number,
  origH: number,
  targetW: number,
  targetH: number,
  transform: { x: number; y: number; scale: number },
  interactiveFast = false
): void {
  const finalScale = (targetH / origH) * transform.scale;
  const dw = origW * finalScale;
  const dh = origH * finalScale;

  let best = mipmaps[0];
  for (let i = 1; i < mipmaps.length; i++) {
    const m = mipmaps[i];
    const { w: mw, h: mh } = getSourceDims(m);
    if (interactiveFast) {
      // During active drag/scale, pick a GPU-friendly mip (<= 2600px) to guarantee 60 FPS!
      if (mw >= Math.min(dw, 2200) || mw > 2600 || mh > 2600) {
        best = m;
      } else {
        break;
      }
    } else if (mw >= dw * 1.1 && mh >= dh * 1.1) {
      best = m;
    } else {
      break;
    }
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = interactiveFast ? 'medium' : 'high';
  const dx = (targetW - dw) / 2 + transform.x;
  const dy = (targetH - dh) / 2 + transform.y;
  ctx.drawImage(best, dx, dy, dw, dh);
}

function renderFromMipmaps(
  mipmaps: Array<HTMLImageElement | HTMLCanvasElement>,
  origW: number,
  origH: number,
  targetW: number,
  targetH: number,
  transform: { x: number; y: number; scale: number }
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  drawFromMipmapsToCtx(out.getContext('2d')!, mipmaps, origW, origH, targetW, targetH, transform, false);
  return out;
}

/**
 * Photoshop-equivalent Image -> Trim (`裁切`):
 * Scans on a fast proxy mip to locate tight content bounds, then crops the full-resolution source cleanly.
 */
function trimSourceImage(
  source: HTMLImageElement | HTMLCanvasElement,
  mipmaps: Array<HTMLImageElement | HTMLCanvasElement>,
  opts: {
    basedOn: 'transparent' | 'topLeft' | 'bottomRight';
    top: boolean;
    bottom: boolean;
    left: boolean;
    right: boolean;
  }
): HTMLCanvasElement | null {
  const { w: origW, h: origH } = getSourceDims(source);
  if (!origW || !origH) return null;

  // Use a <= 2048px mip for ultra-fast scan (<15ms even for 10240x10240!)
  let scanSrc: HTMLImageElement | HTMLCanvasElement = mipmaps[mipmaps.length - 1] || source;
  for (let i = 0; i < mipmaps.length; i++) {
    const d = getSourceDims(mipmaps[i]);
    if (d.w <= 2048 && d.h <= 2048) {
      scanSrc = mipmaps[i];
      break;
    }
  }
  const { w: sw, h: sh } = getSourceDims(scanSrc);
  const scanCanvas = document.createElement('canvas');
  scanCanvas.width = sw;
  scanCanvas.height = sh;
  const sCtx = scanCanvas.getContext('2d', { willReadFrequently: true })!;
  sCtx.drawImage(scanSrc, 0, 0, sw, sh);
  const data = sCtx.getImageData(0, 0, sw, sh).data;

  const refIdx = opts.basedOn === 'bottomRight' ? ((sh - 1) * sw + (sw - 1)) * 4 : 0;
  const refR = data[refIdx];
  const refG = data[refIdx + 1];
  const refB = data[refIdx + 2];
  const refA = data[refIdx + 3];

  const isTrimPixel = (idx: number): boolean => {
    const a = data[idx + 3];
    if (opts.basedOn === 'transparent') return a <= 4;
    if (refA <= 4) return a <= 4;
    return (
      Math.abs(data[idx] - refR) <= 6 &&
      Math.abs(data[idx + 1] - refG) <= 6 &&
      Math.abs(data[idx + 2] - refB) <= 6 &&
      Math.abs(a - refA) <= 6
    );
  };

  let minX = 0;
  let maxX = sw - 1;
  let minY = 0;
  let maxY = sh - 1;

  if (opts.top) {
    outerTop: for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        if (!isTrimPixel((y * sw + x) * 4)) {
          minY = y;
          break outerTop;
        }
      }
      if (y === sh - 1) return null; // entire image would be trimmed
    }
  }
  if (opts.bottom) {
    outerBot: for (let y = sh - 1; y >= minY; y--) {
      for (let x = 0; x < sw; x++) {
        if (!isTrimPixel((y * sw + x) * 4)) {
          maxY = y;
          break outerBot;
        }
      }
    }
  }
  if (opts.left) {
    outerLeft: for (let x = 0; x < sw; x++) {
      for (let y = minY; y <= maxY; y++) {
        if (!isTrimPixel((y * sw + x) * 4)) {
          minX = x;
          break outerLeft;
        }
      }
    }
  }
  if (opts.right) {
    outerRight: for (let x = sw - 1; x >= minX; x--) {
      for (let y = minY; y <= maxY; y++) {
        if (!isTrimPixel((y * sw + x) * 4)) {
          maxX = x;
          break outerRight;
        }
      }
    }
  }

  // Map scan coords back to full-res coords with 1-scan-pixel safety margin
  const rx = origW / sw;
  const ry = origH / sh;
  const fx0 = opts.left ? Math.max(0, Math.floor(minX * rx)) : 0;
  const fy0 = opts.top ? Math.max(0, Math.floor(minY * ry)) : 0;
  const fx1 = opts.right ? Math.min(origW, Math.ceil((maxX + 1) * rx)) : origW;
  const fy1 = opts.bottom ? Math.min(origH, Math.ceil((maxY + 1) * ry)) : origH;
  const fw = Math.max(1, fx1 - fx0);
  const fh = Math.max(1, fy1 - fy0);

  // Cap cropped canvas at 4096px on longest edge (already > 1.6x 600 DPI canvas!) so memory stays ultra-light
  const maxEdge = 4096;
  const outScale = Math.max(fw, fh) > maxEdge ? maxEdge / Math.max(fw, fh) : 1;
  const outW = Math.max(1, Math.round(fw * outScale));
  const outH = Math.max(1, Math.round(fh * outScale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const oCtx = out.getContext('2d')!;
  oCtx.imageSmoothingEnabled = true;
  oCtx.imageSmoothingQuality = 'high';
  oCtx.drawImage(source, fx0, fy0, fw, fh, 0, 0, outW, outH);
  return out;
}

export const CutoutStudioView: React.FC<CutoutStudioViewProps> = ({
  canvasW,
  canvasH,
  templateLabel,
  supportsBgLayer,
  templateOverlayLayers,
  onApplyToTemplate,
  showToast,
}) => {
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | HTMLCanvasElement | null>(null);
  const [sourceMips, setSourceMips] = useState<Array<HTMLImageElement | HTMLCanvasElement>>([]);
  const [sourceName, setSourceName] = useState<string>('');
  const [resampledInfo, setResampledInfo] = useState<string>('');
  const [imgTransform, setImgTransform] = useState({ x: 0, y: 0, scale: 1 });
  // Photoshop Free Transform (T): active immediately on image import; locked after confirm (✓)
  const [isTransforming, setIsTransforming] = useState(false);
  const [isInteractingImg, setIsInteractingImg] = useState(false);
  const transformBackupRef = useRef<{ x: number; y: number; scale: number } | null>(null);
  // Photoshop Image -> Trim (`裁切`) dialog state
  const [trimOpen, setTrimOpen] = useState(false);
  const [trimOpts, setTrimOpts] = useState<{
    basedOn: 'transparent' | 'topLeft' | 'bottomRight';
    top: boolean;
    bottom: boolean;
    left: boolean;
    right: boolean;
  }>({ basedOn: 'transparent', top: true, bottom: true, left: true, right: true });

  // Cutout mask starts empty so every `+ 合并` pen path reveals the main character
  const [mask, setMask] = useState<PortraitMaskConfig>({
    enabled: true,
    baseMode: 'empty',
    featherPx: 0,
    invert: false,
    shapes: [],
  });
  const [history, setHistory] = useState<PortraitMaskConfig[]>([]);
  // Enter studio with Photoshop Move tool (V) by default; quick-switch to Pen (P)
  const [tool, setTool] = useState<'move' | 'pen' | 'select' | 'hand'>('move');
  const [activeOp, setActiveOp] = useState<MaskBoolOp>('add');
  const [activeShapeId, setActiveShapeId] = useState<string | null>(null);
  const [selectedPt, setSelectedPt] = useState<{ shapeId: string; idx: number } | null>(null);
  const [drawingShape, setDrawingShape] = useState<MaskShape | null>(null);
  const [hoverCanvasPt, setHoverCanvasPt] = useState<{ x: number; y: number } | null>(null);
  const [previewMode, setPreviewMode] = useState<'overlay' | 'cutout' | 'background'>('overlay');
  const [refLayersVis, setRefLayersVis] = useState({
    enabled: true,
    textWhite: true,
    textColor: true,
    textOverlay: false,
    opacity: 0.75,
  });
  const [exporting, setExporting] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cam, setCam] = useState({ x: 40, y: 20, scale: 0.3 });
  const [spaceDown, setSpaceDown] = useState(false);
  const [altDown, setAltDown] = useState(false);
  const [showRulers, setShowRulers] = useState(true);
  const [guides, setGuides] = useState<CanvasGuide[]>([]);
  const [activeSnap, setActiveSnap] = useState<{ h: string | null; v: string | null }>({ h: null, v: null });

  const panRef = useRef<{ active: boolean; lastX: number; lastY: number }>({ active: false, lastX: 0, lastY: 0 });
  const cropDragRef = useRef<{ active: boolean; lastX: number; lastY: number; rawX: number; rawY: number }>({ active: false, lastX: 0, lastY: 0, rawX: 0, rawY: 0 });
  const cornerResizeRef = useRef<{
    active: boolean;
    handle: 'tl' | 'tr' | 'bl' | 'br' | 'l' | 'r' | 't' | 'b';
    anchorX: number; // fixed opposite corner/edge (or center if Alt) in canvas coords
    anchorY: number;
    startDist: number;
    origTransform: { x: number; y: number; scale: number };
    origBox: { left: number; top: number; w: number; h: number };
  } | null>(null);
  const penDragRef = useRef<{ active: boolean; ptIdx: number }>({ active: false, ptIdx: -1 });
  const handleDragRef = useRef<{
    active: boolean;
    shapeId: string;
    ptIdx: number;
    kind: 'anchor' | 'in' | 'out';
    startX: number;
    startY: number;
    orig: MaskAnchor;
    altMode: boolean;
  } | null>(null);

  const fitViewport = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 56;
    const fit = Math.min((rect.width - pad) / canvasW, (rect.height - pad) / canvasH, 1.0);
    setCam({
      scale: Math.max(0.15, fit),
      x: (rect.width - canvasW * fit) / 2,
      y: (rect.height - canvasH * fit) / 2,
    });
  }, [canvasW, canvasH]);

  useEffect(() => {
    const id = requestAnimationFrame(fitViewport);
    return () => cancelAnimationFrame(id);
  }, [fitViewport]);

  const clearAllDrags = useCallback(() => {
    panRef.current.active = false;
    cropDragRef.current.active = false;
    cornerResizeRef.current = null;
    penDragRef.current.active = false;
    handleDragRef.current = null;
    setSpaceDown(false);
    setAltDown(false);
  }, []);

  const enterFreeTransform = useCallback(() => {
    if (!sourceImg) return;
    transformBackupRef.current = { ...imgTransform };
    clearAllDrags();
    setIsTransforming(true);
    setTool('move');
  }, [sourceImg, imgTransform, clearAllDrags]);

  const confirmFreeTransform = useCallback(() => {
    transformBackupRef.current = null;
    clearAllDrags();
    setIsTransforming(false);
  }, [clearAllDrags]);

  const cancelFreeTransform = useCallback(() => {
    if (transformBackupRef.current) {
      setImgTransform(transformBackupRef.current);
      transformBackupRef.current = null;
    }
    clearAllDrags();
    setIsTransforming(false);
  }, [clearAllDrags]);

  const pushHistory = useCallback((current: PortraitMaskConfig) => {
    setHistory((h) => [...h.slice(-29), cloneMask(current)]);
  }, []);

  const handleUndo = useCallback(() => {
    if (drawingShape) {
      if (drawingShape.points.length <= 1) {
        setDrawingShape(null);
      } else {
        setDrawingShape({ ...drawingShape, points: drawingShape.points.slice(0, -1) });
      }
      return;
    }
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setMask(prev);
      return h.slice(0, -1);
    });
  }, [drawingShape]);

  const finishDrawingShape = useCallback(() => {
    if (!drawingShape || drawingShape.points.length < 3) {
      setDrawingShape(null);
      return;
    }
    // Smart Photoshop hole detection: when op is default 'add', if the newly closed shape
    // lies inside an existing closed shape (e.g. hair gap or hollow cutout), auto-switch to 'exclude' (XOR)!
    let resolvedOp: MaskBoolOp = drawingShape.op;
    if (resolvedOp === 'add' && mask.shapes.some((s) => s.closed && s.points.length >= 3)) {
      const testCanvas = document.createElement('canvas');
      testCanvas.width = 4;
      testCanvas.height = 4;
      const tCtx = testCanvas.getContext('2d')!;
      // Sample centroid + vertices of the new shape
      const pts = drawingShape.points;
      const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
      const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
      const samplePts = [{ x: cx, y: cy }, ...pts];
      const isInsideExisting = mask.shapes.some((existing) => {
        if (!existing.closed || existing.points.length < 3 || existing.op !== 'add') return false;
        traceMaskShape(tCtx, existing, 1, 1);
        let insideCount = 0;
        for (const sp of samplePts) {
          if (tCtx.isPointInPath(sp.x, sp.y)) insideCount++;
        }
        return insideCount >= Math.ceil(samplePts.length * 0.6);
      });
      if (isInsideExisting) {
        resolvedOp = 'exclude';
        showToast('检测到路径位于主体内部，已自动设为「排除 (⊕)」抠出缝隙/空洞');
      }
    }

    const closed: MaskShape = { ...drawingShape, op: resolvedOp, closed: true };
    pushHistory(mask);
    setMask((prev) => ({
      ...prev,
      enabled: true,
      shapes: [...prev.shapes, closed],
    }));
    setActiveShapeId(closed.id);
    setDrawingShape(null);
  }, [drawingShape, mask, pushHistory, showToast]);

  // Capture-phase keyboard shortcuts
  const keyActionsRef = useRef({
    drawingShape,
    selectedPt,
    mask,
    isTransforming,
    sourceImg,
    handleUndo,
    finishDrawingShape,
    pushHistory,
    clearAllDrags,
    enterFreeTransform,
    confirmFreeTransform,
    cancelFreeTransform,
  });
  keyActionsRef.current = {
    drawingShape,
    selectedPt,
    mask,
    isTransforming,
    sourceImg,
    handleUndo,
    finishDrawingShape,
    pushHistory,
    clearAllDrags,
    enterFreeTransform,
    confirmFreeTransform,
    cancelFreeTransform,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      const act = keyActionsRef.current;
      const keyLower = e.key.toLowerCase();

      // Free Transform shortcut: single-key `T` or `Alt+T` (always works in browser; `Ctrl+T` is browser-reserved for New Tab outside PWA/fullscreen)
      if ((keyLower === 't' && !e.shiftKey) || ((e.ctrlKey || e.metaKey) && keyLower === 't')) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (act.sourceImg) {
          if (act.isTransforming) act.confirmFreeTransform();
          else act.enterFreeTransform();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && keyLower === 'z') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        act.handleUndo();
        return;
      }
      if (e.key === 'Alt') {
        e.preventDefault();
        if (!e.repeat) setAltDown(true);
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        if (!e.repeat) setSpaceDown(true);
        return;
      }
      if (e.key === 'Enter') {
        if (act.isTransforming) {
          e.preventDefault();
          e.stopPropagation();
          act.confirmFreeTransform();
          return;
        }
        if (act.drawingShape) {
          e.preventDefault();
          e.stopPropagation();
          act.finishDrawingShape();
          return;
        }
      }
      if (e.key === 'Escape') {
        if (act.isTransforming) {
          e.preventDefault();
          e.stopPropagation();
          act.cancelFreeTransform();
          return;
        }
        if (act.drawingShape) {
          e.preventDefault();
          e.stopPropagation();
          setDrawingShape(null);
          return;
        }
      }
      if (keyLower === 'v') {
        e.preventDefault();
        act.clearAllDrags();
        setTool('move');
      } else if (keyLower === 'p') {
        e.preventDefault();
        if (act.isTransforming) act.confirmFreeTransform();
        act.clearAllDrags();
        setTool('pen');
      } else if (keyLower === 'a') {
        e.preventDefault();
        if (act.isTransforming) act.confirmFreeTransform();
        act.clearAllDrags();
        setTool('select');
      } else if (keyLower === 'h') {
        e.preventDefault();
        act.clearAllDrags();
        setTool('hand');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && act.selectedPt) {
        e.preventDefault();
        const sel = act.selectedPt;
        act.pushHistory(act.mask);
        setMask((prev) => ({
          ...prev,
          shapes: prev.shapes
            .map((s) => (s.id === sel.shapeId ? { ...s, points: s.points.filter((_, idx) => idx !== sel.idx) } : s))
            .filter((s) => s.points.length >= 3),
        }));
        setSelectedPt(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        e.preventDefault();
        setAltDown(false);
      } else if (e.code === 'Space') {
        setSpaceDown(false);
        panRef.current.active = false;
      }
    };
    const onGlobalPointerUp = () => {
      panRef.current.active = false;
      cropDragRef.current.active = false;
      cornerResizeRef.current = null;
      penDragRef.current.active = false;
      handleDragRef.current = null;
    };
    const onBlur = () => keyActionsRef.current.clearAllDrags();

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerup', onGlobalPointerUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerup', onGlobalPointerUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const handleUploadFile = async (file: File) => {
    try {
      let img: HTMLImageElement;
      if (/\.psd$/i.test(file.name)) {
        showToast(`正在解析 PSD：${file.name}...`);
        img = await loadFlattenedPsdAsImage(file);
      } else {
        const url = URL.createObjectURL(file);
        img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = url;
        });
      }
      const sw = img.naturalWidth || img.width;
      const sh = img.naturalHeight || img.height;
      setSourceImg(img);
      setSourceMips(buildMipmapPyramid(img));
      setSourceName(file.name.replace(/\.[^.]+$/, ''));
      setImgTransform({ x: 0, y: 0, scale: 1 });
      transformBackupRef.current = { x: 0, y: 0, scale: 1 };
      setIsTransforming(true);
      setTool('move');
      const needsResample = sw > canvasW * 1.8 || sh > canvasH * 1.8;
      setResampledInfo(
        `${sw} × ${sh} px${needsResample ? ` → 自动高质量重采样至 ${canvasW} × ${canvasH} px` : ''}`
      );
      showToast(`已载入「${file.name}」，请拖动图片或四角定位点调整构图，点击 ✓ 或按 Enter 确认`);
    } catch (err) {
      showToast(`读取文件失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Render live preview canvas directly from pre-built mipmaps (ZERO per-frame canvas allocation!)
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvasW, canvasH);

    const drawTemplateRefOverlay = () => {
      if (!refLayersVis.enabled || !templateOverlayLayers) return;
      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, refLayersVis.opacity));
      if (refLayersVis.textOverlay && templateOverlayLayers.textOverlay) {
        ctx.drawImage(templateOverlayLayers.textOverlay, 0, 0, canvasW, canvasH);
      } else {
        if (refLayersVis.textColor && templateOverlayLayers.textColor) {
          ctx.drawImage(templateOverlayLayers.textColor, 0, 0, canvasW, canvasH);
        }
        if (refLayersVis.textWhite && templateOverlayLayers.textWhite) {
          ctx.drawImage(templateOverlayLayers.textWhite, 0, 0, canvasW, canvasH);
        }
      }
      ctx.restore();
    };

    if (!sourceImg || sourceMips.length === 0) {
      drawTemplateRefOverlay();
      return;
    }

    const { w: sw, h: sh } = getSourceDims(sourceImg);
    const hasMask = mask.shapes.some((s) => s.closed && s.points.length >= 3);

    if (previewMode === 'background' || !hasMask) {
      drawFromMipmapsToCtx(ctx, sourceMips, sw, sh, canvasW, canvasH, imgTransform, isInteractingImg);
      drawTemplateRefOverlay();
      return;
    }

    const maskCanvas = renderPortraitMaskCanvas(mask, canvasW, canvasH);
    if (previewMode === 'cutout') {
      drawFromMipmapsToCtx(ctx, sourceMips, sw, sh, canvasW, canvasH, imgTransform, isInteractingImg);
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(maskCanvas, 0, 0);
      ctx.restore();
    } else {
      drawFromMipmapsToCtx(ctx, sourceMips, sw, sh, canvasW, canvasH, imgTransform, isInteractingImg);
      const ruby = document.createElement('canvas');
      ruby.width = canvasW;
      ruby.height = canvasH;
      const rCtx = ruby.getContext('2d')!;
      rCtx.fillStyle = 'rgba(239, 68, 68, 0.34)';
      rCtx.fillRect(0, 0, canvasW, canvasH);
      rCtx.globalCompositeOperation = 'destination-out';
      rCtx.drawImage(maskCanvas, 0, 0);
      ctx.drawImage(ruby, 0, 0);
    }
    drawTemplateRefOverlay();
  }, [sourceImg, sourceMips, imgTransform, isInteractingImg, mask, previewMode, canvasW, canvasH, templateOverlayLayers, refLayersVis]);

  const handleConfirmTrim = () => {
    if (!sourceImg || sourceMips.length === 0) return;
    const { w: oldW, h: oldH } = getSourceDims(sourceImg);
    const trimmed = trimSourceImage(sourceImg, sourceMips, trimOpts);
    if (!trimmed) {
      showToast('未检测到可保留的非裁切像素');
      return;
    }
    const newMips = buildMipmapPyramid(trimmed);
    setSourceImg(trimmed);
    setSourceMips(newMips);
    setImgTransform({ x: 0, y: 0, scale: 1 });
    transformBackupRef.current = { x: 0, y: 0, scale: 1 };
    setIsTransforming(true);
    setTool('move');
    setResampledInfo(`已裁切：${oldW}×${oldH} → ${trimmed.width}×${trimmed.height} px`);
    setTrimOpen(false);
    showToast(`裁切完成：${trimmed.width} × ${trimmed.height} px`);
  };

  const clientToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - cam.x) / cam.scale,
        y: (clientY - rect.top - cam.y) / cam.scale,
      };
    },
    [cam]
  );

  // Exact image bounding box in canvas coordinates (for PS Free Transform handles)
  const imgBox = useMemo(() => {
    if (!sourceImg) return null;
    const { w: sw, h: sh } = getSourceDims(sourceImg);
    if (!sw || !sh) return null;
    const finalScale = (canvasH / sh) * imgTransform.scale;
    const w = sw * finalScale;
    const h = sh * finalScale;
    const left = (canvasW - w) / 2 + imgTransform.x;
    const top = (canvasH - h) / 2 + imgTransform.y;
    return { left, top, w, h, cx: left + w / 2, cy: top + h / 2 };
  }, [sourceImg, canvasW, canvasH, imgTransform]);

  // Native non-passive wheel listener: exact Photoshop / main-stage navigation!
  // - Plain wheel: pan vertically (and horizontally via trackpad deltaX)
  // - Ctrl + wheel: pan horizontally (preventing browser zoom!)
  // - Alt + wheel: zoom viewport around cursor (15% - 3200%)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.altKey) {
        const rect = el.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        setCam((prev) => {
          const nextScale = Math.max(0.04, Math.min(32.0, prev.scale * factor));
          const ratio = nextScale / prev.scale;
          return {
            scale: nextScale,
            x: mx - (mx - prev.x) * ratio,
            y: my - (my - prev.y) * ratio,
          };
        });
      } else if (e.ctrlKey || e.metaKey) {
        setCam((prev) => ({ ...prev, x: prev.x - e.deltaY }));
      } else {
        setCam((prev) => ({ ...prev, x: prev.x - e.deltaX, y: prev.y - e.deltaY }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const startCornerResize = (e: React.PointerEvent, handle: 'tl' | 'tr' | 'bl' | 'br' | 'l' | 'r' | 't' | 'b') => {
    if (!isTransforming || !imgBox || spaceDown) return;
    e.stopPropagation();
    const pt = clientToCanvas(e.clientX, e.clientY);
    let anchorX = imgBox.cx;
    let anchorY = imgBox.cy;
    if (!e.altKey) {
      if (handle === 'tl' || handle === 'bl' || handle === 'l') anchorX = imgBox.left + imgBox.w;
      else if (handle === 'tr' || handle === 'br' || handle === 'r') anchorX = imgBox.left;
      if (handle === 'tl' || handle === 'tr' || handle === 't') anchorY = imgBox.top + imgBox.h;
      else if (handle === 'bl' || handle === 'br' || handle === 'b') anchorY = imgBox.top;
    }
    const startDist =
      handle === 'l' || handle === 'r'
        ? Math.max(10, Math.abs(pt.x - anchorX))
        : handle === 't' || handle === 'b'
          ? Math.max(10, Math.abs(pt.y - anchorY))
          : Math.max(10, Math.hypot(pt.x - anchorX, pt.y - anchorY));
    cornerResizeRef.current = {
      active: true,
      handle,
      anchorX,
      anchorY,
      startDist,
      origTransform: { ...imgTransform },
      origBox: { left: imgBox.left, top: imgBox.top, w: imgBox.w, h: imgBox.h },
    };
    setIsInteractingImg(true);
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (spaceDown || tool === 'hand' || e.button === 1) {
      e.preventDefault();
      panRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      return;
    }
    if (e.button !== 0) return;

    // When NOT in Ctrl+T Free Transform, Move tool (V) pans the canvas (image is locked!)
    if (!isTransforming && tool === 'move') {
      panRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      return;
    }

    if (!sourceImg) return;

    // Inside Free Transform: dragging on the image moves the image directly!
    if (isTransforming) {
      cropDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, rawX: imgTransform.x, rawY: imgTransform.y };
      setIsInteractingImg(true);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      return;
    }

    const pt = clientToCanvas(e.clientX, e.clientY);
    if (tool === 'pen') {
      if (drawingShape && drawingShape.points.length >= 3) {
        const first = drawingShape.points[0];
        if (Math.hypot(pt.x - first.x, pt.y - first.y) <= 14 / cam.scale) {
          finishDrawingShape();
          return;
        }
      }
      const newAnchor: MaskAnchor = {
        x: pt.x, y: pt.y, inX: pt.x, inY: pt.y, outX: pt.x, outY: pt.y,
      };
      if (!drawingShape) {
        setDrawingShape({
          id: `cut-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          op: activeOp,
          closed: false,
          points: [newAnchor],
        });
        penDragRef.current = { active: true, ptIdx: 0 };
      } else {
        const nextPts = [...drawingShape.points, newAnchor];
        setDrawingShape({ ...drawingShape, points: nextPts });
        penDragRef.current = { active: true, ptIdx: nextPts.length - 1 };
      }
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panRef.current.active) {
      const dx = e.clientX - panRef.current.lastX;
      const dy = e.clientY - panRef.current.lastY;
      panRef.current.lastX = e.clientX;
      panRef.current.lastY = e.clientY;
      setCam((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
      return;
    }
    if (cropDragRef.current.active) {
      const dx = (e.clientX - cropDragRef.current.lastX) / cam.scale;
      const dy = (e.clientY - cropDragRef.current.lastY) / cam.scale;
      cropDragRef.current.lastX = e.clientX;
      cropDragRef.current.lastY = e.clientY;
      cropDragRef.current.rawX += dx;
      cropDragRef.current.rawY += dy;
      const rawX = cropDragRef.current.rawX;
      const rawY = cropDragRef.current.rawY;
      const threshold = Math.max(8, 12 / Math.max(0.15, cam.scale));
      const halfW = imgBox ? imgBox.w / 2 : 0;
      const halfH = imgBox ? imgBox.h / 2 : 0;
      const sx = snapToGuides(
        rawX,
        halfW > 0 ? [canvasW / 2, canvasW / 2 - halfW, canvasW / 2 + halfW] : [canvasW / 2],
        guides,
        'v',
        threshold,
        [canvasW / 2]
      );
      const sy = snapToGuides(
        rawY,
        halfH > 0 ? [canvasH / 2, canvasH / 2 - halfH, canvasH / 2 + halfH] : [canvasH / 2],
        guides,
        'h',
        threshold,
        [canvasH / 2]
      );
      setActiveSnap({ h: sy.guideId, v: sx.guideId });
      setImgTransform((p) => ({ ...p, x: sx.snapped, y: sy.snapped }));
      return;
    }

    const pt = clientToCanvas(e.clientX, e.clientY);
    setHoverCanvasPt(pt);

    // Dragging any Free Transform corner OR edge handle to scale image proportionally (with guide snapping!)
    const cr = cornerResizeRef.current;
    if (cr && cr.active) {
      const curDist =
        cr.handle === 'l' || cr.handle === 'r'
          ? Math.max(10, Math.abs(pt.x - cr.anchorX))
          : cr.handle === 't' || cr.handle === 'b'
            ? Math.max(10, Math.abs(pt.y - cr.anchorY))
            : Math.max(10, Math.hypot(pt.x - cr.anchorX, pt.y - cr.anchorY));
      const ratio = curDist / cr.startDist;
      let nextScale = Math.max(0.1, Math.min(6.0, cr.origTransform.scale * ratio));

      // Magnetic snapping of active moving edge(s) to guides & canvas center
      const threshold = Math.max(8, 12 / Math.max(0.15, cam.scale));
      let snapH: string | null = null;
      let snapV: string | null = null;
      let bestDist = threshold + 1;
      let snappedScale = nextScale;

      const trySnapResizeEdge = (axis: 'h' | 'v', edgeSign: -1 | 1) => {
        const origSize = axis === 'v' ? cr.origBox.w : cr.origBox.h;
        const anchor = axis === 'v' ? cr.anchorX : cr.anchorY;
        const curRatio = nextScale / cr.origTransform.scale;
        const curEdge = anchor + edgeSign * origSize * curRatio;
        const targets: Array<{ id: string; pos: number }> = [
          ...guides.filter((g) => g.axis === axis).map((g) => ({ id: g.id, pos: g.pos })),
          { id: `center-${axis}`, pos: (axis === 'v' ? canvasW : canvasH) / 2 },
        ];
        for (const t of targets) {
          const d = Math.abs(t.pos - curEdge);
          if (d <= threshold && d < bestDist) {
            const neededSize = (t.pos - anchor) * edgeSign;
            if (neededSize > 20) {
              const candScale = cr.origTransform.scale * (neededSize / Math.max(1, origSize));
              if (candScale >= 0.1 && candScale <= 6.0) {
                bestDist = d;
                snappedScale = candScale;
                if (axis === 'v') {
                  snapV = t.id;
                  snapH = null;
                } else {
                  snapH = t.id;
                  snapV = null;
                }
              }
            }
          }
        }
      };

      if (cr.handle === 'l' || cr.handle === 'tl' || cr.handle === 'bl') trySnapResizeEdge('v', -1);
      if (cr.handle === 'r' || cr.handle === 'tr' || cr.handle === 'br') trySnapResizeEdge('v', 1);
      if (cr.handle === 't' || cr.handle === 'tl' || cr.handle === 'tr') trySnapResizeEdge('h', -1);
      if (cr.handle === 'b' || cr.handle === 'bl' || cr.handle === 'br') trySnapResizeEdge('h', 1);

      nextScale = snappedScale;
      setActiveSnap({ h: snapH, v: snapV });

      const actualRatio = nextScale / cr.origTransform.scale;
      const origCx = cr.origBox.left + cr.origBox.w / 2;
      const origCy = cr.origBox.top + cr.origBox.h / 2;
      const nextCx = cr.anchorX + (origCx - cr.anchorX) * actualRatio;
      const nextCy = cr.anchorY + (origCy - cr.anchorY) * actualRatio;
      setImgTransform({
        scale: nextScale,
        x: Math.round(nextCx - canvasW / 2),
        y: Math.round(nextCy - canvasH / 2),
      });
      return;
    }

    if (penDragRef.current.active && drawingShape) {
      const idx = penDragRef.current.ptIdx;
      const shiftSnap = e.shiftKey;
      setDrawingShape((prev) => {
        if (!prev || !prev.points[idx]) return prev;
        const pts = [...prev.points];
        const a = pts[idx];
        const target = shiftSnap ? snapAngle45(a.x, a.y, pt.x, pt.y) : pt;
        const dx = target.x - a.x;
        const dy = target.y - a.y;
        pts[idx] = { ...a, outX: a.x + dx, outY: a.y + dy, inX: a.x - dx, inY: a.y - dy };
        return { ...prev, points: pts };
      });
      return;
    }

    const hd = handleDragRef.current;
    if (hd && hd.active) {
      const dx = pt.x - hd.startX;
      const dy = pt.y - hd.startY;
      const altBreak = e.altKey || hd.altMode;
      const shiftSnap = e.shiftKey;
      const updatePoints = (points: MaskAnchor[]) => {
        const pts = [...points];
        const o = hd.orig;
        if (hd.kind === 'anchor') {
          const moved = shiftSnap ? snapAngle45(o.x, o.y, o.x + dx, o.y + dy) : { x: o.x + dx, y: o.y + dy };
          const mdx = moved.x - o.x;
          const mdy = moved.y - o.y;
          pts[hd.ptIdx] = {
            x: o.x + mdx, y: o.y + mdy, inX: o.inX + mdx, inY: o.inY + mdy, outX: o.outX + mdx, outY: o.outY + mdy,
          };
        } else if (hd.kind === 'out') {
          const snapped = shiftSnap ? snapAngle45(o.x, o.y, o.outX + dx, o.outY + dy) : { x: o.outX + dx, y: o.outY + dy };
          pts[hd.ptIdx] = {
            ...o, outX: snapped.x, outY: snapped.y,
            ...(altBreak ? {} : { inX: o.x - (snapped.x - o.x), inY: o.y - (snapped.y - o.y) }),
          };
        } else {
          const snapped = shiftSnap ? snapAngle45(o.x, o.y, o.inX + dx, o.inY + dy) : { x: o.inX + dx, y: o.inY + dy };
          pts[hd.ptIdx] = {
            ...o, inX: snapped.x, inY: snapped.y,
            ...(altBreak ? {} : { outX: o.x - (snapped.x - o.x), outY: o.y - (snapped.y - o.y) }),
          };
        }
        return pts;
      };
      if (hd.shapeId === '__drawing__') {
        setDrawingShape((prev) => (prev ? { ...prev, points: updatePoints(prev.points) } : prev));
      } else {
        setMask((prev) => ({
          ...prev,
          shapes: prev.shapes.map((s) => (s.id === hd.shapeId ? { ...s, points: updatePoints(s.points) } : s)),
        }));
      }
    }
  };

  const handleStagePointerUp = (e?: React.PointerEvent<HTMLDivElement>) => {
    panRef.current.active = false;
    cropDragRef.current.active = false;
    cornerResizeRef.current = null;
    penDragRef.current.active = false;
    handleDragRef.current = null;
    setIsInteractingImg(false);
    setActiveSnap({ h: null, v: null });
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  const startHandleDrag = (
    e: React.PointerEvent,
    shapeId: string,
    ptIdx: number,
    kind: 'anchor' | 'in' | 'out',
    orig: MaskAnchor
  ) => {
    const isAltPen = tool === 'pen' && (e.altKey || altDown);
    if (spaceDown || (tool !== 'select' && !isAltPen)) return;
    e.stopPropagation();
    if (shapeId !== '__drawing__') {
      pushHistory(mask);
      setActiveShapeId(shapeId);
      setSelectedPt({ shapeId, idx: ptIdx });
    }
    const pt = clientToCanvas(e.clientX, e.clientY);
    handleDragRef.current = {
      active: true, shapeId, ptIdx, kind, startX: pt.x, startY: pt.y, orig: { ...orig }, altMode: isAltPen,
    };
  };

  const toggleAnchorSmooth = (shapeId: string, ptIdx: number) => {
    pushHistory(mask);
    setMask((prev) => ({
      ...prev,
      shapes: prev.shapes.map((s) => {
        if (s.id !== shapeId) return s;
        const pts = [...s.points];
        const a = pts[ptIdx];
        const hasH = Math.hypot(a.inX - a.x, a.inY - a.y) > 2 || Math.hypot(a.outX - a.x, a.outY - a.y) > 2;
        if (hasH) {
          pts[ptIdx] = { ...a, inX: a.x, inY: a.y, outX: a.x, outY: a.y };
        } else {
          const p0 = pts[(ptIdx - 1 + pts.length) % pts.length];
          const p1 = pts[(ptIdx + 1) % pts.length];
          const vx = (p1.x - p0.x) * 0.2;
          const vy = (p1.y - p0.y) * 0.2;
          pts[ptIdx] = { ...a, inX: a.x - vx, inY: a.y - vy, outX: a.x + vx, outY: a.y + vy };
        }
        return { ...s, points: pts };
      }),
    }));
  };

  // Build final 2 layers at full crisp 600 DPI resolution: background (full resampled) + character (masked cutout)
  const buildTwoLayers = () => {
    if (!sourceImg || sourceMips.length === 0) return null;
    const finalMask =
      drawingShape && drawingShape.points.length >= 3
        ? { ...mask, shapes: [...mask.shapes, { ...drawingShape, closed: true }] }
        : mask;
    const hasClosed = finalMask.shapes.some((s) => s.closed && s.points.length >= 3);
    if (!hasClosed) {
      showToast('请先用钢笔圈出至少一个闭合的人物区域');
      return null;
    }
    const { w: sw, h: sh } = getSourceDims(sourceImg);
    const fullBgCanvas = renderFromMipmaps(sourceMips, sw, sh, canvasW, canvasH, imgTransform);
    const maskCanvas = renderPortraitMaskCanvas(finalMask, canvasW, canvasH);
    const charCanvas = document.createElement('canvas');
    charCanvas.width = canvasW;
    charCanvas.height = canvasH;
    const cCtx = charCanvas.getContext('2d')!;
    cCtx.drawImage(fullBgCanvas, 0, 0);
    cCtx.globalCompositeOperation = 'destination-in';
    cCtx.drawImage(maskCanvas, 0, 0);
    return { bgCanvas: fullBgCanvas, charCanvas };
  };

  const handleApply = (includeBackground: boolean) => {
    const res = buildTwoLayers();
    if (!res) return;
    onApplyToTemplate({
      characterDataUrl: res.charCanvas.toDataURL('image/png'),
      backgroundDataUrl: res.bgCanvas.toDataURL('image/png'),
      fileName: sourceName || '抠图立绘',
      includeBackground,
    });
  };

  const handleExportDualPsd = () => {
    const res = buildTwoLayers();
    if (!res) return;
    setExporting(true);
    try {
      const baseName = sourceName || '立绘抠图';
      const buf = writePsd({
        width: canvasW,
        height: canvasH,
        channels: 4,
        bitsPerChannel: 8,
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
        children: [
          { name: `${baseName} 拷贝`, left: 0, top: 0, canvas: res.bgCanvas },
          { name: baseName, left: 0, top: 0, canvas: res.charCanvas },
        ],
      });
      downloadBlob(new Blob([buf], { type: 'application/octet-stream' }), `${baseName}-双层抠图.psd`);
      showToast(`已导出双层 PSD：${baseName}-双层抠图.psd`);
    } finally {
      setExporting(false);
    }
  };

  const handleExportCutoutPng = () => {
    const res = buildTwoLayers();
    if (!res) return;
    res.charCanvas.toBlob((blob) => {
      if (blob) {
        downloadBlob(blob, `${sourceName || '立绘'}-人物抠图.png`);
        showToast('已导出透明底人物抠图 PNG');
      }
    }, 'image/png');
  };

  const invScale = useMemo(() => 1 / Math.max(0.04, cam.scale), [cam.scale]);

  const isHoverCloseFirst =
    tool === 'pen' &&
    drawingShape &&
    drawingShape.points.length >= 3 &&
    hoverCanvasPt &&
    Math.hypot(hoverCanvasPt.x - drawingShape.points[0].x, hoverCanvasPt.y - drawingShape.points[0].y) <= 14 * invScale;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {/* Cutout Studio Toolbar */}
      <div className="pen-mask-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.psd"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadFile(f);
              e.target.value = '';
            }}
          />
          <button type="button" className="btn btn-sm btn-primary" onClick={() => fileInputRef.current?.click()}>
            <Upload size={13} /> {sourceImg ? '更换图片 / PSD' : '上传图片 / PSD'}
          </button>

          <div className="mode-pills">
            <button
              type="button"
              className={`mode-pill ${tool === 'move' ? 'active' : ''}`}
              onClick={(e) => { e.currentTarget.blur(); clearAllDrags(); setTool('move'); }}
              title="移动工具 (V)：正常拖动平移画布；按 Ctrl+T 进入图片自由变换"
            >
              <Move size={12} style={{ marginRight: 4, verticalAlign: -2 }} /> 移动 (V)
            </button>
            <button
              type="button"
              className={`mode-pill ${tool === 'pen' ? 'active' : ''}`}
              onClick={(e) => {
                e.currentTarget.blur();
                if (isTransforming) confirmFreeTransform();
                clearAllDrags();
                setTool('pen');
              }}
            >
              <PenTool size={12} style={{ marginRight: 4, verticalAlign: -2 }} /> 钢笔 (P)
            </button>
            <button
              type="button"
              className={`mode-pill ${tool === 'select' ? 'active' : ''}`}
              onClick={(e) => {
                e.currentTarget.blur();
                if (isTransforming) confirmFreeTransform();
                clearAllDrags();
                if (drawingShape) finishDrawingShape();
                setTool('select');
              }}
            >
              <MousePointer2 size={12} style={{ marginRight: 4, verticalAlign: -2 }} /> 锚点 (A)
            </button>
            <button
              type="button"
              className={`mode-pill ${tool === 'hand' ? 'active' : ''}`}
              onClick={(e) => { e.currentTarget.blur(); clearAllDrags(); setTool('hand'); }}
            >
              <Hand size={12} style={{ marginRight: 4, verticalAlign: -2 }} /> 抓手 (H)
            </button>
          </div>

          {/* Photoshop Ctrl+T Free Transform Confirm / Cancel Bar */}
          {sourceImg && (
            isTransforming ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 6, background: 'rgba(14, 177, 244, 0.14)', border: '1px solid rgba(14, 177, 244, 0.45)' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--accent)', marginRight: 2 }}>自由变换中</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={cancelFreeTransform}
                  title="取消变换 (Esc)"
                  style={{ padding: '3px 7px' }}
                >
                  <Ban size={13} />
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={confirmFreeTransform}
                  title="确定提交变换 (Enter)"
                  style={{ padding: '3px 8px' }}
                >
                  <Check size={14} /> 确定
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm"
                onClick={enterFreeTransform}
                title="进入图片自由变换（移动与四角/边缘缩放 · 快捷键 T 或 Alt+T）"
              >
                <Maximize2 size={12} /> 自由变换 (T)
              </button>
            )
          )}
          {sourceImg && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setTrimOpen(true)}
              title="仿 PS 图像→裁切：一键切除四周多余透明像素或纯色边缘"
            >
              <Crop size={12} /> 裁切
            </button>
          )}

          <div className="mode-pills">
            {(['add', 'subtract', 'intersect', 'exclude'] as MaskBoolOp[]).map((op) => (
              <button
                key={op}
                type="button"
                className={`mode-pill ${activeOp === op ? 'active' : ''}`}
                title={BOOL_META[op].desc}
                onClick={() => {
                  setActiveOp(op);
                  if (drawingShape) setDrawingShape({ ...drawingShape, op });
                }}
              >
                <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: BOOL_META[op].color, marginRight: 4 }} />
                {BOOL_META[op].label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>
            {Math.round(cam.scale * 100)}%
          </span>
          <button
            type="button"
            className={`btn btn-sm ${refLayersVis.enabled ? 'btn-primary' : ''}`}
            onClick={() => setRefLayersVis((p) => ({ ...p, enabled: !p.enabled }))}
            title="开启/关闭当前模板图层参考预览（便于对齐放图位置，不影响导出）"
          >
            <Layers size={12} /> 模板参考
          </button>
          <button
            type="button"
            className={`btn btn-sm ${showRulers ? 'btn-primary' : ''}`}
            onClick={() => setShowRulers((v) => !v)}
            title="显示/隐藏标尺与基准线（从顶/左侧标尺拖出，自由变换移动时自动吸附）"
          >
            标尺/基准线
          </button>
          {guides.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setGuides([])}
              title="清除工作台上的全部基准线"
            >
              清除基准线
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={fitViewport}>适应</button>
          <button type="button" className="btn btn-sm" disabled={history.length === 0 && !drawingShape} onClick={handleUndo}>
            <Undo2 size={13} /> 撤销
          </button>
          <div className="mode-pills">
            <button type="button" className={`mode-pill ${previewMode === 'overlay' ? 'active' : ''}`} onClick={() => setPreviewMode('overlay')}>
              <Eye size={11} style={{ marginRight: 3, verticalAlign: -1 }} /> 红膜
            </button>
            <button type="button" className={`mode-pill ${previewMode === 'cutout' ? 'active' : ''}`} onClick={() => setPreviewMode('cutout')}>
              人物层
            </button>
            <button type="button" className={`mode-pill ${previewMode === 'background' ? 'active' : ''}`} onClick={() => setPreviewMode('background')}>
              背景层
            </button>
          </div>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="pen-mask-body">
        <div
          ref={stageRef}
          className="pen-mask-stage"
          style={{
            cursor: spaceDown || tool === 'hand' || (!isTransforming && tool === 'move')
              ? 'grab'
              : isTransforming
                ? 'move'
                : tool === 'pen'
                  ? 'crosshair'
                  : 'default',
          }}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void handleUploadFile(f);
          }}
          onDoubleClick={() => {
            if (tool === 'pen' && drawingShape && drawingShape.points.length >= 3) finishDrawingShape();
          }}
        >
          {!sourceImg ? (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                color: 'var(--muted)',
              }}
            >
              <div
                onClick={() => fileInputRef.current?.click()}
                style={{
                  border: '2px dashed var(--border)',
                  borderRadius: 16,
                  padding: '44px 64px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  background: 'rgba(255,255,255,0.02)',
                }}
              >
                <Upload size={34} style={{ marginBottom: 10, opacity: 0.7 }} />
                <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)', marginBottom: 6 }}>
                  拖入或点击上传原图 / PSD 开始抠图
                </div>
                <div style={{ fontSize: 12 }}>
                  当前目标画布：{templateLabel}（{canvasW} × {canvasH} px）· 高分辨率图自动重采样
                </div>
              </div>
            </div>
          ) : (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: canvasW,
                height: canvasH,
                transformOrigin: '0 0',
                transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})`,
              }}
            >
              <canvas
                ref={previewCanvasRef}
                width={canvasW}
                height={canvasH}
                className="checkerboard"
                style={{
                  display: 'block',
                  width: canvasW,
                  height: canvasH,
                  imageRendering: cam.scale >= 3 ? 'pixelated' : 'auto',
                  boxShadow: '0 10px 40px rgba(0,0,0,0.45)',
                }}
              />

              <CanvasGuidesOverlay
                canvasW={canvasW}
                canvasH={canvasH}
                guides={guides}
                onChangeGuides={setGuides}
                showRulers={showRulers}
                activeSnapIds={activeSnap}
              />

              <svg
                width={canvasW}
                height={canvasH}
                viewBox={`0 0 ${canvasW} ${canvasH}`}
                style={{
                  position: 'absolute',
                  inset: 0,
                  overflow: 'visible',
                  pointerEvents: isTransforming || tool === 'select' || (tool === 'pen' && altDown) ? 'auto' : 'none',
                }}
              >
                {/* Photoshop Free Transform Bounding Box + Draggable 4 Edges & 4 Corners */}
                {isTransforming && imgBox && (
                  <g>
                    <rect
                      x={imgBox.left}
                      y={imgBox.top}
                      width={imgBox.w}
                      height={imgBox.h}
                      fill="none"
                      stroke="#0ea5e9"
                      strokeWidth={1.4 * invScale}
                      pointerEvents="none"
                    />
                    {/* Wide invisible hit-target border lines so dragging ANY edge line scales the image! */}
                    <line
                      x1={imgBox.left} y1={imgBox.top} x2={imgBox.left + imgBox.w} y2={imgBox.top}
                      stroke="transparent" strokeWidth={16 * invScale} style={{ cursor: 'ns-resize' }}
                      onPointerDown={(e) => startCornerResize(e, 't')}
                    />
                    <line
                      x1={imgBox.left} y1={imgBox.top + imgBox.h} x2={imgBox.left + imgBox.w} y2={imgBox.top + imgBox.h}
                      stroke="transparent" strokeWidth={16 * invScale} style={{ cursor: 'ns-resize' }}
                      onPointerDown={(e) => startCornerResize(e, 'b')}
                    />
                    <line
                      x1={imgBox.left} y1={imgBox.top} x2={imgBox.left} y2={imgBox.top + imgBox.h}
                      stroke="transparent" strokeWidth={16 * invScale} style={{ cursor: 'ew-resize' }}
                      onPointerDown={(e) => startCornerResize(e, 'l')}
                    />
                    <line
                      x1={imgBox.left + imgBox.w} y1={imgBox.top} x2={imgBox.left + imgBox.w} y2={imgBox.top + imgBox.h}
                      stroke="transparent" strokeWidth={16 * invScale} style={{ cursor: 'ew-resize' }}
                      onPointerDown={(e) => startCornerResize(e, 'r')}
                    />
                    {/* Center crosshair */}
                    <line x1={imgBox.cx - 8 * invScale} y1={imgBox.cy} x2={imgBox.cx + 8 * invScale} y2={imgBox.cy} stroke="#0ea5e9" strokeWidth={1.1 * invScale} pointerEvents="none" />
                    <line x1={imgBox.cx} y1={imgBox.cy - 8 * invScale} x2={imgBox.cx} y2={imgBox.cy + 8 * invScale} stroke="#0ea5e9" strokeWidth={1.1 * invScale} pointerEvents="none" />
                    {/* 4 Corner + 4 Midpoint Resize Handles */}
                    {(
                      [
                        { id: 'tl', x: imgBox.left, y: imgBox.top, cur: 'nwse-resize' },
                        { id: 'tr', x: imgBox.left + imgBox.w, y: imgBox.top, cur: 'nesw-resize' },
                        { id: 'bl', x: imgBox.left, y: imgBox.top + imgBox.h, cur: 'nesw-resize' },
                        { id: 'br', x: imgBox.left + imgBox.w, y: imgBox.top + imgBox.h, cur: 'nwse-resize' },
                        { id: 't', x: imgBox.cx, y: imgBox.top, cur: 'ns-resize' },
                        { id: 'b', x: imgBox.cx, y: imgBox.top + imgBox.h, cur: 'ns-resize' },
                        { id: 'l', x: imgBox.left, y: imgBox.cy, cur: 'ew-resize' },
                        { id: 'r', x: imgBox.left + imgBox.w, y: imgBox.cy, cur: 'ew-resize' },
                      ] as const
                    ).map((h) => {
                      const r = 5.0 * invScale;
                      return (
                        <rect
                          key={h.id}
                          x={h.x - r}
                          y={h.y - r}
                          width={r * 2}
                          height={r * 2}
                          fill="#ffffff"
                          stroke="#0ea5e9"
                          strokeWidth={1.5 * invScale}
                          style={{ cursor: h.cur }}
                          onPointerDown={(e) => startCornerResize(e, h.id)}
                        />
                      );
                    })}
                  </g>
                )}

                {mask.shapes.map((s) => {
                  const col = BOOL_META[s.op].color;
                  const isAct = s.id === activeShapeId;
                  return (
                    <g key={s.id}>
                      <path
                        d={shapeToSvgD(s)}
                        fill={isAct ? `${col}12` : 'none'}
                        stroke={col}
                        strokeWidth={(isAct ? 1.15 : 0.9) * invScale}
                        strokeDasharray={isAct ? undefined : `${4 * invScale} ${3 * invScale}`}
                        pointerEvents={tool === 'select' ? 'stroke' : 'none'}
                        style={{ cursor: 'pointer' }}
                        onPointerDown={(e) => {
                          if (tool === 'select') { e.stopPropagation(); setActiveShapeId(s.id); }
                        }}
                      />
                      {(tool === 'select' || (tool === 'pen' && altDown)) &&
                        isAct &&
                        s.points.map((pt, idx) => {
                          const isSel = selectedPt?.shapeId === s.id && selectedPt?.idx === idx;
                          const r = 2.8 * invScale;
                          return (
                            <g key={idx}>
                              {Math.hypot(pt.inX - pt.x, pt.inY - pt.y) > 1 && (
                                <>
                                  <line x1={pt.x} y1={pt.y} x2={pt.inX} y2={pt.inY} stroke="#94a3b8" strokeWidth={0.85 * invScale} />
                                  <circle cx={pt.inX} cy={pt.inY} r={2.2 * invScale} fill="#fff" stroke={col} strokeWidth={1.0 * invScale} style={{ cursor: 'pointer' }} onPointerDown={(e) => startHandleDrag(e, s.id, idx, 'in', pt)} />
                                </>
                              )}
                              {Math.hypot(pt.outX - pt.x, pt.outY - pt.y) > 1 && (
                                <>
                                  <line x1={pt.x} y1={pt.y} x2={pt.outX} y2={pt.outY} stroke="#94a3b8" strokeWidth={0.85 * invScale} />
                                  <circle cx={pt.outX} cy={pt.outY} r={2.2 * invScale} fill="#fff" stroke={col} strokeWidth={1.0 * invScale} style={{ cursor: 'pointer' }} onPointerDown={(e) => startHandleDrag(e, s.id, idx, 'out', pt)} />
                                </>
                              )}
                              <rect
                                x={pt.x - r} y={pt.y - r} width={r * 2} height={r * 2}
                                fill={isSel ? col : '#fff'} stroke={col} strokeWidth={1.1 * invScale}
                                style={{ cursor: 'move' }}
                                onPointerDown={(e) => startHandleDrag(e, s.id, idx, 'anchor', pt)}
                                onDoubleClick={(e) => { e.stopPropagation(); toggleAnchorSmooth(s.id, idx); }}
                              />
                            </g>
                          );
                        })}
                    </g>
                  );
                })}

                {drawingShape && (
                  <g pointerEvents={tool === 'pen' && altDown ? 'auto' : 'none'}>
                    <path
                      d={shapeToSvgD(drawingShape, altDown ? null : hoverCanvasPt)}
                      fill={`${BOOL_META[drawingShape.op].color}14`}
                      stroke={BOOL_META[drawingShape.op].color}
                      strokeWidth={1.1 * invScale}
                      pointerEvents="none"
                    />
                    {drawingShape.points.map((pt, idx) => {
                      const col = BOOL_META[drawingShape.op].color;
                      const r = (idx === 0 && isHoverCloseFirst && !altDown ? 4.4 : 2.8) * invScale;
                      const interactive = tool === 'pen' && altDown;
                      return (
                        <g key={idx}>
                          {Math.hypot(pt.inX - pt.x, pt.inY - pt.y) > 1 && (
                            <>
                              <line x1={pt.x} y1={pt.y} x2={pt.inX} y2={pt.inY} stroke="#cbd5e1" strokeWidth={0.85 * invScale} pointerEvents="none" />
                              <circle cx={pt.inX} cy={pt.inY} r={2.2 * invScale} fill="#fff" stroke={col} strokeWidth={1.0 * invScale} style={{ cursor: interactive ? 'pointer' : undefined }} onPointerDown={(e) => startHandleDrag(e, '__drawing__', idx, 'in', pt)} />
                            </>
                          )}
                          {Math.hypot(pt.outX - pt.x, pt.outY - pt.y) > 1 && (
                            <>
                              <line x1={pt.x} y1={pt.y} x2={pt.outX} y2={pt.outY} stroke="#cbd5e1" strokeWidth={0.85 * invScale} pointerEvents="none" />
                              <circle cx={pt.outX} cy={pt.outY} r={2.2 * invScale} fill="#fff" stroke={col} strokeWidth={1.0 * invScale} style={{ cursor: interactive ? 'pointer' : undefined }} onPointerDown={(e) => startHandleDrag(e, '__drawing__', idx, 'out', pt)} />
                            </>
                          )}
                          <rect
                            x={pt.x - r} y={pt.y - r} width={r * 2} height={r * 2}
                            fill={idx === 0 ? col : '#fff'} stroke={col} strokeWidth={1.1 * invScale}
                            style={{ cursor: interactive ? 'move' : undefined }}
                            onPointerDown={(e) => startHandleDrag(e, '__drawing__', idx, 'anchor', pt)}
                          />
                        </g>
                      );
                    })}
                  </g>
                )}
              </svg>
            </div>
          )}

          <div className="pen-mask-hint">
            {isTransforming
              ? '自由变换 (T)：拖拽图片移动 · 拖四角定位点缩放 · 滚轮上下 / Ctrl+滚轮左右 / Alt+滚轮缩放画板 · Enter 确定 / Esc 取消'
              : tool === 'move'
                ? '移动工具 (V)：图片已锁定，拖拽平移画板 · 按 T / Alt+T 自由变换图片 · 滚轮上下 / Ctrl+滚轮左右 / Alt+滚轮缩放 · 按 P 钢笔'
                : tool === 'pen'
                  ? '钢笔 (P)：单击打点 · 拖拉曲线（Shift 锁定45° · Alt 调手柄/锚点）· 内部闭合路径自动排除抠洞 · 滚轮上下 / Ctrl+滚轮左右 / Alt+滚轮缩放'
                  : tool === 'hand'
                    ? '抓手 (H)：拖拽平移画板 · Alt+滚轮缩放画板 · 按 V 移动 · 按 P 钢笔'
                    : '锚点 (A)：拖锚点/手柄 · Shift 锁定45° · Alt 断开对称 · 双击切换圆滑/尖角 · Delete 删点'}
          </div>
        </div>

        {/* Right Panel: Resample & Crop + Mask Settings + Apply / Export */}
        <div className="pen-mask-sidebar" style={{ width: 290 }}>
          <div className="sub-group">
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              画布构图与重采样 ({templateLabel})
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>
              {resampledInfo || `目标尺寸：${canvasW} × ${canvasH} px (600 DPI)`}
            </div>
            <div className="slider-row">
              <div className="slider-row-head">
                <span>原图缩放</span>
                <span>{Math.round(imgTransform.scale * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={4.0}
                step={0.01}
                disabled={!sourceImg}
                value={imgTransform.scale}
                onChange={(e) => setImgTransform((p) => ({ ...p, scale: Number(e.target.value) }))}
              />
            </div>
            <div className="field-grid" style={{ marginTop: 4 }}>
              <div className="field">
                <label>X 偏移</label>
                <input
                  type="number"
                  disabled={!sourceImg}
                  value={imgTransform.x}
                  onChange={(e) => setImgTransform((p) => ({ ...p, x: Number(e.target.value) || 0 }))}
                />
              </div>
              <div className="field">
                <label>Y 偏移</label>
                <input
                  type="number"
                  disabled={!sourceImg}
                  value={imgTransform.y}
                  onChange={(e) => setImgTransform((p) => ({ ...p, y: Number(e.target.value) || 0 }))}
                />
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              style={{ width: '100%', marginTop: 6 }}
              disabled={!sourceImg}
              onClick={() => setImgTransform({ x: 0, y: 0, scale: 1 })}
            >
              <RotateCcw size={11} /> 重置构图裁切
            </button>
          </div>

          {/* Template Reference Overlay Layers (like PS eye toggles for alignment) */}
          {templateOverlayLayers && (
            <div className="sub-group">
              <div className="toggle-row" style={{ marginBottom: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>模板图层参考预览</span>
                <input
                  type="checkbox"
                  checked={refLayersVis.enabled}
                  onChange={(e) => setRefLayersVis((p) => ({ ...p, enabled: e.target.checked }))}
                />
              </div>
              {refLayersVis.enabled && (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 6 }}>
                    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--muted)', margin: 0 }}>
                      <span>文字层-白（代号/条码/白线）</span>
                      <input
                        type="checkbox"
                        checked={refLayersVis.textWhite}
                        onChange={(e) => setRefLayersVis((p) => ({ ...p, textWhite: e.target.checked }))}
                      />
                    </label>
                    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--muted)', margin: 0 }}>
                      <span>文字层-彩（黑条/色条/装饰）</span>
                      <input
                        type="checkbox"
                        checked={refLayersVis.textColor}
                        onChange={(e) => setRefLayersVis((p) => ({ ...p, textColor: e.target.checked }))}
                      />
                    </label>
                    {templateOverlayLayers.textOverlay && (
                      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--muted)', margin: 0 }}>
                        <span>完整文字层（含渐变透色）</span>
                        <input
                          type="checkbox"
                          checked={refLayersVis.textOverlay}
                          onChange={(e) => setRefLayersVis((p) => ({ ...p, textOverlay: e.target.checked }))}
                        />
                      </label>
                    )}
                  </div>
                  <div className="slider-row">
                    <div className="slider-row-head">
                      <span>参考层不透明度</span>
                      <span>{Math.round(refLayersVis.opacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1.0}
                      step={0.05}
                      value={refLayersVis.opacity}
                      onChange={(e) => setRefLayersVis((p) => ({ ...p, opacity: Number(e.target.value) }))}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          <div className="sub-group">
            <div className="slider-row">
              <div className="slider-row-head">
                <span>边缘羽化</span>
                <span>{mask.featherPx} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={0.5}
                value={mask.featherPx}
                onChange={(e) => setMask((p) => ({ ...p, featherPx: Number(e.target.value) }))}
              />
            </div>
            <div className="toggle-row" style={{ marginTop: 4 }}>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>反相选区</span>
              <input
                type="checkbox"
                checked={mask.invert}
                onChange={(e) => {
                  pushHistory(mask);
                  setMask((p) => ({ ...p, invert: e.target.checked }));
                }}
              />
            </div>
          </div>

          <div className="sub-group" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 110 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>布尔路径 ({mask.shapes.length})</span>
              {mask.shapes.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    pushHistory(mask);
                    setMask((p) => ({ ...p, shapes: [] }));
                    setActiveShapeId(null);
                    setSelectedPt(null);
                  }}
                >
                  <RotateCcw size={11} /> 清空
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, overflowY: 'auto', flex: 1 }}>
              {mask.shapes.length === 0 ? (
                <div style={{ fontSize: 11, color: 'var(--muted)', textAlign: 'center', padding: '10px 4px' }}>
                  用钢笔圈出主人物并闭合路径
                </div>
              ) : (
                mask.shapes.map((s, idx) => (
                  <div
                    key={s.id}
                    onClick={() => { setActiveShapeId(s.id); setTool('select'); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 5, padding: '5px 7px', borderRadius: 6, cursor: 'pointer',
                      background: s.id === activeShapeId ? 'var(--btn-hover)' : 'var(--panel)',
                      border: `1px solid ${s.id === activeShapeId ? BOOL_META[s.op].color : 'var(--border)'}`,
                    }}
                  >
                    <span style={{ width: 16, height: 16, borderRadius: 4, background: BOOL_META[s.op].color, color: '#06141f', fontWeight: 800, fontSize: 11, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      {BOOL_META[s.op].short}
                    </span>
                    <span style={{ fontSize: 11, flex: 1 }}>路径 {idx + 1} · {s.points.length}点</span>
                    <select
                      value={s.op}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const nextOp = e.target.value as MaskBoolOp;
                        pushHistory(mask);
                        setMask((p) => ({ ...p, shapes: p.shapes.map((x) => (x.id === s.id ? { ...x, op: nextOp } : x)) }));
                      }}
                      style={{ fontSize: 11, padding: '1px 3px', width: 'auto' }}
                    >
                      <option value="add">合并</option>
                      <option value="subtract">减去</option>
                      <option value="intersect">交叉</option>
                      <option value="exclude">排除</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ padding: '2px 4px' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        pushHistory(mask);
                        setMask((p) => ({ ...p, shapes: p.shapes.filter((x) => x.id !== s.id) }));
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Apply & Export Actions */}
          <div className="sub-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 600 }}>
              <Layers size={12} style={{ marginRight: 4, verticalAlign: -1 }} />
              应用与导出（人物立绘 + 完整背景）
            </div>
            {supportsBgLayer ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!sourceImg}
                onClick={() => handleApply(true)}
                title="将抠出的人物设为正面立绘（含白墨），完整原图设为无白墨背景层，直接应用于精二/终末地通行证"
              >
                <Check size={14} /> 一键应用到「{templateLabel}」（立绘+背景）
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!sourceImg}
                onClick={() => handleApply(false)}
              >
                <Check size={14} /> 应用人物抠图到「{templateLabel}」
              </button>
            )}
            {supportsBgLayer && (
              <button type="button" className="btn btn-sm" disabled={!sourceImg} onClick={() => handleApply(false)}>
                仅应用人物抠图（不含背景）
              </button>
            )}
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                disabled={!sourceImg || exporting}
                onClick={handleExportDualPsd}
                title="导出仿阿米娅.psd的双层PSD（底层完整背景 + 顶层人物抠图）"
              >
                <FileDown size={12} /> 导出双层 PSD
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                disabled={!sourceImg}
                onClick={handleExportCutoutPng}
              >
                <Download size={12} /> 导出人物 PNG
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Photoshop Image -> Trim (`裁切`) Modal */}
      {trimOpen && (
        <div
          className="lib-modal-backdrop"
          onMouseDown={() => setTrimOpen(false)}
          style={{ zIndex: 1300 }}
        >
          <div
            className="lib-modal"
            style={{ width: 340, maxWidth: '92vw', padding: 0 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="lib-modal-header" style={{ padding: '10px 14px' }}>
              <span style={{ fontWeight: 700, fontSize: 13 }}>裁切</span>
              <button type="button" className="lib-close-btn" onClick={() => setTrimOpen(false)}>
                ×
              </button>
            </div>
            <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>基于</div>
                {(
                  [
                    ['transparent', '透明像素 (A)'],
                    ['topLeft', '左上角像素颜色 (O)'],
                    ['bottomRight', '右下角像素颜色 (M)'],
                  ] as const
                ).map(([val, lbl]) => (
                  <label key={val} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, margin: 0, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="trimBasedOn"
                      checked={trimOpts.basedOn === val}
                      onChange={() => setTrimOpts((p) => ({ ...p, basedOn: val }))}
                    />
                    {lbl}
                  </label>
                ))}
              </div>

              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>裁切</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {(
                    [
                      ['top', '顶 (T)'],
                      ['left', '左 (L)'],
                      ['bottom', '底 (B)'],
                      ['right', '右 (R)'],
                    ] as const
                  ).map(([key, lbl]) => (
                    <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, margin: 0, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={trimOpts[key]}
                        onChange={(e) => setTrimOpts((p) => ({ ...p, [key]: e.target.checked }))}
                      />
                      {lbl}
                    </label>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={() => setTrimOpen(false)}>
                  取消
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={handleConfirmTrim}>
                  确定
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
