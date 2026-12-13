import React, { useEffect } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clipboard,
  Copy,
  CopyPlus,
  Group,
  Layers,
  Sparkles,
  Trash2,
  Ungroup,
  Wand2,
} from 'lucide-react';
import { VectorAkmtRole } from '../vector/vectorTypes';

export interface ContextMenuState {
  x: number;
  y: number;
  hasSelection: boolean;
  multiSelection: boolean;
  canUngroup: boolean;
  canPaste: boolean;
}

interface CanvasContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
  onAction: (action: string, payload?: string) => void;
}

export const CanvasContextMenu: React.FC<CanvasContextMenuProps> = ({ menu, onClose, onAction }) => {
  useEffect(() => {
    if (!menu) return;
    const handleDismiss = () => onClose();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', handleDismiss);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleDismiss);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const left = Math.min(menu.x, window.innerWidth - 228);
  const top = Math.min(menu.y, window.innerHeight - 360);

  const run = (action: string, payload?: string) => {
    onAction(action, payload);
    onClose();
  };

  const roles: Array<{ role: VectorAkmtRole; label: string }> = [
    { role: 'static', label: '静态保留' },
    { role: 'gradientFill', label: '渐变填充' },
    { role: 'solidTint', label: '单色改色' },
    { role: 'text', label: '自适应文字' },
    { role: 'barcode', label: '自适应条码' },
    { role: 'imageSlot', label: '立绘 / 图片槽' },
  ];

  return (
    <div
      className="ai-ctx-menu"
      style={{ left: Math.max(8, left), top: Math.max(8, top) }}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button type="button" className="ai-ctx-item" disabled={!menu.hasSelection} onClick={() => run('vec-copy')}>
        <Copy size={13} /> <span>复制</span> <kbd>Ctrl+C</kbd>
      </button>
      <button type="button" className="ai-ctx-item" disabled={!menu.canPaste} onClick={() => run('vec-paste')}>
        <Clipboard size={13} /> <span>粘贴</span> <kbd>Ctrl+V</kbd>
      </button>
      <button type="button" className="ai-ctx-item" disabled={!menu.hasSelection} onClick={() => run('vec-duplicate')}>
        <CopyPlus size={13} /> <span>原位再制</span> <kbd>Ctrl+D</kbd>
      </button>
      <div className="ai-ctx-sep" />
      <button type="button" className="ai-ctx-item" disabled={!menu.multiSelection} onClick={() => run('vec-group')}>
        <Group size={13} /> <span>编组</span> <kbd>Ctrl+G</kbd>
      </button>
      <button type="button" className="ai-ctx-item" disabled={!menu.canUngroup} onClick={() => run('vec-ungroup')}>
        <Ungroup size={13} /> <span>取消编组</span> <kbd>Ctrl+Shift+G</kbd>
      </button>
      <button type="button" className="ai-ctx-item" disabled={!menu.hasSelection} onClick={() => run('vec-convert-path')}>
        <Wand2 size={13} /> <span>转为可编辑路径</span>
      </button>
      <div className="ai-ctx-sep" />
      <button type="button" className="ai-ctx-item" disabled={!menu.hasSelection} onClick={() => run('vec-bring-front')}>
        <Layers size={13} /> <span>置于顶层</span> <kbd>Ctrl+Shift+]</kbd>
      </button>
      <button type="button" className="ai-ctx-item" disabled={!menu.hasSelection} onClick={() => run('vec-bring-forward')}>
        <ArrowUp size={13} /> <span>上移一层</span> <kbd>Ctrl+]</kbd>
      </button>
      <button type="button" className="ai-ctx-item" disabled={!menu.hasSelection} onClick={() => run('vec-send-backward')}>
        <ArrowDown size={13} /> <span>下移一层</span> <kbd>Ctrl+[</kbd>
      </button>
      <button type="button" className="ai-ctx-item" disabled={!menu.hasSelection} onClick={() => run('vec-send-back')}>
        <Layers size={13} /> <span>置于底层</span> <kbd>Ctrl+Shift+[</kbd>
      </button>
      {menu.hasSelection && (
        <>
          <div className="ai-ctx-sep" />
          <div className="ai-ctx-label">
            <Sparkles size={11} /> 快捷绑定 AKMT 动态角色
          </div>
          <div className="ai-ctx-role-grid">
            {roles.map((r) => (
              <button
                key={r.role}
                type="button"
                className="ai-ctx-role-pill"
                onClick={() => run('vec-set-akmt-role', r.role)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="ai-ctx-sep" />
      <button
        type="button"
        className="ai-ctx-item danger"
        disabled={!menu.hasSelection}
        onClick={() => run('vec-delete')}
      >
        <Trash2 size={13} /> <span>删除所选</span> <kbd>Del</kbd>
      </button>
    </div>
  );
};
