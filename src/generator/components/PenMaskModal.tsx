import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  MousePointer2,
  PenTool,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  MaskAnchor,
  MaskBoolOp,
  MaskShape,
  PortraitMaskConfig,
  renderPortraitMaskCanvas,
  traceMaskShape,
} from '../engine/maskEngine';

interface PenMaskModalProps {
  open: boolean;
  canvasW: number;
  canvasH: number;
  /** Default portrait frame rect for 'frame' baseMode (e.g. nameplate x=214..875, y=0..H). */
  defaultFrameRect?: { x: number; y: number; w: number; h: number };
  /** Rendered card background (without front portrait, or full card) for visual reference. */
  bgCanvas: HTMLCanvasElement | null;
  /** Unclipped front portrait already transformed into canvas coordinates (W x H). */
  portraitCanvas: HTMLCanvasElement | null;
  initialMask: PortraitMaskConfig;
  onApply: (mask: PortraitMaskConfig) => void;
  onClose: () => void;
}

const BOOL_META: Record<MaskBoolOp, { label: string; short: string; color: string; desc: string }> = {
  add: { label: '合并', short: '+', color: '#22c55e', desc: '相加（显示出框区域）' },
  subtract: { label: '减去', short: '−', color: '#ef4444', desc: '从蒙版中挖空隐藏' },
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

/** Snaps vector (ox,oy)->(tx,ty) to the nearest 45° increment (0°/45°/90°/...) preserving length. */
function snapAngle45(ox: number, oy: number, tx: number, ty: number): { x: number; y: number } {
  const dx = tx - ox;
  const dy = ty - oy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return { x: ox, y: oy };
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: ox + Math.cos(snapped) * len,
    y: oy + Math.sin(snapped) * len,
  };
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

export const PenMaskModal: React.FC<PenMaskModalProps> = ({
  open,
  canvasW,
  canvasH,
  defaultFrameRect,
  bgCanvas,
  portraitCanvas,
  initialMask,
  onApply,
  onClose,
}) => {
  const [mask, setMask] = useState<PortraitMaskConfig>(() => cloneMask(initialMask));
  const [history, setHistory] = useState<PortraitMaskConfig[]>([]);
  const [tool, setTool] = useState<'pen' | 'select' | 'hand'>('pen');
  const [activeOp, setActiveOp] = useState<MaskBoolOp>('add');
  const [activeShapeId, setActiveShapeId] = useState<string | null>(null);
  const [selectedPt, setSelectedPt] = useState<{ shapeId: string; idx: number } | null>(null);
  const [drawingShape, setDrawingShape] = useState<MaskShape | null>(null);
  const [hoverCanvasPt, setHoverCanvasPt] = useState<{ x: number; y: number } | null>(null);
  const [showGhost, setShowGhost] = useState(true);
  const [showRubylith, setShowRubylith] = useState(false);

  // Viewport pan & zoom
  const stageRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [cam, setCam] = useState({ x: 0, y: 0, scale: 0.35 });
  const [spaceDown, setSpaceDown] = useState(false);
  const [altDown, setAltDown] = useState(false);

  // Drag refs
  const panRef = useRef<{ active: boolean; lastX: number; lastY: number }>({ active: false, lastX: 0, lastY: 0 });
  const penDragRef = useRef<{ active: boolean; ptIdx: number }>({ active: false, ptIdx: -1 });
  const handleDragRef = useRef<{
    active: boolean;
    shapeId: string; // '__drawing__' for currently drawing open pen path
    ptIdx: number;
    kind: 'anchor' | 'in' | 'out';
    startX: number;
    startY: number;
    orig: MaskAnchor;
    altMode: boolean;
  } | null>(null);

  // Reset state whenever modal opens
  useEffect(() => {
    if (!open) return;
    const next = cloneMask(initialMask);
    setMask({ ...next, enabled: true });
    setHistory([]);
    setDrawingShape(null);
    setSelectedPt(null);
    setActiveShapeId(next.shapes[next.shapes.length - 1]?.id ?? null);
    setTool('pen');

    // Fit canvas cleanly into stage
    requestAnimationFrame(() => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pad = 48;
      const fit = Math.min((rect.width - pad) / canvasW, (rect.height - pad) / canvasH, 1.0);
      setCam({
        scale: Math.max(0.15, fit),
        x: (rect.width - canvasW * fit) / 2,
        y: (rect.height - canvasH * fit) / 2,
      });
    });
  }, [open, initialMask, canvasW, canvasH]);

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
    let resolvedOp: MaskBoolOp = drawingShape.op;
    if (resolvedOp === 'add' && mask.shapes.some((s) => s.closed && s.points.length >= 3)) {
      const testCanvas = document.createElement('canvas');
      testCanvas.width = 4;
      testCanvas.height = 4;
      const tCtx = testCanvas.getContext('2d')!;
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
      if (isInsideExisting) resolvedOp = 'exclude';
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
  }, [drawingShape, mask, pushHistory]);

  const clearAllDrags = useCallback(() => {
    panRef.current.active = false;
    penDragRef.current.active = false;
    handleDragRef.current = null;
    setSpaceDown(false);
    setAltDown(false);
  }, []);

  // Latest-state ref so capture-phase keyboard shortcuts fire with zero rebind lag and never leak to App.tsx
  const keyActionsRef = useRef({
    drawingShape,
    selectedPt,
    mask,
    handleUndo,
    finishDrawingShape,
    onClose,
    pushHistory,
    clearAllDrags,
  });
  keyActionsRef.current = {
    drawingShape,
    selectedPt,
    mask,
    handleUndo,
    finishDrawingShape,
    onClose,
    pushHistory,
    clearAllDrags,
  };

  // Capture-phase keyboard shortcuts + global pointerup/blur safety resets (prevents stuck pan/drag!)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      const act = keyActionsRef.current;
      const keyLower = e.key.toLowerCase();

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
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        if (!e.repeat) setSpaceDown(true);
        return;
      }
      if (keyLower === 'p') {
        e.preventDefault();
        e.stopPropagation();
        act.clearAllDrags();
        setTool('pen');
      } else if (keyLower === 'a') {
        e.preventDefault();
        e.stopPropagation();
        act.clearAllDrags();
        setTool('select');
      } else if (keyLower === 'h') {
        e.preventDefault();
        e.stopPropagation();
        panRef.current.active = false;
        penDragRef.current.active = false;
        handleDragRef.current = null;
        setSpaceDown(false);
        setTool('hand');
      } else if (e.key === 'Enter' && act.drawingShape) {
        e.preventDefault();
        e.stopPropagation();
        act.finishDrawingShape();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        act.clearAllDrags();
        if (act.drawingShape) {
          setDrawingShape(null);
        } else {
          act.onClose();
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && act.selectedPt) {
        e.preventDefault();
        e.stopPropagation();
        const sel = act.selectedPt;
        act.pushHistory(act.mask);
        setMask((prev) => ({
          ...prev,
          shapes: prev.shapes
            .map((s) =>
              s.id === sel.shapeId
                ? { ...s, points: s.points.filter((_, idx) => idx !== sel.idx) }
                : s
            )
            .filter((s) => s.points.length >= 3),
        }));
        setSelectedPt(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        e.preventDefault();
        setAltDown(false);
        return;
      }
      if (e.code === 'Space') {
        setSpaceDown(false);
        panRef.current.active = false;
      }
    };
    const onGlobalPointerUp = () => {
      panRef.current.active = false;
      penDragRef.current.active = false;
      handleDragRef.current = null;
    };
    const onWindowBlur = () => {
      keyActionsRef.current.clearAllDrags();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerup', onGlobalPointerUp, true);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerup', onGlobalPointerUp, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [open]);

  // Render live masked preview onto previewCanvasRef
  useEffect(() => {
    if (!open) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvasW, canvasH);

    // 1. Card background reference
    if (bgCanvas) {
      ctx.drawImage(bgCanvas, 0, 0, canvasW, canvasH);
    }

    // 2. Ghost unclipped portrait (so user sees out-of-frame elements like ears/cat/weapons while tracing!)
    if (showGhost && portraitCanvas) {
      ctx.save();
      ctx.globalAlpha = 0.34;
      ctx.drawImage(portraitCanvas, 0, 0, canvasW, canvasH);
      ctx.restore();
    }

    // 3. Live masked portrait
    const maskCanvas = renderPortraitMaskCanvas(mask, canvasW, canvasH, defaultFrameRect);
    if (portraitCanvas) {
      const maskedPort = document.createElement('canvas');
      maskedPort.width = canvasW;
      maskedPort.height = canvasH;
      const mCtx = maskedPort.getContext('2d')!;
      mCtx.drawImage(portraitCanvas, 0, 0, canvasW, canvasH);
      mCtx.globalCompositeOperation = 'destination-in';
      mCtx.drawImage(maskCanvas, 0, 0);
      ctx.drawImage(maskedPort, 0, 0);
    }

    // 4. Optional rubylith overlay (like Photoshop Quick Mask)
    if (showRubylith) {
      const ruby = document.createElement('canvas');
      ruby.width = canvasW;
      ruby.height = canvasH;
      const rCtx = ruby.getContext('2d')!;
      rCtx.fillStyle = 'rgba(239, 68, 68, 0.32)';
      rCtx.fillRect(0, 0, canvasW, canvasH);
      rCtx.globalCompositeOperation = 'destination-out';
      rCtx.drawImage(maskCanvas, 0, 0);
      ctx.drawImage(ruby, 0, 0);
    }
  }, [open, mask, bgCanvas, portraitCanvas, canvasW, canvasH, defaultFrameRect, showGhost, showRubylith]);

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

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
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
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (spaceDown || tool === 'hand' || e.button === 1) {
      e.preventDefault();
      panRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }
    if (e.button !== 0) return;

    const pt = clientToCanvas(e.clientX, e.clientY);

    if (tool === 'pen') {
      // Check if clicking first point of active drawingShape to close it
      if (drawingShape && drawingShape.points.length >= 3) {
        const first = drawingShape.points[0];
        const hitRadius = 14 / cam.scale;
        if (Math.hypot(pt.x - first.x, pt.y - first.y) <= hitRadius) {
          finishDrawingShape();
          return;
        }
      }
      const newAnchor: MaskAnchor = {
        x: pt.x,
        y: pt.y,
        inX: pt.x,
        inY: pt.y,
        outX: pt.x,
        outY: pt.y,
      };
      if (!drawingShape) {
        const shape: MaskShape = {
          id: `mask-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          op: activeOp,
          closed: false,
          points: [newAnchor],
        };
        setDrawingShape(shape);
        penDragRef.current = { active: true, ptIdx: 0 };
      } else {
        const nextPts = [...drawingShape.points, newAnchor];
        setDrawingShape({ ...drawingShape, points: nextPts });
        penDragRef.current = { active: true, ptIdx: nextPts.length - 1 };
      }
      e.currentTarget.setPointerCapture(e.pointerId);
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

    const pt = clientToCanvas(e.clientX, e.clientY);
    setHoverCanvasPt(pt);

    // Dragging tangent handles while placing a new pen anchor (Shift snaps to 0°/45°/90°)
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
        pts[idx] = {
          ...a,
          outX: a.x + dx,
          outY: a.y + dy,
          inX: a.x - dx,
          inY: a.y - dy,
        };
        return { ...prev, points: pts };
      });
      return;
    }

    // Dragging an existing anchor or Bezier handle (Select mode OR Alt+drag in Pen mode!)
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
            x: o.x + mdx,
            y: o.y + mdy,
            inX: o.inX + mdx,
            inY: o.inY + mdy,
            outX: o.outX + mdx,
            outY: o.outY + mdy,
          };
        } else if (hd.kind === 'out') {
          const snapped = shiftSnap
            ? snapAngle45(o.x, o.y, o.outX + dx, o.outY + dy)
            : { x: o.outX + dx, y: o.outY + dy };
          const ox = snapped.x;
          const oy = snapped.y;
          pts[hd.ptIdx] = {
            ...o,
            outX: ox,
            outY: oy,
            ...(altBreak ? {} : { inX: o.x - (ox - o.x), inY: o.y - (oy - o.y) }),
          };
        } else {
          const snapped = shiftSnap
            ? snapAngle45(o.x, o.y, o.inX + dx, o.inY + dy)
            : { x: o.inX + dx, y: o.inY + dy };
          const ix = snapped.x;
          const iy = snapped.y;
          pts[hd.ptIdx] = {
            ...o,
            inX: ix,
            inY: iy,
            ...(altBreak ? {} : { outX: o.x - (ix - o.x), outY: o.y - (iy - o.y) }),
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
    penDragRef.current.active = false;
    handleDragRef.current = null;
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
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
      active: true,
      shapeId,
      ptIdx,
      kind,
      startX: pt.x,
      startY: pt.y,
      orig: { ...orig },
      altMode: isAltPen,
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
        const hasHandles =
          Math.hypot(a.inX - a.x, a.inY - a.y) > 2 || Math.hypot(a.outX - a.x, a.outY - a.y) > 2;
        if (hasHandles) {
          pts[ptIdx] = { ...a, inX: a.x, inY: a.y, outX: a.x, outY: a.y };
        } else {
          const prevPt = pts[(ptIdx - 1 + pts.length) % pts.length];
          const nextPt = pts[(ptIdx + 1) % pts.length];
          const vx = (nextPt.x - prevPt.x) * 0.2;
          const vy = (nextPt.y - prevPt.y) * 0.2;
          pts[ptIdx] = { ...a, inX: a.x - vx, inY: a.y - vy, outX: a.x + vx, outY: a.y + vy };
        }
        return { ...s, points: pts };
      }),
    }));
  };

  const invScale = useMemo(() => 1 / Math.max(0.04, cam.scale), [cam.scale]);

  if (!open) return null;

  const isHoverCloseFirst =
    tool === 'pen' &&
    drawingShape &&
    drawingShape.points.length >= 3 &&
    hoverCanvasPt &&
    Math.hypot(hoverCanvasPt.x - drawingShape.points[0].x, hoverCanvasPt.y - drawingShape.points[0].y) <=
      14 * invScale;

  return (
    <div className="pen-mask-backdrop" onMouseDown={(e) => e.stopPropagation()}>
      <div className="pen-mask-modal">
        {/* Top Toolbar */}
        <div className="pen-mask-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
              <PenTool size={15} />
              钢笔框选蒙版工具
            </span>
            <div className="mode-pills">
              <button
                type="button"
                className={`mode-pill ${tool === 'pen' ? 'active' : ''}`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  clearAllDrags();
                  setTool('pen');
                }}
                title="钢笔工具 (P)：单击打折点，拖拽拉贝塞尔曲线"
              >
                <PenTool size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
                钢笔 (P)
              </button>
              <button
                type="button"
                className={`mode-pill ${tool === 'select' ? 'active' : ''}`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  clearAllDrags();
                  if (drawingShape) finishDrawingShape();
                  setTool('select');
                }}
                title="锚点调整 (A)：拖拽锚点/手柄，Alt 断开对称，双击切换尖角/平滑"
              >
                <MousePointer2 size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
                调整锚点 (A)
              </button>
              <button
                type="button"
                className={`mode-pill ${tool === 'hand' ? 'active' : ''}`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  clearAllDrags();
                  setTool('hand');
                }}
                title="抓手平移 (H)：拖拽移动视图（也可按住空格或中键平移）"
              >
                抓手 (H)
              </button>
            </div>

            <span style={{ color: 'var(--border)' }}>|</span>

            <span style={{ fontSize: 11, color: 'var(--muted)' }}>布尔运算</span>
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
                  <span
                    style={{
                      display: 'inline-block',
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: BOOL_META[op].color,
                      marginRight: 5,
                    }}
                  />
                  {BOOL_META[op].label} ({BOOL_META[op].short})
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                fontSize: 11,
                color: 'var(--muted)',
                fontVariantNumeric: 'tabular-nums',
                minWidth: 46,
                textAlign: 'right',
              }}
              title="当前缩放倍率（最高支持 3200% 像素级）"
            >
              {Math.round(cam.scale * 100)}%
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={history.length === 0 && !drawingShape}
              onClick={handleUndo}
              title="撤销 (Ctrl+Z)"
            >
              <Undo2 size={13} /> 撤销
            </button>
            <button
              type="button"
              className={`btn btn-sm ${showGhost ? 'btn-primary' : ''}`}
              onClick={() => setShowGhost((v) => !v)}
              title="显示被裁切区域的半透明原图参考"
            >
              {showGhost ? <Eye size={13} /> : <EyeOff size={13} />} 出框参考
            </button>
            <button
              type="button"
              className={`btn btn-sm ${showRubylith ? 'btn-primary' : ''}`}
              onClick={() => setShowRubylith((v) => !v)}
              title="以红色半透明显示被遮罩隐藏的区域"
            >
              蒙版红膜
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                const finalMask = drawingShape && drawingShape.points.length >= 3
                  ? { ...mask, enabled: true, shapes: [...mask.shapes, { ...drawingShape, closed: true }] }
                  : { ...mask, enabled: mask.shapes.length > 0 || mask.baseMode !== 'frame' || mask.invert };
                onApply(finalMask);
              }}
            >
              <Check size={13} /> 应用蒙版
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose} title="取消 (Esc)">
              <X size={13} />
            </button>
          </div>
        </div>

        {/* Main body: Interactive Canvas + Right Settings Panel */}
        <div className="pen-mask-body">
          <div
            ref={stageRef}
            className="pen-mask-stage"
            style={{
              cursor: spaceDown || tool === 'hand'
                ? 'grab'
                : tool === 'pen'
                  ? 'crosshair'
                  : 'default',
            }}
            onWheel={handleWheel}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            onDoubleClick={() => {
              if (tool === 'pen' && drawingShape && drawingShape.points.length >= 3) {
                finishDrawingShape();
              }
            }}
          >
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

              {/* Interactive Vector Path Overlay */}
              <svg
                width={canvasW}
                height={canvasH}
                viewBox={`0 0 ${canvasW} ${canvasH}`}
                style={{
                  position: 'absolute',
                  inset: 0,
                  overflow: 'visible',
                  pointerEvents: tool === 'select' || (tool === 'pen' && altDown) ? 'auto' : 'none',
                }}
              >
                {/* Default frame outline reference */}
                {defaultFrameRect && mask.baseMode === 'frame' && (
                  <rect
                    x={defaultFrameRect.x}
                    y={defaultFrameRect.y}
                    width={defaultFrameRect.w}
                    height={defaultFrameRect.h}
                    fill="none"
                    stroke="rgba(56, 189, 248, 0.55)"
                    strokeWidth={1.5 * invScale}
                    strokeDasharray={`${6 * invScale} ${4 * invScale}`}
                    pointerEvents="none"
                  />
                )}

                {/* Existing closed shapes */}
                {mask.shapes.map((s) => {
                  const col = BOOL_META[s.op].color;
                  const isAct = s.id === activeShapeId;
                  return (
                    <g key={s.id}>
                      <path
                        d={shapeToSvgD(s)}
                        fill={isAct ? `${col}14` : 'none'}
                        stroke={col}
                        strokeWidth={(isAct ? 1.15 : 0.9) * invScale}
                        strokeDasharray={isAct ? undefined : `${4 * invScale} ${3 * invScale}`}
                        pointerEvents={tool === 'select' ? 'stroke' : 'none'}
                        style={{ cursor: 'pointer' }}
                        onPointerDown={(e) => {
                          if (tool === 'select') {
                            e.stopPropagation();
                            setActiveShapeId(s.id);
                          }
                        }}
                      />
                      {(tool === 'select' || (tool === 'pen' && altDown)) &&
                        isAct &&
                        s.points.map((pt, idx) => {
                          const isSel = selectedPt?.shapeId === s.id && selectedPt?.idx === idx;
                          const hasIn = Math.hypot(pt.inX - pt.x, pt.inY - pt.y) > 1;
                          const hasOut = Math.hypot(pt.outX - pt.x, pt.outY - pt.y) > 1;
                          const r = 2.8 * invScale;
                          return (
                            <g key={idx}>
                              {hasIn && (
                                <>
                                  <line
                                    x1={pt.x}
                                    y1={pt.y}
                                    x2={pt.inX}
                                    y2={pt.inY}
                                    stroke="#94a3b8"
                                    strokeWidth={0.85 * invScale}
                                  />
                                  <circle
                                    cx={pt.inX}
                                    cy={pt.inY}
                                    r={2.2 * invScale}
                                    fill="#ffffff"
                                    stroke={col}
                                    strokeWidth={1.0 * invScale}
                                    style={{ cursor: 'pointer' }}
                                    onPointerDown={(e) => startHandleDrag(e, s.id, idx, 'in', pt)}
                                  />
                                </>
                              )}
                              {hasOut && (
                                <>
                                  <line
                                    x1={pt.x}
                                    y1={pt.y}
                                    x2={pt.outX}
                                    y2={pt.outY}
                                    stroke="#94a3b8"
                                    strokeWidth={0.85 * invScale}
                                  />
                                  <circle
                                    cx={pt.outX}
                                    cy={pt.outY}
                                    r={2.2 * invScale}
                                    fill="#ffffff"
                                    stroke={col}
                                    strokeWidth={1.0 * invScale}
                                    style={{ cursor: 'pointer' }}
                                    onPointerDown={(e) => startHandleDrag(e, s.id, idx, 'out', pt)}
                                  />
                                </>
                              )}
                              <rect
                                x={pt.x - r}
                                y={pt.y - r}
                                width={r * 2}
                                height={r * 2}
                                fill={isSel ? col : '#ffffff'}
                                stroke={col}
                                strokeWidth={1.1 * invScale}
                                style={{ cursor: 'move' }}
                                onPointerDown={(e) => startHandleDrag(e, s.id, idx, 'anchor', pt)}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  toggleAnchorSmooth(s.id, idx);
                                }}
                              />
                            </g>
                          );
                        })}
                    </g>
                  );
                })}

                {/* Currently drawing open pen path (Alt+drag any handle/anchor to adjust on the fly!) */}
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
                              <circle
                                cx={pt.inX}
                                cy={pt.inY}
                                r={2.2 * invScale}
                                fill="#ffffff"
                                stroke={col}
                                strokeWidth={1.0 * invScale}
                                style={{ cursor: interactive ? 'pointer' : undefined }}
                                onPointerDown={(e) => startHandleDrag(e, '__drawing__', idx, 'in', pt)}
                              />
                            </>
                          )}
                          {Math.hypot(pt.outX - pt.x, pt.outY - pt.y) > 1 && (
                            <>
                              <line x1={pt.x} y1={pt.y} x2={pt.outX} y2={pt.outY} stroke="#cbd5e1" strokeWidth={0.85 * invScale} pointerEvents="none" />
                              <circle
                                cx={pt.outX}
                                cy={pt.outY}
                                r={2.2 * invScale}
                                fill="#ffffff"
                                stroke={col}
                                strokeWidth={1.0 * invScale}
                                style={{ cursor: interactive ? 'pointer' : undefined }}
                                onPointerDown={(e) => startHandleDrag(e, '__drawing__', idx, 'out', pt)}
                              />
                            </>
                          )}
                          <rect
                            x={pt.x - r}
                            y={pt.y - r}
                            width={r * 2}
                            height={r * 2}
                            fill={idx === 0 ? col : '#ffffff'}
                            stroke={col}
                            strokeWidth={1.1 * invScale}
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

            {/* Bottom hint bar */}
            <div className="pen-mask-hint">
              {tool === 'pen'
                ? drawingShape
                  ? '单击打折点 · 拖拽拉曲线（按住 Shift 锁定水平/垂直/45°）· 点起点/Enter/双击闭合 · Ctrl+Z 撤销 · 滚轮缩放'
                  : '在画布单击或拖拽开始绘制蒙版路径 · 按住 Shift 拖手柄可锁定 0°/45°/90° · 滚轮缩放 · 空格拖动'
                : tool === 'hand'
                  ? '抓手模式：拖拽平移视图 · 滚轮缩放 · 按 P 返回钢笔 · 按 A 调整锚点'
                  : '拖拽锚点或曲线手柄调整形状 · Shift 锁定水平/垂直/45° · Alt+拖手柄断开对称 · 双击切换圆滑/尖角 · Delete 删点'}
            </div>
          </div>

          {/* Right Sidebar: Base Mode, Feather, Invert, Shape List */}
          <div className="pen-mask-sidebar">
            <div className="sub-group">
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>基础蒙版区域</div>
              <div className="mode-pills" style={{ width: '100%' }}>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={`mode-pill ${mask.baseMode === 'frame' ? 'active' : ''}`}
                  onClick={() => {
                    pushHistory(mask);
                    setMask((p) => ({ ...p, baseMode: 'frame' }));
                  }}
                >
                  默认框
                </button>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={`mode-pill ${mask.baseMode === 'full' ? 'active' : ''}`}
                  onClick={() => {
                    pushHistory(mask);
                    setMask((p) => ({ ...p, baseMode: 'full' }));
                  }}
                >
                  全图
                </button>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={`mode-pill ${mask.baseMode === 'empty' ? 'active' : ''}`}
                  onClick={() => {
                    pushHistory(mask);
                    setMask((p) => ({ ...p, baseMode: 'empty' }));
                  }}
                >
                  空白
                </button>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                {mask.baseMode === 'frame'
                  ? '以默认人物框为基础，用「合并 (+)」圈出需要出框的耳朵/宠物/武器即可。'
                  : mask.baseMode === 'full'
                    ? '以完整立绘为基础，用「减去 (−)」裁掉不需要露出的部分。'
                    : '默认全部隐藏，仅显示「合并 (+)」绘制的区域。'}
              </div>
            </div>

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
              <div className="toggle-row" style={{ marginTop: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>反相蒙版</span>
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

            <div className="sub-group" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>布尔路径列表 ({mask.shapes.length})</span>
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

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto', flex: 1 }}>
                {mask.shapes.length === 0 ? (
                  <div style={{ fontSize: 11, color: 'var(--muted)', padding: '12px 4px', textAlign: 'center' }}>
                    暂无路径，请在左侧画布用钢笔绘制闭合选区
                  </div>
                ) : (
                  mask.shapes.map((s, idx) => (
                    <div
                      key={s.id}
                      onClick={() => {
                        setActiveShapeId(s.id);
                        setTool('select');
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '6px 8px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        background: s.id === activeShapeId ? 'var(--btn-hover)' : 'var(--panel)',
                        border: `1px solid ${s.id === activeShapeId ? BOOL_META[s.op].color : 'var(--border)'}`,
                      }}
                    >
                      <span
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: 4,
                          background: BOOL_META[s.op].color,
                          color: '#06141f',
                          fontWeight: 800,
                          fontSize: 12,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {BOOL_META[s.op].short}
                      </span>
                      <span style={{ fontSize: 11, flex: 1 }}>
                        路径 {idx + 1} · {s.points.length} 点
                      </span>
                      <select
                        value={s.op}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const nextOp = e.target.value as MaskBoolOp;
                          pushHistory(mask);
                          setMask((p) => ({
                            ...p,
                            shapes: p.shapes.map((x) => (x.id === s.id ? { ...x, op: nextOp } : x)),
                          }));
                        }}
                        style={{ fontSize: 11, padding: '2px 4px', width: 'auto' }}
                      >
                        <option value="add">合并 (+)</option>
                        <option value="subtract">减去 (−)</option>
                        <option value="intersect">交叉 (∩)</option>
                        <option value="exclude">排除 (⊕)</option>
                      </select>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ padding: '2px 5px' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          pushHistory(mask);
                          setMask((p) => ({ ...p, shapes: p.shapes.filter((x) => x.id !== s.id) }));
                          if (activeShapeId === s.id) setActiveShapeId(null);
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
