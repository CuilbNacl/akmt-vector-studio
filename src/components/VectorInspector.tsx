import React, { useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Combine,
  FlipHorizontal2,
  FlipVertical2,
  Group,
  Layers,
  MinusSquare,
  Plus,
  Scissors,
  Shapes,
  Sparkles,
  Trash2,
  Ungroup,
} from 'lucide-react';
import {
  AlignMode,
  BooleanOp,
  GradientStop,
  VectorAkmtRole,
  VectorBlendMode,
  VectorObject,
  VectorPaint,
  VectorRect,
} from '../vector/vectorTypes';
import { HexColorInput } from './HexColorInput';

const ARKNIGHTS_SWATCHES = [
  '#0eb1f4',
  '#1e3a8a',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#a855f7',
  '#ec4899',
  '#ffffff',
  '#e2e8f0',
  '#64748b',
  '#1e293b',
  '#000000',
];

const BLEND_MODES: Array<{ value: VectorBlendMode; label: string }> = [
  { value: 'source-over', label: '正常' },
  { value: 'multiply', label: '正片叠底' },
  { value: 'screen', label: '滤色' },
  { value: 'overlay', label: '叠加' },
  { value: 'darken', label: '变暗' },
  { value: 'lighten', label: '变亮' },
  { value: 'color-dodge', label: '颜色减淡' },
  { value: 'color-burn', label: '颜色加深' },
  { value: 'hard-light', label: '强光' },
  { value: 'soft-light', label: '柔光' },
  { value: 'difference', label: '差值' },
  { value: 'exclusion', label: '排除' },
  { value: 'hue', label: '色相' },
  { value: 'saturation', label: '饱和度' },
  { value: 'color', label: '颜色' },
  { value: 'luminosity', label: '明度' },
];

const AKMT_ROLES: Array<{ value: VectorAkmtRole; label: string }> = [
  { value: 'static', label: '静态保留（直接渲染）' },
  { value: 'gradientFill', label: '渐变填充（生成器可调渐变）' },
  { value: 'solidTint', label: '单色改色（生成器可换色）' },
  { value: 'imageSlot', label: '立绘 / 图片槽（遮罩裁切）' },
  { value: 'text', label: '自适应动态文字' },
  { value: 'barcode', label: '自适应条形码 (128/39)' },
  { value: 'icon', label: '干员图标槽位' },
  { value: 'ignore', label: '忽略（不导出）' },
];

interface VectorInspectorProps {
  selectedObjects: VectorObject[];
  selectionBBox: VectorRect | null;
  fontOptions: Array<{ value: string; label: string }>;
  onUpdateObject: (id: string, patch: Partial<VectorObject>) => void;
  onUpdateSelectedBounds: (next: VectorRect) => void;
  onAlign: (mode: AlignMode, toArtboard: boolean) => void;
  onFlip: (axis: 'h' | 'v') => void;
  onBooleanOp: (op: BooleanOp) => void;
  onConvertToPath: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onArrange: (dir: 'front' | 'forward' | 'backward' | 'back') => void;
  onDeleteSelected: () => void;
  onToggleSelectedAnchorType?: () => void;
  onDeleteSelectedAnchor?: () => void;
  hasSelectedAnchor?: boolean;
  onActivateGradientTool: () => void;
}

