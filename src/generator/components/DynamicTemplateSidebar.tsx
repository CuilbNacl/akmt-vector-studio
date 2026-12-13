import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ImagePlus,
  Move,
  Palette,
  PenTool,
  RotateCcw,
  Sliders,
  Trash2,
  Type,
} from 'lucide-react';
import {
  AkmtFieldDef,
  AkmtGradientValue,
  ExternalImageSlotState,
  ExternalTemplateRuntimeState,
  LoadedExternalTemplate,
} from '../engine/akmtTypes';
import { DEFAULT_PORTRAIT_MASK } from '../engine/maskEngine';
import { AlphaLevelsConfig } from '../engine/types';
import { EditableNumber } from './EditableNumber';
import { HexColorInput } from './HexColorInput';
import FACTION_LOGOS from '../templates/factions.json';
import BRANCH_ICONS from '../templates/branchIcons.json';
import OUTFIT_BRANDS from '../templates/outfitBrands.json';

export interface DynamicTemplateSidebarProps {
  template: LoadedExternalTemplate;
  state: ExternalTemplateRuntimeState;
  selectedSlotId: string | null;
  onSelectSlot: (slotId: string | null) => void;
  onChangeState: (
    updater: (prev: ExternalTemplateRuntimeState) => ExternalTemplateRuntimeState
  ) => void;
  onOpenPenMask?: (slotId: string) => void;
  fontOptions?: Array<{ value: string; label: string }>;
}

const DEFAULT_ALPHA_LEVELS: AlphaLevelsConfig = {
  enabled: false,
  black: 175,
  gamma: 1.0,
  white: 241,
};

const CLASS_OPTIONS = [
  { value: 'VANGUARD', label: '先锋 VANGUARD' },
  { value: 'GUARD', label: '近卫 GUARD' },
  { value: 'DEFENDER', label: '重装 DEFENDER' },
  { value: 'SNIPER', label: '狙击 SNIPER' },
  { value: 'CASTER', label: '术师 CASTER' },
  { value: 'MEDIC', label: '医疗 MEDIC' },
  { value: 'SUPPORTER', label: '辅助 SUPPORTER' },
  { value: 'SPECIALIST', label: '特种 SPECIALIST' },
];

function isGradientValue(v: unknown): v is AkmtGradientValue {
  return Boolean(v && typeof v === 'object' && 'stops' in (v as Record<string, unknown>));
}

function readFileAsImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function createFallbackSlot(): ExternalImageSlotState {
  return {
    image: null,
    fileName: '',
    transform: { x: 0, y: 0, scale: 1 },
    alphaLevels: { ...DEFAULT_ALPHA_LEVELS },
    portraitMask: { ...DEFAULT_PORTRAIT_MASK, shapes: [] },
  };
}

