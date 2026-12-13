import React from 'react';
import { HelpCircle, Sparkles } from 'lucide-react';
import { Vec2 } from '../vector/vectorTypes';

interface StudioStatusBarProps {
  docW: number;
  docH: number;
  activeSide: 'front' | 'back';
  realZoomPct: number;
  cursorPos: Vec2 | null;
  psdLayerCount: number;
  vectorCount: number;
  selectionSummary: string;
  liveTestActive: boolean;
  onSelectZoomPreset: (preset: 'fit' | number) => void;
  onOpenShortcuts: () => void;
}

export const StudioStatusBar: React.FC<StudioStatusBarProps> = ({
  docW,
  docH,
  activeSide,
  realZoomPct,
  cursorPos,
  psdLayerCount,
  vectorCount,
  selectionSummary,
  liveTestActive,
  onSelectZoomPreset,
  onOpenShortcuts,
}) => {
  return (
    <footer className="app-statusbar">
      <div className="app-statusbar-group">
        <span className="app-statusbar-dot" style={{ background: liveTestActive ? '#f59e0b' : 'var(--accent)' }} />
        <span style={{ color: 'var(--text)', fontWeight: 600 }}>
          {activeSide === 'front' ? '正面画板' : '背面画板'}
        </span>
        <span>{docW} × {docH} px · 600 DPI</span>
        <span>·</span>
        <span>矢量 {vectorCount}</span>
        <span>PSD {psdLayerCount}</span>
        {selectionSummary && (
          <>
            <span>·</span>
            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{selectionSummary}</span>
          </>
        )}
        {liveTestActive && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '1px 6px',
              borderRadius: 4,
              background: 'rgba(245,158,11,0.16)',
              color: '#f59e0b',
              fontWeight: 600,
            }}
          >
            <Sparkles size={10} /> 试填预览中
          </span>
        )}
      </div>

      <div className="app-statusbar-group">
        <span style={{ fontFamily: 'Consolas, monospace', minWidth: 112, textAlign: 'right' }}>
          {cursorPos ? `X:${Math.round(cursorPos.x)}  Y:${Math.round(cursorPos.y)}` : 'X:--  Y:--'}
        </span>
        <select
          className="ai-zoom-select"
          value="current"
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'fit') onSelectZoomPreset('fit');
            else if (v !== 'current') onSelectZoomPreset(Number(v));
          }}
          title="快捷切换视图缩放比例"
        >
          <option value="current">{realZoomPct}%</option>
          <option value="fit">适应画布 (Ctrl+0)</option>
          <option value="0.25">25%</option>
          <option value="0.5">50%</option>
          <option value="1">100% 实际像素</option>
          <option value="2">200%</option>
          <option value="4">400%</option>
        </select>
        <button
          type="button"
          className="ai-status-icon-btn"
          onClick={onOpenShortcuts}
          title="查看快捷键指南 (?)"
        >
          <HelpCircle size={13} /> 快捷键
        </button>
      </div>
    </footer>
  );
};
