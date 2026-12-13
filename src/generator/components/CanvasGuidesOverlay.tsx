import React, { useMemo, useRef, useState } from 'react';

export interface CanvasGuide {
  id: string;
  axis: 'h' | 'v';
  /** Position in canvas pixel coordinates (0..canvasW for 'v', 0..canvasH for 'h'). */
  pos: number;
}

export interface SnapResult {
  snapped: number;
  guideId: string | null;
}

/**
 * Snaps a target coordinate (or multiple candidate anchors, e.g. [center, left, right])
 * to the nearest guide (plus optional canvas center) within `threshold` canvas pixels.
 */
export function snapToGuides(
  rawOffset: number,
  anchorsAtZero: number[],
  guides: CanvasGuide[],
  axis: 'h' | 'v',
  threshold: number,
  extraTargets: number[] = []
): SnapResult {
  let bestDelta = Infinity;
  let bestGuideId: string | null = null;

  for (const g of guides) {
    if (g.axis !== axis) continue;
    for (const a0 of anchorsAtZero) {
      const cur = a0 + rawOffset;
      const d = g.pos - cur;
      if (Math.abs(d) <= threshold && Math.abs(d) < Math.abs(bestDelta)) {
        bestDelta = d;
        bestGuideId = g.id;
      }
    }
  }

  for (const t of extraTargets) {
    for (const a0 of anchorsAtZero) {
      const cur = a0 + rawOffset;
      const d = t - cur;
      if (Math.abs(d) <= threshold && Math.abs(d) < Math.abs(bestDelta)) {
        bestDelta = d;
        bestGuideId = `center-${axis}`;
      }
    }
  }

  if (bestGuideId !== null && Math.abs(bestDelta) <= threshold) {
    return { snapped: Math.round(rawOffset + bestDelta), guideId: bestGuideId };
  }
  return { snapped: Math.round(rawOffset), guideId: null };
}

interface CanvasGuidesOverlayProps {
  canvasW: number;
  canvasH: number;
  guides: CanvasGuide[];
  onChangeGuides: (next: CanvasGuide[]) => void;
  showRulers: boolean;
  activeSnapIds?: { h?: string | null; v?: string | null };
  /** Extra CSS z-index if needed */
  zIndex?: number;
}

const RULER_SIZE = 18;

/**
 * Photoshop-style interactive rulers & draggable cyan guides overlay.
 * Place directly inside a `position: relative` container that tightly wraps the canvas.
 * - Drag down from the top ruler to create a horizontal guide.
 * - Drag right from the left ruler to create a vertical guide.
 * - Drag any existing guide to move it; drag outside canvas bounds or double-click to remove.
 */