export const DynamicTemplateSidebar: React.FC<DynamicTemplateSidebarProps> = ({
  template,
  state,
  selectedSlotId,
  onSelectSlot,
  onChangeState,
  onOpenPenMask,
  fontOptions = [],
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const groups = useMemo(() => {
    const map = new Map<string, AkmtFieldDef[]>();
    for (const f of template.manifest.fields) {
      const g = f.group?.trim() || '模板参数';
      const arr = map.get(g) ?? [];
      arr.push(f);
      map.set(g, arr);
    }
    return Array.from(map.entries());
  }, [template.manifest.fields]);

  const patchValue = (id: string, val: string | boolean | AkmtGradientValue) => {
    onChangeState((prev) => ({
      ...prev,
      values: { ...prev.values, [id]: val },
    }));
  };

  const patchFont = (id: string, fontFamily: string) => {
    onChangeState((prev) => ({
      ...prev,
      fonts: { ...prev.fonts, [id]: fontFamily },
    }));
  };

  const patchSlot = (id: string, mutate: (s: ExternalImageSlotState) => ExternalImageSlotState) => {
    onChangeState((prev) => {
      const cur = prev.slots[id] ?? createFallbackSlot();
      return {
        ...prev,
        slots: { ...prev.slots, [id]: mutate(cur) },
      };
    });
  };

  const handleUploadSlot = async (slotId: string, file?: File) => {
    if (!file) return;
    try {
      const img = await readFileAsImage(file);
      patchSlot(slotId, (s) => ({
        ...s,
        image: img,
        fileName: file.name,
        transform: { x: 0, y: 0, scale: 1 },
      }));
      onSelectSlot(slotId);
    } catch {
      // ignore invalid image
    }
  };

  const renderIconSelect = (field: Extract<AkmtFieldDef, { type: 'icon' }>) => {
    const curVal = typeof state.values[field.id] === 'string' ? (state.values[field.id] as string) : field.defaultValue;
    let options: Array<{ value: string; label: string }> = [];
    if (field.iconKind === 'class') {
      options = CLASS_OPTIONS;
    } else if (field.iconKind === 'faction') {
      options = (FACTION_LOGOS as Array<{ id: string; label: string }>).map((f) => ({
        value: f.id,
        label: f.label,
      }));
    } else if (field.iconKind === 'brand') {
      options = (OUTFIT_BRANDS as Array<{ id: string; label: string }>).map((b) => ({
        value: b.id,
        label: b.label,
      }));
    } else {
      options = Object.keys(BRANCH_ICONS as Record<string, string>).map((k) => ({
        value: k,
        label: k,
      }));
    }
    return (
      <div className="field" key={field.id}>
        <label>{field.label}</label>
        <select value={curVal} onChange={(e) => patchValue(field.id, e.target.value)}>
          <option value="">（无）</option>
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Template info badge */}
      <div
        style={{
          padding: '10px 12px',
          borderRadius: 8,
          background: 'var(--panel-alt)',
          border: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
            {template.manifest.meta.name}
          </span>
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              padding: '2px 6px',
              borderRadius: 4,
              background: 'rgba(14, 177, 244, 0.14)',
              color: 'var(--accent)',
              letterSpacing: '0.03em',
            }}
          >
            外部模板 · v{template.manifest.meta.version}
          </span>
        </div>
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
          {template.manifest.canvas.width} × {template.manifest.canvas.height} px ·{' '}
          {template.manifest.canvas.thicknessMm}mm
          {template.manifest.meta.author ? ` · by ${template.manifest.meta.author}` : ''}
        </div>
      </div>

      {groups.length === 0 && (
        <div style={{ fontSize: 12, color: 'var(--muted)', padding: '12px 6px', textAlign: 'center' }}>
          此模板未声明可编辑参数（纯静态模板）。
        </div>
      )}

      {groups.map(([groupName, fields]) => {
        const isClosed = Boolean(collapsed[groupName]);
        return (
          <section key={groupName} className="panel-section">
            <button
              type="button"
              onClick={() => setCollapsed((p) => ({ ...p, [groupName]: !p[groupName] }))}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'transparent',
                border: 'none',
                padding: 0,
                marginBottom: isClosed ? 0 : 10,
                cursor: 'pointer',
                color: 'var(--text)',
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.04em',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Sliders size={13} style={{ color: 'var(--accent)' }} />
                {groupName}
              </span>
              {isClosed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            </button>

            {!isClosed && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {fields.map((field) => {
                  if (field.type === 'imageSlot') {
                    const slot = state.slots[field.id] ?? createFallbackSlot();
                    const isSelected = selectedSlotId === field.id;
                    return (
                      <div
                        key={field.id}
                        style={{
                          padding: 10,
                          borderRadius: 7,
                          border: isSelected ? '1px solid var(--accent)' : '1px solid var(--border)',
                          background: isSelected ? 'rgba(14, 177, 244, 0.06)' : 'var(--input-bg)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
                            {field.label}
                          </span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className={`btn btn-sm${isSelected ? ' btn-primary' : ''}`}
                              onClick={() => onSelectSlot(isSelected ? null : field.id)}
                              title="选中后可在右侧画布直接拖拽移动与滚轮缩放"
                              style={{ padding: '2px 7px', fontSize: 11 }}
                            >
                              <Move size={11} />
                              {isSelected ? '拖拽中' : '拖拽'}
                            </button>
                            {slot.image && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() =>
                                  patchSlot(field.id, (s) => ({ ...s, image: null, fileName: '' }))
                                }
                                title="清空图片"
                                style={{ padding: '2px 6px' }}
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </div>
                        </div>

                        <input
                          ref={(el) => {
                            fileInputRefs.current[field.id] = el;
                          }}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            void handleUploadSlot(field.id, f);
                            e.target.value = '';
                          }}
                        />

                        <button
                          type="button"
                          className="dropzone"
                          onClick={() => fileInputRefs.current[field.id]?.click()}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const f = e.dataTransfer.files?.[0];
                            void handleUploadSlot(field.id, f);
                          }}
                          style={{
                            width: '100%',
                            padding: '9px 10px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            fontSize: 11.5,
                            color: slot.image ? 'var(--text)' : 'var(--muted)',
                            cursor: 'pointer',
                          }}
                        >
                          <ImagePlus size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {slot.fileName || '点击或拖入图片（PNG / JPG / WebP）'}
                          </span>
                        </button>

                        {slot.image && (
                          <>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontSize: 11, color: 'var(--muted)', minWidth: 30 }}>缩放</span>
                              <input
                                type="range"
                                min={0.1}
                                max={4}
                                step={0.01}
                                value={slot.transform.scale}
                                onChange={(e) =>
                                  patchSlot(field.id, (s) => ({
                                    ...s,
                                    transform: { ...s.transform, scale: parseFloat(e.target.value) },
                                  }))
                                }
                                style={{ flex: 1 }}
                              />
                              <EditableNumber
                                value={Math.round(slot.transform.scale * 100)}
                                min={10}
                                max={400}
                                suffix="%"
                                onChange={(v) =>
                                  patchSlot(field.id, (s) => ({
                                    ...s,
                                    transform: { ...s.transform, scale: v / 100 },
                                  }))
                                }
                              />
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'center' }}>
                              <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--muted)' }}>
                                X
                                <input
                                  type="number"
                                  value={Math.round(slot.transform.x)}
                                  onChange={(e) =>
                                    patchSlot(field.id, (s) => ({
                                      ...s,
                                      transform: { ...s.transform, x: Number(e.target.value) || 0 },
                                    }))
                                  }
                                  style={{
                                    width: '100%',
                                    padding: '3px 6px',
                                    borderRadius: 4,
                                    border: '1px solid var(--border)',
                                    background: 'var(--panel)',
                                    color: 'var(--text)',
                                    fontSize: 11,
                                  }}
                                />
                              </label>
                              <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--muted)' }}>
                                Y
                                <input
                                  type="number"
                                  value={Math.round(slot.transform.y)}
                                  onChange={(e) =>
                                    patchSlot(field.id, (s) => ({
                                      ...s,
                                      transform: { ...s.transform, y: Number(e.target.value) || 0 },
                                    }))
                                  }
                                  style={{
                                    width: '100%',
                                    padding: '3px 6px',
                                    borderRadius: 4,
                                    border: '1px solid var(--border)',
                                    background: 'var(--panel)',
                                    color: 'var(--text)',
                                    fontSize: 11,
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                className="btn btn-sm"
                                title="重置位置与缩放"
                                onClick={() =>
                                  patchSlot(field.id, (s) => ({
                                    ...s,
                                    transform: { x: 0, y: 0, scale: 1 },
                                  }))
                                }
                                style={{ padding: '4px 6px' }}
                              >
                                <RotateCcw size={11} />
                              </button>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--muted)', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={slot.alphaLevels.enabled}
                                  onChange={(e) =>
                                    patchSlot(field.id, (s) => ({
                                      ...s,
                                      alphaLevels: { ...s.alphaLevels, enabled: e.target.checked },
                                    }))
                                  }
                                />
                                半透明边缘净化 (Alpha色阶)
                              </label>
                              {field.allowPenMask !== false && onOpenPenMask && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => onOpenPenMask(field.id)}
                                  style={{ padding: '2px 7px', fontSize: 11 }}
                                >
                                  <PenTool size={11} />
                                  蒙版
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  }

                  if (field.type === 'color') {
                    const cur =
                      typeof state.values[field.id] === 'string'
                        ? (state.values[field.id] as string)
                        : field.defaultValue;
                    return (
                      <div className="field" key={field.id}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Palette size={12} style={{ color: 'var(--accent)' }} />
                          {field.label}
                        </label>
                        <div className="color-row">
                          <input
                            type="color"
                            value={cur.startsWith('#') && cur.length === 7 ? cur : '#ffffff'}
                            onChange={(e) => patchValue(field.id, e.target.value)}
                          />
                          <HexColorInput value={cur} onChange={(hex) => patchValue(field.id, hex)} />
                        </div>
                      </div>
                    );
                  }

                  if (field.type === 'gradient') {
                    const raw = state.values[field.id];
                    const grad: AkmtGradientValue = isGradientValue(raw)
                      ? raw
                      : field.defaultValue;
                    const updateGrad = (mutate: (g: AkmtGradientValue) => AkmtGradientValue) => {
                      patchValue(
                        field.id,
                        mutate({
                          angleDeg: grad.angleDeg,
                          solidMode: Boolean(grad.solidMode),
                          stops: grad.stops.map((s) => ({ ...s })),
                        })
                      );
                    };
                    const previewCss =
                      grad.solidMode || grad.stops.length <= 1
                        ? grad.stops[0]?.color || '#0eb1f4'
                        : `linear-gradient(${grad.angleDeg + 180}deg, ${grad.stops
                            .map((s) => `${s.color} ${Math.round(s.offset * 100)}%`)
                            .join(', ')})`;

                    return (
                      <div
                        key={field.id}
                        style={{
                          padding: 10,
                          borderRadius: 7,
                          border: '1px solid var(--border)',
                          background: 'var(--input-bg)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
                            {field.label}
                          </span>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--muted)', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(grad.solidMode)}
                              onChange={(e) => updateGrad((g) => ({ ...g, solidMode: e.target.checked }))}
                            />
                            纯色
                          </label>
                        </div>

                        <div
                          style={{
                            height: 14,
                            borderRadius: 4,
                            border: '1px solid var(--border)',
                            background: previewCss,
                          }}
                        />

                        {!grad.solidMode && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: 11, color: 'var(--muted)', minWidth: 30 }}>角度</span>
                            <input
                              type="range"
                              min={0}
                              max={360}
                              step={1}
                              value={grad.angleDeg}
                              onChange={(e) =>
                                updateGrad((g) => ({ ...g, angleDeg: Number(e.target.value) }))
                              }
                              style={{ flex: 1 }}
                            />
                            <EditableNumber
                              value={Math.round(grad.angleDeg)}
                              min={0}
                              max={360}
                              suffix="°"
                              onChange={(v) => updateGrad((g) => ({ ...g, angleDeg: v }))}
                            />
                          </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {grad.stops.map((stop, idx) => (
                            <div key={idx} className="color-row" style={{ gap: 6 }}>
                              <span style={{ fontSize: 11, color: 'var(--muted)', minWidth: 34 }}>
                                色标{idx + 1}
                              </span>
                              <input
                                type="color"
                                value={stop.color.startsWith('#') && stop.color.length === 7 ? stop.color : '#ffffff'}
                                onChange={(e) =>
                                  updateGrad((g) => ({
                                    ...g,
                                    stops: g.stops.map((s, i) =>
                                      i === idx ? { ...s, color: e.target.value } : s
                                    ),
                                  }))
                                }
                              />
                              <HexColorInput
                                value={stop.color}
                                onChange={(hex) =>
                                  updateGrad((g) => ({
                                    ...g,
                                    stops: g.stops.map((s, i) =>
                                      i === idx ? { ...s, color: hex } : s
                                    ),
                                  }))
                                }
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }

                  if (field.type === 'text') {
                    const cur =
                      typeof state.values[field.id] === 'string'
                        ? (state.values[field.id] as string)
                        : field.defaultValue;
                    const curFont = state.fonts[field.id] || field.defaultFont || 'MiSansVF';
                    return (
                      <div className="field" key={field.id}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Type size={12} style={{ color: 'var(--accent)' }} />
                          {field.label}
                        </label>
                        {field.multiline ? (
                          <textarea
                            rows={3}
                            value={cur}
                            onChange={(e) => patchValue(field.id, e.target.value)}
                            style={{
                              width: '100%',
                              padding: '6px 8px',
                              borderRadius: 5,
                              border: '1px solid var(--border)',
                              background: 'var(--input-bg)',
                              color: 'var(--text)',
                              fontSize: 12,
                              resize: 'vertical',
                              fontFamily: 'inherit',
                            }}
                          />
                        ) : (
                          <input
                            type="text"
                            value={cur}
                            onChange={(e) => patchValue(field.id, e.target.value)}
                          />
                        )}
                        {field.allowFontPick && fontOptions.length > 0 && (
                          <select
                            value={curFont}
                            onChange={(e) => patchFont(field.id, e.target.value)}
                            style={{ marginTop: 4 }}
                          >
                            {fontOptions.map((fo) => (
                              <option key={fo.value} value={fo.value}>
                                {fo.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  }

                  if (field.type === 'icon') {
                    return renderIconSelect(field);
                  }

                  if (field.type === 'select') {
                    const cur =
                      typeof state.values[field.id] === 'string'
                        ? (state.values[field.id] as string)
                        : field.defaultValue;
                    return (
                      <div className="field" key={field.id}>
                        <label>{field.label}</label>
                        <select value={cur} onChange={(e) => patchValue(field.id, e.target.value)}>
                          {field.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  }

                  if (field.type === 'toggle') {
                    const cur =
                      typeof state.values[field.id] === 'boolean'
                        ? (state.values[field.id] as boolean)
                        : field.defaultValue;
                    return (
                      <label
                        key={field.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 12,
                          color: 'var(--text)',
                          cursor: 'pointer',
                          padding: '2px 0',
                        }}
                      >
                        <span>{field.label}</span>
                        <input
                          type="checkbox"
                          checked={cur}
                          onChange={(e) => patchValue(field.id, e.target.checked)}
                        />
                      </label>
                    );
                  }

                  return null;
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
