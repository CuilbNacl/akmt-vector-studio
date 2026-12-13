import React from 'react';
import { FlaskConical, RotateCcw, X } from 'lucide-react';
import { AkmtGradientValue } from '../engine/akmtTypes';
import { HexColorInput } from './HexColorInput';

export interface LiveTestFieldItem {
  key: string;
  label: string;
  kind: 'text' | 'color' | 'gradient' | 'barcode';
  defaultText?: string;
  defaultColor?: string;
  defaultGradient?: AkmtGradientValue;
  hasAlterSuffix?: boolean;
  defaultSuffix?: string;
}

interface TemplateTestDrawerProps {
  open: boolean;
  fields: LiveTestFieldItem[];
  values: Record<string, string | AkmtGradientValue>;
  onChangeValue: (key: string, val: string | AkmtGradientValue) => void;
  onResetAll: () => void;
  onClose: () => void;
}

export const TemplateTestDrawer: React.FC<TemplateTestDrawerProps> = ({
  open,
  fields,
  values,
  onChangeValue,
  onResetAll,
  onClose,
}) => {
  if (!open) return null;

  const hasAnyOverride = Object.keys(values).length > 0;

  return (
    <div className="ai-test-drawer">
      <div className="ai-test-drawer-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5 }}>
          <FlaskConical size={14} color="var(--accent)" />
          模板实时试填预览
          <span className="brand-badge" style={{ fontSize: 10 }}>不改动原模板默认值</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!hasAnyOverride}
            onClick={onResetAll}
            title="恢复所有试填参数为模板默认值"
          >
            <RotateCcw size={11} /> 恢复默认
          </button>
          <button type="button" className="lib-close-btn" style={{ width: 24, height: 24 }} onClick={onClose}>
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="ai-test-drawer-body">
        {fields.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--muted)', padding: '14px 4px', textAlign: 'center', lineHeight: 1.6 }}>
            当前画板尚未标定任何动态参数（自适应文字 / 渐变填充 / 单色改色 / 条形码）。<br />
            标定后可在此直接输入超长干员名、异格后缀或换色，实时检验自适应效果！
          </div>
        ) : (
          fields.map((f) => {
            if (f.kind === 'text' || f.kind === 'barcode') {
              const curText = typeof values[f.key] === 'string' ? (values[f.key] as string) : (f.defaultText || '');
              const sufKey = `${f.key}_suffix`;
              const curSuf = typeof values[sufKey] === 'string' ? (values[sufKey] as string) : (f.defaultSuffix || '');
              return (
                <div key={f.key} className="ai-test-field-card">
                  <div className="field">
                    <label>
                      <span>{f.label}</span>
                      <span style={{ opacity: 0.7 }}>{f.kind === 'barcode' ? '条码' : '文字'} · {f.key}</span>
                    </label>
                    <input
                      type="text"
                      value={curText}
                      placeholder="输入超长/超短文字测试自适应…"
                      onChange={(e) => onChangeValue(f.key, e.target.value)}
                    />
                  </div>
                  {f.hasAlterSuffix && (
                    <div className="field" style={{ marginTop: 6 }}>
                      <label>异格小字后缀（留空测普通干员）</label>
                      <input
                        type="text"
                        value={curSuf}
                        placeholder="如 THE OMEGA / S NOIR CORNE"
                        onChange={(e) => onChangeValue(sufKey, e.target.value)}
                      />
                    </div>
                  )}
                </div>
              );
            }
            if (f.kind === 'color') {
              const curCol = typeof values[f.key] === 'string' ? (values[f.key] as string) : (f.defaultColor || '#0eb1f4');
              return (
                <div key={f.key} className="ai-test-field-card">
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 5 }}>{f.label}（单色）</div>
                  <HexColorInput value={curCol} onChange={(hex) => onChangeValue(f.key, hex)} />
                </div>
              );
            }
            const curGrad =
              values[f.key] && typeof values[f.key] === 'object'
                ? (values[f.key] as AkmtGradientValue)
                : f.defaultGradient || {
                    angleDeg: 0,
                    solidMode: false,
                    stops: [
                      { offset: 0, color: '#0eb1f4', alpha: 1 },
                      { offset: 1, color: '#1e3a8a', alpha: 1 },
                    ],
                  };
            return (
              <div key={f.key} className="ai-test-field-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', marginBottom: 5 }}>
                  <span>{f.label}（渐变）</span>
                  <span>{curGrad.angleDeg}°</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <HexColorInput
                    compact
                    value={curGrad.stops[0]?.color || '#0eb1f4'}
                    onChange={(hex) =>
                      onChangeValue(f.key, {
                        ...curGrad,
                        stops: curGrad.stops.map((s, idx) => (idx === 0 ? { ...s, color: hex } : s)),
                      })
                    }
                  />
                  <span style={{ color: 'var(--muted)', fontSize: 11 }}>→</span>
                  <HexColorInput
                    compact
                    value={curGrad.stops[curGrad.stops.length - 1]?.color || '#1e3a8a'}
                    onChange={(hex) =>
                      onChangeValue(f.key, {
                        ...curGrad,
                        stops: curGrad.stops.map((s, idx) =>
                          idx === curGrad.stops.length - 1 ? { ...s, color: hex } : s
                        ),
                      })
                    }
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
