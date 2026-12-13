import React from 'react';
import {
  Circle,
  Crop,
  Hexagon,
  Hand,
  Minus,
  MousePointer,
  MousePointer2,
  PaintBucket,
  PenTool,
  Pipette,
  Search,
  Sparkles,
  Square,
  Type,
} from 'lucide-react';
import { VectorToolId } from '../vector/vectorTypes';

interface ToolItem {
  id: VectorToolId;
  label: string;
  shortcut: string;
  group: 'select' | 'draw' | 'style' | 'akmt' | 'nav';
  icon: React.ReactNode;
}

const TOOL_ITEMS: ToolItem[] = [
  { id: 'select', label: '选择工具（移动 / 缩放 / 旋转）', shortcut: 'V', group: 'select', icon: <MousePointer size={16} /> },
  { id: 'directSelect', label: '直接选择工具（编辑贝塞尔锚点与手柄）', shortcut: 'A', group: 'select', icon: <MousePointer2 size={16} /> },
  { id: 'pen', label: '钢笔工具（绘制贝塞尔曲线路径）', shortcut: 'P', group: 'draw', icon: <PenTool size={16} /> },
  { id: 'rect', label: '矩形 / 圆角矩形工具', shortcut: 'M', group: 'draw', icon: <Square size={16} /> },
  { id: 'ellipse', label: '椭圆 / 正圆工具', shortcut: 'L', group: 'draw', icon: <Circle size={16} /> },
  { id: 'polygon', label: '多边形 / 星形工具', shortcut: 'Y', group: 'draw', icon: <Hexagon size={16} /> },
  { id: 'line', label: '直线段工具', shortcut: '\\', group: 'draw', icon: <Minus size={16} /> },
  { id: 'text', label: '文字工具（实时排版 / 自适应字）', shortcut: 'T', group: 'draw', icon: <Type size={16} /> },
  { id: 'gradient', label: '渐变工具（画布交互拉渐变）', shortcut: 'G', group: 'style', icon: <PaintBucket size={16} /> },
  { id: 'eyedropper', label: '吸管工具（吸取矢量或像素颜色）', shortcut: 'I', group: 'style', icon: <Pipette size={16} /> },
  { id: 'vectorPick', label: 'AKMT 点选 PSD 智能对象内部元素', shortcut: 'S', group: 'akmt', icon: <Sparkles size={16} /> },
  { id: 'rectSplit', label: 'AKMT 框选切片 / 挖空 / 框选条码', shortcut: 'K', group: 'akmt', icon: <Crop size={16} /> },
  { id: 'hand', label: '抓手工具（拖动画布，也可按住空格）', shortcut: 'H', group: 'nav', icon: <Hand size={16} /> },
  { id: 'zoom', label: '缩放工具（点击放大 / Alt点击缩小）', shortcut: 'Z', group: 'nav', icon: <Search size={16} /> },
];

interface AiToolRailProps {
  activeTool: VectorToolId;
  onSelectTool: (tool: VectorToolId) => void;
  fillColor: string;
  strokeColor: string;
  hasFill: boolean;
  hasStroke: boolean;
  onSwapFillStroke: () => void;
  onResetDefaultColors: () => void;
}

export const AiToolRail: React.FC<AiToolRailProps> = ({
  activeTool,
  onSelectTool,
  fillColor,
  strokeColor,
  hasFill,
  hasStroke,
  onSwapFillStroke,
  onResetDefaultColors,
}) => {
  const groups: Array<ToolItem['group']> = ['select', 'draw', 'style', 'akmt', 'nav'];

  return (
    <aside className="ai-tool-rail" aria-label="矢量工具栏">
      {groups.map((grp, gIdx) => (
        <React.Fragment key={grp}>
          {gIdx > 0 && <div className="ai-tool-sep" />}
          <div className="ai-tool-group">
            {TOOL_ITEMS.filter((t) => t.group === grp).map((item) => {
              const active = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`ai-tool-btn ${active ? 'active' : ''} ${grp === 'akmt' ? 'akmt-accent' : ''}`}
                  title={`${item.label} (${item.shortcut})`}
                  onClick={() => onSelectTool(item.id)}
                >
                  {item.icon}
                  <span className="ai-tool-key">{item.shortcut}</span>
                </button>
              );
            })}
          </div>
        </React.Fragment>
      ))}

      {/* Classic Illustrator Fill / Stroke Swatch Widget at bottom of rail */}
      <div className="ai-tool-sep" />
      <div className="ai-swatch-widget" title="填色 / 描边（点击切换互换，下方重置默认黑白）">
        <button
          type="button"
          className="ai-swatch-stack"
          onClick={onSwapFillStroke}
          title="互换填色与描边 (Shift+X)"
        >
          <span
            className={`ai-swatch-fill ${!hasFill ? 'is-none' : ''}`}
            style={{ background: hasFill ? fillColor : undefined }}
          />
          <span
            className={`ai-swatch-stroke ${!hasStroke ? 'is-none' : ''}`}
            style={{ borderColor: hasStroke ? strokeColor : undefined }}
          />
        </button>
        <button
          type="button"
          className="ai-swatch-reset"
          onClick={onResetDefaultColors}
          title="重置默认填色/描边 (D)"
        >
          D
        </button>
      </div>
    </aside>
  );
};
