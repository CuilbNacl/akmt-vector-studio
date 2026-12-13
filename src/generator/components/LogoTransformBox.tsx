import React, { useRef } from 'react';
import { CanvasGuide, snapToGuides } from './CanvasGuidesOverlay';

interface LogoTransformBoxProps {
  canvasW: number;
  canvasH: number;
  /** Default center X/Y in canvas pixels when offset (x, y) is (0, 0). */
  baseCx: number;
  baseCy: number;
  /** Base bounding box width/height in canvas pixels when scale === 1. */
  baseW: number;
  baseH: number;
  /** Current transform offset & scale. */
  x: number;
  y: number;
  scale: number;
  guides: CanvasGuide[];
  onChange: (next: { x: number; y: number; scale: number }) => void;
  onSnapChange?: (snap: { h: string | null; v: string | null }) => void;
}

type HandleMode = 'move' | 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r';

/**
 * Photoshop-style Free Transform box for Logos on Front/Back canvases.
 * Supports:
 *  - Drag inside box to move (with magnetic snapping of center + 4 edges to guides & canvas center)
 *  - Drag any of the 4 corner handles, 4 edge midpoint handles, or 4 edge lines to scale smoothly
 */
export const LogoTransformBox: React.FC<LogoTransformBoxProps> = ({
  canvasW,
  canvasH,
  baseCx,
  baseCy,
  baseW,
  baseH,
  x,
  y,
  scale,
  guides,
  onChange,
  onSnapChange,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);

  const curW = Math.max(24, baseW * scale);
  const curH = Math.max(24, baseH * scale);
  const cx = baseCx + x;
  const cy = baseCy + y;
  const leftPct = ((cx - curW / 2) / Math.max(1, canvasW)) * 100;
  const topPct = ((cy - curH / 2) / Math.max(1, canvasH)) * 100;
  const widthPct = (curW / Math.max(1, canvasW)) * 100;
  const heightPct = (curH / Math.max(1, canvasH)) * 100;

  const startDrag = (e: React.PointerEvent, mode: HandleMode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const ratioX = canvasW / Math.max(1, rect.width);
    const ratioY = canvasH / Math.max(1, rect.height);

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startX = x;
    const startY = y;
    const startScale = scale;
    const startW = curW;
    const startH = curH;
    const startCx = cx;
    const startCy = cy;
    const startDist = Math.max(
      12,
      Math.hypot(
        (startClientX - rect.left) * ratioX - startCx,
        (startClientY - rect.top) * ratioY - startCy
      )
    );

    const snapThreshold = Math.max(10, Math.round(14 * (canvasW / 1800)));

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) * ratioX;
      const dy = (ev.clientY - startClientY) * ratioY;

      if (mode === 'move') {
        const rawX = startX + dx;
        const rawY = startY + dy;
        const halfW = startW / 2;
        const halfH = startH / 2;
        const sx = snapToGuides(
          rawX,
          [baseCx, baseCx - halfW, baseCx + halfW],
          guides,
          'v',
          snapThreshold,
          [canvasW / 2]
        );
        const sy = snapToGuides(
          rawY,
          [baseCy, baseCy - halfH, baseCy + halfH],
          guides,
          'h',
          snapThreshold,
          [canvasH / 2]
        );
        onSnapChange?.({ h: sy.guideId, v: sx.guideId });
        onChange({ x: sx.snapped, y: sy.snapped, scale: startScale });
        return;
      }

      // Corner or edge proportional scale around center + magnetic snapping to guides!
      let nextScale = startScale;
      if (mode === 'l' || mode === 'r') {
        const deltaW = mode === 'r' ? dx * 2 : -dx * 2;
        nextScale = startScale * Math.max(0.05, (startW + deltaW) / Math.max(1, startW));
      } else if (mode === 't' || mode === 'b') {
        const deltaH = mode === 'b' ? dy * 2 : -dy * 2;
        nextScale = startScale * Math.max(0.05, (startH + deltaH) / Math.max(1, startH));
      } else {
        const curPx = (ev.clientX - rect.left) * ratioX;
        const curPy = (ev.clientY - rect.top) * ratioY;
        const dist = Math.hypot(curPx - startCx, curPy - startCy);
        nextScale = startScale * (dist / startDist);
      }

      nextScale = Math.max(0.15, Math.min(3.5, nextScale));

      // Check if any active edge snaps to a guide (or canvas center/edges)
      let snapH: string | null = null;
      let snapV: string | null = null;
      let bestSnapDist = snapThreshold + 1;
      let snappedScale = nextScale;

      const trySnapEdge = (axis: 'h' | 'v', edgeSign: -1 | 1) => {
        const baseHalf = (axis === 'v' ? baseW : baseH) / 2;
        const center = axis === 'v' ? startCx : startCy;
        const curEdge = center + edgeSign * baseHalf * nextScale;
        const targets: Array<{ id: string; pos: number }> = [
          ...guides.filter((g) => g.axis === axis).map((g) => ({ id: g.id, pos: g.pos })),
          { id: `center-${axis}`, pos: (axis === 'v' ? canvasW : canvasH) / 2 },
        ];
        for (const t of targets) {
          const d = Math.abs(t.pos - curEdge);
          if (d <= snapThreshold && d < bestSnapDist) {
            const neededHalf = (t.pos - center) * edgeSign;
            if (neededHalf > 12) {
              const candScale = neededHalf / Math.max(1, baseHalf);
              if (candScale >= 0.15 && candScale <= 3.5) {
                bestSnapDist = d;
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

      if (mode === 'l' || mode === 'tl' || mode === 'bl') trySnapEdge('v', -1);
      if (mode === 'r' || mode === 'tr' || mode === 'br') trySnapEdge('v', 1);
      if (mode === 't' || mode === 'tl' || mode === 'tr') trySnapEdge('h', -1);
      if (mode === 'b' || mode === 'bl' || mode === 'br') trySnapEdge('h', 1);

      nextScale = Number(snappedScale.toFixed(3));
      onSnapChange?.({ h: snapH, v: snapV });
      onChange({ x: startX, y: startY, scale: nextScale });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onSnapChange?.({ h: null, v: null });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleStyle: React.CSSProperties = {
    position: 'absolute',
    width: 10,
    height: 10,
    marginLeft: -5,
    marginTop: -5,
    background: '#ffffff',
    border: '1.5px solid #0284c7',
    borderRadius: 2,
    boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
    pointerEvents: 'auto',
  };

  return (
    <div
      ref={wrapRef}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 25,
      }}
    >
      <div
        onPointerDown={(e) => startDrag(e, 'move')}
        style={{
          position: 'absolute',
          left: `${leftPct}%`,
          top: `${topPct}%`,
          width: `${widthPct}%`,
          height: `${heightPct}%`,
          border: '1.5px solid #38bdf8',
          boxShadow: '0 0 0 1px rgba(2, 132, 199, 0.35)',
          cursor: 'move',
          pointerEvents: 'auto',
          boxSizing: 'border-box',
        }}
      >
        {/* Center crosshair */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: 10,
            height: 10,
            marginLeft: -5,
            marginTop: -5,
            pointerEvents: 'none',
          }}
        >
          <div style={{ position: 'absolute', left: 4.5, top: 0, bottom: 0, width: 1, background: '#38bdf8' }} />
          <div style={{ position: 'absolute', top: 4.5, left: 0, right: 0, height: 1, background: '#38bdf8' }} />
        </div>

        {/* Wide draggable edge strips */}
        <div
          onPointerDown={(e) => startDrag(e, 't')}
          style={{ position: 'absolute', left: 6, right: 6, top: -5, height: 10, cursor: 'ns-resize', pointerEvents: 'auto' }}
        />
        <div
          onPointerDown={(e) => startDrag(e, 'b')}
          style={{ position: 'absolute', left: 6, right: 6, bottom: -5, height: 10, cursor: 'ns-resize', pointerEvents: 'auto' }}
        />
        <div
          onPointerDown={(e) => startDrag(e, 'l')}
          style={{ position: 'absolute', top: 6, bottom: 6, left: -5, width: 10, cursor: 'ew-resize', pointerEvents: 'auto' }}
        />
        <div
          onPointerDown={(e) => startDrag(e, 'r')}
          style={{ position: 'absolute', top: 6, bottom: 6, right: -5, width: 10, cursor: 'ew-resize', pointerEvents: 'auto' }}
        />

        {/* 4 Corner Handles */}
        <div onPointerDown={(e) => startDrag(e, 'tl')} style={{ ...handleStyle, left: '0%', top: '0%', cursor: 'nwse-resize' }} />
        <div onPointerDown={(e) => startDrag(e, 'tr')} style={{ ...handleStyle, left: '100%', top: '0%', cursor: 'nesw-resize' }} />
        <div onPointerDown={(e) => startDrag(e, 'bl')} style={{ ...handleStyle, left: '0%', top: '100%', cursor: 'nesw-resize' }} />
        <div onPointerDown={(e) => startDrag(e, 'br')} style={{ ...handleStyle, left: '100%', top: '100%', cursor: 'nwse-resize' }} />

        {/* 4 Edge Midpoint Handles */}
        <div onPointerDown={(e) => startDrag(e, 't')} style={{ ...handleStyle, left: '50%', top: '0%', cursor: 'ns-resize' }} />
        <div onPointerDown={(e) => startDrag(e, 'b')} style={{ ...handleStyle, left: '50%', top: '100%', cursor: 'ns-resize' }} />
        <div onPointerDown={(e) => startDrag(e, 'l')} style={{ ...handleStyle, left: '0%', top: '50%', cursor: 'ew-resize' }} />
        <div onPointerDown={(e) => startDrag(e, 'r')} style={{ ...handleStyle, left: '100%', top: '50%', cursor: 'ew-resize' }} />
      </div>
    </div>
  );
};
