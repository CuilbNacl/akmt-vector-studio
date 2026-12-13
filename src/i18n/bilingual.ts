export type AppLang = 'zh' | 'en';

const STORAGE_KEY = 'akmt-studio-lang';

/** Exact UI string dictionary (ZH -> EN) curated for Adobe Illustrator & Arknights Merch workflows */
const EXACT_MAP: Record<string, string> = {
  // Workspace mode & headers
  '矢量与模板制作': 'Vector & Studio',
  '内置周边生成器': 'Merch Generator',
  '矢量编辑 + 模板制作': 'Vector + Template',
  '新建画板': 'New Artboard',
  '导入 PSD': 'Import PSD',
  '背面 PSD': 'Back PSD',
  '导入矢量 .ai/.svg': 'Import .ai/.svg',
  '匹配同名 .ai': 'Match .ai',
  '正面': 'Front',
  '背面': 'Back',
  '试填预览': 'Live Test',
  '发送到生成器': 'Send to Gen',
  '导出 .akmt': 'Export .akmt',
  '亮色': 'Light',
  '暗色': 'Dark',
  '保存配置': 'Save Config',
  '读取配置': 'Load Config',
  '导出宣传图 PNG': 'Export Promo PNG',
  '导出印刷用 PSD': 'Export Print PSD',
  '一键全部导出': 'Export All',
  '导出中...': 'Exporting...',
  '600 DPI · 内置精简版': '600 DPI · Lite',
  '600 DPI · 精简版': '600 DPI · Lite',
  '600 DPI · 8-bit PSD': '600 DPI · 8-bit PSD',

  // Template names
  '内存条': 'RAM Stick',
  '通行证·精一': 'Pass · E1',
  '通行证·精二': 'Pass · E2',
  '通行证·精英干员': 'Pass · Elite',
  '通行证·终末地': 'Pass · Endfield',
  '通行证·25音律': 'Pass · AS25',
  '通行证·时装': 'Pass · Outfit',
  '亚克力名片': 'Acrylic Card',
  '干员工牌': 'Operator Badge',
  '干员名札': 'Nameplate',
  '软盘挂件': 'Floppy Charm',
  '时装吊牌': 'Outfit Hangtag',
  '精一通行证': 'E1 Pass',
  '精二通行证': 'E2 Pass',
  '精英干员通行证': 'Elite Pass',
  '导入模板': 'Import .akmt',
  '明日方舟周边生成器': 'Arknights Merch Generator',
  '明日方舟内存条生成器': 'Arknights RAM Stick Generator',
  '明日方舟精一通行证生成器': 'Arknights E1 Pass Generator',
  '明日方舟精二通行证生成器': 'Arknights E2 Pass Generator',
  '明日方舟精英干员通行证生成器': 'Arknights Elite Pass Generator',

  // Welcome hub
  'AKMT Vector Studio — 桌面矢量编辑与模板制作器': 'AKMT Vector Studio — Desktop Vector & Template Authoring',
  '完整复刻 Adobe Illustrator 核心矢量编辑能力（钢笔贝塞尔、锚点编辑、图形、交互渐变、布尔路径查找器、SVG 双向读写），无缝融合明日方舟 PSD/AI 模板制作与 .akmt 导出':
    'Adobe Illustrator-grade vector editing (Bezier Pen, Direct Select, Shapes, Interactive Gradient, Pathfinder Booleans, SVG I/O) seamlessly unified with Arknights PSD/AI template authoring & .akmt export.',
  '新建空白矢量画板': 'New Blank Vector Artboard',
  '像 Illustrator 一样从零绘制：钢笔曲线、形状、实时文字、交互渐变、布尔运算，内置内存条/通行证/软盘预设。':
    'Draw from scratch like Illustrator: Bezier curves, shapes, live text, gradients, booleans, with built-in RAM / Pass / Floppy presets.',
  '导入 PSD 模板工程': 'Import PSD Project',
  '稳吃 8/16-bit 多层 PSD 与内嵌 .ai 智能对象，一键转可编辑矢量、拆渐变、自适应文字/条码并导出 .akmt。':
    'Loads 8/16-bit multi-layer PSDs & embedded .ai smart objects. Convert to editable vectors, extract gradients, adaptive text/barcodes & export .akmt.',
  '直接打开 .ai / .svg 矢量': 'Open .ai / .svg Vector',
  '无损读取贝塞尔路径、渐变与字体排版，支持自由增删锚点、路径布尔、导出 SVG / PNG 或 .akmt。':
    'Losslessly reads Bezier paths, gradients & typography with anchor editing, path booleans, and SVG / PNG / .akmt export.',
  '打开内置明日方舟周边生成器（精简版 4 套默认模板 + 外部 .akmt 导入）':
    'Open Built-in Arknights Merch Generator (4 Lite Templates + .akmt Import)',
  '内置内存条、通行证·精一、通行证·精二、通行证·精英干员 4 套模板，支持 2D/3D 亚克力实时预览、抠图蒙版与 600 DPI 印刷 PSD 一键导出。':
    'Includes RAM Stick, E1 Pass, E2 Pass & Elite Pass templates with 2D/3D acrylic preview, pen cutout studio & 600 DPI print PSD export.',
  '立即进入 →': 'Open Now →',
  '提示：也可直接把 .psd / .ai / .svg 文件拖入此窗口': 'Tip: You can also drag & drop .psd / .ai / .svg files directly into this window',

  // Tools & control bar
  '选择 (V)': 'Select (V)',
  '直接选择 (A)': 'Direct Select (A)',
  '钢笔 (P)': 'Pen (P)',
  '矩形 (M)': 'Rectangle (M)',
  '椭圆 (L)': 'Ellipse (L)',
  '多边形 (Y)': 'Polygon (Y)',
  '星形 (Y)': 'Star (Y)',
  '直线 (\\)': 'Line (\\)',
  '文字 (T)': 'Type (T)',
  '渐变 (G)': 'Gradient (G)',
  '吸管 (I)': 'Eyedropper (I)',
  '智能对象点选 (S)': 'Smart Pick (S)',
  '框选切片 (K)': 'Slice Box (K)',
  '抓手 (H)': 'Hand (H)',
  '缩放 (Z)': 'Zoom (Z)',
  '标尺': 'Rulers',
  '网格': 'Grid',
  '智能参考线': 'Smart Guides',
  '适应': 'Fit',
  '适应画布': 'Fit View',
  '适应画布 (Ctrl+0)': 'Fit Canvas (Ctrl+0)',
  '100% 实际像素': '100% Actual',
  '快捷键': 'Shortcuts',
  '边/角数': 'Sides',
  '星形': 'Star',
  '完成开放路径 (Enter)': 'Finish Path (Enter)',
  '闭合路径': 'Close Path',
  '取消': 'Cancel',
  '创建画板': 'Create Artboard',
  '创建空白画板': 'Create Blank Artboard',
  'V选择 · A锚点 · P钢笔 · M矩形 · L椭圆 · G渐变 · Alt+滚轮缩放 · 空格拖动':
    'V Select · A Anchor · P Pen · M Rect · L Ellipse · G Gradient · Alt+Wheel Zoom · Space Pan',

  // Inspector tabs & panels
  '外观与排版': 'Style & Type',
  '变换与路径': 'Transform',
  'AKMT 角色': 'AKMT Role',
  '填色与渐变': 'Fill & Gradient',
  '无': 'None',
  '纯色': 'Solid',
  '线性': 'Linear',
  '径向': 'Radial',
  '画布拉渐变 (G)': 'Canvas Grad (G)',
  '+ 色标': '+ Stop',
  '描边': 'Stroke',
  '启用描边': 'Enable Stroke',
  '不透明度': 'Opacity',
  '混合模式': 'Blend Mode',
  '正常': 'Normal',
  '正片叠底': 'Multiply',
  '滤色': 'Screen',
  '叠加': 'Overlay',
  '变暗': 'Darken',
  '变亮': 'Lighten',
  '颜色减淡': 'Color Dodge',
  '颜色加深': 'Color Burn',
  '强光': 'Hard Light',
  '柔光': 'Soft Light',
  '差值': 'Difference',
  '排除': 'Exclusion',
  '色相': 'Hue',
  '饱和度': 'Saturation',
  '颜色': 'Color',
  '明度': 'Luminosity',
  '字符与自适应排版': 'Typography & Adaptive Layout',
  '文本内容（双击画布文字也可直接修改）': 'Text Content (double-click on canvas to edit)',
  '字体': 'Font Family',
  '字号 px': 'Size px',
  '字重': 'Weight',
  '字距 px': 'Tracking px',
  '字宽': 'Stretch',
  '对齐 / 方向': 'Align / Dir',
  '左': 'Left',
  '中': 'Center',
  '右': 'Right',
  '竖': 'Vert',
  '自适应上限宽 px': 'Max Adaptive W px',
  '异格双字号后缀': 'Alter Suffix',
  '默认后缀': 'Default Suffix',
  '后缀缩放比': 'Suffix Scale',
  '位置与尺寸': 'Position & Size',
  '对象名称': 'Object Name',
  '归属面': 'Side',
  '旋转角度 °': 'Rotation °',
  '圆角半径 px': 'Corner Radius px',
  '填充规则': 'Fill Rule',
  '奇偶镂空': 'Even-Odd',
  '非零填充': 'Non-Zero',
  '对齐分布与路径查找器': 'Align & Pathfinder',
  '对齐画板': 'Align to Artboard',
  '联集': 'Unite',
  '减去': 'Subtract',
  '交集': 'Intersect',
  '差集': 'Exclude',
  '编组': 'Group',
  '解组': 'Ungroup',
  '取消编组': 'Ungroup',
  '转路径': 'To Path',
  '转为可编辑路径': 'Convert to Path',
  '置顶': 'Front',
  '上移': 'Forward',
  '下移': 'Backward',
  '置底': 'Back',
  '置于顶层': 'Bring to Front',
  '上移一层': 'Bring Forward',
  '下移一层': 'Send Backward',
  '置于底层': 'Send to Back',
  '复制': 'Copy',
  '粘贴': 'Paste',
  '原位再制': 'Duplicate',
  '删除所选': 'Delete Selected',
  '快捷绑定 AKMT 动态角色': 'Quick Bind AKMT Role',
  '静态保留': 'Static',
  '渐变填充': 'Gradient Fill',
  '单色改色': 'Solid Tint',
  '自适应文字': 'Adaptive Text',
  '自适应动态文字': 'Adaptive Text',
  '自适应条码': 'Adaptive Barcode',
  '立绘 / 图片槽': 'Image Slot',
  '立绘/图片槽': 'Image Slot',
  '图标位': 'Icon Slot',
  '忽略隐藏': 'Ignore',
  '模板基础属性': 'Template Metadata',
  '模板名称': 'Template Name',
  '作者（可选）': 'Author (Optional)',
  '板厚 mm': 'Thickness mm',
  '3D 刀线': '3D Cutline',
  '复用内置刀线': 'Built-in Cutline',
  '圆角矩形': 'Rounded Rect',
  '内置形状': 'Preset Shape',
  '印刷 PSD 层组': 'Print PSD Group',
  '3D 亚克力层级': '3D Acrylic Layer',
  '顶面': 'Top',
  '中间层': 'Middle',
  '半透明层': 'Translucent',
  '计入「背面白墨」通道': 'Include in Back White Ink',
  '叠加杂色质感': 'Overlay Film Grain',

  // Smart object & test drawer & modals
  '画布点选': 'Pick on Canvas',
  '点选中': 'Picking',
  '全部转为可编辑矢量 (AI)': 'Convert All to Vectors (AI)',
  '一键拆出原生渐变': 'Extract Native Gradients',
  '拆出为独立渐变层': 'Extract as Gradient',
  '拆出为单色层': 'Extract as Solid Tint',
  '转为自适应文字': 'To Adaptive Text',
  '转为动态条码': 'To Dynamic Barcode',
  '自动扫条码': 'Auto-Scan Barcode',
  '隐藏': 'Hide',
  '模板实时试填预览': 'Live Template Test Preview',
  '不改动原模板默认值': 'Non-destructive',
  '恢复默认': 'Reset Defaults',
  '试填预览中': 'Live Test Active',
  '正面画板': 'Front Artboard',
  '背面画板': 'Back Artboard',
  '快捷键与操作指南（兼容 Adobe Illustrator 习惯）': 'Keyboard Shortcuts & Guide (Illustrator-Compatible)',

  // Generator tabs & controls
  '正面 & 背面': 'Front & Back',
  '宣传图预览': 'Promo Preview',
  '3D 亚克力': '3D Acrylic',
  '印刷 6 层检查': '6-Layer Print Check',
  '印刷 5 层检查': '5-Layer Print Check',
  '抠图工作台': 'Cutout Studio',
  '缩放模板': 'Zoom View',
  '选中正面立绘': 'Select Front Art',
  '选中背面立绘': 'Select Back Art',
  '选中背面水印': 'Select Watermark',
  '选中阵营 Logo': 'Select Faction Logo',
  '标尺/基准线': 'Rulers & Guides',
  '正面立绘（立绘 1）': 'Front Portrait (Art 1)',
  '背面立绘（立绘 2）': 'Back Portrait (Art 2)',
  '重置位置': 'Reset Pos',
  '重置': 'Reset',
  '未上传（请拖入立绘1）': 'Empty (Drop Portrait 1)',
  '未上传（请拖入立绘2）': 'Empty (Drop Portrait 2)',
  '钢笔蒙版': 'Pen Mask',
  '立绘 1 缩放': 'Art 1 Scale',
  '立绘 2 缩放': 'Art 2 Scale',
  'X 偏移': 'X Offset',
  'Y 偏移': 'Y Offset',
  '透明通道去阴影（Alpha 色阶）': 'Remove Edge Halo (Alpha Levels)',
  '黑场（切除半透明影）': 'Black Point (Cut Halo)',
  '灰场（Gamma）': 'Midtone (Gamma)',
  '白场（实心阈值）': 'White Point (Solid)',
  '恢复默认色阶（175 / 1.00 / 241）': 'Reset Levels (175 / 1.00 / 241)',
  '背面立绘不透明度（明度混合）': 'Back Art Opacity (Luminosity)',
  '背面剪影位置同步正面立绘': 'Sync Back Silhouette with Front',
  '主题配色': 'Theme Colors',
  '主题底色（纯色）': 'Theme Base Color',
  '顶部色': 'Top Color',
  '底部色': 'Bottom Color',
  '单色': 'Solid',
  '色条上部文字': 'Top Strip Text',
  '白色': 'White',
  '黑色': 'Black',
  '杂色渐变（独立）': 'Noise Gradient',
  '渐变透色（颜色叠加）': 'Overlay Tint Gradient',
  '左上竖条底色（正反同步）': 'Top-Left Bar Color (Synced)',
  '文字内容': 'Text Content',
  '条形码与编号': 'Barcode & Code',
  '干员英文代号': 'Operator Codename',
  '阵营与职业': 'Faction & Class',
  '正反双面': 'Front & Back',
  '仅正面': 'Front Only',
  '仅背面': 'Back Only',
  '默认视角': 'Default View',
  '侧看 4mm 厚度': 'Side 4mm Edge',
  '正视': 'Front View',
  '同步旋转': 'Sync Rotate',
  '等高线背景': 'Contour BG',
  '透明底': 'Transparent',
  '自定义背景': 'Custom BG',
  '旋转': 'Auto-Spin',
  '透明底 PNG': 'Transparent PNG',
  '导出 3D 宣传图': 'Export 3D Promo',
  '管理外部 .akmt 模板': 'Manage External .akmt Templates',
  '路径': 'Path',
  '矩形': 'Rect',
  '椭圆': 'Ellipse',
  '文字': 'Text',
  '直线': 'Line',
  '多边': 'Poly',
  '自适应字': 'Auto-Text',
  '渐变': 'Grad',
  '条码': 'Barcode',
  // New Blank Artboard modal
  '新建矢量画板 / 空白模板文档': 'New Vector Artboard / Blank Document',
  '新建矢量画板': 'New Vector Artboard',
  '空白模板文档': 'Blank Template Document',
  '常用画板预设': 'Artboard Presets',
  '通行证': 'Pass',
  '方形徽章': 'Square Badge',
  '贴纸': 'Sticker',
  '宽幅海报': 'Wide Poster',
  '画板宽度': 'Artboard Width',
  '画板高度': 'Artboard Height',
  '透明画板背景': 'Transparent Artboard',
  '底色': 'BG Color',
  '例如：通行证自定义矢量模板': 'e.g. Custom Pass Vector Template',
  '未命名矢量画板': 'Untitled Artboard',
  // Studio dropdowns, fonts, weights, widths, tooltips & split text nodes
  '画板': 'Artboard',
  '画板：': 'Artboard:',
  '矢量对象': 'Vectors',
  '矢量对象 (': 'Vectors (',
  'PSD 图层': 'PSD Layers',
  'PSD图层 (': 'PSD Layers (',
  '图层': 'Layers',
  '矢量': 'Vector',
  '矢量文字': 'Vector Text',
  '内置': 'Built-in',
  '系统': 'System',
  '手写体': 'Script',
  '思源宋体': 'Source Han Serif',
  '微软雅黑': 'Microsoft YaHei',
  '400 常规': '400 Regular',
  '600 半粗': '600 SemiBold',
  '700 粗体': '700 Bold',
  '800 特粗': '800 ExtraBold',
  '900 黑体': '900 Black',
  '极窄 (50%)': 'Ultra Condensed (50%)',
  '超窄 (65%)': 'Extra Condensed (65%)',
  '窄体 (80%)': 'Condensed (80%)',
  '标准 (100%)': 'Normal (100%)',
  '宽体 (120%)': 'Expanded (120%)',
  '工作区切换': 'Switch Workspace',
  '撤销 (Ctrl+Z)': 'Undo (Ctrl+Z)',
  '恢复 (Ctrl+Y)': 'Redo (Ctrl+Y)',
  '切换到暗色模式': 'Switch to Dark Mode',
  '切换到亮色模式': 'Switch to Light Mode',
  '矢量工具栏': 'Vector Toolbar',
  '互换填色与描边 (Shift+X)': 'Swap Fill & Stroke (Shift+X)',
  '隐藏对象': 'Hide Object',
  '显示对象': 'Show Object',
  '锁定': 'Lock',
  '解锁': 'Unlock',
  '删除对象': 'Delete Object',
  '缩小 (Ctrl -)': 'Zoom Out (Ctrl -)',
  '放大 (Ctrl +)': 'Zoom In (Ctrl +)',
  '快捷切换视图缩放比例': 'Quick Zoom Presets',
  // Generator sidebar, tabs, status bar, classes & tooltips
  '撤回': 'Undo',
  '撤回 (': 'Undo (',
  '恢复': 'Redo',
  '恢复 (': 'Redo (',
  '黑场（切除半透阴影）': 'Black Point (Cut Halo)',
  '黑场 (切除半透阴影)': 'Black Point (Cut Halo)',
  '恢复默认色阶 (175 / 1.00 / 241)': 'Reset Levels (175 / 1.00 / 241)',
  '色条下部文字': 'Bottom Strip Text',
  '明日方舟': 'Arknights',
  '明日方舟 Logo': 'Arknights Logo',
  '条形码': 'Barcode',
  '条形码 (Code 128)': 'Barcode (Code 128)',
  '模板切换': 'Template Switcher',
  '中文名': 'CN Name',
  '英文名': 'EN Name',
  '异格副名': 'Alter Subtitle',
  '异格副名 (可选，不计入条码)': 'Alter Subtitle (Optional, not in barcode)',
  '异格副名（可选，不计入条码）': 'Alter Subtitle (Optional, not in barcode)',
  '异格副名（可选 · 不计入条码）': 'Alter Subtitle (Optional · Not in Barcode)',
  '异格副名 (可选 · 不计入条码)': 'Alter Subtitle (Optional · Not in Barcode)',
  '编号': 'Code',
  '职业': 'Class',
  '先锋': 'Vanguard',
  '近卫': 'Guard',
  '重装': 'Defender',
  '狙击': 'Sniper',
  '术师': 'Caster',
  '医疗': 'Medic',
  '辅助': 'Supporter',
  '特种': 'Specialist',
  '同步英文正名': 'Sync EN Name',
  '中文名字号缩放': 'CN Font Scale',
  '英文名字号缩放': 'EN Font Scale',
  '进阶自定义（全部文字 / 水印 / 字体）': 'Advanced (All Texts / Watermark / Fonts)',
  '进阶自定义 (全部文字 / 水印 / 字体)': 'Advanced (All Texts / Watermark / Fonts)',
  '进阶自定义（全部文字 / Logo / 水印 / 字体）': 'Advanced (All Texts / Logo / Watermark / Fonts)',
  '进阶自定义 (全部文字 / Logo / 水印 / 字体)': 'Advanced (All Texts / Logo / Watermark / Fonts)',
  '印刷': 'Print',
  '层检查': 'Layer Check',
  'mm 亚克力': 'mm Acrylic',
  '正面预览': 'Front Preview',
  '背面预览': 'Back Preview',
  '正面预览 · 立绘': 'Front · Portrait',
  '背面预览 · 立绘': 'Back · Portrait',
  '立绘': 'Portrait',
  '当前模板': 'Template',
  '当前模板：': 'Template:',
  '亚克力': 'Acrylic',
  '结城理蓝': 'Makoto Blue',
  '罗德岛青': 'Rhodes Cyan',
  '博士银灰': 'Doctor Silver',
  '赤红': 'Crimson',
  '琥珀金': 'Amber Gold',
  '幻紫': 'Phantom Violet',
  '点击可直接输入数值, 回车确认': 'Click to type value, press Enter',
  '如 THE OMERTOSA（留空不显示）': 'e.g. THE OMERTOSA (leave empty to hide)',
  '点击一键添加画布中心十字基准线': 'Click to add center crosshair guides',
};