export const CanvasGuidesOverlay: React.FC<CanvasGuidesOverlayProps> = ({
  canvasW,
  canvasH,
  guides,
  onChangeGuides,
  showRulers,
  activeSnapIds,
  zIndex = 20,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<{
    id: string;
    axis: 'h' | 'v';
    pos: number;
    isNew: boolean;
    outOfBounds: boolean;
  } | null>(null);

  const ticksX = useMemo(() => {
    const step = canvasW > 3000 ? 500 : 250;
    const arr: number[] = [];
    for (let x = 0; x <= canvasW; x += step) arr.push(x);
    return arr;
  }, [canvasW]);

  const ticksY = useMemo(() => {
    const step = canvasH > 3000 ? 500 : 250;
    const arr: number[] = [];
    for (let y = 0; y <= canvasH; y += step) arr.push(y);
    return arr;
  }, [canvasH]);

  const clientToCanvas = (clientX: number, clientY: number) => {
    const el = rootRef.current;
    if (!el) return { x: 0, y: 0, inX: false, inY: false };
    const rect = el.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * canvasW;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * canvasH;
    return {
      x: Math.round(x),
      y: Math.round(y),
      inX: x >= 0 && x <= canvasW,
      inY: y >= 0 && y <= canvasH,
    };
  };

  const beginDragGuide = (
    e: React.PointerEvent,
    axis: 'h' | 'v',
    existingId?: string
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const pt = clientToCanvas(e.clientX, e.clientY);
    const id = existingId || `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const pos = axis === 'h' ? pt.y : pt.x;
    const outOfBounds = axis === 'h' ? !pt.inY : !pt.inX;
    setDragging({ id, axis, pos, isNew: !existingId, outOfBounds });

    const onMove = (ev: PointerEvent) => {
      const mpt = clientToCanvas(ev.clientX, ev.clientY);
      const mpos = axis === 'h' ? mpt.y : mpt.x;
      const mout = axis === 'h' ? !mpt.inY : !mpt.inX;
      setDragging({ id, axis, pos: mpos, isNew: !existingId, outOfBounds: mout });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const upt = clientToCanvas(ev.clientX, ev.clientY);
      const upos = axis === 'h' ? upt.y : upt.x;
      const uout = axis === 'h' ? !upt.inY : !upt.inX;
      setDragging(null);

      if (uout) {
        if (existingId) {
          onChangeGuides(guides.filter((g) => g.id !== existingId));
        }
        return;
      }

      const clamped = Math.max(0, Math.min(axis === 'h' ? canvasH : canvasW, upos));
      if (existingId) {
        onChangeGuides(guides.map((g) => (g.id === existingId ? { ...g, pos: clamped } : g)));
      } else {
        onChangeGuides([...guides, { id, axis, pos: clamped }]);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderedGuides = useMemo(() => {
    const base = dragging
      ? guides.filter((g) => g.id !== dragging.id)
      : guides;
    return base;
  }, [guides, dragging]);

  return (
    <div
      ref={rootRef}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex,
        overflow: 'visible',
      }}
    >
      {/* Top Horizontal Ruler (drag down to pull out a horizontal guide) */}
      {showRulers && (
        <div
          title="向下拖动拉出水平基准线"
          onPointerDown={(e) => beginDragGuide(e, 'h')}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: -RULER_SIZE,
            height: RULER_SIZE,
            background: 'var(--panel)',
            borderBottom: '1px solid var(--border)',
            borderTop: '1px solid var(--border)',
            borderRight: '1px solid var(--border)',
            borderTopRightRadius: 3,
            cursor: 'ns-resize',
            pointerEvents: 'auto',
            userSelect: 'none',
            overflow: 'hidden',
          }}
        >
          {ticksX.map((x) => {
            const pct = (x / Math.max(1, canvasW)) * 100;
            return (
              <div
                key={x}
                style={{
                  position: 'absolute',
                  left: `${pct}%`,
                  bottom: 0,
                  height: x % 500 === 0 ? 10 : 6,
                  borderLeft: '1px solid var(--muted)',
                  opacity: x % 500 === 0 ? 0.85 : 0.45,
                }}
              >
                {x % 500 === 0 && x < canvasW - 120 && (
                  <span
                    style={{
                      position: 'absolute',
                      left: 2,
                      top: -7,
                      fontSize: 8,
                      lineHeight: 1,
                      color: 'var(--text)',
                      fontFamily: 'monospace',
                    }}
                  >
                    {x}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Left Vertical Ruler (drag right to pull out a vertical guide) */}
      {showRulers && (
        <div
          title="向右拖动拉出垂直基准线"
          onPointerDown={(e) => beginDragGuide(e, 'v')}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: -RULER_SIZE,
            width: RULER_SIZE,
            background: 'var(--panel)',
            borderRight: '1px solid var(--border)',
            borderLeft: '1px solid var(--border)',
            borderBottom: '1px solid var(--border)',
            borderBottomLeftRadius: 3,
            cursor: 'ew-resize',
            pointerEvents: 'auto',
            userSelect: 'none',
            overflow: 'hidden',
          }}
        >
          {ticksY.map((y) => {
            const pct = (y / Math.max(1, canvasH)) * 100;
            return (
              <div
                key={y}
                style={{
                  position: 'absolute',
                  top: `${pct}%`,
                  right: 0,
                  width: y % 500 === 0 ? 10 : 6,
                  borderTop: '1px solid var(--muted)',
                  opacity: y % 500 === 0 ? 0.85 : 0.45,
                }}
              >
                {y % 500 === 0 && y > 0 && y < canvasH - 120 && (
                  <span
                    style={{
                      position: 'absolute',
                      right: 2,
                      top: 2,
                      fontSize: 8,
                      lineHeight: 1,
                      color: 'var(--text)',
                      fontFamily: 'monospace',
                      writingMode: 'vertical-rl',
                      transform: 'rotate(180deg)',
                    }}
                  >
                    {y}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Top-Left Corner Box (click to add center crosshair guides) */}
      {showRulers && (
        <div
          title="点击一键添加画布中心十字基准线"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            const cx = Math.round(canvasW / 2);
            const cy = Math.round(canvasH / 2);
            const hasCx = guides.some((g) => g.axis === 'v' && Math.abs(g.pos - cx) <= 2);
            const hasCy = guides.some((g) => g.axis === 'h' && Math.abs(g.pos - cy) <= 2);
            const next = [...guides];
            if (!hasCx) next.push({ id: `g-cx-${Date.now()}`, axis: 'v', pos: cx });
            if (!hasCy) next.push({ id: `g-cy-${Date.now() + 1}`, axis: 'h', pos: cy });
            onChangeGuides(next);
          }}
          style={{
            position: 'absolute',
            left: -RULER_SIZE,
            top: -RULER_SIZE,
            width: RULER_SIZE,
            height: RULER_SIZE,
            background: 'var(--panel-alt)',
            border: '1px solid var(--border)',
            borderTopLeftRadius: 3,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 11,
            fontWeight: 700,
            color: 'var(--accent)',
            cursor: 'pointer',
            pointerEvents: 'auto',
            userSelect: 'none',
          }}
        >
          +
        </div>
      )}

      {/* Active center-snap smart lines (when snapped to canvas midpoint without a manual guide) */}
      {activeSnapIds?.v === 'center-v' && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 0,
            bottom: 0,
            width: 1,
            background: '#ff4fd8',
            boxShadow: '0 0 6px rgba(255, 79, 216, 0.85)',
            pointerEvents: 'none',
          }}
        />
      )}
      {activeSnapIds?.h === 'center-h' && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: 0,
            right: 0,
            height: 1,
            background: '#ff4fd8',
            boxShadow: '0 0 6px rgba(255, 79, 216, 0.85)',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Placed Guides */}
      {renderedGuides.map((g) => {
        const isSnapped =
          (g.axis === 'h' && activeSnapIds?.h === g.id) ||
          (g.axis === 'v' && activeSnapIds?.v === g.id);
        const pct =
          g.axis === 'h'
            ? (g.pos / Math.max(1, canvasH)) * 100
            : (g.pos / Math.max(1, canvasW)) * 100;
        const lineColor = isSnapped ? '#ff4fd8' : '#00e5ff';

        return g.axis === 'h' ? (
          <div
            key={g.id}
            title={`水平基准线 Y=${g.pos}px（拖动调整 · 拖出画布或双击删除）`}
            onPointerDown={(e) => beginDragGuide(e, 'h', g.id)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onChangeGuides(guides.filter((item) => item.id !== g.id));
            }}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: `${pct}%`,
              height: 9,
              marginTop: -4,
              cursor: 'ns-resize',
              pointerEvents: 'auto',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <div
              style={{
                width: '100%',
                height: isSnapped ? 2 : 1,
                background: lineColor,
                boxShadow: isSnapped ? '0 0 6px rgba(255,79,216,0.9)' : '0 0 2px rgba(0,0,0,0.65)',
              }}
            />
          </div>
        ) : (
          <div
            key={g.id}
            title={`垂直基准线 X=${g.pos}px（拖动调整 · 拖出画布或双击删除）`}
            onPointerDown={(e) => beginDragGuide(e, 'v', g.id)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onChangeGuides(guides.filter((item) => item.id !== g.id));
            }}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${pct}%`,
              width: 9,
              marginLeft: -4,
              cursor: 'ew-resize',
              pointerEvents: 'auto',
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                height: '100%',
                width: isSnapped ? 2 : 1,
                background: lineColor,
                boxShadow: isSnapped ? '0 0 6px rgba(255,79,216,0.9)' : '0 0 2px rgba(0,0,0,0.65)',
              }}
            />
          </div>
        );
      })}

      {/* Live Dragging Guide Preview */}
      {dragging && (
        <div
          style={{
            position: 'absolute',
            ...(dragging.axis === 'h'
              ? {
                  left: 0,
                  right: 0,
                  top: `${(dragging.pos / Math.max(1, canvasH)) * 100}%`,
                  height: 1,
                }
              : {
                  top: 0,
                  bottom: 0,
                  left: `${(dragging.pos / Math.max(1, canvasW)) * 100}%`,
                  width: 1,
                }),
            background: dragging.outOfBounds ? '#f87171' : '#00e5ff',
            boxShadow: '0 0 4px rgba(0, 229, 255, 0.9)',
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              position: 'absolute',
              left: dragging.axis === 'h' ? 8 : 6,
              top: dragging.axis === 'h' ? -18 : 8,
              background: dragging.outOfBounds ? '#dc2626' : 'rgba(15, 23, 42, 0.92)',
              color: '#fff',
              fontSize: 10,
              padding: '2px 6px',
              borderRadius: 4,
              whiteSpace: 'nowrap',
              fontFamily: 'monospace',
              boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
            }}
          >
            {dragging.outOfBounds
              ? '松手删除基准线'
              : `${dragging.axis === 'h' ? 'Y' : 'X'}: ${dragging.pos} px`}
          </span>
        </div>
      )}
    </div>
  );
};
