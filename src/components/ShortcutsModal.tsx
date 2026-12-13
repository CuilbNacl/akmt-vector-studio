import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS = [
  {
    title: 'Illustrator 绘图与编辑工具',
    items: [
      ['V', '选择工具（移动 / 8 点缩放 / 旋转 / 框选）'],
      ['A', '直接选择工具（拖动贝塞尔锚点与切线手柄）'],
      ['P', '钢笔工具（点击尖角 / 拖拽平滑曲线 / Enter 结束）'],
      ['M / L / Y / \\', '矩形 / 椭圆 / 多边形与星形 / 直线段'],
      ['T', '文字工具（双击画布文字可原地编辑）'],
      ['G', '画布交互渐变工具（支持矢量对象与 AKMT 渐变层）'],
      ['I', '吸管工具（点击改填色 / Shift 点击改描边）'],
      ['S / K', 'AKMT 智能对象点选 / 框选切片挖空'],
      ['Shift + X / D', '互换填色与描边 / 重置默认黑白'],
    ],
  },
  {
    title: '画布导航与辅助视图',
    items: [
      ['Alt + 滚轮', '以鼠标指针为中心无级缩放画布'],
      ['Space + 拖拽 / H', '自由平移画布'],
      ['Ctrl + 0 / Ctrl + 1', '适应窗口 / 100% 实际像素'],
      ['Ctrl + R / Ctrl + \' / Ctrl + U', '切换像素标尺 / 网格 / 智能参考线'],
      ['画布右键', '打开矢量编辑与 AKMT 动态角色快捷菜单'],
    ],
  },
  {
    title: '对象变换与文件快捷操作',
    items: [
      ['Ctrl + Z / Ctrl + Y', '多步撤销 / 恢复'],
      ['Ctrl + C / V / D', '复制 / 粘贴 / 原位再制'],
      ['Ctrl + G / Ctrl + Shift + G', '编组 / 取消编组'],
      ['Ctrl + ] / [', '上移一层 / 下移一层（加 Shift 置顶/置底）'],
      ['方向键 / Shift + 方向键', '微调位置 1px / 10px'],
      ['Alt + 点击曲线段（A 工具）', '精确 de Casteljau 插入贝塞尔锚点'],
      ['Ctrl + N / Ctrl + E', '新建空白画板 / 导出 .akmt 模板包'],
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="lib-modal-backdrop" onClick={onClose}>
      <div className="lib-modal" style={{ width: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="lib-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
            <Keyboard size={16} color="var(--accent)" />
            快捷键与操作指南（兼容 Adobe Illustrator 习惯）
          </div>
          <button type="button" className="lib-close-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="lib-modal-body" style={{ gap: 14 }}>
          {GROUPS.map((g) => (
            <div key={g.title} className="lib-form" style={{ padding: '10px 12px' }}>
              <div className="lib-form-title" style={{ marginBottom: 8 }}>{g.title}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {g.items.map(([k, desc]) => (
                  <div
                    key={k}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, gap: 12 }}
                  >
                    <kbd className="ai-kbd">{k}</kbd>
                    <span style={{ color: 'var(--muted)', textAlign: 'right' }}>{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