/** Ordered phrase/pattern replacements for dynamic text with counts, values, or units */
const PATTERN_RULES: Array<[RegExp, (...args: string[]) => string]> = [
  [/^矢量对象 \((\d+)\)$/, (_m, n) => `Vectors (${n})`],
  [/^PSD图层 \((\d+)\)$/, (_m, n) => `PSD Layers (${n})`],
  [/^撤回 \((\d+)\)$/, (_m, n) => `Undo (${n})`],
  [/^恢复 \((\d+)\)$/, (_m, n) => `Redo (${n})`],
  [/^渐变色标 \((\d+)\)$/, (_m, n) => `Gradient Stops (${n})`],
  [/^不透明度 (\d+)%$/, (_m, n) => `Opacity ${n}%`],
  [/^画板：(\d+)\s*×\s*(\d+)\s*px$/, (_m, w, h) => `Artboard: ${w} × ${h} px`],
  [/^矢量 (\d+)$/, (_m, n) => `Vectors ${n}`],
  [/^已选 (\d+) 个矢量对象$/, (_m, n) => `${n} vectors selected`],
  [/^矢量：(.+)$/, (_m, name) => `Vector: ${name}`],
  [/^图层：(.+)$/, (_m, name) => `Layer: ${name}`],
  [/^当前模板：(.+)$/, (_m, name) => `Template: ${translateText(name)}`],
  [/^视图 (\d+)%$/, (_m, n) => `Zoom ${n}%`],
  [/^印刷 PSD：(.+)$/, (_m, rest) => `Print PSD: ${rest}`],
  [/^厚度 ([\d.]+)mm$/, (_m, n) => `Thickness ${n}mm`],
  [/^背景距离 (\d+)mm$/, (_m, n) => `BG Gap ${n}mm`],
  [/^光照 (\d+)°$/, (_m, n) => `Light ${n}°`],
  [/^亮度 (\d+)%$/, (_m, n) => `Brightness ${n}%`],
  [/^矢量智能对象内部元素（(\d+)\/(\d+)）$/, (_m, a, b) => `Smart Object Vectors (${a}/${b})`],
  [/^选中转可编辑矢量 \((\d+)\)$/, (_m, n) => `Convert Selected (${n})`],
  [/^正面 · 双击图形编辑锚点 · Alt\+滚轮缩放 · 空格拖动$/, () => 'Front · Double-click to edit · Alt+Wheel Zoom · Space Pan'],
  [/^背面 · 双击图形编辑锚点 · Alt\+滚轮缩放 · 空格拖动$/, () => 'Back · Double-click to edit · Alt+Wheel Zoom · Space Pan'],
  [/^Alt\+滚轮缩放 · Ctrl\+滚轮左右移 · 滚轮\/空格拖动 · 点击卡面选中$/, () => 'Alt+Wheel Zoom · Ctrl+Wheel H-Scroll · Space+Drag Pan · Click Card to Select'],
  [/^Alt \+ 滚轮 缩放$/, () => 'Alt + Wheel Zoom'],
  [/^Ctrl \/ Shift \+ 滚轮 左右平移$/, () => 'Ctrl/Shift + Wheel Pan X'],
  [/^空格 \+ 拖动 平移画布$/, () => 'Space + Drag Pan'],
  [/^拖标尺 拉参考线$/, () => 'Drag Ruler for Guides'],
  [/^左键拖拽 360° 旋转 · 滚轮缩放 · 按住空格\+左键（或中键）平移$/, () => 'Drag to Orbit 360° · Wheel Zoom · Space+Drag Pan'],
  [/^点击选中立绘$/, () => 'Click to Select Art'],
  [/^已选中（可四角边缘缩放\/拖拽）$/, () => 'Selected (Drag / Resize)'],
  [/^正面预览 · 立绘 (\d+)%$/, (_m, n) => `Front · Portrait ${n}%`],
  [/^背面预览 · 立绘 (\d+)%$/, (_m, n) => `Back · Portrait ${n}%`],
  [/^正面预览$/, () => 'Front Preview'],
  [/^背面预览$/, () => 'Back Preview'],
  [/^外部模板 · (.+)$/, (_m, v) => `External · ${v}`],
  [/^未命名矢量画板$/, () => 'Untitled Artboard'],
  [/^矢量文字 (\d+)$/, (_m, n) => `Vector Text ${n}`],
  [/^矩形 (\d+)$/, (_m, n) => `Rectangle ${n}`],
  [/^椭圆 (\d+)$/, (_m, n) => `Ellipse ${n}`],
  [/^多边形 (\d+)$/, (_m, n) => `Polygon ${n}`],
  [/^直线 (\d+)$/, (_m, n) => `Line ${n}`],
  [/^钢笔路径 (\d+)$/, (_m, n) => `Pen Path ${n}`],
  [/^(.+?)（内置）$/, (_m, name) => `${translateText(name)} (Built-in)`],
  [/^(.+?)\s*\(内置\)$/, (_m, name) => `${translateText(name)} (Built-in)`],
  [/^(.+?)（系统）$/, (_m, name) => `${translateText(name)} (System)`],
  [/^(.+?)\s*\(系统\)$/, (_m, name) => `${translateText(name)} (System)`],
  [/^Northwell 手写体$/, () => 'Northwell Script'],
  [/^思源宋体 Bold$/, () => 'Source Han Serif Bold'],
  [/^·\s*([\d.]+)\s*mm\s*亚克力$/, (_m, n) => `· ${n} mm Acrylic`],
  [/^([\d.]+)\s*mm\s*亚克力$/, (_m, n) => `${n} mm Acrylic`],
  [/^·\s*当前模板：(.+)$/, (_m, rest) => `· Template: ${translateText(rest)}`],
  [/^先锋\s*[\(\/·\-—]\s*(.+)$/, (_m, r) => `Vanguard (${r.replace(/\)$/, '')})`],
  [/^近卫\s*[\(\/·\-—]\s*(.+)$/, (_m, r) => `Guard (${r.replace(/\)$/, '')})`],
  [/^重装\s*[\(\/·\-—]\s*(.+)$/, (_m, r) => `Defender (${r.replace(/\)$/, '')})`],
  [/^狙击\s*[\(\/·\-—]\s*(.+)$/, (_m, r) => `Sniper (${r.replace(/\)$/, '')})`],
  [/^术师\s*[\(\/·\-—]\s*(.+)$/, (_m, r) => `Caster (${r.replace(/\)$/, '')})`],
  [/^医疗\s*[\(\/·\-—]\s*(.+)$/, (_m, r) => `Medic (${r.replace(/\)$/, '')})`],
  [/^辅助\s*[\(\/·\-—]\s*(.+)$/, (_m, r) => `Supporter (${r.replace(/\)$/, '')})`],
  [/^特种\s*[\(\/·\-—]\s*(.+)$/, (_m, r) => `Specialist (${r.replace(/\)$/, '')})`],
  [/^正面预览\s*·\s*立绘(.*)$/, (_m, rest) => `Front · Portrait${rest}`],
  [/^背面预览\s*·\s*立绘(.*)$/, (_m, rest) => `Back · Portrait${rest}`],
  [/^(.+?)·\s*([\d.]+)\s*mm\s*亚克力$/, (_m, pre, n) => `${translateText(pre)}· ${n} mm Acrylic`],
  [/^(.+?)（可选，不计入条码）$/, (_m, a) => `${translateText(a)} (Optional, not in barcode)`],
  [/^(.+?)\s*\(可选，不计入条码\)$/, (_m, a) => `${translateText(a)} (Optional, not in barcode)`],
  [/^印刷\s*(\d+)\s*层检查$/, (_m, n) => `${n}-Layer Print Check`],
  [/^画板：(\d+)\s*×\s*(\d+)$/, (_m, w, h) => `Artboard: ${w} × ${h}`],
  [/^(\d+)mm\s*印刷$/, (_m, n) => `${n}mm Print`],
  [/^内存条\s*·\s*(.+)$/, (_m, r) => `RAM Stick · ${r}`],
  [/^通行证\s*·\s*(.+)$/, (_m, r) => `Pass · ${r}`],
];

export function translateText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || !/[\u4e00-\u9fa5]/.test(trimmed)) return raw;

  const exact = EXACT_MAP[trimmed];
  if (exact) {
    return raw.replace(trimmed, exact);
  }

  for (const [re, repl] of PATTERN_RULES) {
    const m = trimmed.match(re);
    if (m) {
      return raw.replace(trimmed, repl(...m));
    }
  }

  return raw;
}

const origTextMap = new WeakMap<Text, string>();
const origAttrMap = new WeakMap<Element, Record<string, string>>();
const ATTRS = ['title', 'placeholder', 'aria-label'] as const;

let currentLang: AppLang = 'zh';
let origDocTitle = '';
let observer: MutationObserver | null = null;
let pendingRaf = 0;

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'CODE') return true;
  if (el.getAttribute('data-no-i18n') === '1') return true;
  return false;
}

function processNodeTree(root: Node, lang: AppLang): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null = root;
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const tn = node as Text;
      const parent = tn.parentElement;
      if (parent && !shouldSkipElement(parent)) {
        const curVal = tn.nodeValue || '';
        if (lang === 'en') {
          if (/[\u4e00-\u9fa5]/.test(curVal)) {
            origTextMap.set(tn, curVal);
          }
          const src = origTextMap.get(tn);
          if (src) {
            const translated = translateText(src);
            if (tn.nodeValue !== translated) tn.nodeValue = translated;
          }
        } else {
          const src = origTextMap.get(tn);
          if (src !== undefined && tn.nodeValue !== src) {
            tn.nodeValue = src;
          }
        }
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (!shouldSkipElement(el)) {
        for (const attr of ATTRS) {
          const val = el.getAttribute(attr);
          if (!val) continue;
          let rec = origAttrMap.get(el);
          if (lang === 'en') {
            if (/[\u4e00-\u9fa5]/.test(val)) {
              if (!rec) {
                rec = {};
                origAttrMap.set(el, rec);
              }
              if (!(attr in rec)) rec[attr] = val;
            }
            const src = rec?.[attr];
            if (src) {
              const translated = translateText(src);
              if (val !== translated) el.setAttribute(attr, translated);
            }
          } else {
            const src = rec?.[attr];
            if (src !== undefined && val !== src) {
              el.setAttribute(attr, src);
            }
          }
        }
      }
    }
    node = walker.nextNode();
  }
}

export function getSavedLang(): AppLang {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'zh';
  } catch {
    return 'zh';
  }
}

export function applyAppLanguage(lang: AppLang): void {
  currentLang = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore
  }
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  document.documentElement.dataset.lang = lang;

  // Sync browser tab title
  if (!origDocTitle) origDocTitle = document.title;
  if (lang === 'en') {
    document.title = origDocTitle.includes('AKMT')
      ? 'Arknights Merch Studio — AKMT Vector Studio'
      : 'Arknights Merch Generator';
  } else {
    document.title = origDocTitle;
  }

  // Sync native Windows desktop menu bar if running inside WebView2 host
  const desktop = (window as unknown as {
    akmtDesktop?: { setLanguage?: (l: AppLang) => void };
  }).akmtDesktop;
  desktop?.setLanguage?.(lang);

  const root = document.getElementById('root') || document.body;
  if (!root) return;

  if (lang === 'en') {
    processNodeTree(root, 'en');
    if (!observer) {
      observer = new MutationObserver(() => {
        if (currentLang !== 'en' || pendingRaf) return;
        pendingRaf = requestAnimationFrame(() => {
          pendingRaf = 0;
          if (currentLang === 'en') {
            const r = document.getElementById('root') || document.body;
            if (r) processNodeTree(r, 'en');
          }
        });
      });
      observer.observe(root, { childList: true, subtree: true, characterData: true });
    }
  } else {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (pendingRaf) {
      cancelAnimationFrame(pendingRaf);
      pendingRaf = 0;
    }
    processNodeTree(root, 'zh');
  }
}
