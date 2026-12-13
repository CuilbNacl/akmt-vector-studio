import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  FolderOpen,
  Layers,
  PackagePlus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { LoadedExternalTemplate } from '../engine/akmtTypes';
import { ExternalTemplateId } from '../engine/templates';

export interface TemplateManagerModalProps {
  open: boolean;
  onClose: () => void;
  templates: LoadedExternalTemplate[];
  activeTemplateId: string;
  onSelectTemplate: (id: ExternalTemplateId) => void;
  onImportFiles: (files: FileList | File[]) => Promise<void>;
  onDeleteTemplate: (id: ExternalTemplateId) => Promise<void>;
  onExportTemplate: (tpl: LoadedExternalTemplate) => void;
}

function formatBytes(len: number): string {
  if (len < 1024) return `${len} B`;
  if (len < 1024 * 1024) return `${(len / 1024).toFixed(1)} KB`;
  return `${(len / (1024 * 1024)).toFixed(2)} MB`;
}

export const TemplateManagerModal: React.FC<TemplateManagerModalProps> = ({
  open,
  onClose,
  templates,
  activeTemplateId,
  onSelectTemplate,
  onImportFiles,
  onDeleteTemplate,
  onExportTemplate,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      await onImportFiles(files);
    } catch (e) {
      setError(e instanceof Error ? e.message : '导入模板包失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(6, 10, 18, 0.72)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(780px, 95vw)',
          maxHeight: '86vh',
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          boxShadow: '0 24px 64px rgba(0,0,0,0.55)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--panel-alt)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <PackagePlus size={18} style={{ color: 'var(--accent)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>
                外部模板包管理（.akmt）
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                导入由桌面端「明日方舟模板制作器.exe」导出的 .akmt 模板包
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onClose}
              style={{ padding: '5px 7px' }}
              title="关闭"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Dropzone */}
          <input
            ref={inputRef}
            type="file"
            accept=".akmt,.zip"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <div
            onClick={() => !busy && inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            style={{
              padding: '22px 16px',
              borderRadius: 10,
              border: `1.5px dashed ${dragging ? 'var(--accent)' : 'var(--dropzone-border)'}`,
              background: dragging ? 'rgba(14, 177, 244, 0.10)' : 'var(--dropzone-bg)',
              textAlign: 'center',
              cursor: busy ? 'wait' : 'pointer',
              transition: 'border-color 0.15s, background 0.15s',
            }}
          >
            <Upload size={22} style={{ color: 'var(--accent)', marginBottom: 6 }} />
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
              {busy ? '正在解析并安装模板包…' : '点击或拖入 .akmt / .zip 模板包（支持批量导入）'}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
              导入后自动持久化保存在本机；便携版也可直接放入同目录 external-templates/ 文件夹自动加载
            </div>
          </div>

          {error && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 7,
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#f87171',
                fontSize: 12,
              }}
            >
              {error}
            </div>
          )}

          {/* Installed list */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginBottom: 10, letterSpacing: '0.04em' }}>
              已安装的外部模板（{templates.length}）
            </div>

            {templates.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--input-bg)',
                  textAlign: 'center',
                  color: 'var(--muted)',
                  fontSize: 12.5,
                }}
              >
                还没有导入任何外部模板包。请拖入 `.akmt` 模板包文件，或将其放入便携版同目录 `external-templates/` 文件夹中自动加载。
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                  gap: 12,
                }}
              >
                {templates.map((tpl) => {
                  const isActive = activeTemplateId === tpl.id;
                  const isPortable = tpl.source === 'portable-folder';
                  return (
                    <div
                      key={tpl.id}
                      style={{
                        borderRadius: 9,
                        border: isActive ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                        background: isActive ? 'rgba(14, 177, 244, 0.06)' : 'var(--panel-alt)',
                        padding: 12,
                        display: 'flex',
                        gap: 12,
                        alignItems: 'center',
                      }}
                    >
                      {/* Thumbnail */}
                      <div
                        style={{
                          width: 60,
                          height: 76,
                          borderRadius: 6,
                          border: '1px solid var(--border)',
                          background: 'var(--stage-bg)',
                          flexShrink: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          overflow: 'hidden',
                        }}
                      >
                        {tpl.thumbnailUrl ? (
                          <img
                            src={tpl.thumbnailUrl}
                            alt={tpl.manifest.meta.name}
                            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                          />
                        ) : (
                          <Layers size={22} style={{ color: 'var(--muted)', opacity: 0.6 }} />
                        )}
                      </div>

                      {/* Info */}
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span
                            style={{
                              fontSize: 13.5,
                              fontWeight: 700,
                              color: 'var(--text)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {tpl.manifest.meta.name}
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              padding: '1px 5px',
                              borderRadius: 4,
                              background: isPortable ? 'rgba(16, 185, 129, 0.14)' : 'rgba(14, 177, 244, 0.14)',
                              color: isPortable ? '#34d399' : 'var(--accent)',
                              flexShrink: 0,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                            }}
                          >
                            {isPortable && <FolderOpen size={9} />}
                            {isPortable ? '便携目录' : '本地导入'}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {tpl.manifest.canvas.width}×{tpl.manifest.canvas.height} ·{' '}
                          {tpl.manifest.canvas.thicknessMm}mm · {formatBytes(tpl.rawZipBytes.byteLength)}
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                          <button
                            type="button"
                            className={`btn btn-sm${isActive ? ' btn-primary' : ''}`}
                            onClick={() => {
                              onSelectTemplate(tpl.id);
                              onClose();
                            }}
                          >
                            {isActive && <Check size={12} />}
                            {isActive ? '当前使用' : '切换使用'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            title="导出 .akmt 文件"
                            onClick={() => onExportTemplate(tpl)}
                          >
                            <Download size={12} />
                            导出
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={isPortable}
                            title={isPortable ? '便携目录模板请直接在 external-templates 文件夹中删除' : '删除此模板'}
                            onClick={() => void onDeleteTemplate(tpl.id)}
                            style={{ opacity: isPortable ? 0.45 : 1 }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