export const VectorInspector: React.FC<VectorInspectorProps> = ({
  selectedObjects,
  selectionBBox,
  fontOptions,
  onUpdateObject,
  onUpdateSelectedBounds,
  onAlign,
  onFlip,
  onBooleanOp,
  onConvertToPath,
  onGroup,
  onUngroup,
  onArrange,
  onDeleteSelected,
  onToggleSelectedAnchorType,
  onDeleteSelectedAnchor,
  hasSelectedAnchor,
  onActivateGradientTool,
}) => {
  const [alignToArtboard, setAlignToArtboard] = useState(false);
  const [tab, setTab] = useState<'style' | 'layout' | 'akmt'>('style');

  if (selectedObjects.length === 0) return null;
  const primary = selectedObjects[0];
  const multi = selectedObjects.length > 1;

  const updateAll = (patch: Partial<VectorObject>) => {
    for (const o of selectedObjects) onUpdateObject(o.id, patch);
  };

  const setFillMode = (mode: VectorPaint['type']) => {
    const curColor =
      primary.fill.type === 'solid'
        ? primary.fill.color
        : primary.fill.type === 'linearGradient' || primary.fill.type === 'radialGradient'
          ? primary.fill.stops[0]?.color || '#0eb1f4'
          : '#0eb1f4';
    if (mode === 'none') updateAll({ fill: { type: 'none' } });
    else if (mode === 'solid') updateAll({ fill: { type: 'solid', color: curColor, alpha: 1 } });
    else if (mode === 'linearGradient') {
      updateAll({
        fill: {
          type: 'linearGradient',
          x1: 0,
          y1: 0,
          x2: 1,
          y2: 1,
          stops: [
            { offset: 0, color: curColor, alpha: 1 },
            { offset: 1, color: '#1e3a8a', alpha: 1 },
          ],
        },
      });
    } else {
      updateAll({
        fill: {
          type: 'radialGradient',
          cx: 0.5,
          cy: 0.5,
          r: 0.5,
          stops: [
            { offset: 0, color: curColor, alpha: 1 },
            { offset: 1, color: '#1e3a8a', alpha: 1 },
          ],
        },
      });
    }
  };

  const updateGradientStops = (stops: GradientStop[]) => {
    if (primary.fill.type === 'linearGradient') {
      updateAll({ fill: { ...primary.fill, stops } });
    } else if (primary.fill.type === 'radialGradient') {
      updateAll({ fill: { ...primary.fill, stops } });
    }
  };

  const curRole: VectorAkmtRole =
    primary.akmt?.role ?? (primary.kind === 'text' ? 'text' : 'static');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Compact Header + Tab Switcher */}
      <div className="section" style={{ gap: 8 }}>
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <Shapes size={14} color="var(--accent)" style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {multi ? `已选 ${selectedObjects.length} 个矢量对象` : primary.name}
            </span>
          </span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ color: '#f87171', borderColor: 'rgba(248,113,113,0.35)' }}
            onClick={onDeleteSelected}
            title="删除所选矢量对象 (Delete)"
          >
            <Trash2 size={12} />
          </button>
        </div>

        <div className="ai-insp-tabs">
          <button type="button" className={`ai-insp-tab ${tab === 'style' ? 'active' : ''}`} onClick={() => setTab('style')}>
            外观与排版
          </button>
          <button type="button" className={`ai-insp-tab ${tab === 'layout' ? 'active' : ''}`} onClick={() => setTab('layout')}>
            变换与路径
          </button>
          <button type="button" className={`ai-insp-tab ${tab === 'akmt' ? 'active' : ''}`} onClick={() => setTab('akmt')}>
            AKMT 角色
          </button>
        </div>

        {hasSelectedAnchor && (
          <div style={{ display: 'flex', gap: 6, paddingTop: 2 }}>
            <button type="button" className="btn btn-sm btn-primary" style={{ flex: 1 }} onClick={onToggleSelectedAnchorType}>
              切换平滑 / 尖角锚点
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ color: '#f87171' }}
              onClick={onDeleteSelectedAnchor}
            >
              删锚点
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: Appearance + Fill + Gradient + Stroke + Text */}
      {tab === 'style' && (
        <>
          <div className="section">
            <div className="section-title">
              <span>填色与渐变</span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                不透明度 {Math.round(primary.opacity * 100)}%
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
              {(
                [
                  ['none', '无'],
                  ['solid', '纯色'],
                  ['linearGradient', '线性'],
                  ['radialGradient', '径向'],
                ] as Array<[VectorPaint['type'], string]>
              ).map(([t, label]) => (
                <button
                  key={t}
                  type="button"
                  className={`btn btn-sm ${primary.fill.type === t ? 'btn-primary' : ''}`}
                  onClick={() => setFillMode(t)}
                >
                  {label}
                </button>
              ))}
            </div>

            {primary.fill.type === 'solid' && (
              <div className="color-row">
                <HexColorInput
                  value={primary.fill.color}
                  onChange={(hex) => updateAll({ fill: { type: 'solid', color: hex, alpha: 1 } })}
                />
              </div>
            )}

            {(primary.fill.type === 'linearGradient' || primary.fill.type === 'radialGradient') && (() => {
              const gradStops = primary.fill.stops;
              return (
                <div className="sub-group">
                  <div className="sub-group-title">
                    <span>渐变色标 ({gradStops.length})</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={onActivateGradientTool}
                        title="激活画布交互渐变工具 (G)"
                      >
                        画布拉渐变 (G)
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          const stops = [...gradStops, { offset: 0.5, color: '#ffffff', alpha: 1 }].sort(
                            (a, b) => a.offset - b.offset
                          );
                          updateGradientStops(stops);
                        }}
                      >
                        <Plus size={11} /> 色标
                      </button>
                    </div>
                  </div>
                  <div
                    style={{
                      height: 16,
                      borderRadius: 4,
                      border: '1px solid var(--border)',
                      background: `linear-gradient(90deg, ${[...gradStops]
                        .sort((a, b) => a.offset - b.offset)
                        .map((s) => `${s.color} ${Math.round(s.offset * 100)}%`)
                        .join(', ')})`,
                    }}
                  />
                  {gradStops.map((st, idx) => (
                    <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <HexColorInput
                        compact
                        value={st.color}
                        onChange={(hex) => {
                          const next = gradStops.map((s, i) => (i === idx ? { ...s, color: hex } : s));
                          updateGradientStops(next);
                        }}
                      />
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(st.offset * 100)}
                        style={{ flex: 1 }}
                        onChange={(e) => {
                          const next = gradStops.map((s, i) =>
                            i === idx ? { ...s, offset: Number(e.target.value) / 100 } : s
                          );
                          updateGradientStops(next);
                        }}
                      />
                      <span style={{ fontSize: 10, width: 28, textAlign: 'right', color: 'var(--muted)' }}>
                        {Math.round(st.offset * 100)}%
                      </span>
                      {gradStops.length > 2 && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => updateGradientStops(gradStops.filter((_, i) => i !== idx))}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              );
            })()}

            {/* Quick Swatches */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {ARKNIGHTS_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={`快速填色 ${hex}`}
                  onClick={() => updateAll({ fill: { type: 'solid', color: hex, alpha: 1 } })}
                  style={{
                    width: 20,
                    height: 18,
                    borderRadius: 4,
                    border: '1px solid var(--border)',
                    background: hex,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                />
              ))}
            </div>

            {/* Stroke */}
            <div className="sub-group">
              <div className="sub-group-title">
                <span>描边</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={primary.stroke.width > 0 && primary.stroke.paint.type !== 'none'}
                    onChange={(e) => {
                      if (e.target.checked) {
                        updateAll({
                          stroke: {
                            ...primary.stroke,
                            width: Math.max(2, primary.stroke.width || 4),
                            paint:
                              primary.stroke.paint.type === 'none'
                                ? { type: 'solid', color: '#0f172a', alpha: 1 }
                                : primary.stroke.paint,
                          },
                        });
                      } else {
                        updateAll({
                          stroke: { ...primary.stroke, width: 0, paint: { type: 'none' } },
                        });
                      }
                    }}
                  />
                  启用描边
                </label>
              </div>
              {primary.stroke.width > 0 && primary.stroke.paint.type !== 'none' && (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <HexColorInput
                      compact
                      value={primary.stroke.paint.type === 'solid' ? primary.stroke.paint.color : '#0f172a'}
                      onChange={(hex) =>
                        updateAll({
                          stroke: { ...primary.stroke, paint: { type: 'solid', color: hex, alpha: 1 } },
                        })
                      }
                    />
                    <div className="field" style={{ width: 68 }}>
                      <input
                        type="number"
                        min={0.5}
                        max={120}
                        step={0.5}
                        value={primary.stroke.width}
                        title="描边粗细 px"
                        onChange={(e) =>
                          updateAll({
                            stroke: { ...primary.stroke, width: Math.max(0.5, Number(e.target.value) || 1) },
                          })
                        }
                      />
                    </div>
                    <select
                      value={primary.stroke.dashArray.length === 0 ? 'solid' : primary.stroke.dashArray[0] <= 6 ? 'dot' : 'dash'}
                      style={{ width: 68, padding: '4px 6px', fontSize: 11, borderRadius: 5, border: '1px solid var(--border)', background: 'var(--input-bg)', color: 'var(--text)' }}
                      onChange={(e) => {
                        const v = e.target.value;
                        const dashArray = v === 'solid' ? [] : v === 'dot' ? [4, 6] : [16, 10];
                        updateAll({ stroke: { ...primary.stroke, dashArray } });
                      }}
                    >
                      <option value="solid">实线</option>
                      <option value="dash">虚线</option>
                      <option value="dot">点线</option>
                    </select>
                  </div>
                  <div className="field-grid">
                    <div className="field">
                      <label>端点</label>
                      <select
                        value={primary.stroke.lineCap}
                        onChange={(e) =>
                          updateAll({
                            stroke: { ...primary.stroke, lineCap: e.target.value as 'butt' | 'round' | 'square' },
                          })
                        }
                      >
                        <option value="butt">平头</option>
                        <option value="round">圆头</option>
                        <option value="square">方头</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>边角</label>
                      <select
                        value={primary.stroke.lineJoin}
                        onChange={(e) =>
                          updateAll({
                            stroke: { ...primary.stroke, lineJoin: e.target.value as 'miter' | 'round' | 'bevel' },
                          })
                        }
                      >
                        <option value="miter">尖角</option>
                        <option value="round">圆角</option>
                        <option value="bevel">斜角</option>
                      </select>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="field-grid">
              <div className="field">
                <label>不透明度</label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(primary.opacity * 100)}
                  onChange={(e) => updateAll({ opacity: Number(e.target.value) / 100 })}
                />
              </div>
              <div className="field">
                <label>混合模式</label>
                <select
                  value={primary.blendMode}
                  onChange={(e) => updateAll({ blendMode: e.target.value as VectorBlendMode })}
                >
                  {BLEND_MODES.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {!multi && primary.kind === 'text' && (
            <div className="section">
              <div className="section-title">字符与自适应排版</div>
              <div className="field">
                <label>文本内容（双击画布文字也可直接修改）</label>
                <textarea
                  rows={2}
                  value={primary.text}
                  onChange={(e) => onUpdateObject(primary.id, { text: e.target.value } as Partial<VectorObject>)}
                  style={{
                    width: '100%',
                    padding: '6px 8px',
                    borderRadius: 5,
                    border: '1px solid var(--border)',
                    background: 'var(--input-bg)',
                    color: 'var(--text)',
                    fontSize: 12,
                    resize: 'vertical',
                  }}
                />
              </div>
              <div className="field">
                <label>字体</label>
                <select
                  value={primary.fontFamily}
                  onChange={(e) => onUpdateObject(primary.id, { fontFamily: e.target.value } as Partial<VectorObject>)}
                >
                  {fontOptions.map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                <div className="field">
                  <label>字号 px</label>
                  <input
                    type="number"
                    min={8}
                    max={600}
                    value={primary.fontSizePx}
                    onChange={(e) =>
                      onUpdateObject(primary.id, { fontSizePx: Math.max(8, Number(e.target.value) || 48) } as Partial<VectorObject>)
                    }
                  />
                </div>
                <div className="field">
                  <label>字重</label>
                  <select
                    value={primary.fontWeight}
                    onChange={(e) =>
                      onUpdateObject(primary.id, { fontWeight: Number(e.target.value) } as Partial<VectorObject>)
                    }
                  >
                    <option value={400}>400 常规</option>
                    <option value={600}>600 半粗</option>
                    <option value={700}>700 粗体</option>
                    <option value={800}>800 特粗</option>
                    <option value={900}>900 黑体</option>
                  </select>
                </div>
                <div className="field">
                  <label>字距 px</label>
                  <input
                    type="number"
                    value={primary.letterSpacingPx}
                    onChange={(e) =>
                      onUpdateObject(primary.id, { letterSpacingPx: Number(e.target.value) || 0 } as Partial<VectorObject>)
                    }
                  />
                </div>
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>字宽</label>
                  <select
                    value={primary.fontStretch || 'normal'}
                    onChange={(e) =>
                      onUpdateObject(primary.id, { fontStretch: e.target.value } as Partial<VectorObject>)
                    }
                  >
                    <option value="ultra-condensed">极窄 (50%)</option>
                    <option value="extra-condensed">超窄 (62.5%)</option>
                    <option value="condensed">窄体 (75%)</option>
                    <option value="normal">标准 (100%)</option>
                    <option value="expanded">宽体 (125%)</option>
                  </select>
                </div>
                <div className="field">
                  <label>对齐 / 方向</label>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <select
                      value={primary.textAlign}
                      onChange={(e) =>
                        onUpdateObject(primary.id, {
                          textAlign: e.target.value as 'left' | 'center' | 'right',
                        } as Partial<VectorObject>)
                      }
                    >
                      <option value="left">左</option>
                      <option value="center">中</option>
                      <option value="right">右</option>
                    </select>
                    <button
                      type="button"
                      className={`btn btn-sm ${primary.vertical ? 'btn-primary' : ''}`}
                      onClick={() =>
                        onUpdateObject(primary.id, { vertical: !primary.vertical } as Partial<VectorObject>)
                      }
                      title="切换竖排 90°"
                    >
                      竖
                    </button>
                  </div>
                </div>
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>自适应上限宽 px</label>
                  <input
                    type="number"
                    min={0}
                    value={primary.akmt?.maxWidthPx ?? Math.round(primary.w)}
                    onChange={(e) =>
                      onUpdateObject(primary.id, {
                        akmt: { ...primary.akmt, role: curRole, maxWidthPx: Math.max(0, Number(e.target.value) || 0) },
                      })
                    }
                  />
                </div>
                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: 6,
                      cursor: 'pointer',
                      color: 'var(--text)',
                      paddingBottom: 6,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <input
                      type="checkbox"
                      style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                      checked={Boolean(primary.akmt?.alterSuffixEnabled)}
                      onChange={(e) =>
                        onUpdateObject(primary.id, {
                          akmt: {
                            ...primary.akmt,
                            role: curRole,
                            alterSuffixEnabled: e.target.checked,
                            alterSuffixScale: primary.akmt?.alterSuffixScale ?? 0.61,
                          },
                        })
                      }
                    />
                    异格双字号后缀
                  </label>
                </div>
              </div>
              {primary.akmt?.alterSuffixEnabled && (
                <div className="field-grid">
                  <div className="field">
                    <label>默认后缀</label>
                    <input
                      type="text"
                      value={primary.akmt?.alterSuffixText || ''}
                      placeholder="如 S NOIR CORNE"
                      onChange={(e) =>
                        onUpdateObject(primary.id, {
                          akmt: { ...primary.akmt, role: curRole, alterSuffixText: e.target.value },
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>后缀缩放比</label>
                    <input
                      type="number"
                      min={0.3}
                      max={0.9}
                      step={0.05}
                      value={primary.akmt?.alterSuffixScale ?? 0.61}
                      onChange={(e) =>
                        onUpdateObject(primary.id, {
                          akmt: { ...primary.akmt, role: curRole, alterSuffixScale: Number(e.target.value) || 0.61 },
                        })
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* TAB 2: Transform, Shape params, Align, Pathfinder, Group, Arrange */}
      {tab === 'layout' && (
        <>
          <div className="section">
            <div className="section-title">
              <span>位置与尺寸</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="btn btn-sm" onClick={() => onFlip('h')} title="水平翻转">
                  <FlipHorizontal2 size={12} />
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onFlip('v')} title="垂直翻转">
                  <FlipVertical2 size={12} />
                </button>
              </div>
            </div>

            {!multi && (
              <div className="field-grid">
                <div className="field">
                  <label>对象名称</label>
                  <input
                    type="text"
                    value={primary.name}
                    onChange={(e) => onUpdateObject(primary.id, { name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>归属面</label>
                  <select
                    value={primary.side}
                    onChange={(e) => updateAll({ side: e.target.value as 'front' | 'back' })}
                  >
                    <option value="front">正面</option>
                    <option value="back">背面</option>
                  </select>
                </div>
              </div>
            )}

            {selectionBBox && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 6 }}>
                <div className="field">
                  <label>X</label>
                  <input
                    type="number"
                    value={Math.round(selectionBBox.x)}
                    onChange={(e) =>
                      onUpdateSelectedBounds({ ...selectionBBox, x: Number(e.target.value) || 0 })
                    }
                  />
                </div>
                <div className="field">
                  <label>Y</label>
                  <input
                    type="number"
                    value={Math.round(selectionBBox.y)}
                    onChange={(e) =>
                      onUpdateSelectedBounds({ ...selectionBBox, y: Number(e.target.value) || 0 })
                    }
                  />
                </div>
                <div className="field">
                  <label>W</label>
                  <input
                    type="number"
                    min={1}
                    value={Math.round(selectionBBox.w)}
                    onChange={(e) =>
                      onUpdateSelectedBounds({ ...selectionBBox, w: Math.max(1, Number(e.target.value) || 1) })
                    }
                  />
                </div>
                <div className="field">
                  <label>H</label>
                  <input
                    type="number"
                    min={1}
                    value={Math.round(selectionBBox.h)}
                    onChange={(e) =>
                      onUpdateSelectedBounds({ ...selectionBBox, h: Math.max(1, Number(e.target.value) || 1) })
                    }
                  />
                </div>
              </div>
            )}

            {!multi && (
              <div className="field-grid">
                <div className="field">
                  <label>旋转角度 °</label>
                  <input
                    type="number"
                    value={Math.round(primary.rotationDeg)}
                    onChange={(e) =>
                      onUpdateObject(primary.id, { rotationDeg: Number(e.target.value) || 0 })
                    }
                  />
                </div>
                {primary.kind === 'rect' ? (
                  <div className="field">
                    <label>圆角半径 px</label>
                    <input
                      type="number"
                      min={0}
                      max={Math.round(Math.min(primary.w, primary.h) / 2)}
                      value={Math.round(primary.cornerRadius)}
                      onChange={(e) =>
                        onUpdateObject(primary.id, {
                          cornerRadius: Math.max(0, Number(e.target.value) || 0),
                        } as Partial<VectorObject>)
                      }
                    />
                  </div>
                ) : primary.kind === 'polygon' ? (
                  <div className="field">
                    <label>{primary.isStar ? '星角数' : '边数'}</label>
                    <input
                      type="number"
                      min={3}
                      max={24}
                      value={primary.sides}
                      onChange={(e) =>
                        onUpdateObject(primary.id, {
                          sides: Math.max(3, Math.min(24, Math.round(Number(e.target.value) || 5))),
                        } as Partial<VectorObject>)
                      }
                    />
                  </div>
                ) : (
                  <div className="field">
                    <label>填充规则</label>
                    <select
                      value={primary.fillRule || 'nonzero'}
                      onChange={(e) =>
                        updateAll({ fillRule: e.target.value as 'nonzero' | 'evenodd' })
                      }
                    >
                      <option value="nonzero">非零环绕</option>
                      <option value="evenodd">奇偶镂空</option>
                    </select>
                  </div>
                )}
              </div>
            )}
            {!multi && primary.kind === 'polygon' && (
              <div className="toggle-row">
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={primary.isStar}
                    onChange={(e) =>
                      onUpdateObject(primary.id, { isStar: e.target.checked } as Partial<VectorObject>)
                    }
                  />
                  星形模式
                </label>
                {primary.isStar && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: 120 }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>内径</span>
                    <input
                      type="range"
                      min={0.15}
                      max={0.85}
                      step={0.05}
                      value={primary.innerRatio}
                      onChange={(e) =>
                        onUpdateObject(primary.id, { innerRatio: Number(e.target.value) } as Partial<VectorObject>)
                      }
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="section">
            <div className="section-title">
              <span>对齐分布与路径查找器</span>
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: 'var(--muted)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={alignToArtboard}
                  onChange={(e) => setAlignToArtboard(e.target.checked)}
                />
                对齐画板
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 3 }}>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 0' }} title="左对齐" onClick={() => onAlign('left', alignToArtboard)}>
                <AlignStartVertical size={13} />
              </button>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 0' }} title="水平居中" onClick={() => onAlign('centerH', alignToArtboard)}>
                <AlignCenterVertical size={13} />
              </button>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 0' }} title="右对齐" onClick={() => onAlign('right', alignToArtboard)}>
                <AlignEndVertical size={13} />
              </button>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 0' }} title="顶对齐" onClick={() => onAlign('top', alignToArtboard)}>
                <AlignStartHorizontal size={13} />
              </button>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 0' }} title="垂直居中" onClick={() => onAlign('centerV', alignToArtboard)}>
                <AlignCenterHorizontal size={13} />
              </button>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 0' }} title="底对齐" onClick={() => onAlign('bottom', alignToArtboard)}>
                <AlignEndHorizontal size={13} />
              </button>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 0' }} title="水平等距分布" onClick={() => onAlign('distributeH', alignToArtboard)}>
                <AlignHorizontalDistributeCenter size={13} />
              </button>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 0' }} title="垂直等距分布" onClick={() => onAlign('distributeV', alignToArtboard)}>
                <AlignVerticalDistributeCenter size={13} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
              <button type="button" className="btn btn-sm" disabled={selectedObjects.length < 2} onClick={() => onBooleanOp('unite')} title="布尔联集 (Unite)">
                <Combine size={11} /> 联集
              </button>
              <button type="button" className="btn btn-sm" disabled={selectedObjects.length < 2} onClick={() => onBooleanOp('subtract')} title="减去顶层 (Minus Front)">
                <MinusSquare size={11} /> 减去
              </button>
              <button type="button" className="btn btn-sm" disabled={selectedObjects.length < 2} onClick={() => onBooleanOp('intersect')} title="布尔交集 (Intersect)">
                <Scissors size={11} /> 交集
              </button>
              <button type="button" className="btn btn-sm" disabled={selectedObjects.length < 2} onClick={() => onBooleanOp('exclude')} title="布尔差集 (Exclude)">
                <Layers size={11} /> 差集
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              <button type="button" className="btn btn-sm" disabled={selectedObjects.length < 2} onClick={onGroup} title="编组 (Ctrl+G)">
                <Group size={11} /> 编组
              </button>
              <button type="button" className="btn btn-sm" disabled={!selectedObjects.some((o) => o.groupId)} onClick={onUngroup} title="取消编组 (Ctrl+Shift+G)">
                <Ungroup size={11} /> 解组
              </button>
              <button type="button" className="btn btn-sm" onClick={onConvertToPath} title="转为可编辑贝塞尔路径">
                转路径
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
              <button type="button" className="btn btn-sm" onClick={() => onArrange('front')}>置顶</button>
              <button type="button" className="btn btn-sm" onClick={() => onArrange('forward')}>上移</button>
              <button type="button" className="btn btn-sm" onClick={() => onArrange('backward')}>下移</button>
              <button type="button" className="btn btn-sm" onClick={() => onArrange('back')}>置底</button>
            </div>
          </div>
        </>
      )}

      {/* TAB 3: AKMT Export Role Binding */}
      {tab === 'akmt' && (
        <div className="section">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <Sparkles size={13} color="var(--accent)" />
              AKMT 模板导出角色
            </span>
          </div>
          <div className="field">
            <label>导出到 .akmt 时的动态角色</label>
            <select
              value={curRole}
              onChange={(e) => {
                const role = e.target.value as VectorAkmtRole;
                updateAll({
                  akmt: {
                    ...primary.akmt,
                    role,
                    fieldKey: primary.akmt?.fieldKey || `vec_${primary.id.slice(-4)}`,
                    fieldLabel: primary.akmt?.fieldLabel || primary.name,
                  },
                });
              }}
            >
              {AKMT_ROLES.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </div>
          {curRole !== 'static' && curRole !== 'ignore' && (
            <div className="field-grid">
              <div className="field">
                <label>参数显示名</label>
                <input
                  type="text"
                  value={primary.akmt?.fieldLabel ?? primary.name}
                  onChange={(e) =>
                    updateAll({
                      akmt: { ...primary.akmt, role: curRole, fieldLabel: e.target.value },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>联动 Key</label>
                <input
                  type="text"
                  value={primary.akmt?.fieldKey ?? `vec_${primary.id.slice(-4)}`}
                  onChange={(e) =>
                    updateAll({
                      akmt: { ...primary.akmt, role: curRole, fieldKey: e.target.value },
                    })
                  }
                />
              </div>
            </div>
          )}
          {curRole === 'barcode' && (
            <div className="field-grid">
              <div className="field">
                <label>码制</label>
                <select
                  value={primary.akmt?.barcodeFormat || 'code128'}
                  onChange={(e) =>
                    updateAll({
                      akmt: { ...primary.akmt, role: curRole, barcodeFormat: e.target.value as 'code128' | 'code39' },
                    })
                  }
                >
                  <option value="code128">Code 128</option>
                  <option value="code39">Code 39</option>
                </select>
              </div>
              <div className="field">
                <label>方向</label>
                <select
                  value={primary.akmt?.barcodeOrientation || 'vertical'}
                  onChange={(e) =>
                    updateAll({
                      akmt: { ...primary.akmt, role: curRole, barcodeOrientation: e.target.value as 'horizontal' | 'vertical' },
                    })
                  }
                >
                  <option value="horizontal">横向</option>
                  <option value="vertical">纵向</option>
                </select>
              </div>
            </div>
          )}
          {curRole === 'gradientFill' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(primary.akmt?.noiseOverlay)}
                onChange={(e) =>
                  updateAll({
                    akmt: { ...primary.akmt, role: curRole, noiseOverlay: e.target.checked },
                  })
                }
              />
              叠加磨砂杂色质感（画布实时预览）
            </label>
          )}
          <div className="field-grid">
            <div className="field">
              <label>印刷 PSD 层组</label>
              <input
                type="text"
                value={primary.akmt?.psdGroupName ?? (primary.side === 'back' ? '背面' : '矢量图层')}
                onChange={(e) =>
                  updateAll({
                    akmt: { ...primary.akmt, role: curRole, psdGroupName: e.target.value },
                  })
                }
              />
            </div>
            <div className="field">
              <label>3D 亚克力层级</label>
              <select
                value={primary.akmt?.acrylic3dSlot ?? (primary.side === 'back' ? 'back' : 'top')}
                onChange={(e) =>
                  updateAll({
                    akmt: {
                      ...primary.akmt,
                      role: curRole,
                      acrylic3dSlot: e.target.value as 'top' | 'mid' | 'back' | 'translucent',
                    },
                  })
                }
              >
                <option value="top">顶面 (文字/表层)</option>
                <option value="mid">中间层 (主立绘/装饰)</option>
                <option value="back">背面层</option>
                <option value="translucent">半透明透光层</option>
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
