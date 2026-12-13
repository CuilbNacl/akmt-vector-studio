import React, { useState } from 'react';
import { FilePlus2, X } from 'lucide-react';

interface ArtboardPreset {
  id: string;
  label: string;
  desc: string;
  w: number;
  h: number;
  bg: string;
}

const PRESETS: ArtboardPreset[] = [
  { id: 'ram', label: '内存条 (600 DPI)', desc: '1205 × 2929 px', w: 1205, h: 2929, bg: '#ffffff' },
  { id: 'pass', label: '通行证 (600 DPI)', desc: '1275 × 2457 px', w: 1275, h: 2457, bg: '#ffffff' },
  { id: 'floppy', label: '软盘挂件 (600 DPI)', desc: '1417 × 1417 px', w: 1417, h: 1417, bg: '#ffffff' },
  { id: 'square', label: '方形徽章 / 贴纸', desc: '1500 × 1500 px', w: 1500, h: 1500, bg: '#ffffff' },
  { id: 'hd', label: '宽幅海报 16:9', desc: '1920 × 1080 px', w: 1920, h: 1080, bg: '#111827' },
  { id: 'a4', label: 'A4 印刷 (300 DPI)', desc: '2480 × 3508 px', w: 2480, h: 3508, bg: '#ffffff' },
];

interface NewArtboardModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (opts: { name: string; width: number; height: number; bgHex: string | null }) => void;
}

export const NewArtboardModal: React.FC<NewArtboardModalProps> = ({ open, onClose, onCreate }) => {
  const [name, setName] = useState('未命名矢量画板');
  const [width, setWidth] = useState(1275);
  const [height, setHeight] = useState(2457);
  const [transparentBg, setTransparentBg] = useState(false);
  const [bgHex, setBgHex] = useState('#ffffff');

  if (!open) return null;

  return (
    <div className="lib-modal-backdrop" onClick={onClose}>
      <div className="lib-modal" style={{ width: 540 }} onClick={(e) => e.stopPropagation()}>
        <div className="lib-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
            <FilePlus2 size={16} color="var(--accent)" />
            新建矢量画板 / 空白模板文档
          </div>
          <button type="button" className="lib-close-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="lib-modal-body">
          <div>
            <div className="lib-list-title" style={{ marginBottom: 8 }}>常用画板预设</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              {PRESETS.map((p) => {
                const selected = width === p.w && height === p.h;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="btn"
                    style={{
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      padding: '8px 10px',
                      borderColor: selected ? 'var(--accent)' : undefined,
                      background: selected ? 'rgba(14, 177, 244, 0.14)' : undefined,
                    }}
                    onClick={() => {
                      setWidth(p.w);
                      setHeight(p.h);
                      setBgHex(p.bg);
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 12 }}>{p.label}</span>
                    <span style={{ fontSize: 10, color: 'var(--muted)' }}>{p.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lib-form">
            <div className="field" style={{ marginBottom: 10 }}>
              <label>文档 / 模板名称</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：通行证自定义矢量模板"
              />
            </div>

            <div className="field-grid" style={{ marginBottom: 10 }}>
              <div className="field">
                <label>画板宽度 (px)</label>
                <input
                  type="number"
                  min={64}
                  max={8000}
                  value={width}
                  onChange={(e) => setWidth(Math.max(64, Math.min(8000, Number(e.target.value) || 1000)))}
                />
              </div>
              <div className="field">
                <label>画板高度 (px)</label>
                <input
                  type="number"
                  min={64}
                  max={8000}
                  value={height}
                  onChange={(e) => setHeight(Math.max(64, Math.min(8000, Number(e.target.value) || 1000)))}
                />
              </div>
            </div>

            <div className="toggle-row">
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={transparentBg}
                  onChange={(e) => setTransparentBg(e.target.checked)}
                />
                透明画板背景
              </label>
              {!transparentBg && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>底色</span>
                  <input
                    type="color"
                    value={bgHex}
                    onChange={(e) => setBgHex(e.target.value)}
                    style={{ width: 28, height: 24, border: '1px solid var(--border)', borderRadius: 4, background: 'transparent' }}
                  />
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>取消</button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onCreate({ name: name.trim() || '未命名矢量画板', width, height, bgHex: transparentBg ? null : bgHex });
                onClose();
              }}
            >
              创建画板
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
