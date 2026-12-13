import React, { useEffect, useRef } from 'react';

interface CanvasRulersProps {
  visible: boolean;
  stageWidth: number;
  stageHeight: number;
  canvasScreenLeft: number;
  canvasScreenTop: number;
  pixelsPerDocPx: number;
  cursorDocX: number | null;
  cursorDocY: number | null;
  theme: 'dark' | 'light';
}

function chooseTickStep(pixelsPerDocPx: number): { major: number; minor: number } {
  const targetPx = 80;
  const raw = targetPx / Math.max(0.02, pixelsPerDocPx);
  const steps = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  let major = steps[steps.length - 1];
  for (const s of steps) {
    if (s >= raw) {
      major = s;
      break;
    }
  }
  return { major, minor: major / 5 };
}

export const CanvasRulers: React.FC<CanvasRulersProps> = ({
  visible,
  stageWidth,
  stageHeight,
  canvasScreenLeft,
  canvasScreenTop,
  pixelsPerDocPx,
  cursorDocX,
  cursorDocY,
  theme,
}) => {
  const hRef = useRef<HTMLCanvasElement | null>(null);
  const vRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!visible) return;
    const dpr = window.devicePixelRatio || 1;
    const bg = theme === 'light' ? '#f1f5f9' : '#181c24';
    const border = theme === 'light' ? '#cbd5e1' : '#2d3545';
    const tickColor = theme === 'light' ? '#64748b' : '#7b879e';
    const textColor = theme === 'light' ? '#334155' : '#9aa6bf';
    const { major, minor } = chooseTickStep(pixelsPerDocPx);

    const hc = hRef.current;
    if (hc && stageWidth > 24) {
      const w = Math.max(1, Math.floor(stageWidth - 20));
      const h = 20;
      hc.width = Math.round(w * dpr);
      hc.height = Math.round(h * dpr);
      hc.style.width = `${w}px`;
      hc.style.height = `${h}px`;
      const ctx = hc.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = border;
      ctx.beginPath();
      ctx.moveTo(0, h - 0.5);
      ctx.lineTo(w, h - 0.5);
      ctx.stroke();

      const startDoc = Math.floor((0 - (canvasScreenLeft - 20)) / pixelsPerDocPx / minor) * minor;
      const endDoc = Math.ceil((w - (canvasScreenLeft - 20)) / pixelsPerDocPx / minor) * minor;
      ctx.strokeStyle = tickColor;
      ctx.fillStyle = textColor;
      ctx.font = '10px Consolas, monospace';
      ctx.textBaseline = 'top';
      ctx.beginPath();
      for (let docX = startDoc; docX <= endDoc; docX += minor) {
        const sx = (canvasScreenLeft - 20) + docX * pixelsPerDocPx;
        if (sx < -2 || sx > w + 2) continue;
        const isMajor = Math.abs(Math.round(docX / major) * major - docX) < 0.001;
        ctx.moveTo(Math.round(sx) + 0.5, isMajor ? 2 : 12);
        ctx.lineTo(Math.round(sx) + 0.5, h);
        if (isMajor) {
          ctx.fillText(String(Math.round(docX)), Math.round(sx) + 3, 2);
        }
      }
      ctx.stroke();

      if (cursorDocX !== null) {
        const cx = (canvasScreenLeft - 20) + cursorDocX * pixelsPerDocPx;
        ctx.strokeStyle = '#0ea5e9';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, 0);
        ctx.lineTo(cx, h);
        ctx.stroke();
      }
    }

    const vc = vRef.current;
    if (vc && stageHeight > 24) {
      const w = 20;
      const h = Math.max(1, Math.floor(stageHeight - 20));
      vc.width = Math.round(w * dpr);
      vc.height = Math.round(h * dpr);
      vc.style.width = `${w}px`;
      vc.style.height = `${h}px`;
      const ctx = vc.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = border;
      ctx.beginPath();
      ctx.moveTo(w - 0.5, 0);
      ctx.lineTo(w - 0.5, h);
      ctx.stroke();

      const startDoc = Math.floor((0 - (canvasScreenTop - 20)) / pixelsPerDocPx / minor) * minor;
      const endDoc = Math.ceil((h - (canvasScreenTop - 20)) / pixelsPerDocPx / minor) * minor;
      ctx.strokeStyle = tickColor;
      ctx.fillStyle = textColor;
      ctx.font = '10px Consolas, monospace';
      ctx.beginPath();
      for (let docY = startDoc; docY <= endDoc; docY += minor) {
        const sy = (canvasScreenTop - 20) + docY * pixelsPerDocPx;
        if (sy < -2 || sy > h + 2) continue;
        const isMajor = Math.abs(Math.round(docY / major) * major - docY) < 0.001;
        ctx.moveTo(isMajor ? 2 : 12, Math.round(sy) + 0.5);
        ctx.lineTo(w, Math.round(sy) + 0.5);
        if (isMajor) {
          ctx.save();
          ctx.translate(11, Math.round(sy) + 3);
          ctx.rotate(-Math.PI / 2);
          ctx.textAlign = 'right';
          ctx.fillText(String(Math.round(docY)), 0, 0);
          ctx.restore();
        }
      }
      ctx.stroke();

      if (cursorDocY !== null) {
        const cy = (canvasScreenTop - 20) + cursorDocY * pixelsPerDocPx;
        ctx.strokeStyle = '#0ea5e9';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, cy);
        ctx.lineTo(w, cy);
        ctx.stroke();
      }
    }
  }, [visible, stageWidth, stageHeight, canvasScreenLeft, canvasScreenTop, pixelsPerDocPx, cursorDocX, cursorDocY, theme]);

  if (!visible) return null;
  return (
    <>
      <div className="ai-ruler-corner" title="标尺原点 (px)">px</div>
      <canvas ref={hRef} className="ai-ruler-h" />
      <canvas ref={vRef} className="ai-ruler-v" />
    </>
  );
};
