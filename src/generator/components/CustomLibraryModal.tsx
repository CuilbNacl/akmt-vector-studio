import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  CustomFactionEntry,
  CustomRegionEntry,
  CustomSubClassEntry,
  CustomSubClassMap,
  fileToFactionDataUrl,
} from '../engine/customLibrary';

export type LibraryModalTab = 'subclass' | 'region' | 'faction';

interface CustomLibraryModalProps {
  open: boolean;
  initialTab: LibraryModalTab;
  initialClass: string;
  classes: Array<{ value: string; label: string }>;
  customSubClasses: CustomSubClassMap;
  customRegions: CustomRegionEntry[];
  customFactions: CustomFactionEntry[];
  onClose: () => void;
  onAddSubClass: (parentClass: string, entry: CustomSubClassEntry) => void;
  onDeleteSubClass: (parentClass: string, value: string) => void;
  onAddRegion: (entry: CustomRegionEntry) => void;
  onDeleteRegion: (value: string) => void;
  onAddFaction: (entry: CustomFactionEntry) => void;
  onDeleteFaction: (id: string) => void;
  showToast: (msg: string) => void;
}

export const CustomLibraryModal: React.FC<CustomLibraryModalProps> = ({
  open,
  initialTab,
  initialClass,
  classes,
  customSubClasses,
  customRegions,
  customFactions,
  onClose,
  onAddSubClass,
  onDeleteSubClass,
  onAddRegion,
  onDeleteRegion,
  onAddFaction,
  onDeleteFaction,
  showToast,
}) => {
  const [tab, setTab] = useState<LibraryModalTab>(initialTab);
  const [parentClass, setParentClass] = useState<string>(initialClass || 'MEDIC');
  const [subCn, setSubCn] = useState('');
  const [subEn, setSubEn] = useState('');
  const [pendingSubIcon, setPendingSubIcon] = useState<{ dataUrl: string; fileName: string } | null>(null);
  const subIconInputRef = useRef<HTMLInputElement>(null);
  const [regCn, setRegCn] = useState('');
  const [regEn, setRegEn] = useState('');

  const [factionName, setFactionName] = useState('');
  const [pendingLogo, setPendingLogo] = useState<{ dataUrl: string; w: number; h: number; fileName: string } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      if (initialClass) setParentClass(initialClass);
    }
  }, [open, initialTab, initialClass]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const handlePickSubIconFile = async (file: File) => {
    setBusy(true);
    try {
      const res = await fileToFactionDataUrl(file);
      setPendingSubIcon({ dataUrl: res.dataUrl, fileName: file.name });
    } catch (err) {
      showToast(`读取分支图标失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitSubClass = (e: React.FormEvent) => {
    e.preventDefault();
    const en = subEn.trim().toUpperCase();
    const cn = subCn.trim();
    if (!en) {
      showToast('请填写职业分支的英文名称（用于卡面渲染）');
      return;
    }
    const label = cn ? `${cn} (${en})` : en;
    onAddSubClass(parentClass, {
      value: en,
      label,
      ...(pendingSubIcon ? { iconDataUrl: pendingSubIcon.dataUrl } : {}),
    });
    setSubCn('');
    setSubEn('');
    setPendingSubIcon(null);
  };

  const handleSubmitRegion = (e: React.FormEvent) => {
    e.preventDefault();
    const en = regEn.trim().toUpperCase();
    const cn = regCn.trim();
    if (!en) {
      showToast('请填写地区的英文名称（用于卡面渲染）');
      return;
    }
    const label = cn ? `${cn} (${en})` : en;
    onAddRegion({ value: en, label });
    setRegCn('');
    setRegEn('');
  };

  const handlePickFactionFile = async (file: File) => {
    setBusy(true);
    try {
      const res = await fileToFactionDataUrl(file);
      setPendingLogo({ ...res, fileName: file.name });
      if (!factionName.trim()) {
        setFactionName(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (err) {
      showToast(`读取阵营 Logo 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitFaction = (e: React.FormEvent) => {
    e.preventDefault();
    const name = factionName.trim();
    if (!name) {
      showToast('请填写阵营名称');
      return;
    }
    if (!pendingLogo) {
      showToast('请先上传阵营 Logo 图片（支持 PNG / SVG / JPG / PSD）');
      return;
    }
    const entry: CustomFactionEntry = {
      id: `user-faction-${Date.now()}`,
      label: name,
      dataUrl: pendingLogo.dataUrl,
      w: pendingLogo.w,
      h: pendingLogo.h,
    };
    try {
      onAddFaction(entry);
      setFactionName('');
      setPendingLogo(null);
    } catch {
      showToast('保存失败：浏览器本地存储空间不足，请删除部分旧自定义 Logo 后重试');
    }
  };

  const allCustomSubList = classes.flatMap((cls) =>
    (customSubClasses[cls.value] || []).map((item) => ({
      parentClass: cls.value,
      parentLabel: cls.label.split(' ')[0],
      ...item,
    }))
  );

  return (
    <div className="lib-modal-backdrop" onMouseDown={onClose}>
      <div className="lib-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="lib-modal-header">
          <div className="lib-modal-tabs">
            <button
              type="button"
              className={`lib-tab ${tab === 'subclass' ? 'active' : ''}`}
              onClick={() => setTab('subclass')}
            >
              职业分支 ({allCustomSubList.length})
            </button>
            <button
              type="button"
              className={`lib-tab ${tab === 'region' ? 'active' : ''}`}
              onClick={() => setTab('region')}
            >
              地区名称 ({customRegions.length})
            </button>
            <button
              type="button"
              className={`lib-tab ${tab === 'faction' ? 'active' : ''}`}
              onClick={() => setTab('faction')}
            >
              阵营 Logo ({customFactions.length})
            </button>
          </div>
          <button type="button" className="lib-close-btn" onClick={onClose} title="关闭 (Esc)">
            <X size={16} />
          </button>
        </div>

        <div className="lib-modal-body">
          {tab === 'subclass' ? (
            <>
              <form className="lib-form" onSubmit={handleSubmitSubClass}>
                <div className="lib-form-title">新增自定义职业分支（永久保存 · 全局生效）</div>
                <div className="lib-form-grid">
                  <div className="field">
                    <label>所属职业</label>
                    <select value={parentClass} onChange={(e) => setParentClass(e.target.value)}>
                      {classes.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>中文名（可选）</label>
                    <input
                      type="text"
                      placeholder="如 链愈师"
                      value={subCn}
                      onChange={(e) => setSubCn(e.target.value)}
                    />
                  </div>
                  <div className="field" style={{ gridColumn: '1 / -1' }}>
                    <label>分支小图标（可选 · 用于干员名札，支持 PNG / SVG / JPG / PSD）</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        ref={subIconInputRef}
                        type="file"
                        accept="image/*,.svg,.psd"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handlePickSubIconFile(f);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => subIconInputRef.current?.click()}
                      >
                        <Upload size={12} /> {pendingSubIcon ? '更换图标' : '上传分支小图标'}
                      </button>
                      {pendingSubIcon ? (
                        <>
                          <img
                            src={pendingSubIcon.dataUrl}
                            alt="icon"
                            style={{ width: 24, height: 24, objectFit: 'contain', background: 'rgba(128,128,128,0.18)', borderRadius: 4, padding: 2 }}
                          />
                          <span style={{ fontSize: 11, color: 'var(--muted)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {pendingSubIcon.fileName}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setPendingSubIcon(null)}
                          >
                            清除
                          </button>
                        </>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--muted)' }}>未上传时名札仅显示分支英文</span>
                      )}
                    </div>
                  </div>
                  <div className="field" style={{ gridColumn: '1 / -1' }}>
                    <label>英文名（必填 · 自动大写）</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="text"
                        style={{ flex: 1 }}
                        placeholder="如 CHAIN MEDIC"
                        value={subEn}
                        onChange={(e) => setSubEn(e.target.value)}
                      />
                      <button type="submit" className="btn btn-primary">
                        <Plus size={13} /> 添加并选用
                      </button>
                    </div>
                  </div>
                </div>
              </form>

              <div className="lib-list-section">
                <div className="lib-list-title">已添加的自定义职业分支</div>
                {allCustomSubList.length === 0 ? (
                  <div className="lib-empty">暂无自定义职业分支，添加后会自动出现在对应职业的「子职业」下拉列表中。</div>
                ) : (
                  <div className="lib-chip-list">
                    {allCustomSubList.map((item) => (
                      <div key={`${item.parentClass}-${item.value}`} className="lib-chip">
                        <span className="lib-chip-badge">{item.parentLabel}</span>
                        <span className="lib-chip-text">{item.label}</span>
                        <button
                          type="button"
                          className="lib-chip-del"
                          title="删除"
                          onClick={() => onDeleteSubClass(item.parentClass, item.value)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : tab === 'region' ? (
            <>
              <form className="lib-form" onSubmit={handleSubmitRegion}>
                <div className="lib-form-title">新增自定义地区名称（永久保存 · 全局生效）</div>
                <div className="lib-form-grid">
                  <div className="field">
                    <label>中文名（可选）</label>
                    <input
                      type="text"
                      placeholder="如 塔卫二"
                      value={regCn}
                      onChange={(e) => setRegCn(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>英文名（必填 · 自动大写）</label>
                    <input
                      type="text"
                      placeholder="如 TALOS-II"
                      value={regEn}
                      onChange={(e) => setRegEn(e.target.value)}
                    />
                  </div>
                  <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn btn-primary">
                      <Plus size={13} /> 添加并选用
                    </button>
                  </div>
                </div>
              </form>

              <div className="lib-list-section">
                <div className="lib-list-title">已添加的自定义地区</div>
                {customRegions.length === 0 ? (
                  <div className="lib-empty">暂无自定义地区，添加后会自动出现在「地区名称」下拉列表中。</div>
                ) : (
                  <div className="lib-chip-list">
                    {customRegions.map((item) => (
                      <div key={item.value} className="lib-chip">
                        <span className="lib-chip-text">{item.label}</span>
                        <button
                          type="button"
                          className="lib-chip-del"
                          title="删除"
                          onClick={() => onDeleteRegion(item.value)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <form className="lib-form" onSubmit={handleSubmitFaction}>
                <div className="lib-form-title">新增自定义阵营 Logo（永久保存 · 名片与通行证通用）</div>
                <div
                  className="lib-dropzone"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handlePickFactionFile(f);
                  }}
                >
                  {pendingLogo ? (
                    <div className="lib-drop-preview">
                      <img src={pendingLogo.dataUrl} alt={pendingLogo.fileName} />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 12 }}>{pendingLogo.fileName}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {pendingLogo.w} × {pendingLogo.h} px · 点击可重新选择
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="lib-drop-placeholder">
                      <Upload size={16} />
                      <span>{busy ? '正在处理图片...' : '点击或拖入阵营 Logo（PNG / SVG / JPG / PSD）'}</span>
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.svg,.psd"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handlePickFactionFile(f);
                      e.target.value = '';
                    }}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <input
                    type="text"
                    style={{ flex: 1 }}
                    placeholder="输入阵营名称（如 终末地工业）"
                    value={factionName}
                    onChange={(e) => setFactionName(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    <Plus size={13} /> 添加并选用
                  </button>
                </div>
              </form>

              <div className="lib-list-section">
                <div className="lib-list-title">已添加的自定义阵营 Logo</div>
                {customFactions.length === 0 ? (
                  <div className="lib-empty">
                    <ImageIcon size={15} style={{ verticalAlign: -3, marginRight: 5 }} />
                    暂无自定义阵营 Logo，添加后将永久加入「阵营 Logo」下拉列表，并自动记忆各自的位置与缩放。
                  </div>
                ) : (
                  <div className="lib-faction-grid">
                    {customFactions.map((f) => (
                      <div key={f.id} className="lib-faction-card">
                        <div className="lib-faction-thumb checkerboard">
                          <img src={f.dataUrl} alt={f.label} />
                        </div>
                        <div className="lib-faction-foot">
                          <span className="lib-faction-name" title={f.label}>
                            {f.label}
                          </span>
                          <button
                            type="button"
                            className="lib-chip-del"
                            title="删除"
                            onClick={() => onDeleteFaction(f.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
