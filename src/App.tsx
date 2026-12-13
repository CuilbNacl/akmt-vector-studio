import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Crop,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileCode2,
  FileImage,
  FilePlus2,
  FileUp,
  FlaskConical,
  Folder,
  Grid3x3,
  Layers,
  Lock,
  Magnet,
  Moon,
  Palette,
  Pipette,
  Plus,
  Redo2,
  Ruler,
  Scissors,
  Send,
  Shapes,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AkmtCutlineSpec,
  AkmtFieldDef,
  AkmtGradientValue,
  AkmtLayer,
  AkmtManifestV1,
  AkmtPsdGroupSpec,
} from './engine/akmtTypes';
import { packAkmtZip } from './engine/akmtPacker';
import { applyPhotoshopBlendClipped } from './engine/endfieldCompositor';
import {
  eraseVectorElementsFromCanvas,
  getPdfPageSize,
  parsePdfVectorElements,
  renderVectorElementsToCanvas,
  sampleGradientFromCanvas,
  sampleTextInkColor,
  VectorElement,
} from './engine/aiVectorParser';
import {
  drawHorizontalCode128,
  drawVerticalCode128Fitted,
  drawVerticalCode128FromBottom,
} from './engine/code128';
import {
  drawHorizontalCode39,
  drawVerticalCode39FromBottom,
} from './engine/code39';
import {
  canvasToTrimmedPngBytes,
  matchSidecarVectorFiles,
  ParsedPsdDocument,
  ParsedPsdLayerNode,
  parseFullPsdDocument,
} from './engine/fullPsdLoader';
import {
  CanvasRect,
  eraseRectFromCanvas,
  makeLayerThumb,
  samplePixelHex,
  splitCanvasByColor,
  splitCanvasByRect,
} from './engine/layerSplitTools';
import { TEMPLATES, TemplateId } from './engine/templates';
import { HexColorInput } from './components/HexColorInput';
import { AiToolRail } from './components/AiToolRail';
import { CanvasRulers } from './components/CanvasRulers';
import { NewArtboardModal } from './components/NewArtboardModal';
import { VectorInspector } from './components/VectorInspector';
import { CanvasContextMenu, ContextMenuState } from './components/CanvasContextMenu';
import { LiveTestFieldItem, TemplateTestDrawer } from './components/TemplateTestDrawer';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StudioStatusBar } from './components/StudioStatusBar';
import {
  autoDetectBarcodeClusters,
  clusterBarcodeBarsFromSeed,
} from './vector/barcodeDetector';
import {
  AlignMode,
  AnchorSelection,
  BooleanOp,
  createDefaultStroke,
  SmartGuideLine,
  Vec2,
  VectorObject,
  VectorPathObject,
  VectorRect,
  VectorSubpath,
  VectorToolId,
} from './vector/vectorTypes';
import {
  alignObjects,
  computeSmartGuides,
  convertObjectToPath,
  findNearestPathSegment,
  flipObject,
  getObjectBBox,
  getSelectionBBox,
  hitTestVectorObject,
  insertAnchorOnSubpath,
  scaleObjectInBox,
  shapeToSubpaths,
  toggleAnchorPointType,
  translateObject,
} from './vector/bezierOps';
import { booleanOperateObjects } from './vector/pathfinder';
import { parseSvgToVectorScene, serializeVectorSceneToSvg } from './vector/svgIo';
import {
  drawNoiseOverlayOnRect,
  getTransformHandles,
  hexWithAlpha,
  renderScreenSpaceOverlays,
  renderVectorScene,
} from './vector/vectorCanvasRenderer';
import {
  convertSmartVectorElementToVectorObject,
  exportVectorObjectToAkmtLayer,
} from './vector/akmtVectorBridge';

declare global {
  interface Window {
    akmtDesktop?: {
      isDesktop: boolean;
      saveAkmtFile: (
        defaultName: string,
        bytes: Uint8Array
      ) => Promise<{ saved: boolean; filePath?: string }>;
      saveGenericFile?: (payload: {
        title: string;
        defaultName: string;
        filters: Array<{ name: string; extensions: string[] }>;
        bytes: Uint8Array;
      }) => Promise<{ saved: boolean; filePath?: string }>;
      getPdfPageInfo?: (
        pdfBytes: Uint8Array
      ) => Promise<{ widthPt: number; heightPt: number; numPages: number }>;
      onMenuAction?: (cb: (action: string) => void) => () => void;
    };
  }
}

type LayerRole =
  | 'static'
  | 'imageSlot'
  | 'solidTint'
  | 'gradientFill'
  | 'text'
  | 'barcode'
  | 'icon'
  | 'ignore';

type Acrylic3dSlot = 'top' | 'mid' | 'back' | 'translucent';
type CanvasTool = VectorToolId;

interface StudioLayerItem {
  node: ParsedPsdLayerNode;
  groupPath: string;
  sourceDoc: 'main' | 'back' | 'manual';
}

interface LayerMapping {
  nodeId: string;
  side: 'front' | 'back';
  role: LayerRole;
  visible: boolean;
  fieldKey: string;
  fieldLabel: string;
  // Bounds override (for manual/editable text, barcode, icon)
  bounds: CanvasRect;
  // Color / Gradient
  colorHex: string;
  gradient: AkmtGradientValue;
  noiseOverlay: boolean;
  // Image slot
  fit: 'cover' | 'contain' | 'fullHeight';
  mirrorX: boolean;
  usePsdMaskAsClip: boolean;
  // Text (full adaptive controls)
  defaultText: string;
  fontSizePx: number;
  fontFamily: string;
  fontWeight: number;
  fontStretch?: string;
  textAlign: 'left' | 'center' | 'right';
  letterSpacingPx: number;
  lineHeight: number;
  rotationDeg: number;
  verticalText: boolean;
  uppercase: boolean;
  maxWidthPx: number;
  textUseGradient: boolean;
  strokeWidthPx: number;
  strokeColor: string;
  knockout: boolean;
  autoRuleEnabled: boolean;
  autoRulePos: 'bottom' | 'top' | 'left' | 'right';
  autoRuleGapPx: number;
  autoRuleThicknessPx: number;
  autoRuleExtraPx: number;
  autoRuleColor?: string;
  autoRuleBoundLabel?: string;
  // Alter dual-size suffix (main name large + suffix small on same baseline)
  alterSuffixEnabled?: boolean;
  alterSuffixText?: string;
  alterSuffixScale?: number;
  alterSuffixGapPx?: number;
  // Barcode
  barcodeFormat?: 'code128' | 'code39';
  barcodeOrientation?: 'horizontal' | 'vertical';
  barcodeFitMode?: 'adaptive' | 'stretch';
  // Icon
  iconKind: 'faction' | 'class' | 'branch' | 'brand';
  // Outputs
  includeInWhiteInk: boolean;
  psdGroupName: string;
  acrylic3dSlot: Acrylic3dSlot;
}

const FONT_OPTIONS = [
  { value: 'MiSansVF', label: 'MiSans VF（内置）' },
  { value: 'AcuminVariableConcept', label: 'Acumin Variable（内置）' },
  { value: 'GilroyExtraBold', label: 'Gilroy ExtraBold（内置）' },
  { value: 'NovecentowideBold', label: 'Novecentowide Bold（内置）' },
  { value: 'BebasNeueBold', label: 'Bebas Neue Bold（内置）' },
  { value: 'Northwell', label: 'Northwell 手写体（内置）' },
  { value: 'SourceHanSerifSCBold', label: '思源宋体 Bold（内置）' },
  { value: 'Microsoft YaHei', label: '微软雅黑（系统）' },
];

const BLEND_MODE_LABELS: Partial<Record<string, string>> = {
  multiply: '正片叠底',
  screen: '滤色',
  overlay: '叠加',
  'soft-light': '柔光',
  'hard-light': '强光',
  darken: '变暗',
  lighten: '变亮',
  'color-dodge': '颜色减淡',
  'color-burn': '颜色加深',
  'linear-dodge': '线性减淡',
  'linear-burn': '线性加深',
  difference: '差值',
  exclusion: '排除',
  hue: '色相',
  saturation: '饱和度',
  color: '颜色',
  luminosity: '明度',
};

const ROLE_META: Record<LayerRole, { label: string; color: string; bg: string }> = {
  static: { label: '静态', color: '#94a3b8', bg: 'rgba(148,163,184,0.14)' },
  imageSlot: { label: '立绘槽', color: '#38bdf8', bg: 'rgba(56,189,248,0.16)' },
  solidTint: { label: '单色', color: '#a78bfa', bg: 'rgba(167,139,250,0.16)' },
  gradientFill: { label: '渐变', color: '#f472b6', bg: 'rgba(244,114,182,0.16)' },
  text: { label: '自适应字', color: '#34d399', bg: 'rgba(52,211,153,0.16)' },
  barcode: { label: '条码', color: '#fbbf24', bg: 'rgba(251,191,36,0.16)' },
  icon: { label: '图标', color: '#fb923c', bg: 'rgba(251,146,60,0.16)' },
  ignore: { label: '忽略', color: '#64748b', bg: 'rgba(100,116,139,0.10)' },
};

function flattenDoc(
  nodes: ParsedPsdLayerNode[],
  sourceDoc: 'main' | 'back',
  parentPath = ''
): StudioLayerItem[] {
  const out: StudioLayerItem[] = [];
  for (const n of nodes) {
    if (n.isGroup) {
      const nextPath = parentPath ? `${parentPath}/${n.name}` : n.name;
      out.push(...flattenDoc(n.children, sourceDoc, nextPath));
    } else {
      out.push({ node: n, groupPath: parentPath, sourceDoc });
    }
  }
  return out;
}

function defaultMappingFor(
  item: StudioLayerItem,
  index: number,
  docW: number,
  docH: number
): LayerMapping {
  const { node, groupPath, sourceDoc } = item;
  const lowerPath = `${groupPath}/${node.name}`.toLowerCase();
  const isBack =
    sourceDoc === 'back' || lowerPath.includes('背面') || lowerPath.includes('back');
  const side: 'front' | 'back' = isBack ? 'back' : 'front';
  const isText = Boolean(node.textMeta);
  const bounds: CanvasRect = {
    x: node.left,
    y: node.top,
    w: node.width || docW,
    h: node.height || docH,
  };

  return {
    nodeId: node.id,
    side,
    role: node.hidden ? 'ignore' : isText ? 'text' : 'static',
    visible: !node.hidden,
    fieldKey: isText ? `text_${index + 1}` : `field_${index + 1}`,
    fieldLabel: node.name,
    bounds,
    colorHex: node.textMeta?.colorHex || '#0eb1f4',
    gradient: {
      angleDeg: 0,
      solidMode: false,
      stops: [
        { offset: 0, color: '#0eb1f4', alpha: 1 },
        { offset: 1, color: '#1e3a8a', alpha: 1 },
      ],
    },
    noiseOverlay: false,
    fit: 'fullHeight',
    mirrorX: false,
    usePsdMaskAsClip: Boolean(node.maskCanvas),
    defaultText: node.textMeta?.text || node.name,
    fontSizePx: node.textMeta?.fontSizePx || 72,
    fontFamily: 'MiSansVF',
    fontWeight: node.textMeta?.fontWeight || 700,
    textAlign: node.textMeta?.align || 'left',
    letterSpacingPx: node.textMeta?.letterSpacingPx || 0,
    lineHeight: node.textMeta?.lineHeight || 1.15,
    rotationDeg: 0,
    verticalText: Boolean(node.textMeta?.vertical),
    uppercase: false,
    maxWidthPx: bounds.w,
    textUseGradient: false,
    strokeWidthPx: 0,
    strokeColor: '#000000',
    knockout: false,
    autoRuleEnabled: false,
    autoRulePos: 'bottom',
    autoRuleGapPx: 14,
    autoRuleThicknessPx: 4,
    autoRuleExtraPx: 0,
    iconKind: 'faction',
    includeInWhiteInk: side === 'back',
    psdGroupName: side === 'back' ? '背面' : isText ? '文字层-白' : '人物层',
    acrylic3dSlot: side === 'back' ? 'back' : isText ? 'top' : 'mid',
  };
}

function buildLinearGradientCss(grad: AkmtGradientValue): string {
  if (grad.solidMode || grad.stops.length <= 1) return grad.stops[0]?.color || '#0eb1f4';
  return `linear-gradient(${grad.angleDeg + 180}deg, ${grad.stops
    .map((s) => `${s.color} ${Math.round(s.offset * 100)}%`)
    .join(', ')})`;
}

interface StudioHistorySnapshot {
  items: StudioLayerItem[];
  mappings: Record<string, LayerMapping>;
  selectedNodeId: string | null;
  vectorObjects: VectorObject[];
  selectedVectorIds: string[];
}

function cloneVectorObjects(objs: VectorObject[]): VectorObject[] {
  return JSON.parse(JSON.stringify(objs)) as VectorObject[];
}

function cloneCanvas(src: HTMLCanvasElement | null): HTMLCanvasElement | null {
  if (!src) return null;
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')!.drawImage(src, 0, 0);
  return c;
}

function cloneStudioSnapshot(
  items: StudioLayerItem[],
  mappings: Record<string, LayerMapping>,
  selectedNodeId: string | null,
  vectorObjects: VectorObject[] = [],
  selectedVectorIds: string[] = []
): StudioHistorySnapshot {
  const clonedItems: StudioLayerItem[] = items.map((it) => ({
    ...it,
    node: {
      ...it.node,
      canvas: cloneCanvas(it.node.canvas),
      originalCanvas: it.node.originalCanvas ? cloneCanvas(it.node.originalCanvas) : undefined,
      vectorElements: it.node.vectorElements
        ? it.node.vectorElements.map((el) => ({ ...el }))
        : undefined,
    },
  }));
  const clonedMappings: Record<string, LayerMapping> = {};
  for (const [k, m] of Object.entries(mappings)) {
    clonedMappings[k] = {
      ...m,
      bounds: { ...m.bounds },
      gradient: {
        ...m.gradient,
        stops: m.gradient.stops.map((s) => ({ ...s })),
      },
    };
  }
  return {
    items: clonedItems,
    mappings: clonedMappings,
    selectedNodeId,
    vectorObjects: cloneVectorObjects(vectorObjects),
    selectedVectorIds: [...selectedVectorIds],
  };
}

export interface StudioAppProps {
  active?: boolean;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  lang?: 'zh' | 'en';
  onToggleLang?: () => void;
  onSwitchToGenerator?: () => void;
  onSendAkmtToGenerator?: (name: string, bytes: Uint8Array) => void;
}

export default function App({
  active = true,
  theme: externalTheme,
  onToggleTheme,
  lang = 'zh',
  onToggleLang,
  onSwitchToGenerator,
  onSendAkmtToGenerator,
}: StudioAppProps = {}) {
  const activeRef = useRef(active);
  activeRef.current = active;
  const [items, setItems] = useState<StudioLayerItem[]>([]);
  const [docSize, setDocSize] = useState<{ w: number; h: number }>({ w: 1205, h: 2929 });
  const [mappings, setMappings] = useState<Record<string, LayerMapping>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // --- Illustrator-Class Editable Vector Scene State ---
  const [vectorObjects, setVectorObjects] = useState<VectorObject[]>([]);
  const [selectedVectorIds, setSelectedVectorIds] = useState<string[]>([]);
  const [hoveredVectorObjId, setHoveredVectorObjId] = useState<string | null>(null);
  const [selectedAnchor, setSelectedAnchor] = useState<AnchorSelection | null>(null);
  const [penDraft, setPenDraft] = useState<{
    subpath: VectorSubpath;
    cursor: Vec2 | null;
    closingHover: boolean;
  } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<VectorRect | null>(null);
  const [smartGuides, setSmartGuides] = useState<SmartGuideLine[]>([]);
  const [showRulers, setShowRulers] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [snapSmartGuides, setSnapSmartGuides] = useState<boolean>(true);
  const [artboardBgHex, setArtboardBgHex] = useState<string | null>(null);
  const [hasBlankArtboard, setHasBlankArtboard] = useState<boolean>(false);
  const [newArtboardOpen, setNewArtboardOpen] = useState<boolean>(false);
  const [leftPanelTab, setLeftPanelTab] = useState<'psd' | 'vector'>('psd');
  const [defaultFillColor, setDefaultFillColor] = useState<string>('#0eb1f4');
  const [defaultStrokeColor, setDefaultStrokeColor] = useState<string>('#ffffff');
  const [defaultHasFill, setDefaultHasFill] = useState<boolean>(true);
  const [defaultHasStroke, setDefaultHasStroke] = useState<boolean>(false);
  const [polygonSides, setPolygonSides] = useState<number>(6);
  const [polygonIsStar, setPolygonIsStar] = useState<boolean>(false);
  const [cursorDocPos, setCursorDocPos] = useState<Vec2 | null>(null);
  const [stageMetrics, setStageMetrics] = useState<{
    stageW: number;
    stageH: number;
    canvasLeft: number;
    canvasTop: number;
    cssW: number;
    cssH: number;
    pxPerDoc: number;
  }>({ stageW: 800, stageH: 600, canvasLeft: 100, canvasTop: 50, cssW: 360, cssH: 700, pxPerDoc: 0.3 });

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [testDrawerOpen, setTestDrawerOpen] = useState<boolean>(false);
  const [liveTestValues, setLiveTestValues] = useState<Record<string, string | AkmtGradientValue>>({});
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [inlineTextEdit, setInlineTextEdit] = useState<{
    kind: 'vector' | 'akmt';
    id: string;
    text: string;
    left: number;
    top: number;
    width: number;
  } | null>(null);

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const psdBaseCacheRef = useRef<HTMLCanvasElement | null>(null);
  const [psdCacheTick, setPsdCacheTick] = useState<number>(0);
  const scratchHitCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const vectorClipboardRef = useRef<VectorObject[]>([]);
  const vectorSeqRef = useRef<number>(1);
  const importVectorFileRef = useRef<HTMLInputElement | null>(null);
  const akmtGradDragRef = useRef<{ nodeId: string; bbox: CanvasRect; startPt: Vec2 } | null>(null);

  // Interactive vector drag refs
  const vecMoveDragRef = useRef<{
    startPt: Vec2;
    origObjs: Map<string, VectorObject>;
    origSelectionBox: VectorRect;
  } | null>(null);
  const vecScaleDragRef = useRef<{
    handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
    origBox: VectorRect;
    origObjs: Map<string, VectorObject>;
  } | null>(null);
  const vecRotateDragRef = useRef<{
    center: Vec2;
    startAngle: number;
    origAngles: Map<string, number>;
  } | null>(null);
  const vecCornerDragRef = useRef<{
    objId: string;
    box: VectorRect;
  } | null>(null);
  const vecAnchorDragRef = useRef<{
    objectId: string;
    subpathIndex: number;
    anchorIndex: number;
    part: 'anchor' | 'in' | 'out';
    origAnchor: { x: number; y: number; inHandle: Vec2 | null; outHandle: Vec2 | null };
  } | null>(null);
  const vecShapeDrawRef = useRef<{
    tool: 'rect' | 'ellipse' | 'polygon' | 'line';
    objId: string;
    startPt: Vec2;
  } | null>(null);
  const vecPenDragRef = useRef<{ anchorIndex: number } | null>(null);
  const vecGradientDragRef = useRef<{
    objId: string;
    bbox: VectorRect;
    mode: 'new' | 'stop';
    stopIndex?: number;
    startPt: Vec2;
  } | null>(null);
  const vecMarqueeStartRef = useRef<Vec2 | null>(null);

  const [pastStack, setPastStack] = useState<StudioHistorySnapshot[]>([]);
  const [futureStack, setFutureStack] = useState<StudioHistorySnapshot[]>([]);
  const lastEditSnapshotRef = useRef<{ key: string; time: number }>({ key: '', time: 0 });
  const liveStateRef = useRef<StudioHistorySnapshot>({
    items: [],
    mappings: {},
    selectedNodeId: null,
    vectorObjects: [],
    selectedVectorIds: [],
  });
  liveStateRef.current = { items, mappings, selectedNodeId, vectorObjects, selectedVectorIds };

  const recordHistory = (coalesceKey?: string) => {
    const now = Date.now();
    if (coalesceKey && lastEditSnapshotRef.current.key === coalesceKey && now - lastEditSnapshotRef.current.time < 600) {
      lastEditSnapshotRef.current.time = now;
      return;
    }
    lastEditSnapshotRef.current = { key: coalesceKey || '', time: now };
    const snap = cloneStudioSnapshot(
      liveStateRef.current.items,
      liveStateRef.current.mappings,
      liveStateRef.current.selectedNodeId,
      liveStateRef.current.vectorObjects,
      liveStateRef.current.selectedVectorIds
    );
    setPastStack((prev) => [...prev.slice(-24), snap]);
    setFutureStack([]);
  };

  const handleUndo = () => {
    setPastStack((prev) => {
      if (prev.length === 0) return prev;
      const target = prev[prev.length - 1];
      const curSnap = cloneStudioSnapshot(
        liveStateRef.current.items,
        liveStateRef.current.mappings,
        liveStateRef.current.selectedNodeId,
        liveStateRef.current.vectorObjects,
        liveStateRef.current.selectedVectorIds
      );
      setFutureStack((f) => [...f.slice(-24), curSnap]);
      setItems(target.items);
      setMappings(target.mappings);
      setSelectedNodeId(target.selectedNodeId);
      setVectorObjects(target.vectorObjects);
      setSelectedVectorIds(target.selectedVectorIds);
      setSelectedVecIds([]);
      setSelectedAnchor(null);
      return prev.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setFutureStack((prev) => {
      if (prev.length === 0) return prev;
      const target = prev[prev.length - 1];
      const curSnap = cloneStudioSnapshot(
        liveStateRef.current.items,
        liveStateRef.current.mappings,
        liveStateRef.current.selectedNodeId,
        liveStateRef.current.vectorObjects,
        liveStateRef.current.selectedVectorIds
      );
      setPastStack((p) => [...p.slice(-24), curSnap]);
      setItems(target.items);
      setMappings(target.mappings);
      setSelectedNodeId(target.selectedNodeId);
      setVectorObjects(target.vectorObjects);
      setSelectedVectorIds(target.selectedVectorIds);
      setSelectedVecIds([]);
      setSelectedAnchor(null);
      return prev.slice(0, -1);
    });
  };
  const [activeSide, setActiveSide] = useState<'front' | 'back'>('front');
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [internalTheme, setInternalTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('akmt-studio-theme') === 'light' ? 'light' : 'dark'
  );
  const theme = externalTheme ?? internalTheme;
  const toggleTheme = () => {
    if (onToggleTheme) onToggleTheme();
    else setInternalTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  };

  // Adobe Illustrator-style canvas zoom & pan
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [spacePressed, setSpacePressed] = useState<boolean>(false);
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [collapsedVecGroups, setCollapsedVecGroups] = useState<Record<string, boolean>>({});
  const [collapsedLayerGroups, setCollapsedLayerGroups] = useState<Record<string, boolean>>({});
  const [fontsReadyTick, setFontsReadyTick] = useState(0);

  useEffect(() => {
    const families = [
      '700 48px "MiSansVF"',
      '800 48px "GilroyExtraBold"',
      '700 48px "NovecentowideBold"',
      '700 48px "BebasNeueBold"',
      'ultra-condensed 800 48px "AcuminVariableConcept"',
      '400 48px "Northwell"',
      '700 48px "SourceHanSerifSCBold"',
    ];
    void Promise.allSettled(families.map((f) => document.fonts.load(f))).then(() => {
      setFontsReadyTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    if (externalTheme !== undefined) return;
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('akmt-studio-theme', theme);
  }, [theme, externalTheme]);

  const menuActionRef = useRef<(action: string) => void>(() => {});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRef.current) return;
      if (e.key === 'Alt') {
        e.preventDefault();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.key === 'Escape') {
        setPickingRuleForNodeId(null);
        setInlineTextEdit(null);
        setContextMenu(null);
        setShortcutsOpen(false);
        menuActionRef.current('pen-commit-or-cancel');
        return;
      }
      if (inInput) return;

      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;

      if (ctrl && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (ctrl && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      } else if (ctrl && key === 'c') {
        e.preventDefault();
        menuActionRef.current('vec-copy');
      } else if (ctrl && key === 'v') {
        e.preventDefault();
        menuActionRef.current('vec-paste');
      } else if (ctrl && key === 'd') {
        e.preventDefault();
        menuActionRef.current('vec-duplicate');
      } else if (ctrl && key === 'g' && !e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('vec-group');
      } else if (ctrl && key === 'g' && e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('vec-ungroup');
      } else if (ctrl && e.key === ']' && !e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('vec-bring-forward');
      } else if (ctrl && e.key === '[' && !e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('vec-send-backward');
      } else if (ctrl && e.key === '}' ) {
        e.preventDefault();
        menuActionRef.current('vec-bring-front');
      } else if (ctrl && e.key === '{') {
        e.preventDefault();
        menuActionRef.current('vec-send-back');
      } else if (ctrl && key === 'r') {
        e.preventDefault();
        setShowRulers((v) => !v);
      } else if (ctrl && e.key === "'") {
        e.preventDefault();
        setShowGrid((v) => !v);
      } else if (ctrl && key === 'u') {
        e.preventDefault();
        setSnapSmartGuides((v) => !v);
      } else if (ctrl && key === 'n') {
        e.preventDefault();
        setNewArtboardOpen(true);
      } else if (ctrl && key === '0') {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (ctrl && key === '1') {
        e.preventDefault();
        menuActionRef.current('zoom-100');
      } else if (!ctrl && (e.key === '?' || (e.shiftKey && e.key === '/'))) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (ctrl && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoom((z) => Math.min(8, +(z * 1.2).toFixed(2)));
      } else if (ctrl && e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(0.15, +(z / 1.2).toFixed(2)));
      } else if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
      } else if (e.key === 'Enter') {
        menuActionRef.current('pen-commit-or-cancel');
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        menuActionRef.current('vec-delete');
      } else if (!ctrl && e.shiftKey && key === 'x') {
        e.preventDefault();
        menuActionRef.current('swap-fill-stroke');
      } else if (!ctrl && !e.shiftKey && !e.altKey) {
        // Classic Adobe Illustrator single-key tool shortcuts
        if (key === 'v') setActiveTool('select');
        else if (key === 'a') setActiveTool('directSelect');
        else if (key === 'p') setActiveTool('pen');
        else if (key === 'm') setActiveTool('rect');
        else if (key === 'l') setActiveTool('ellipse');
        else if (key === 'y') setActiveTool('polygon');
        else if (e.key === '\\') setActiveTool('line');
        else if (key === 't') setActiveTool('text');
        else if (key === 'g') setActiveTool('gradient');
        else if (key === 'i') setActiveTool('eyedropper');
        else if (key === 's') setActiveTool('vectorPick');
        else if (key === 'k') setActiveTool('rectSplit');
        else if (key === 'h') setActiveTool('hand');
        else if (key === 'z') setActiveTool('zoom');
        else if (key === 'd') menuActionRef.current('reset-default-colors');
        else if (e.key === 'ArrowLeft') { e.preventDefault(); menuActionRef.current('nudge-left'); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); menuActionRef.current('nudge-right'); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); menuActionRef.current('nudge-up'); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); menuActionRef.current('nudge-down'); }
      } else if (!ctrl && e.shiftKey) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); menuActionRef.current('nudge-left-10'); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); menuActionRef.current('nudge-right-10'); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); menuActionRef.current('nudge-up-10'); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); menuActionRef.current('nudge-down-10'); }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!activeRef.current) return;
      if (e.key === 'Alt') e.preventDefault();
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    const unsubMenu = window.akmtDesktop?.onMenuAction?.((action) => {
      if (!activeRef.current) return;
      menuActionRef.current(action);
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      if (unsubMenu) unsubMenu();
    };
  }, []);

  // Split tool state
  const [pickedColor, setPickedColor] = useState<string>('#0eb1f4');
  const [colorTolerance, setColorTolerance] = useState<number>(32);
  const [selectionRect, setSelectionRect] = useState<CanvasRect | null>(null);
  const [selectedVecIds, setSelectedVecIds] = useState<string[]>([]);
  const [hoveredVecId, setHoveredVecId] = useState<string | null>(null);
  const [pickingRuleForNodeId, setPickingRuleForNodeId] = useState<string | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const boxDragRef = useRef<{ nodeId: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const boundDragRef = useRef<{ nodeId: string; vertical: boolean; align: 'left' | 'center' | 'right'; box: CanvasRect } | null>(null);
  const resizeDragRef = useRef<{ nodeId: string; edge: 'n' | 's' | 'w' | 'e'; startX: number; startY: number; orig: CanvasRect } | null>(null);

  // Template meta
  const [tplName, setTplName] = useState('自定义周边模板');
  const [tplAuthor, setTplAuthor] = useState('');
  const [thicknessMm, setThicknessMm] = useState<number>(4);
  const [cutlineMode, setCutlineMode] = useState<'preset' | 'rect'>('preset');
  const [cutlinePreset, setCutlinePreset] = useState<TemplateId>('ram');
  const [cornerRadiusPx, setCornerRadiusPx] = useState<number>(36);

  const mainPsdRef = useRef<HTMLInputElement | null>(null);
  const backPsdRef = useRef<HTMLInputElement | null>(null);
  const sidecarRef = useRef<HTMLInputElement | null>(null);
  const customFontRef = useRef<HTMLInputElement | null>(null);
  const [customFonts, setCustomFonts] = useState<Array<{ family: string; fileName: string; bytes: Uint8Array }>>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const docRefs = useRef<{ main: ParsedPsdDocument | null; back: ParsedPsdDocument | null }>({
    main: null,
    back: null,
  });
  const manualSeqRef = useRef(1);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3800);
  };

  const selectedItem = useMemo(
    () => items.find((it) => it.node.id === selectedNodeId) ?? null,
    [items, selectedNodeId]
  );
  const selectedMap = selectedNodeId ? mappings[selectedNodeId] ?? null : null;

  const visibleVectorElements = useMemo(
    () => (selectedItem?.node.vectorElements ?? []).filter((el) => !el.hidden),
    [selectedItem, items]
  );

  const allVectorElements = useMemo(
    () => selectedItem?.node.vectorElements ?? [],
    [selectedItem, items]
  );

  const groupedVectorElements = useMemo(() => {
    const map = new Map<string, VectorElement[]>();
    for (const el of allVectorElements) {
      const g = el.groupName || '图层 1';
      const arr = map.get(g) ?? [];
      arr.push(el);
      map.set(g, arr);
    }
    return Array.from(map.entries());
  }, [allVectorElements]);

  const rebuildCanvasFromHiddenVectors = (node: ParsedPsdLayerNode) => {
    if (!node.canvas && !node.originalCanvas) return;
    if (!node.originalCanvas && node.canvas) {
      node.originalCanvas = cloneCanvas(node.canvas);
    }
    if (!node.originalCanvas) return;
    const hiddenEls = (node.vectorElements ?? []).filter((e) => e.hidden);
    if (hiddenEls.length === 0) {
      node.canvas = cloneCanvas(node.originalCanvas);
    } else {
      node.canvas = eraseVectorElementsFromCanvas(
        node.originalCanvas,
        hiddenEls,
        node.vectorElements
      );
    }
    node.thumbUrl = makeLayerThumb(node.canvas);
  };

  const handleExtractAllNativeGradients = () => {
    const shadings = visibleVectorElements.filter((el) => el.kind === 'shading' && !el.locked);
    if (shadings.length === 0) {
      showToast('当前智能对象中没有未锁定的原生渐变块');
      return;
    }
    setSelectedVecIds(shadings.map((s) => s.id));
    setTimeout(() => {
      if (!selectedItem || !selectedMap || !selectedItem.node.canvas) return;
      recordHistory();
      const parentCanvas = selectedItem.node.canvas;
      const b = shadings[0].bbox;
      const sg = shadings[0].shadingGradient;
      const sampledGrad = sampleGradientFromCanvas(parentCanvas, b);
      const gradAngle = sg ? sg.angleDeg : sampledGrad.angleDeg;
      const gradStops =
        sg && sg.stops.length >= 2
          ? sg.stops.map((s) => ({ offset: s.offset, color: s.color, alpha: s.alpha ?? 1 }))
          : [
              { offset: 0, color: sampledGrad.startColor, alpha: 1 },
              { offset: 1, color: sampledGrad.endColor, alpha: 1 },
            ];
      const extractedCanvas = renderVectorElementsToCanvas(shadings, parentCanvas, docSize.w, docSize.h);
      selectedItem.node.canvas = eraseVectorElementsFromCanvas(
        parentCanvas,
        shadings,
        selectedItem.node.vectorElements
      );
      selectedItem.node.thumbUrl = makeLayerThumb(selectedItem.node.canvas);
      for (const el of shadings) el.hidden = true;
      const seq = manualSeqRef.current++;
      const newId = `vec-grad-${seq}`;
      const newNode: ParsedPsdLayerNode = {
        id: newId,
        name: `${selectedItem.node.name} · 原生渐变条`,
        isGroup: false,
        hidden: false,
        left: Math.max(0, Math.round(b.x)),
        top: Math.max(0, Math.round(b.y)),
        width: Math.max(4, Math.round(b.w)),
        height: Math.max(4, Math.round(b.h)),
        opacity: selectedItem.node.opacity,
        blendMode: selectedItem.node.blendMode,
        clipping: false,
        isSmartObject: false,
        hasPixelMask: false,
        hasVectorMask: false,
        canvas: extractedCanvas,
        maskCanvas: null,
        thumbUrl: makeLayerThumb(extractedCanvas),
        children: [],
      };
      setItems((prev) => {
        const idx = prev.findIndex((it) => it.node.id === selectedItem.node.id);
        const copy = [...prev];
        // Insert BELOW parent smart object so overlying white text & stripes stay on top
        copy.splice(Math.max(0, idx), 0, { node: newNode, groupPath: selectedItem.groupPath, sourceDoc: 'manual' });
        return copy;
      });
      setMappings((prev) => ({
        ...prev,
        [newId]: {
          ...selectedMap,
          nodeId: newId,
          bounds: { x: newNode.left, y: newNode.top, w: newNode.width, h: newNode.height },
          role: 'gradientFill',
          fieldKey: `grad_${seq}`,
          fieldLabel: '主题渐变条',
          colorHex: gradStops[0].color,
          gradient: {
            angleDeg: gradAngle,
            solidMode: false,
            stops: gradStops,
          },
        },
      }));
      setSelectedVecIds([]);
      setSelectedNodeId(newId);
      showToast(`已一键拆出 ${shadings.length} 个原生渐变块为可调渐变层`);
    }, 0);
  };

  // Clear vector selection when switching layers
  useEffect(() => {
    setSelectedVecIds([]);
    setHoveredVecId(null);
  }, [selectedNodeId]);

  const hitTestVectorElement = (docX: number, docY: number): VectorElement | null => {
    if (visibleVectorElements.length === 0) return null;
    if (!scratchHitCanvasRef.current) {
      const hc = document.createElement('canvas');
      hc.width = 1;
      hc.height = 1;
      scratchHitCanvasRef.current = hc;
    }
    const hctx = scratchHitCanvasRef.current.getContext('2d');
    const hits: VectorElement[] = [];

    for (const el of visibleVectorElements) {
      if (el.locked) continue;
      const pad = el.isStrokeOnly ? Math.max(6, el.strokeWidthPx || 6) : 3;
      const inBbox =
        docX >= el.bbox.x - pad &&
        docX <= el.bbox.x + el.bbox.w + pad &&
        docY >= el.bbox.y - pad &&
        docY <= el.bbox.y + el.bbox.h + pad;
      if (!inBbox) continue;

      if (el.kind === 'path' && el.path2d && hctx) {
        if (el.isStrokeOnly) {
          hctx.lineWidth = Math.max(10, el.strokeWidthPx || 4);
          if (hctx.isPointInStroke(el.path2d, docX, docY)) hits.push(el);
        } else if (hctx.isPointInPath(el.path2d, docX, docY, el.fillRule || 'nonzero')) {
          hits.push(el);
        }
      } else {
        hits.push(el);
      }
    }

    if (hits.length === 0) return null;
    // Prefer smallest bounding area so inner shapes inside larger backgrounds are always selectable
    hits.sort((a, b) => a.bbox.w * a.bbox.h - b.bbox.w * b.bbox.h);
    return hits[0];
  };

  const handleExtractVectorElements = (targetRole: 'gradientFill' | 'solidTint' | 'hide') => {
    if (!selectedItem || !selectedMap || !selectedItem.node.canvas) return;
    const chosen = visibleVectorElements.filter((el) => selectedVecIds.includes(el.id));
    if (chosen.length === 0) {
      showToast('请先在画布或列表中点选至少一个矢量元素');
      return;
    }
    recordHistory();

    const parentCanvas = selectedItem.node.canvas;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const el of chosen) {
      if (el.bbox.x < minX) minX = el.bbox.x;
      if (el.bbox.y < minY) minY = el.bbox.y;
      if (el.bbox.x + el.bbox.w > maxX) maxX = el.bbox.x + el.bbox.w;
      if (el.bbox.y + el.bbox.h > maxY) maxY = el.bbox.y + el.bbox.h;
    }
    const sg = chosen.find((c) => c.shadingGradient)?.shadingGradient;
    const sampledGrad = sampleGradientFromCanvas(parentCanvas, {
      x: Math.max(0, minX),
      y: Math.max(0, minY),
      w: Math.max(4, maxX - minX),
      h: Math.max(4, maxY - minY),
    });
    const gradAngle = sg ? sg.angleDeg : sampledGrad.angleDeg;
    const gradStops =
      sg && sg.stops.length >= 2
        ? sg.stops.map((s) => ({ offset: s.offset, color: s.color, alpha: s.alpha ?? 1 }))
        : [
            { offset: 0, color: sampledGrad.startColor, alpha: 1 },
            { offset: 1, color: sampledGrad.endColor, alpha: 1 },
          ];

    const extractedCanvas =
      targetRole === 'hide'
        ? null
        : renderVectorElementsToCanvas(chosen, parentCanvas, docSize.w, docSize.h);

    selectedItem.node.canvas = eraseVectorElementsFromCanvas(
      parentCanvas,
      chosen,
      selectedItem.node.vectorElements
    );
    selectedItem.node.thumbUrl = makeLayerThumb(selectedItem.node.canvas);
    for (const el of chosen) el.hidden = true;

    if (targetRole === 'hide' || !extractedCanvas) {
      setItems((prev) => [...prev]);
      setSelectedVecIds([]);
      showToast(`已从「${selectedItem.node.name}」隐藏 ${chosen.length} 个矢量元素`);
      return;
    }

    const seq = manualSeqRef.current++;
    const newId = `vec-extract-${seq}`;
    const baseColor = chosen[0].kind === 'shading'
      ? sampledGrad.startColor
      : (chosen[0].fillColor || chosen[0].strokeColor || sampledGrad.startColor);
    const newName =
      chosen.length === 1
        ? `${selectedItem.node.name} · ${chosen[0].label}`
        : `${selectedItem.node.name} · 矢量组(${chosen.length})`;

    const newNode: ParsedPsdLayerNode = {
      id: newId,
      name: newName,
      isGroup: false,
      hidden: false,
      left: Math.max(0, Math.round(minX)),
      top: Math.max(0, Math.round(minY)),
      width: Math.max(4, Math.round(maxX - minX)),
      height: Math.max(4, Math.round(maxY - minY)),
      opacity: selectedItem.node.opacity,
      blendMode: selectedItem.node.blendMode,
      clipping: false,
      isSmartObject: false,
      hasPixelMask: false,
      hasVectorMask: false,
      canvas: extractedCanvas,
      maskCanvas: null,
      thumbUrl: makeLayerThumb(extractedCanvas),
      children: [],
    };

    const newItem: StudioLayerItem = {
      node: newNode,
      groupPath: selectedItem.groupPath,
      sourceDoc: 'manual',
    };

    const insertBelow = chosen.some((c) => c.kind === 'shading');
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.node.id === selectedItem.node.id);
      const copy = [...prev];
      copy.splice(insertBelow ? Math.max(0, idx) : idx + 1, 0, newItem);
      return copy;
    });
    setMappings((prev) => ({
      ...prev,
      [newId]: {
        ...selectedMap,
        nodeId: newId,
        bounds: { x: newNode.left, y: newNode.top, w: newNode.width, h: newNode.height },
        role: targetRole,
        fieldKey: `${targetRole === 'gradientFill' ? 'grad' : 'color'}_${seq}`,
        fieldLabel: targetRole === 'gradientFill' ? `矢量渐变 ${seq}` : `矢量单色 ${seq}`,
        colorHex: baseColor,
        gradient: {
          angleDeg: gradAngle,
          solidMode: false,
          stops: gradStops,
        },
      },
    }));
    setSelectedVecIds([]);
    setSelectedNodeId(newId);
    showToast(`已拆出 ${chosen.length} 个矢量元素为独立${targetRole === 'gradientFill' ? '渐变' : '单色'}层`);
  };

  const computeObstacleAwareMaxWidth = (
    rect: CanvasRect,
    vertical: boolean,
    align: 'left' | 'center' | 'right',
    side: 'front' | 'back',
    excludeIds?: Set<string>
  ): number => {
    const SAFE_GAP = 24;
    const EDGE_MARGIN = 40;
    const obstacles: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (const it of items) {
      const m = mappings[it.node.id];
      if (!m || m.side !== side || !m.visible || m.role === 'ignore' || m.role === 'imageSlot') continue;
      if (!it.node.vectorElements) continue;
      for (const el of it.node.vectorElements) {
        if (el.hidden || el.locked || el.kind === 'text') continue;
        if (excludeIds?.has(el.id)) continue;
        // Skip tiny noise or full-artboard backgrounds
        if (el.bbox.w < 3 && el.bbox.h < 3) continue;
        if (el.bbox.w >= docSize.w * 0.92 && el.bbox.h >= docSize.h * 0.92) continue;
        // Skip thin horizontal underlines right beneath/above horizontal text
        if (!vertical && el.bbox.h <= 14 && el.bbox.y >= rect.y + rect.h - 20) continue;
        obstacles.push(el.bbox);
      }
    }

    if (vertical) {
      let limitY = docSize.h - EDGE_MARGIN;
      const startCheckY = rect.y + Math.min(rect.h * 0.65, 220);
      for (const ob of obstacles) {
        const horizOverlap = ob.x < rect.x + rect.w - 4 && ob.x + ob.w > rect.x + 4;
        if (horizOverlap && ob.y >= startCheckY) {
          limitY = Math.min(limitY, ob.y - SAFE_GAP);
        }
      }
      return Math.max(rect.h, Math.round(limitY - rect.y));
    }

    const vertOverlap = (ob: { x: number; y: number; w: number; h: number }) =>
      ob.y < rect.y + rect.h - 4 && ob.y + ob.h > rect.y + 4;

    if (align === 'right') {
      let limitLeft = EDGE_MARGIN;
      const startCheckX = rect.x + rect.w - Math.min(rect.w * 0.65, 220);
      for (const ob of obstacles) {
        if (vertOverlap(ob) && ob.x + ob.w <= startCheckX) {
          limitLeft = Math.max(limitLeft, ob.x + ob.w + SAFE_GAP);
        }
      }
      return Math.max(rect.w, Math.round(rect.x + rect.w - limitLeft));
    }

    if (align === 'center') {
      const cx = rect.x + rect.w / 2;
      let limitLeft = EDGE_MARGIN;
      let limitRight = docSize.w - EDGE_MARGIN;
      for (const ob of obstacles) {
        if (!vertOverlap(ob)) continue;
        if (ob.x + ob.w <= rect.x + 4) limitLeft = Math.max(limitLeft, ob.x + ob.w + SAFE_GAP);
        if (ob.x >= rect.x + rect.w - 4) limitRight = Math.min(limitRight, ob.x - SAFE_GAP);
      }
      const half = Math.min(cx - limitLeft, limitRight - cx);
      return Math.max(rect.w, Math.round(half * 2));
    }

    // Default: left-aligned horizontal text expanding rightward
    let limitRight = docSize.w - EDGE_MARGIN;
    const startCheckX = rect.x + Math.min(rect.w * 0.65, 220);
    for (const ob of obstacles) {
      if (vertOverlap(ob) && ob.x >= startCheckX) {
        limitRight = Math.min(limitRight, ob.x - SAFE_GAP);
      }
    }
    return Math.max(rect.w, Math.round(limitRight - rect.x));
  };

  const computeAutoRuleFromElement = (
    textRect: CanvasRect,
    fontSizePx: number,
    ruleEl: VectorElement
  ): Pick<LayerMapping, 'autoRuleEnabled' | 'autoRulePos' | 'autoRuleGapPx' | 'autoRuleThicknessPx' | 'autoRuleExtraPx' | 'autoRuleColor' | 'autoRuleBoundLabel'> => {
    const rb = ruleEl.bbox;
    const ruleColor = (ruleEl.isStrokeOnly ? ruleEl.strokeColor : ruleEl.fillColor) || '#ffffff';
    const isHoriz = rb.w >= rb.h;
    const baselineY = textRect.y + fontSizePx * 0.82;
    if (isHoriz) {
      const isBelow = rb.y + rb.h / 2 >= textRect.y + textRect.h / 2;
      const pos: 'bottom' | 'top' = isBelow ? 'bottom' : 'top';
      const thickness = Math.max(
        1,
        Math.round(ruleEl.isStrokeOnly && ruleEl.strokeWidthPx ? ruleEl.strokeWidthPx : rb.h)
      );
      const ruleTop = ruleEl.isStrokeOnly ? rb.y - thickness / 2 : rb.y;
      const ruleBottom = ruleEl.isStrokeOnly ? rb.y + thickness / 2 : rb.y + rb.h;
      const gap = isBelow
        ? Math.round(ruleTop - baselineY)
        : Math.round(baselineY - fontSizePx * 0.85 - ruleBottom);
      const extra = rb.w >= textRect.w ? Math.round((rb.w - textRect.w) / 2) : 0;
      return {
        autoRuleEnabled: true,
        autoRulePos: pos,
        autoRuleGapPx: gap,
        autoRuleThicknessPx: thickness,
        autoRuleExtraPx: extra,
        autoRuleColor: ruleColor,
        autoRuleBoundLabel: ruleEl.label,
      };
    } else {
      const isLeft = rb.x + rb.w / 2 < textRect.x + textRect.w / 2;
      const pos: 'left' | 'right' = isLeft ? 'left' : 'right';
      const thickness = Math.max(
        1,
        Math.round(ruleEl.isStrokeOnly && ruleEl.strokeWidthPx ? ruleEl.strokeWidthPx : rb.w)
      );
      const ruleLeft = ruleEl.isStrokeOnly ? rb.x - thickness / 2 : rb.x;
      const ruleRight = ruleEl.isStrokeOnly ? rb.x + thickness / 2 : rb.x + rb.w;
      const gap = isLeft
        ? Math.round(textRect.x - ruleRight)
        : Math.round(ruleLeft - (textRect.x + textRect.w));
      return {
        autoRuleEnabled: true,
        autoRulePos: pos,
        autoRuleGapPx: Math.max(0, gap),
        autoRuleThicknessPx: thickness,
        autoRuleExtraPx: 0,
        autoRuleColor: ruleColor,
        autoRuleBoundLabel: ruleEl.label,
      };
    }
  };

  const hitTestAnyVectorElementOnSide = (docX: number, docY: number): { item: StudioLayerItem; el: VectorElement } | null => {
    const hitCanvas = document.createElement('canvas');
    const hctx = hitCanvas.getContext('2d');
    const hits: Array<{ item: StudioLayerItem; el: VectorElement }> = [];
    for (const it of items) {
      const m = mappings[it.node.id];
      if (!m || m.side !== activeSide || !m.visible || !it.node.vectorElements) continue;
      for (const el of it.node.vectorElements) {
        if (el.hidden || el.locked || el.kind === 'text') continue;
        const pad = Math.max(8, el.strokeWidthPx || 8);
        const inBbox =
          docX >= el.bbox.x - pad &&
          docX <= el.bbox.x + el.bbox.w + pad &&
          docY >= el.bbox.y - pad &&
          docY <= el.bbox.y + el.bbox.h + pad;
        if (!inBbox) continue;
        if (el.kind === 'path' && el.path2d && hctx) {
          if (el.isStrokeOnly) {
            hctx.lineWidth = Math.max(14, el.strokeWidthPx || 8);
            if (hctx.isPointInStroke(el.path2d, docX, docY)) hits.push({ item: it, el });
          } else {
            hits.push({ item: it, el });
          }
        } else {
          hits.push({ item: it, el });
        }
      }
    }
    if (hits.length === 0) return null;
    hits.sort((a, b) => a.el.bbox.w * a.el.bbox.h - b.el.bbox.w * b.el.bbox.h);
    return hits[0];
  };

  const handleConvertVectorTextToDynamic = () => {
    if (!selectedItem || !selectedMap || !selectedItem.node.canvas) return;
    const textEls = visibleVectorElements.filter(
      (el) => selectedVecIds.includes(el.id) && el.kind === 'text'
    );
    if (textEls.length === 0) {
      showToast('请先点选一个带「文字」标记的矢量元素');
      return;
    }
    // Optional: if user Shift-selected 1 text + 1 decorative line path, auto-bind them together!
    const selectedRulePath =
      textEls.length === 1
        ? visibleVectorElements.find((el) => selectedVecIds.includes(el.id) && el.kind === 'path')
        : undefined;

    recordHistory();

    // Prefer exact PDF operator fillColor when parsed, falling back to canvas ink color sampling
    const sampledInkColors = new Map<string, string>();
    for (const el of textEls) {
      const pdfCol = el.fillColor && /^#[0-9a-f]{6}$/i.test(el.fillColor) ? el.fillColor : null;
      sampledInkColors.set(el.id, pdfCol || sampleTextInkColor(selectedItem.node.canvas, el.bbox));
    }

    const toErase = selectedRulePath ? [...textEls, selectedRulePath] : textEls;
    selectedItem.node.canvas = eraseVectorElementsFromCanvas(
      selectedItem.node.canvas,
      toErase,
      selectedItem.node.vectorElements
    );
    selectedItem.node.thumbUrl = makeLayerThumb(selectedItem.node.canvas);
    for (const el of toErase) el.hidden = true;

    const excludeIds = new Set(toErase.map((e) => e.id));
    const newItems: StudioLayerItem[] = [];
    const newMapPatch: Record<string, LayerMapping> = {};
    let lastId = selectedNodeId;

    for (const el of textEls) {
      const seq = manualSeqRef.current++;
      const newId = `vec-text-dyn-${seq}`;
      lastId = newId;
      const rect: CanvasRect = {
        x: Math.round(el.bbox.x),
        y: Math.round(el.bbox.y),
        w: Math.max(20, Math.round(el.bbox.w)),
        h: Math.max(20, Math.round(el.bbox.h)),
      };
      const node: ParsedPsdLayerNode = {
        id: newId,
        name: `动态文字 · ${el.text || seq}`,
        isGroup: false,
        hidden: false,
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        opacity: 1,
        blendMode: 'normal',
        clipping: false,
        isSmartObject: false,
        hasPixelMask: false,
        hasVectorMask: false,
        canvas: null,
        maskCanvas: null,
        thumbUrl: null,
        children: [],
      };
      const item: StudioLayerItem = { node, groupPath: selectedItem.groupPath, sourceDoc: 'manual' };
      newItems.push(item);
      const canvasMaxW = computeObstacleAwareMaxWidth(
        rect,
        Boolean(el.vertical),
        'left',
        selectedMap.side,
        excludeIds
      );
      const boundRulePatch = selectedRulePath
        ? computeAutoRuleFromElement(rect, el.fontSizePx || 48, selectedRulePath)
        : {};
      let initLetterSpacing = el.letterSpacingPx || 0;
      const initFontSize = el.fontSizePx || 48;
      const initFontFamily = el.fontFamily || 'MiSansVF';
      const initFontWeight = el.fontWeight || 700;
      const initFontStretch = el.fontStretch || 'normal';
      // Calibrate letter-spacing against the exact PDF advance width when TJ/Tc wasn't set
      if (initLetterSpacing === 0 && !el.unmappedText && el.text && Array.from(el.text).length >= 3) {
        const probe = document.createElement('canvas').getContext('2d');
        if (probe) {
          const sp = initFontStretch !== 'normal' ? `${initFontStretch} ` : '';
          probe.font = `${sp}${initFontWeight} ${initFontSize}px "${initFontFamily}", "MiSansVF", "Microsoft YaHei", sans-serif`;
          const measuredW = probe.measureText(el.text).width;
          const targetSpan = el.vertical ? rect.h : rect.w;
          const charGaps = Array.from(el.text).length - 1;
          if (measuredW > 0 && targetSpan > 0 && charGaps > 0) {
            const diffPerGap = (targetSpan - measuredW) / charGaps;
            if (Math.abs(diffPerGap) >= 0.8 && Math.abs(diffPerGap) <= initFontSize * 0.25) {
              initLetterSpacing = Math.round(diffPerGap);
            }
          }
        }
      }

      newMapPatch[newId] = {
        ...defaultMappingFor(item, seq, docSize.w, docSize.h),
        side: selectedMap.side,
        role: 'text',
        visible: true,
        bounds: rect,
        fieldKey: `text_${seq}`,
        fieldLabel: el.text?.slice(0, 14) || `文字 ${seq}`,
        defaultText: el.text || '',
        fontSizePx: initFontSize,
        fontFamily: initFontFamily,
        fontWeight: initFontWeight,
        fontStretch: initFontStretch,
        letterSpacingPx: initLetterSpacing,
        verticalText: Boolean(el.vertical),
        rotationDeg: el.rotationDeg || 0,
        maxWidthPx: canvasMaxW,
        colorHex: sampledInkColors.get(el.id) || '#ffffff',
        alterSuffixEnabled: Boolean(el.alterSuffixText),
        alterSuffixText: el.alterSuffixText || '',
        alterSuffixScale: el.alterSuffixScale ?? 0.61,
        alterSuffixGapPx: Math.round(initFontSize * 0.14),
        psdGroupName: selectedMap.side === 'back' ? '背面' : '文字层-白',
        acrylic3dSlot: selectedMap.side === 'back' ? 'back' : 'top',
        ...boundRulePatch,
      };
    }

    setItems((prev) => {
      const idx = prev.findIndex((it) => it.node.id === selectedItem.node.id);
      const copy = [...prev];
      copy.splice(Math.max(0, idx), 0, ...newItems);
      return copy;
    });
    setMappings((prev) => ({ ...prev, ...newMapPatch }));
    setSelectedVecIds([]);
    setSelectedNodeId(lastId);
    const hadUnmapped = textEls.some((t) => t.unmappedText);
    showToast(
      hadUnmapped
        ? '原 PDF 字体缺少文字编码（常见于 Acumin），已用占位字替代，请在右侧「测试/默认文本」直接输入（支持回车换行写异格名）'
        : selectedRulePath
          ? '已转为自适应文字并自动绑定所选装饰线（已避让画布右侧元素）'
          : `已将 ${textEls.length} 组矢量文字转为自适应文字（已自动避让画布元素）`
    );
  };

  const detectOpaqueBackdropColor = (src: HTMLCanvasElement, r: CanvasRect): string | null => {
    const ctx = src.getContext('2d');
    if (!ctx) return null;
    const pts: Array<[number, number]> = [
      [r.x + r.w + 6, r.y + Math.round(r.h * 0.25)],
      [r.x + r.w + 6, r.y + Math.round(r.h * 0.5)],
      [r.x + r.w + 6, r.y + Math.round(r.h * 0.75)],
      [r.x - 6, r.y + Math.round(r.h * 0.5)],
      [r.x + Math.round(r.w * 0.5), r.y - 6],
      [r.x + Math.round(r.w * 0.5), r.y + r.h + 6],
    ];
    let rs = 0, gs = 0, bs = 0, n = 0;
    for (const [px, py] of pts) {
      if (px < 0 || py < 0 || px >= src.width || py >= src.height) continue;
      const d = ctx.getImageData(px, py, 1, 1).data;
      if (d[3] > 220) {
        rs += d[0]; gs += d[1]; bs += d[2]; n++;
      }
    }
    if (n < 2) return null;
    const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${hex(rs / n)}${hex(gs / n)}${hex(bs / n)}`;
  };

  const handleAutoScanBarcode = () => {
    if (!selectedItem || visibleVectorElements.length === 0) {
      showToast('请先选中带矢量元素的智能对象图层');
      return;
    }
    const clusters = autoDetectBarcodeClusters(visibleVectorElements);
    if (clusters.length === 0) {
      showToast('未自动检测到高置信度条形码集群，可手动点选单根条纹或用「框选转条码」');
      return;
    }
    const best = clusters[0];
    setActiveTool('vectorPick');
    setSelectedVecIds(best.bars.map((b) => b.id));
    showToast(
      `自动扫到 ${clusters.length} 组条码（首选 ${best.bars.length} 根条纹，置信度 ${Math.round(best.confidence * 100)}%），核对高亮无误后点「转为动态条码」`
    );
  };

  const handleConvertVectorToBarcode = () => {
    if (!selectedItem || !selectedMap || !selectedItem.node.canvas) return;
    const chosenPaths = visibleVectorElements.filter(
      (el) => selectedVecIds.includes(el.id) && el.kind === 'path'
    );
    if (chosenPaths.length === 0) {
      showToast('请先在画布点选条形码里的任意一根条纹');
      return;
    }

    // 2-step visual confirmation using high-precision barcodeDetector
    let bars = chosenPaths;
    if (chosenPaths.length === 1) {
      const cluster = clusterBarcodeBarsFromSeed(chosenPaths[0], visibleVectorElements);
      if (cluster && cluster.bars.length >= 4) {
        setSelectedVecIds(cluster.bars.map((c) => c.id));
        showToast(
          `已精准预选 ${cluster.bars.length} 根条码条纹（置信度 ${Math.round(cluster.confidence * 100)}%，可 Shift 增减后再次点击「转为动态条码」确认）`
        );
        return;
      }
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const el of bars) {
      if (el.bbox.x < minX) minX = el.bbox.x;
      if (el.bbox.y < minY) minY = el.bbox.y;
      if (el.bbox.x + el.bbox.w > maxX) maxX = el.bbox.x + el.bbox.w;
      if (el.bbox.y + el.bbox.h > maxY) maxY = el.bbox.y + el.bbox.h;
    }
    const rect: CanvasRect = {
      x: Math.max(0, Math.round(minX)),
      y: Math.max(0, Math.round(minY)),
      w: Math.max(20, Math.round(maxX - minX)),
      h: Math.max(20, Math.round(maxY - minY)),
    };
    const orientation: 'horizontal' | 'vertical' = rect.h > rect.w ? 'vertical' : 'horizontal';
    const inkColor =
      (bars[0].isStrokeOnly ? bars[0].strokeColor : bars[0].fillColor) ||
      sampleTextInkColor(selectedItem.node.canvas, rect) ||
      '#000000';

    recordHistory();
    if (!selectedItem.node.originalCanvas) {
      selectedItem.node.originalCanvas = cloneCanvas(selectedItem.node.canvas);
    }
    const backdropHex = detectOpaqueBackdropColor(selectedItem.node.canvas, rect);
    if (backdropHex) {
      const patched = cloneCanvas(selectedItem.node.canvas)!;
      const pctx = patched.getContext('2d')!;
      pctx.save();
      pctx.fillStyle = backdropHex;
      for (const el of bars) {
        pctx.fillRect(el.bbox.x - 1, el.bbox.y - 1, el.bbox.w + 2, el.bbox.h + 2);
      }
      pctx.restore();
      selectedItem.node.canvas = patched;
    } else {
      selectedItem.node.canvas = eraseVectorElementsFromCanvas(
        selectedItem.node.canvas,
        bars,
        selectedItem.node.vectorElements
      );
    }
    selectedItem.node.thumbUrl = makeLayerThumb(selectedItem.node.canvas);
    for (const el of bars) el.hidden = true;

    const seq = manualSeqRef.current++;
    const newId = `vec-barcode-${seq}`;
    const node: ParsedPsdLayerNode = {
      id: newId,
      name: `动态条形码 · ${orientation === 'vertical' ? '纵向' : '横向'}`,
      isGroup: false,
      hidden: false,
      left: rect.x,
      top: rect.y,
      width: rect.w,
      height: rect.h,
      opacity: 1,
      blendMode: 'normal',
      clipping: false,
      isSmartObject: false,
      hasPixelMask: false,
      hasVectorMask: false,
      canvas: null,
      maskCanvas: null,
      thumbUrl: null,
      children: [],
    };
    const item: StudioLayerItem = { node, groupPath: selectedItem.groupPath, sourceDoc: 'manual' };

    const linkedTextEntry = Object.values(mappings).find(
      (m) => m.role === 'text' && /[A-Z0-9-]{4,}/i.test(m.defaultText) && m.defaultText.length <= 28
    );

    setItems((prev) => {
      const idx = prev.findIndex((it) => it.node.id === selectedItem.node.id);
      const copy = [...prev];
      // Insert ABOVE parent smart object so the dynamic barcode renders cleanly on top of the restored strip
      copy.splice(idx + 1, 0, item);
      return copy;
    });
    setMappings((prev) => ({
      ...prev,
      [newId]: {
        ...defaultMappingFor(item, seq, docSize.w, docSize.h),
        side: selectedMap.side,
        role: 'barcode',
        visible: true,
        bounds: rect,
        fieldKey: linkedTextEntry ? linkedTextEntry.fieldKey : `barcode_${seq}`,
        fieldLabel: linkedTextEntry ? linkedTextEntry.fieldLabel : '条形码内容',
        defaultText: linkedTextEntry ? linkedTextEntry.defaultText : 'ARKNIGHTS - RHODES',
        colorHex: inkColor,
        barcodeFormat: 'code128',
        barcodeOrientation: orientation,
        barcodeFitMode: 'adaptive',
        psdGroupName: selectedMap.side === 'back' ? '背面' : '条码层',
        acrylic3dSlot: selectedMap.side === 'back' ? 'back' : 'top',
      },
    }));
    setSelectedVecIds([]);
    setSelectedNodeId(newId);
    showToast(
      `已自动聚合 ${bars.length} 根条纹转为自适应动态条形码（${orientation === 'vertical' ? '纵向' : '横向'}，${inkColor}）`
    );
  };

  const handleRectToBarcode = () => {
    if (!selectedItem || !selectedMap || !selectedItem.node.canvas || !selectionRect) {
      showToast('请先在画布上框选旧条形码区域');
      return;
    }
    const rect: CanvasRect = {
      x: Math.round(selectionRect.x),
      y: Math.round(selectionRect.y),
      w: Math.max(20, Math.round(selectionRect.w)),
      h: Math.max(20, Math.round(selectionRect.h)),
    };
    const inkColor = sampleTextInkColor(selectedItem.node.canvas, rect);
    const orientation: 'horizontal' | 'vertical' = rect.h > rect.w ? 'vertical' : 'horizontal';
    recordHistory();
    const backdropHex = detectOpaqueBackdropColor(selectedItem.node.canvas, rect);
    if (backdropHex) {
      const patched = cloneCanvas(selectedItem.node.canvas)!;
      const pctx = patched.getContext('2d')!;
      pctx.fillStyle = backdropHex;
      pctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      selectedItem.node.canvas = patched;
    } else {
      selectedItem.node.canvas = eraseRectFromCanvas(selectedItem.node.canvas, rect);
    }
    selectedItem.node.thumbUrl = makeLayerThumb(selectedItem.node.canvas);
    const seq = manualSeqRef.current++;
    const newId = `rect-barcode-${seq}`;
    const node: ParsedPsdLayerNode = {
      id: newId,
      name: `动态条形码 · ${orientation === 'vertical' ? '纵向' : '横向'}`,
      isGroup: false,
      hidden: false,
      left: rect.x,
      top: rect.y,
      width: rect.w,
      height: rect.h,
      opacity: 1,
      blendMode: 'normal',
      clipping: false,
      isSmartObject: false,
      hasPixelMask: false,
      hasVectorMask: false,
      canvas: null,
      maskCanvas: null,
      thumbUrl: null,
      children: [],
    };
    const item: StudioLayerItem = { node, groupPath: selectedItem.groupPath, sourceDoc: 'manual' };
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.node.id === selectedItem.node.id);
      const copy = [...prev];
      // Insert ABOVE parent smart object so the dynamic barcode renders cleanly on top of the restored strip
      copy.splice(idx + 1, 0, item);
      return copy;
    });
    setMappings((prev) => ({
      ...prev,
      [newId]: {
        ...defaultMappingFor(item, seq, docSize.w, docSize.h),
        side: selectedMap.side,
        role: 'barcode',
        visible: true,
        bounds: rect,
        fieldKey: `barcode_${seq}`,
        fieldLabel: '条形码内容',
        defaultText: 'ARKNIGHTS - RHODES',
        colorHex: inkColor,
        barcodeFormat: 'code128',
        barcodeOrientation: orientation,
        barcodeFitMode: 'adaptive',
        psdGroupName: selectedMap.side === 'back' ? '背面' : '条码层',
        acrylic3dSlot: selectedMap.side === 'back' ? 'back' : 'top',
      },
    }));
    setSelectionRect(null);
    setSelectedNodeId(newId);
    setActiveTool('select');
    showToast('已挖空框选区域并生成自适应动态条形码');
  };

  const updateMapping = (nodeId: string, patch: Partial<LayerMapping>) => {
    recordHistory(`map:${nodeId}:${Object.keys(patch).join(',')}`);
    setMappings((prev) => {
      const cur = prev[nodeId];
      if (!cur) return prev;
      return { ...prev, [nodeId]: { ...cur, ...patch } };
    });
  };

  const handleLoadPsd = async (file: File, target: 'main' | 'back') => {
    setBusyMsg(`正在解析 ${file.name}…`);
    try {
      const parsed = await parseFullPsdDocument(file);
      if (target === 'back') {
        const prefix = (nodes: ParsedPsdLayerNode[]) => {
          for (const n of nodes) {
            n.id = `back-${n.id}`;
            if (n.children.length) prefix(n.children);
          }
        };
        prefix(parsed.layers);
        docRefs.current.back = parsed;
      } else {
        docRefs.current.main = parsed;
        setDocSize({ w: parsed.width, h: parsed.height });
        setTplName(file.name.replace(/\.psd$/i, ''));
        if (Math.abs(parsed.width - 1205) <= 10 && Math.abs(parsed.height - 2929) <= 10) {
          setCutlinePreset('ram');
          setThicknessMm(4);
        } else if (Math.abs(parsed.width - 1275) <= 10 && Math.abs(parsed.height - 2457) <= 10) {
          setCutlinePreset('pass1');
          setThicknessMm(4);
        } else if (Math.abs(parsed.width - 1984) <= 10 && Math.abs(parsed.height - 1276) <= 10) {
          setCutlinePreset('card');
          setThicknessMm(2);
        } else {
          setCutlineMode('rect');
        }
      }

      const flat = flattenDoc(parsed.layers, target);
      setItems((prev) => {
        const kept = prev.filter((it) => it.sourceDoc !== target);
        return [...kept, ...flat];
      });
      setMappings((prev) => {
        const next = { ...prev };
        flat.forEach((it, idx) => {
          next[it.node.id] = defaultMappingFor(it, idx, parsed.width, parsed.height);
        });
        return next;
      });
      if (flat.length > 0) {
        setSelectedNodeId(flat[flat.length - 1].node.id);
      }
      showToast(
        `已解析 ${file.name}（${parsed.width}×${parsed.height} · ${parsed.bitsPerChannel}-bit · ${flat.length} 图层）`
      );
    } catch (err) {
      showToast(`PSD 解析失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleLoadSidecars = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    if (!docRefs.current.main && !docRefs.current.back) {
      showToast('请先拖入 PSD 文件，再匹配同名 .ai / .svg 文件');
      return;
    }
    setBusyMsg(`正在 600 DPI 渲染并匹配 ${arr.length} 个矢量文件…`);
    try {
      const matchedAll: string[] = [];
      let remaining = arr;
      if (docRefs.current.main) {
        const res = await matchSidecarVectorFiles(docRefs.current.main, remaining);
        matchedAll.push(...res.matched);
        remaining = remaining.filter((f) => res.unmatched.includes(f.name));
      }
      if (docRefs.current.back && remaining.length > 0) {
        const res = await matchSidecarVectorFiles(docRefs.current.back, remaining);
        matchedAll.push(...res.matched);
      }
      setItems((prev) => [...prev]);
      if (matchedAll.length > 0) {
        showToast(`已匹配 ${matchedAll.length} 个矢量文件：${matchedAll.join('、')}`);
      } else {
        showToast('未找到与 PSD 图层同名的 .ai / .svg 文件');
      }
    } catch (err) {
      showToast(`矢量渲染失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleImportStandaloneVector = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setBusyMsg(`正在解析 ${arr.length} 个矢量文件…`);
    try {
      const imported: VectorObject[] = [];
      let nextW = docSize.w;
      let nextH = docSize.h;
      const isFresh = items.length === 0 && vectorObjects.length === 0 && !hasBlankArtboard;

      for (const f of arr) {
        const lower = f.name.toLowerCase();
        if (lower.endsWith('.svg')) {
          const text = await f.text();
          const parsed = parseSvgToVectorScene(text, activeSide);
          if (isFresh && imported.length === 0) {
            nextW = Math.max(64, Math.min(8000, parsed.width));
            nextH = Math.max(64, Math.min(8000, parsed.height));
            setDocSize({ w: nextW, h: nextH });
            setTplName(f.name.replace(/\.svg$/i, ''));
          }
          imported.push(...parsed.objects);
        } else if (lower.endsWith('.ai') || lower.endsWith('.pdf')) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          // Read real PDF/AI page dimensions so standalone imports preserve exact aspect ratio at 600 DPI!
          if (isFresh && imported.length === 0) {
            const pageInfo = await getPdfPageSize(bytes);
            if (pageInfo && pageInfo.widthPt > 1 && pageInfo.heightPt > 1) {
              const scale600 = 600 / 72;
              let w600 = Math.round(pageInfo.widthPt * scale600);
              let h600 = Math.round(pageInfo.heightPt * scale600);
              const maxSide = Math.max(w600, h600);
              if (maxSide > 4000) {
                const down = 4000 / maxSide;
                w600 = Math.round(w600 * down);
                h600 = Math.round(h600 * down);
              }
              nextW = Math.max(64, w600);
              nextH = Math.max(64, h600);
              setDocSize({ w: nextW, h: nextH });
            }
            setTplName(f.name.replace(/\.(ai|pdf)$/i, ''));
          }
          const els = await parsePdfVectorElements(bytes, {
            left: 0,
            top: 0,
            width: nextW,
            height: nextH,
          });
          for (const el of els) {
            imported.push(convertSmartVectorElementToVectorObject(el, null, activeSide));
          }
        }
      }

      if (imported.length > 0) {
        recordHistory();
        setVectorObjects((prev) => [...prev, ...imported]);
        setSelectedVectorIds(imported.slice(-1).map((o) => o.id));
        setSelectedNodeId(null);
        setHasBlankArtboard(true);
        setLeftPanelTab('vector');
        setActiveTool('select');
        showToast(`已导入 ${imported.length} 个可编辑矢量对象（可用 V 选择 / A 编辑锚点 / G 拉渐变）`);
      } else {
        showToast('未能从矢量文件中解析出有效路径或文字');
      }
    } catch (err) {
      showToast(`矢量导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleDropFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    const psds = arr.filter((f) => f.name.toLowerCase().endsWith('.psd'));
    const vectors = arr.filter((f) => /\.(ai|svg|pdf)$/i.test(f.name));
    for (let i = 0; i < psds.length; i++) {
      await handleLoadPsd(psds[i], i === 0 && !docRefs.current.main ? 'main' : psds.length > 1 ? 'back' : 'main');
    }
    if (vectors.length > 0) {
      if (docRefs.current.main || docRefs.current.back) {
        await handleLoadSidecars(vectors);
      } else {
        await handleImportStandaloneVector(vectors);
      }
    }
  };

  // --- Illustrator-Style Vector Scene Operations ---
  const selectedVectorObjects = useMemo(
    () => vectorObjects.filter((o) => selectedVectorIds.includes(o.id)),
    [vectorObjects, selectedVectorIds]
  );

  const selectedVectorBBox = useMemo(
    () => getSelectionBBox(selectedVectorObjects),
    [selectedVectorObjects]
  );

  const allFontOptions = useMemo(() => {
    const customOpts = customFonts.map((cf) => ({ value: cf.family, label: `${cf.family}（自定义）` }));
    return [...customOpts, ...FONT_OPTIONS];
  }, [customFonts]);

  const handleCreateBlankArtboard = (opts: { name: string; width: number; height: number; bgHex: string | null }) => {
    recordHistory();
    setDocSize({ w: opts.width, h: opts.height });
    setTplName(opts.name);
    setArtboardBgHex(opts.bgHex);
    // Ensure default stroke color has strong contrast against the artboard background
    if (opts.bgHex) {
      const hex = opts.bgHex.replace('#', '');
      if (hex.length === 6) {
        const lum = 0.299 * parseInt(hex.slice(0, 2), 16) + 0.587 * parseInt(hex.slice(2, 4), 16) + 0.114 * parseInt(hex.slice(4, 6), 16);
        setDefaultStrokeColor(lum > 140 ? '#0f172a' : '#ffffff');
      }
    }
    setHasBlankArtboard(true);
    setLeftPanelTab('vector');
    setZoom(1);
    setPan({ x: 0, y: 0 });
    showToast(`已创建 ${opts.width}×${opts.height} 矢量画板「${opts.name}」`);
  };

  const handleConvertSmartObjectToEditableVectors = (onlySelected: boolean) => {
    if (!selectedItem || !selectedMap || !selectedItem.node.vectorElements) {
      showToast('请先选中带矢量元素的智能对象图层');
      return;
    }
    const targetEls = onlySelected
      ? visibleVectorElements.filter((e) => selectedVecIds.includes(e.id))
      : visibleVectorElements.filter((e) => !e.locked);
    if (targetEls.length === 0) {
      showToast(onlySelected ? '请先在画布或列表勾选要转为可编辑矢量的元素' : '当前智能对象中没有可转换的未锁定矢量元素');
      return;
    }
    recordHistory();
    const parentCanvas = selectedItem.node.canvas;
    const created: VectorObject[] = targetEls.map((el) =>
      convertSmartVectorElementToVectorObject(el, parentCanvas, selectedMap.side)
    );
    if (parentCanvas) {
      if (!selectedItem.node.originalCanvas) {
        selectedItem.node.originalCanvas = cloneCanvas(parentCanvas);
      }
      for (const el of targetEls) el.hidden = true;
      rebuildCanvasFromHiddenVectors(selectedItem.node);
      setItems((prev) => [...prev]);
    }
    setVectorObjects((prev) => [...prev, ...created]);
    setSelectedVectorIds(created.map((c) => c.id));
    setSelectedVecIds([]);
    setLeftPanelTab('vector');
    setActiveTool('select');
    showToast(`已将 ${created.length} 个元素转为可编辑贝塞尔矢量（可用 A 直接编辑锚点 / G 拉渐变 / 布尔运算）`);
  };

  const commitPenDraft = (forceClose = false) => {
    if (!penDraft) return;
    const sp = penDraft.subpath;
    if (sp.anchors.length >= 2) {
      recordHistory();
      const id = `vec-pen-${vectorSeqRef.current++}`;
      const newObj: VectorPathObject = {
        id,
        name: `钢笔路径 #${vectorSeqRef.current - 1}`,
        side: activeSide,
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'source-over',
        rotationDeg: 0,
        fill: forceClose && defaultHasFill ? { type: 'solid', color: defaultFillColor, alpha: 1 } : { type: 'none' },
        stroke:
          !forceClose || defaultHasStroke
            ? createDefaultStroke(Math.max(2, 4), defaultStrokeColor)
            : createDefaultStroke(0),
        fillRule: 'nonzero',
        groupId: null,
        kind: 'path',
        subpaths: [{ closed: forceClose || sp.closed, anchors: sp.anchors }],
      };
      setVectorObjects((prev) => [...prev, newObj]);
      setSelectedVectorIds([id]);
      setSelectedNodeId(null);
      setLeftPanelTab('vector');
    }
    setPenDraft(null);
    vecPenDragRef.current = null;
  };

  const handleUpdateVectorObject = (id: string, patch: Partial<VectorObject>) => {
    recordHistory(`vec-upd:${id}:${Object.keys(patch).join(',')}`);
    setVectorObjects((prev) =>
      prev.map((o) => (o.id === id ? ({ ...o, ...patch } as VectorObject) : o))
    );
  };

  const handleUpdateSelectedVectorBounds = (nextBox: VectorRect) => {
    if (!selectedVectorBBox || selectedVectorIds.length === 0) return;
    recordHistory(`vec-bounds:${selectedVectorIds.join(',')}`);
    const idSet = new Set(selectedVectorIds);
    setVectorObjects((prev) =>
      prev.map((o) => (idSet.has(o.id) ? scaleObjectInBox(o, selectedVectorBBox, nextBox) : o))
    );
  };

  const handleVectorAlign = (mode: AlignMode, toArtboard: boolean) => {
    if (selectedVectorIds.length === 0) return;
    recordHistory();
    setVectorObjects((prev) => alignObjects(prev, new Set(selectedVectorIds), mode, docSize, toArtboard));
  };

  const handleVectorFlip = (axis: 'h' | 'v') => {
    if (!selectedVectorBBox || selectedVectorIds.length === 0) return;
    recordHistory();
    const pivot = {
      x: selectedVectorBBox.x + selectedVectorBBox.w / 2,
      y: selectedVectorBBox.y + selectedVectorBBox.h / 2,
    };
    const idSet = new Set(selectedVectorIds);
    setVectorObjects((prev) => prev.map((o) => (idSet.has(o.id) ? flipObject(o, axis, pivot) : o)));
  };

  const handleVectorBoolean = (op: BooleanOp) => {
    if (selectedVectorObjects.length < 2) {
      showToast('请先按住 Shift 选中至少 2 个矢量图形再执行路径查找器');
      return;
    }
    const resultSubpaths = booleanOperateObjects(selectedVectorObjects, op, shapeToSubpaths);
    if (!resultSubpaths) return;
    if (resultSubpaths.length === 0) {
      showToast('布尔运算结果为空区域');
      return;
    }
    recordHistory();
    const base = selectedVectorObjects[0];
    const idSet = new Set(selectedVectorIds);
    const opLabels: Record<BooleanOp, string> = {
      unite: '联集',
      subtract: '减去顶层',
      intersect: '交集',
      exclude: '差集',
    };
    const newId = `vec-bool-${vectorSeqRef.current++}`;
    const merged: VectorPathObject = {
      ...base,
      id: newId,
      name: `布尔·${opLabels[op]} #${vectorSeqRef.current - 1}`,
      rotationDeg: 0,
      fillRule: 'evenodd',
      kind: 'path',
      subpaths: resultSubpaths,
    };
    setVectorObjects((prev) => {
      const insertAt = prev.findIndex((o) => idSet.has(o.id));
      const kept = prev.filter((o) => !idSet.has(o.id));
      kept.splice(Math.max(0, insertAt), 0, merged);
      return kept;
    });
    setSelectedVectorIds([newId]);
    showToast(`已完成路径查找器「${opLabels[op]}」`);
  };

  const handleVectorConvertToPath = () => {
    if (selectedVectorIds.length === 0) return;
    recordHistory();
    const idSet = new Set(selectedVectorIds);
    setVectorObjects((prev) =>
      prev.map((o) => (idSet.has(o.id) && o.kind !== 'path' ? convertObjectToPath(o) : o))
    );
    showToast('已将所选对象转为可编辑贝塞尔路径（按 A 直接编辑锚点）');
  };

  const handleVectorGroup = () => {
    if (selectedVectorIds.length < 2) return;
    recordHistory();
    const gid = `grp-${Date.now().toString(36).slice(-5)}`;
    const idSet = new Set(selectedVectorIds);
    setVectorObjects((prev) => prev.map((o) => (idSet.has(o.id) ? { ...o, groupId: gid } : o)));
    showToast(`已将 ${selectedVectorIds.length} 个对象编组`);
  };

  const handleVectorUngroup = () => {
    if (selectedVectorIds.length === 0) return;
    recordHistory();
    const idSet = new Set(selectedVectorIds);
    setVectorObjects((prev) => prev.map((o) => (idSet.has(o.id) ? { ...o, groupId: null } : o)));
    showToast('已取消编组');
  };

  const handleVectorArrange = (dir: 'front' | 'forward' | 'backward' | 'back') => {
    if (selectedVectorIds.length === 0) return;
    recordHistory();
    const idSet = new Set(selectedVectorIds);
    setVectorObjects((prev) => {
      const arr = [...prev];
      if (dir === 'front') {
        return [...arr.filter((o) => !idSet.has(o.id)), ...arr.filter((o) => idSet.has(o.id))];
      }
      if (dir === 'back') {
        return [...arr.filter((o) => idSet.has(o.id)), ...arr.filter((o) => !idSet.has(o.id))];
      }
      if (dir === 'forward') {
        for (let i = arr.length - 2; i >= 0; i--) {
          if (idSet.has(arr[i].id) && !idSet.has(arr[i + 1].id)) {
            [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
          }
        }
        return arr;
      }
      for (let i = 1; i < arr.length; i++) {
        if (idSet.has(arr[i].id) && !idSet.has(arr[i - 1].id)) {
          [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]];
        }
      }
      return arr;
    });
  };

  const handleVectorDelete = () => {
    if (activeTool === 'directSelect' && selectedAnchor) {
      handleDeleteSelectedAnchor();
      return;
    }
    if (selectedVectorIds.length === 0) return;
    recordHistory();
    const idSet = new Set(selectedVectorIds);
    setVectorObjects((prev) => prev.filter((o) => !idSet.has(o.id)));
    setSelectedVectorIds([]);
    setSelectedAnchor(null);
  };

  const handleVectorCopy = () => {
    if (selectedVectorObjects.length === 0) return;
    vectorClipboardRef.current = cloneVectorObjects(selectedVectorObjects);
    showToast(`已复制 ${selectedVectorObjects.length} 个矢量对象`);
  };

  const handleVectorPaste = () => {
    if (vectorClipboardRef.current.length === 0) return;
    recordHistory();
    const pasted = cloneVectorObjects(vectorClipboardRef.current).map((o) => {
      const moved = translateObject(o, 24, 24);
      return {
        ...moved,
        id: `vec-copy-${vectorSeqRef.current++}`,
        side: activeSide,
      };
    });
    setVectorObjects((prev) => [...prev, ...pasted]);
    setSelectedVectorIds(pasted.map((o) => o.id));
    setLeftPanelTab('vector');
  };

  const handleVectorDuplicate = () => {
    if (selectedVectorObjects.length === 0) return;
    recordHistory();
    const dupes = cloneVectorObjects(selectedVectorObjects).map((o) => {
      const moved = translateObject(o, 24, 24);
      return { ...moved, id: `vec-dup-${vectorSeqRef.current++}` };
    });
    setVectorObjects((prev) => [...prev, ...dupes]);
    setSelectedVectorIds(dupes.map((o) => o.id));
  };

  const handleVectorNudge = (dx: number, dy: number) => {
    if (selectedVectorIds.length === 0) return;
    recordHistory(`nudge:${selectedVectorIds.join(',')}`);
    const idSet = new Set(selectedVectorIds);
    setVectorObjects((prev) => prev.map((o) => (idSet.has(o.id) ? translateObject(o, dx, dy) : o)));
  };

  const handleToggleSelectedAnchorType = () => {
    if (!selectedAnchor) return;
    recordHistory();
    setVectorObjects((prev) =>
      prev.map((o) => {
        if (o.id !== selectedAnchor.objectId || o.kind !== 'path') return o;
        const nextSubs = o.subpaths.map((sp, si) => {
          if (si !== selectedAnchor.subpathIndex) return sp;
          const n = sp.anchors.length;
          const idx = selectedAnchor.anchorIndex;
          const prevA = idx > 0 ? sp.anchors[idx - 1] : sp.closed ? sp.anchors[n - 1] : null;
          const nextA = idx + 1 < n ? sp.anchors[idx + 1] : sp.closed ? sp.anchors[0] : null;
          const nextAnchors = sp.anchors.map((a, ai) =>
            ai === idx ? toggleAnchorPointType(a, prevA, nextA) : a
          );
          return { ...sp, anchors: nextAnchors };
        });
        return { ...o, subpaths: nextSubs };
      })
    );
  };

  const handleDeleteSelectedAnchor = () => {
    if (!selectedAnchor) return;
    recordHistory();
    setVectorObjects((prev) =>
      prev.map((o) => {
        if (o.id !== selectedAnchor.objectId || o.kind !== 'path') return o;
        const nextSubs = o.subpaths
          .map((sp, si) => {
            if (si !== selectedAnchor.subpathIndex) return sp;
            const nextAnchors = sp.anchors.filter((_, ai) => ai !== selectedAnchor.anchorIndex);
            return { ...sp, anchors: nextAnchors };
          })
          .filter((sp) => sp.anchors.length >= 2);
        return { ...o, subpaths: nextSubs };
      })
    );
    setSelectedAnchor(null);
  };

  const handleSwapFillStroke = () => {
    const prevFill = defaultFillColor;
    const prevStroke = defaultStrokeColor;
    const prevHasF = defaultHasFill;
    const prevHasS = defaultHasStroke;
    setDefaultFillColor(prevStroke);
    setDefaultStrokeColor(prevFill);
    setDefaultHasFill(prevHasS);
    setDefaultHasStroke(prevHasF);
    if (selectedVectorIds.length > 0) {
      recordHistory();
      const idSet = new Set(selectedVectorIds);
      setVectorObjects((prev) =>
        prev.map((o) => {
          if (!idSet.has(o.id)) return o;
          const oldFill = o.fill;
          const oldStrokePaint = o.stroke.paint;
          return {
            ...o,
            fill: oldStrokePaint,
            stroke: {
              ...o.stroke,
              paint: oldFill,
              width: oldFill.type === 'none' ? 0 : Math.max(2, o.stroke.width || 4),
            },
          };
        })
      );
    }
  };

  const handleResetDefaultColors = () => {
    setDefaultFillColor('#ffffff');
    setDefaultStrokeColor('#000000');
    setDefaultHasFill(true);
    setDefaultHasStroke(true);
  };

  const handleExportSvg = async () => {
    const svgText = serializeVectorSceneToSvg(vectorObjects, docSize.w, docSize.h, {
      side: activeSide,
      backgroundColor: artboardBgHex ?? undefined,
    });
    const bytes = new TextEncoder().encode(svgText);
    const fileName = `${tplName || 'vector-artboard'}-${activeSide}.svg`;
    if (window.akmtDesktop?.saveGenericFile) {
      const res = await window.akmtDesktop.saveGenericFile({
        title: '导出 SVG 矢量文件',
        defaultName: fileName,
        filters: [{ name: 'SVG 矢量图形 (*.svg)', extensions: ['svg'] }],
        bytes,
      });
      if (res.saved) showToast(`已导出 SVG 到：${res.filePath}`);
    } else {
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/svg+xml' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast(`已导出 ${fileName}`);
    }
  };

  const handleExportPng = async () => {
    const out = document.createElement('canvas');
    out.width = docSize.w;
    out.height = docSize.h;
    const octx = out.getContext('2d')!;
    if (artboardBgHex) {
      octx.fillStyle = artboardBgHex;
      octx.fillRect(0, 0, docSize.w, docSize.h);
    }
    if (canvasRef.current) {
      octx.drawImage(canvasRef.current, 0, 0, docSize.w, docSize.h);
    }
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'));
    if (!blob) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const fileName = `${tplName || 'artboard'}-${activeSide}.png`;
    if (window.akmtDesktop?.saveGenericFile) {
      const res = await window.akmtDesktop.saveGenericFile({
        title: '导出高清 PNG',
        defaultName: fileName,
        filters: [{ name: 'PNG 图像 (*.png)', extensions: ['png'] }],
        bytes,
      });
      if (res.saved) showToast(`已导出 PNG 到：${res.filePath}`);
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast(`已导出 ${fileName}`);
    }
  };

  menuActionRef.current = (action: string) => {
    if (action === 'undo') handleUndo();
    else if (action === 'redo') handleRedo();
    else if (action === 'new-artboard') setNewArtboardOpen(true);
    else if (action === 'import-main-psd') mainPsdRef.current?.click();
    else if (action === 'import-back-psd') backPsdRef.current?.click();
    else if (action === 'import-vector') importVectorFileRef.current?.click();
    else if (action === 'export-akmt') void handleExportAkmt();
    else if (action === 'export-svg') void handleExportSvg();
    else if (action === 'export-png') void handleExportPng();
    else if (action === 'vec-copy') handleVectorCopy();
    else if (action === 'vec-paste') handleVectorPaste();
    else if (action === 'vec-duplicate') handleVectorDuplicate();
    else if (action === 'vec-delete') handleVectorDelete();
    else if (action === 'vec-group') handleVectorGroup();
    else if (action === 'vec-ungroup') handleVectorUngroup();
    else if (action === 'vec-bring-forward') handleVectorArrange('forward');
    else if (action === 'vec-send-backward') handleVectorArrange('backward');
    else if (action === 'vec-bring-front') handleVectorArrange('front');
    else if (action === 'vec-send-back') handleVectorArrange('back');
    else if (action === 'vec-convert-path') handleVectorConvertToPath();
    else if (action === 'zoom-fit') { setZoom(1); setPan({ x: 0, y: 0 }); }
    else if (action === 'zoom-100') handleSelectZoomPreset(1);
    else if (action === 'zoom-in') setZoom((z) => Math.min(8, +(z * 1.2).toFixed(2)));
    else if (action === 'zoom-out') setZoom((z) => Math.max(0.15, +(z / 1.2).toFixed(2)));
    else if (action === 'toggle-rulers') setShowRulers((v) => !v);
    else if (action === 'toggle-grid') setShowGrid((v) => !v);
    else if (action === 'toggle-smart-guides') setSnapSmartGuides((v) => !v);
    else if (action === 'pen-commit-or-cancel') commitPenDraft(false);
    else if (action === 'swap-fill-stroke') handleSwapFillStroke();
    else if (action === 'reset-default-colors') handleResetDefaultColors();
    else if (action === 'nudge-left') handleVectorNudge(-1, 0);
    else if (action === 'nudge-right') handleVectorNudge(1, 0);
    else if (action === 'nudge-up') handleVectorNudge(0, -1);
    else if (action === 'nudge-down') handleVectorNudge(0, 1);
    else if (action === 'nudge-left-10') handleVectorNudge(-10, 0);
    else if (action === 'nudge-right-10') handleVectorNudge(10, 0);
    else if (action === 'nudge-up-10') handleVectorNudge(0, -10);
    else if (action === 'nudge-down-10') handleVectorNudge(0, 10);
  };

  // --- Smart Object / Layer Split Actions ---
  const handleColorSplit = () => {
    if (!selectedItem || !selectedMap || !selectedItem.node.canvas) {
      showToast('请先选中一个带像素的图层（或矢量智能对象）');
      return;
    }
    const { extracted, remainder, extractedPixels } = splitCanvasByColor(
      selectedItem.node.canvas,
      pickedColor,
      colorTolerance
    );
    if (extractedPixels === 0) {
      showToast(`在容差 ${colorTolerance} 内未找到颜色 ${pickedColor} 的像素`);
      return;
    }
    recordHistory();

    const newId = `split-color-${manualSeqRef.current++}`;
    const newNode: ParsedPsdLayerNode = {
      ...selectedItem.node,
      id: newId,
      name: `${selectedItem.node.name} [${pickedColor}]`,
      canvas: extracted,
      thumbUrl: makeLayerThumb(extracted),
      children: [],
    };
    selectedItem.node.canvas = remainder;
    selectedItem.node.thumbUrl = makeLayerThumb(remainder);

    const newItem: StudioLayerItem = {
      node: newNode,
      groupPath: selectedItem.groupPath,
      sourceDoc: 'manual',
    };

    setItems((prev) => {
      const idx = prev.findIndex((it) => it.node.id === selectedItem.node.id);
      const copy = [...prev];
      copy.splice(idx + 1, 0, newItem);
      return copy;
    });
    setMappings((prev) => ({
      ...prev,
      [newId]: {
        ...selectedMap,
        nodeId: newId,
        role: 'gradientFill',
        fieldKey: `grad_${manualSeqRef.current}`,
        fieldLabel: `${selectedItem.node.name}-渐变色`,
        colorHex: pickedColor,
        gradient: {
          angleDeg: 0,
          solidMode: false,
          stops: [
            { offset: 0, color: pickedColor, alpha: 1 },
            { offset: 1, color: '#1e3a8a', alpha: 1 },
          ],
        },
      },
    }));
    setSelectedNodeId(newId);
    setActiveTool('select');
    showToast(`已按颜色 ${pickedColor} 拆出独立子图层（可单独定制渐变）`);
  };

  const handleRectSplit = (eraseOnly: boolean) => {
    if (!selectedItem || !selectedMap || !selectedItem.node.canvas || !selectionRect) {
      showToast('请先选中图层并在画布上拖动框选区域');
      return;
    }
    if (eraseOnly) {
      recordHistory();
      selectedItem.node.canvas = eraseRectFromCanvas(selectedItem.node.canvas, selectionRect);
      selectedItem.node.thumbUrl = makeLayerThumb(selectedItem.node.canvas);
      setItems((prev) => [...prev]);
      setSelectionRect(null);
      showToast('已挖空框选区域（可在此位置添加自适应动态文字）');
      return;
    }

    recordHistory();
    const { extracted, remainder } = splitCanvasByRect(selectedItem.node.canvas, selectionRect);
    const newId = `split-rect-${manualSeqRef.current++}`;
    const newNode: ParsedPsdLayerNode = {
      ...selectedItem.node,
      id: newId,
      name: `${selectedItem.node.name} [切片${manualSeqRef.current}]`,
      left: Math.round(selectionRect.x),
      top: Math.round(selectionRect.y),
      width: Math.round(selectionRect.w),
      height: Math.round(selectionRect.h),
      canvas: extracted,
      thumbUrl: makeLayerThumb(extracted),
      children: [],
    };
    selectedItem.node.canvas = remainder;
    selectedItem.node.thumbUrl = makeLayerThumb(remainder);

    const newItem: StudioLayerItem = {
      node: newNode,
      groupPath: selectedItem.groupPath,
      sourceDoc: 'manual',
    };

    setItems((prev) => {
      const idx = prev.findIndex((it) => it.node.id === selectedItem.node.id);
      const copy = [...prev];
      copy.splice(idx + 1, 0, newItem);
      return copy;
    });
    setMappings((prev) => ({
      ...prev,
      [newId]: {
        ...selectedMap,
        nodeId: newId,
        bounds: { ...selectionRect },
        role: 'gradientFill',
        fieldKey: `grad_${manualSeqRef.current}`,
        fieldLabel: `切片渐变 ${manualSeqRef.current}`,
      },
    }));
    setSelectedNodeId(newId);
    setSelectionRect(null);
    setActiveTool('select');
    showToast('已切出独立区域子图层，可单独定制渐变或角色');
  };

  // --- Add Manual Dynamic Layer (Text / Barcode / Icon) ---
  const handleAddManualLayer = (role: 'text' | 'barcode' | 'icon') => {
    recordHistory();
    const seq = manualSeqRef.current++;
    const id = `manual-${role}-${seq}`;
    const rect: CanvasRect = selectionRect
      ? { ...selectionRect }
      : {
          x: Math.round(docSize.w * 0.15),
          y: Math.round(docSize.h * 0.42),
          w: Math.round(docSize.w * 0.7),
          h: role === 'text' ? 140 : 180,
        };
    const labelMap = {
      text: `自适应文字 ${seq}`,
      barcode: `条形码 ${seq}`,
      icon: `阵营图标 ${seq}`,
    };
    const node: ParsedPsdLayerNode = {
      id,
      name: labelMap[role],
      isGroup: false,
      hidden: false,
      left: rect.x,
      top: rect.y,
      width: rect.w,
      height: rect.h,
      opacity: 1,
      blendMode: 'normal',
      clipping: false,
      isSmartObject: false,
      hasPixelMask: false,
      hasVectorMask: false,
      canvas: null,
      maskCanvas: null,
      thumbUrl: null,
      children: [],
    };
    const item: StudioLayerItem = { node, groupPath: '手动添加', sourceDoc: 'manual' };
    setItems((prev) => [...prev, item]);
    setMappings((prev) => ({
      ...prev,
      [id]: {
        ...defaultMappingFor(item, seq, docSize.w, docSize.h),
        side: activeSide,
        role,
        visible: true,
        bounds: rect,
        fieldKey: `${role}_${seq}`,
        fieldLabel: labelMap[role],
        defaultText: role === 'text' ? 'OPERATOR NAME' : 'RHODES-ISLAND',
        colorHex: '#ffffff',
        maxWidthPx: rect.w,
        psdGroupName: activeSide === 'back' ? '背面' : '文字层-白',
        acrylic3dSlot: activeSide === 'back' ? 'back' : 'top',
      },
    }));
    setSelectedNodeId(id);
    setSelectionRect(null);
    showToast(`已在${activeSide === 'front' ? '正面' : '背面'}新增「${labelMap[role]}」`);
  };

  const handleDeleteManualLayer = (id: string) => {
    recordHistory();
    setItems((prev) => prev.filter((it) => it.node.id !== id));
    setMappings((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const handleMoveLayer = (id: string, visualDir: 'up' | 'down') => {
    recordHistory();
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.node.id === id);
      if (idx < 0) return prev;
      // items is bottom-to-top, visual list is top-to-bottom: visual 'up' = idx + 1
      const targetIdx = visualDir === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
  };

  // --- Dual-Pass Crisp Preview (instant 0.45x on edits -> full 1.0x 600 DPI after 160ms idle) ---
  const [renderQuality, setRenderQuality] = useState<number>(1);

  useEffect(() => {
    setRenderQuality(0.45);
    const t = setTimeout(() => setRenderQuality(1), 160);
    return () => clearTimeout(t);
  }, [items, mappings, activeSide, docSize]);

  const previewScale = renderQuality;

  // --- Tier 1: Cached Offscreen PSD/AKMT Composite (ONLY rebuilds when PSD/mappings/testValues change!) ---
  useEffect(() => {
    const pw = Math.max(1, Math.round(docSize.w * previewScale));
    const ph = Math.max(1, Math.round(docSize.h * previewScale));
    let base = psdBaseCacheRef.current;
    if (!base) {
      base = document.createElement('canvas');
      psdBaseCacheRef.current = base;
    }
    if (base.width !== pw || base.height !== ph) {
      base.width = pw;
      base.height = ph;
    }
    const ctx = base.getContext('2d')!;
    ctx.clearRect(0, 0, pw, ph);
    if (artboardBgHex) {
      ctx.fillStyle = artboardBgHex;
      ctx.fillRect(0, 0, pw, ph);
    }

    let hasBase = false;
    let clipBaseCanvas: HTMLCanvasElement | null = null;
    for (const item of items) {
      const m = mappings[item.node.id];
      if (!m || m.side !== activeSide || !m.visible || m.role === 'ignore') continue;

      const lc = document.createElement('canvas');
      lc.width = pw;
      lc.height = ph;
      const lctx = lc.getContext('2d')!;

      const bx = m.bounds.x * previewScale;
      const by = m.bounds.y * previewScale;
      const bw = m.bounds.w * previewScale;
      const bh = m.bounds.h * previewScale;

      const overrideVal = m.fieldKey ? liveTestValues[m.fieldKey] : undefined;

      if (m.role === 'static' || m.role === 'imageSlot') {
        if (item.node.canvas) lctx.drawImage(item.node.canvas, 0, 0, pw, ph);
      } else if (m.role === 'solidTint') {
        if (item.node.canvas) {
          lctx.drawImage(item.node.canvas, 0, 0, pw, ph);
          lctx.globalCompositeOperation = 'source-in';
          lctx.fillStyle = typeof overrideVal === 'string' ? overrideVal : m.colorHex;
          lctx.fillRect(0, 0, pw, ph);
        }
      } else if (m.role === 'gradientFill') {
        const effGrad =
          overrideVal && typeof overrideVal === 'object' && 'stops' in overrideVal
            ? overrideVal
            : m.gradient;
        const rad = ((effGrad.angleDeg + 90) * Math.PI) / 180;
        const cx = bx + bw / 2;
        const cy = by + bh / 2;
        const halfLen = (Math.abs(bw * Math.cos(rad)) + Math.abs(bh * Math.sin(rad))) / 2;
        const g = lctx.createLinearGradient(
          cx - Math.cos(rad) * halfLen,
          cy - Math.sin(rad) * halfLen,
          cx + Math.cos(rad) * halfLen,
          cy + Math.sin(rad) * halfLen
        );
        for (const s of effGrad.stops) {
          const col = effGrad.solidMode ? effGrad.stops[0].color : s.color;
          g.addColorStop(Math.max(0, Math.min(1, s.offset)), hexWithAlpha(col, s.alpha ?? 1));
        }
        lctx.fillStyle = g;
        lctx.fillRect(0, 0, pw, ph);
        if (m.noiseOverlay) {
          drawNoiseOverlayOnRect(lctx, 0, 0, pw, ph, 0.34);
        }
        if (item.node.canvas) {
          lctx.globalCompositeOperation = 'destination-in';
          lctx.drawImage(item.node.canvas, 0, 0, pw, ph);
        }
      } else if (m.role === 'text') {
        let text = typeof overrideVal === 'string' ? overrideVal : (m.defaultText || '');
        const sufOverride = m.fieldKey ? liveTestValues[`${m.fieldKey}_suffix`] : undefined;
        let suffixText = m.alterSuffixEnabled
          ? (typeof sufOverride === 'string' ? sufOverride : (m.alterSuffixText || '')).trim()
          : '';
        if (m.uppercase) {
          text = text.toUpperCase();
          suffixText = suffixText.toUpperCase();
        }
        let fs = Math.max(8, m.fontSizePx * previewScale);
        const ls = m.letterSpacingPx * previewScale;
        const lines = text.split(/\r?\n/);
        const stretchPrefix = m.fontStretch && m.fontStretch !== 'normal' ? `${m.fontStretch} ` : '';
        const makeFont = (sizePx: number) =>
          `${stretchPrefix}${m.fontWeight} ${sizePx}px "${m.fontFamily}", "MiSansVF", "Microsoft YaHei", sans-serif`;
        const suffixRatio = Math.max(0.25, Math.min(0.95, m.alterSuffixScale ?? 0.61));
        const suffixGap = (m.alterSuffixGapPx ?? Math.round(m.fontSizePx * 0.14)) * previewScale;

        const measureSpaced = (str: string, sizePx: number) => {
          lctx.font = makeFont(sizePx);
          return lctx.measureText(str).width + ls * Math.max(0, Array.from(str).length - 1);
        };

        lctx.save();
        lctx.font = makeFont(fs);
        const maxW = (m.maxWidthPx || (m.verticalText ? m.bounds.h : m.bounds.w)) * previewScale;
        if (maxW > 0) {
          let widest = 0;
          for (let li = 0; li < lines.length; li++) {
            let w = measureSpaced(lines[li], fs);
            if (suffixText && li === lines.length - 1) {
              w += suffixGap + measureSpaced(suffixText, fs * suffixRatio);
            }
            if (w > widest) widest = w;
          }
          if (widest > maxW) {
            fs = Math.max(6, fs * (maxW / widest));
            lctx.font = makeFont(fs);
          }
        }

        lctx.translate(bx + bw / 2, by + bh / 2);
        if (m.verticalText) lctx.rotate(Math.PI / 2);
        if (m.rotationDeg) lctx.rotate((m.rotationDeg * Math.PI) / 180);

        if (m.textUseGradient) {
          const rad = ((m.gradient.angleDeg + 90) * Math.PI) / 180;
          const halfLen = (Math.abs(bw * Math.cos(rad)) + Math.abs(bh * Math.sin(rad))) / 2;
          const g = lctx.createLinearGradient(
            -Math.cos(rad) * halfLen,
            -Math.sin(rad) * halfLen,
            Math.cos(rad) * halfLen,
            Math.sin(rad) * halfLen
          );
          for (const s of m.gradient.stops) g.addColorStop(s.offset, s.color);
          lctx.fillStyle = g;
        } else {
          lctx.fillStyle = m.colorHex;
        }

        const lineH = fs * m.lineHeight;
        const startY = -(lines.length * lineH) / 2 + fs * 0.82;
        const spanHalf = m.verticalText ? bh / 2 : bw / 2;
        const anchorX = m.textAlign === 'center' ? 0 : m.textAlign === 'right' ? spanHalf : -spanHalf;
        lctx.textBaseline = 'alphabetic';

        const drawRunAtX = (run: string, startX: number, y: number, sizePx: number, stroke: boolean) => {
          lctx.font = makeFont(sizePx);
          lctx.textAlign = 'left';
          if (!ls || Math.abs(ls) < 0.01) {
            if (stroke) lctx.strokeText(run, startX, y);
            else lctx.fillText(run, startX, y);
            return;
          }
          const chars = Array.from(run);
          let curX = startX;
          for (let ci = 0; ci < chars.length; ci++) {
            if (stroke) lctx.strokeText(chars[ci], curX, y);
            else lctx.fillText(chars[ci], curX, y);
            curX += lctx.measureText(chars[ci]).width + ls;
          }
        };

        let renderedWidest = 0;
        for (let i = 0; i < lines.length; i++) {
          const ly = startY + i * lineH;
          const mainW = measureSpaced(lines[i], fs);
          const hasSuf = Boolean(suffixText && i === lines.length - 1);
          const sufFs = fs * suffixRatio;
          const sufW = hasSuf ? measureSpaced(suffixText, sufFs) : 0;
          const totalLineW = hasSuf ? mainW + suffixGap + sufW : mainW;
          if (totalLineW > renderedWidest) renderedWidest = totalLineW;
          const lineStartX =
            m.textAlign === 'center'
              ? anchorX - totalLineW / 2
              : m.textAlign === 'right'
                ? anchorX - totalLineW
                : anchorX;
          if (m.strokeWidthPx > 0) {
            lctx.lineWidth = m.strokeWidthPx * previewScale;
            lctx.strokeStyle = m.strokeColor;
            lctx.lineJoin = 'round';
            drawRunAtX(lines[i], lineStartX, ly, fs, true);
            if (hasSuf) drawRunAtX(suffixText, lineStartX + mainW + suffixGap, ly, sufFs, true);
          }
          drawRunAtX(lines[i], lineStartX, ly, fs, false);
          if (hasSuf) drawRunAtX(suffixText, lineStartX + mainW + suffixGap, ly, sufFs, false);
        }

        if (m.autoRuleEnabled && renderedWidest > 0) {
          const gap = m.autoRuleGapPx * previewScale;
          const thick = Math.max(1, m.autoRuleThicknessPx * previewScale);
          const extra = m.autoRuleExtraPx * previewScale;
          const ruleLen = renderedWidest + extra * 2;
          const ruleStartX =
            m.textAlign === 'center'
              ? -ruleLen / 2
              : m.textAlign === 'right'
                ? spanHalf - ruleLen + extra
                : -spanHalf - extra;
          if (m.autoRuleColor) lctx.fillStyle = m.autoRuleColor;
          if (m.autoRulePos === 'bottom') {
            lctx.fillRect(ruleStartX, startY + (lines.length - 1) * lineH + gap, ruleLen, thick);
          } else if (m.autoRulePos === 'top') {
            lctx.fillRect(ruleStartX, startY - fs * 0.85 - gap - thick, ruleLen, thick);
          } else if (m.autoRulePos === 'left') {
            lctx.fillRect(ruleStartX - gap - thick, -(lines.length * lineH) / 2, thick, lines.length * lineH);
          } else if (m.autoRulePos === 'right') {
            lctx.fillRect(ruleStartX + ruleLen + gap, -(lines.length * lineH) / 2, thick, lines.length * lineH);
          }
        }
        lctx.restore();
      } else if (m.role === 'barcode') {
        const bText = (typeof overrideVal === 'string' ? overrideVal : (m.defaultText || 'ARKNIGHTS - RHODES')).trim();
        const bFmt = m.barcodeFormat || 'code128';
        const bOri = m.barcodeOrientation || (bh > bw ? 'vertical' : 'horizontal');
        const bFit = m.barcodeFitMode || 'adaptive';
        if (bText) {
          if (bFmt === 'code128') {
            if (bOri === 'vertical') {
              if (bFit === 'stretch') {
                drawVerticalCode128Fitted(lctx, bText, bx, by, Math.max(4, bw), Math.max(12, bh), m.colorHex);
              } else {
                drawVerticalCode128FromBottom(
                  lctx,
                  bText,
                  bx,
                  by + bh,
                  Math.max(4, bw),
                  Math.max(1, 5.5 * previewScale),
                  Math.max(12, bh),
                  m.colorHex
                );
              }
            } else {
              drawHorizontalCode128(lctx, bText, bx, by, Math.max(12, bw), Math.max(4, bh), m.colorHex);
            }
          } else {
            if (bOri === 'vertical') {
              drawVerticalCode39FromBottom(
                lctx,
                bText,
                bx,
                by + bh,
                Math.max(4, bw),
                Math.max(1, 4.5 * previewScale),
                Math.max(12, bh),
                m.colorHex
              );
            } else {
              drawHorizontalCode39(
                lctx,
                bText,
                bx,
                by,
                Math.max(4, bh),
                Math.max(1, 4.5 * previewScale),
                Math.max(12, bw),
                m.colorHex
              );
            }
          }
        }
      } else if (m.role === 'icon') {
        lctx.save();
        lctx.fillStyle = 'rgba(251, 146, 60, 0.14)';
        lctx.strokeStyle = '#fb923c';
        lctx.lineWidth = Math.max(1.5, 2.5 * previewScale);
        lctx.fillRect(bx, by, bw, bh);
        lctx.strokeRect(bx, by, bw, bh);
        const iconMapLabel: Record<string, string> = { faction: '阵营图标', class: '职业图标', branch: '分支图标', brand: '品牌图标' };
        lctx.fillStyle = '#fb923c';
        lctx.font = `700 ${Math.max(11, Math.round(Math.min(bw, bh) * 0.22))}px "MiSansVF", sans-serif`;
        lctx.textAlign = 'center';
        lctx.textBaseline = 'middle';
        lctx.fillText(iconMapLabel[m.iconKind] || '图标槽', bx + bw / 2, by + bh / 2);
        lctx.restore();
      }

      // Apply Photoshop clipping mask (clipping: true -> clipped to the base layer's alpha below)
      if (item.node.clipping && clipBaseCanvas) {
        lctx.save();
        lctx.globalCompositeOperation = 'destination-in';
        lctx.drawImage(clipBaseCanvas, 0, 0);
        lctx.restore();
      } else if (!item.node.clipping) {
        clipBaseCanvas = lc;
      }

      // Apply layer opacity
      const layerOpacity = typeof item.node.opacity === 'number' ? item.node.opacity : 1;
      if (layerOpacity < 0.999) {
        const opCanvas = document.createElement('canvas');
        opCanvas.width = pw;
        opCanvas.height = ph;
        const octx = opCanvas.getContext('2d')!;
        octx.globalAlpha = Math.max(0, Math.min(1, layerOpacity));
        octx.drawImage(lc, 0, 0);
        lctx.clearRect(0, 0, pw, ph);
        lctx.drawImage(opCanvas, 0, 0);
      }

      if (m.role === 'text' && m.knockout) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(lc, 0, 0);
        ctx.restore();
      } else if (item.node.blendMode !== 'normal' && hasBase) {
        applyPhotoshopBlendClipped(base, lc, item.node.blendMode);
      } else {
        ctx.drawImage(lc, 0, 0);
      }
      hasBase = true;
    }
    setPsdCacheTick((t) => t + 1);
  }, [items, mappings, activeSide, docSize, previewScale, artboardBgHex, fontsReadyTick, liveTestValues]);

  // --- Tier 2: Fast Artwork Composite (<1ms blit of cached PSD base + live Vector Scene!) ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pw = Math.max(1, Math.round(docSize.w * previewScale));
    const ph = Math.max(1, Math.round(docSize.h * previewScale));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, pw, ph);
    if (psdBaseCacheRef.current) {
      ctx.drawImage(psdBaseCacheRef.current, 0, 0, pw, ph);
    }
    if (vectorObjects.length > 0) {
      ctx.save();
      ctx.scale(previewScale, previewScale);
      renderVectorScene(ctx, vectorObjects, activeSide, { values: liveTestValues });
      ctx.restore();
    }
  }, [psdCacheTick, vectorObjects, activeSide, docSize, previewScale, liveTestValues, fontsReadyTick]);

  // --- Tier 3: Native-DPR 120 FPS Screen-Space Interactive Overlay Canvas ---
  useLayoutEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay || stageMetrics.cssW < 2 || stageMetrics.cssH < 2) return;
    const akmtSelected =
      selectedMap && selectedMap.side === activeSide && selectedMap.role !== 'ignore'
        ? {
            role: selectedMap.role,
            bounds: selectedMap.bounds,
            maxWidthPx: selectedMap.maxWidthPx,
            verticalText: selectedMap.verticalText,
            textAlign: selectedMap.textAlign,
            gradient: selectedMap.gradient,
          }
        : null;
    renderScreenSpaceOverlays(overlay, {
      activeTool,
      objects: vectorObjects.filter((o) => o.side === activeSide),
      selectedIds: selectedVectorIds,
      hoveredId: hoveredVectorObjId,
      selectedAnchor,
      penDraft,
      marqueeRect,
      smartGuides,
      showGrid,
      gridSizePx: 50,
      docW: docSize.w,
      docH: docSize.h,
      cssW: stageMetrics.cssW,
      cssH: stageMetrics.cssH,
      akmtSelected,
      akmtSmartElements: selectedMap?.side === activeSide ? visibleVectorElements : [],
      akmtSelectedVecIds: selectedVecIds,
      akmtHoveredVecId: hoveredVecId,
      akmtSelectionRect: selectionRect,
    });
  }, [
    activeTool,
    vectorObjects,
    activeSide,
    selectedVectorIds,
    hoveredVectorObjId,
    selectedAnchor,
    penDraft,
    marqueeRect,
    smartGuides,
    showGrid,
    docSize,
    stageMetrics.cssW,
    stageMetrics.cssH,
    selectedMap,
    visibleVectorElements,
    selectedVecIds,
    hoveredVecId,
    selectionRect,
  ]);

  // Keep pixel rulers & DPR overlay accurately synced to canvas position, size & zoom before paint
  useLayoutEffect(() => {
    const syncMetrics = () => {
      const stage = stageWrapRef.current;
      const canvas = canvasRef.current;
      if (!stage || !canvas) return;
      const sr = stage.getBoundingClientRect();
      const cr = canvas.getBoundingClientRect();
      if (cr.width <= 0 || cr.height <= 0) return;
      setStageMetrics({
        stageW: sr.width,
        stageH: sr.height,
        canvasLeft: cr.left - sr.left,
        canvasTop: cr.top - sr.top,
        cssW: cr.width,
        cssH: cr.height,
        pxPerDoc: cr.width / Math.max(1, docSize.w),
      });
    };
    syncMetrics();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncMetrics) : null;
    if (ro && stageWrapRef.current) ro.observe(stageWrapRef.current);
    if (ro && canvasRef.current) ro.observe(canvasRef.current);
    window.addEventListener('resize', syncMetrics);
    const id = window.setTimeout(syncMetrics, 60);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncMetrics);
      window.clearTimeout(id);
    };
  }, [zoom, pan, docSize, showRulers, items.length, vectorObjects.length, hasBlankArtboard]);

  const clientToDocCoords = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
    return {
      x: Math.max(0, Math.min(docSize.w, rx * docSize.w)),
      y: Math.max(0, Math.min(docSize.h, ry * docSize.h)),
    };
  };

  const sideVectorObjects = useMemo(
    () => vectorObjects.filter((o) => o.side === activeSide),
    [vectorObjects, activeSide]
  );

  const hitTopVectorObject = (pt: Vec2): VectorObject | null => {
    const inv = 1 / Math.max(0.05, stageMetrics.pxPerDoc || zoom * previewScale);
    const tol = Math.max(6, 9 * inv);
    for (let i = sideVectorObjects.length - 1; i >= 0; i--) {
      const o = sideVectorObjects[i];
      if (hitTestVectorObject(o, pt, tol)) return o;
    }
    return null;
  };

  const expandGroupSelection = (obj: VectorObject): string[] => {
    if (!obj.groupId) return [obj.id];
    return sideVectorObjects.filter((o) => o.groupId === obj.groupId && !o.locked && o.visible).map((o) => o.id);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (spacePressed || activeTool === 'hand' || e.button === 1) {
      e.preventDefault();
      panDragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    const pt = clientToDocCoords(e);
    setCursorDocPos(pt);
    const inv = 1 / Math.max(0.05, stageMetrics.pxPerDoc || zoom * previewScale);

    // Zoom tool (Z)
    if (activeTool === 'zoom') {
      const factor = e.altKey ? 1 / 1.35 : 1.35;
      setZoom((z) => Math.max(0.15, Math.min(8, +(z * factor).toFixed(2))));
      return;
    }

    if (pickingRuleForNodeId) {
      const targetMap = mappings[pickingRuleForNodeId];
      const hit = hitTestAnyVectorElementOnSide(pt.x, pt.y);
      if (!targetMap || !hit || !hit.item.node.canvas) {
        showToast('未点中有效的矢量装饰线，请放大后直接点在装饰线上（按 Esc 取消）');
        return;
      }
      recordHistory();
      hit.item.node.canvas = eraseVectorElementsFromCanvas(
        hit.item.node.canvas,
        [hit.el],
        hit.item.node.vectorElements
      );
      hit.item.node.thumbUrl = makeLayerThumb(hit.item.node.canvas);
      hit.el.hidden = true;
      const rulePatch = computeAutoRuleFromElement(targetMap.bounds, targetMap.fontSizePx, hit.el);
      setMappings((prev) => ({
        ...prev,
        [pickingRuleForNodeId]: { ...prev[pickingRuleForNodeId], ...rulePatch },
      }));
      setItems((prev) => [...prev]);
      setPickingRuleForNodeId(null);
      showToast(`已绑定「${hit.el.label}」为联动装饰线并移除原静态线`);
      return;
    }

    // --- PEN TOOL (P): Authentic Cubic Bezier Pen ---
    if (activeTool === 'pen') {
      const snapTol = Math.max(10, 12 * inv);
      if (penDraft && penDraft.subpath.anchors.length >= 2) {
        const first = penDraft.subpath.anchors[0];
        if (Math.hypot(pt.x - first.x, pt.y - first.y) <= snapTol) {
          commitPenDraft(true);
          return;
        }
      }
      const newAnchor = { x: pt.x, y: pt.y, inHandle: null, outHandle: null, pointType: 'corner' as const };
      if (!penDraft) {
        setPenDraft({ subpath: { closed: false, anchors: [newAnchor] }, cursor: pt, closingHover: false });
        vecPenDragRef.current = { anchorIndex: 0 };
      } else {
        const nextIdx = penDraft.subpath.anchors.length;
        setPenDraft({
          ...penDraft,
          subpath: { ...penDraft.subpath, anchors: [...penDraft.subpath.anchors, newAnchor] },
          cursor: pt,
        });
        vecPenDragRef.current = { anchorIndex: nextIdx };
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // --- SHAPE CREATION TOOLS (M / L / Y / \) ---
    if (activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'polygon' || activeTool === 'line') {
      recordHistory();
      const seq = vectorSeqRef.current++;
      const id = `vec-${activeTool}-${seq}`;
      const fillPaint = defaultHasFill ? { type: 'solid' as const, color: defaultFillColor, alpha: 1 } : { type: 'none' as const };
      const strokeObj =
        activeTool === 'line'
          ? createDefaultStroke(4, defaultStrokeColor || '#ffffff')
          : defaultHasStroke
            ? createDefaultStroke(4, defaultStrokeColor)
            : createDefaultStroke(0);

      let created: VectorObject;
      if (activeTool === 'rect') {
        created = {
          id,
          name: `矩形 #${seq}`,
          side: activeSide,
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'source-over',
          rotationDeg: 0,
          fill: fillPaint,
          stroke: strokeObj,
          groupId: null,
          kind: 'rect',
          x: pt.x,
          y: pt.y,
          w: 2,
          h: 2,
          cornerRadius: 0,
        };
      } else if (activeTool === 'ellipse') {
        created = {
          id,
          name: `椭圆 #${seq}`,
          side: activeSide,
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'source-over',
          rotationDeg: 0,
          fill: fillPaint,
          stroke: strokeObj,
          groupId: null,
          kind: 'ellipse',
          x: pt.x,
          y: pt.y,
          w: 2,
          h: 2,
        };
      } else if (activeTool === 'polygon') {
        created = {
          id,
          name: `${polygonIsStar ? '星形' : '多边形'} #${seq}`,
          side: activeSide,
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'source-over',
          rotationDeg: 0,
          fill: fillPaint,
          stroke: strokeObj,
          groupId: null,
          kind: 'polygon',
          cx: pt.x,
          cy: pt.y,
          radius: 4,
          sides: polygonSides,
          isStar: polygonIsStar,
          innerRatio: 0.45,
        };
      } else {
        created = {
          id,
          name: `直线 #${seq}`,
          side: activeSide,
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'source-over',
          rotationDeg: 0,
          fill: { type: 'none' },
          stroke: strokeObj,
          groupId: null,
          kind: 'line',
          x1: pt.x,
          y1: pt.y,
          x2: pt.x + 2,
          y2: pt.y,
        };
      }
      setVectorObjects((prev) => [...prev, created]);
      setSelectedVectorIds([id]);
      setSelectedNodeId(null);
      setLeftPanelTab('vector');
      vecShapeDrawRef.current = { tool: activeTool, objId: id, startPt: pt };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // --- TYPE TOOL (T) ---
    if (activeTool === 'text') {
      recordHistory();
      const seq = vectorSeqRef.current++;
      const id = `vec-text-${seq}`;
      const fs = Math.max(36, Math.round(docSize.w * 0.065));
      const sampleText = 'RHODES ISLAND';
      let measuredW = Math.round(fs * 7.8);
      const mCanvas = document.createElement('canvas').getContext('2d');
      if (mCanvas) {
        mCanvas.font = `800 ${fs}px "GilroyExtraBold", "MiSansVF", sans-serif`;
        measuredW = Math.ceil(mCanvas.measureText(sampleText).width) + 12;
      }
      const newText: VectorObject = {
        id,
        name: `矢量文字 #${seq}`,
        side: activeSide,
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'source-over',
        rotationDeg: 0,
        fill: { type: 'solid', color: defaultHasFill ? defaultFillColor : '#0f172a', alpha: 1 },
        stroke: createDefaultStroke(0),
        groupId: null,
        kind: 'text',
        x: Math.round(pt.x),
        y: Math.round(pt.y - fs * 0.5),
        w: measuredW,
        h: Math.round(fs * 1.25),
        text: sampleText,
        fontFamily: 'GilroyExtraBold',
        fontSizePx: fs,
        fontWeight: 800,
        fontStretch: 'normal',
        letterSpacingPx: 0,
        lineHeight: 1.15,
        textAlign: 'left',
        vertical: false,
        akmt: { role: 'text', fieldKey: `text_${seq}`, fieldLabel: `动态文字 #${seq}` },
      };
      setVectorObjects((prev) => [...prev, newText]);
      setSelectedVectorIds([id]);
      setSelectedNodeId(null);
      setLeftPanelTab('vector');
      setActiveTool('select');
      showToast('已创建矢量文字，可在右侧修改文字/字体/自适应参数');
      return;
    }

    // --- DIRECT SELECTION TOOL (A): Bezier Anchor & Tangent Handle Editing ---
    if (activeTool === 'directSelect') {
      const hitTol = Math.max(9, 11 * inv);
      // 1. Check tangent handles & anchors of currently selected vector objects
      for (const obj of selectedVectorObjects) {
        if (obj.side !== activeSide) continue;
        const subpaths = obj.kind === 'path' ? obj.subpaths : shapeToSubpaths(obj);
        for (let si = 0; si < subpaths.length; si++) {
          const sp = subpaths[si];
          for (let ai = 0; ai < sp.anchors.length; ai++) {
            const a = sp.anchors[ai];
            const hitPart: 'in' | 'out' | 'anchor' | null =
              a.inHandle && Math.hypot(pt.x - a.inHandle.x, pt.y - a.inHandle.y) <= hitTol
                ? 'in'
                : a.outHandle && Math.hypot(pt.x - a.outHandle.x, pt.y - a.outHandle.y) <= hitTol
                  ? 'out'
                  : Math.hypot(pt.x - a.x, pt.y - a.y) <= hitTol
                    ? 'anchor'
                    : null;
            if (hitPart) {
              recordHistory(`anchor:${obj.id}:${si}:${ai}`);
              // Auto-convert primitive shape to editable path on first anchor drag
              if (obj.kind !== 'path') {
                const baked = convertObjectToPath(obj);
                setVectorObjects((prev) => prev.map((o) => (o.id === obj.id ? baked : o)));
              }
              setSelectedAnchor({ objectId: obj.id, subpathIndex: si, anchorIndex: ai });
              vecAnchorDragRef.current = {
                objectId: obj.id,
                subpathIndex: si,
                anchorIndex: ai,
                part: hitPart,
                origAnchor: {
                  x: a.x,
                  y: a.y,
                  inHandle: a.inHandle ? { ...a.inHandle } : null,
                  outHandle: a.outHandle ? { ...a.outHandle } : null,
                },
              };
              e.currentTarget.setPointerCapture(e.pointerId);
              return;
            }
          }
        }
        // Alt+click on a segment inserts a new Bezier anchor via de Casteljau split!
        if (e.altKey) {
          const segHit = findNearestPathSegment(subpaths, pt, hitTol);
          if (segHit) {
            recordHistory();
            const baked = obj.kind === 'path' ? obj : convertObjectToPath(obj);
            const nextSubs = baked.subpaths.map((sp, idx) =>
              idx === segHit.subpathIndex ? insertAnchorOnSubpath(sp, segHit.segIndex, segHit.t) : sp
            );
            setVectorObjects((prev) => prev.map((o) => (o.id === obj.id ? { ...baked, subpaths: nextSubs } : o)));
            setSelectedAnchor({
              objectId: obj.id,
              subpathIndex: segHit.subpathIndex,
              anchorIndex: segHit.segIndex + 1,
            });
            showToast('已在曲线段上精确插入贝塞尔锚点');
            return;
          }
        }
      }
      // 2. Otherwise select clicked vector object so its anchors appear
      const hitObj = hitTopVectorObject(pt);
      if (hitObj) {
        setSelectedVectorIds([hitObj.id]);
        setSelectedNodeId(null);
        setSelectedAnchor(null);
      } else {
        setSelectedVectorIds([]);
        setSelectedAnchor(null);
      }
      return;
    }

    // --- INTERACTIVE GRADIENT TOOL (G): Supports BOTH Vector Objects AND AKMT `gradientFill` PSD layers! ---
    if (activeTool === 'gradient') {
      if (selectedMap && selectedMap.side === activeSide && selectedMap.role === 'gradientFill' && selectedVectorIds.length === 0) {
        recordHistory(`akmt-grad:${selectedMap.nodeId}`);
        akmtGradDragRef.current = { nodeId: selectedMap.nodeId, bbox: selectedMap.bounds, startPt: pt };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      let targetObj = selectedVectorObjects.length === 1 ? selectedVectorObjects[0] : hitTopVectorObject(pt);
      if (!targetObj) {
        if (selectedMap && selectedMap.side === activeSide && selectedMap.role === 'gradientFill') {
          recordHistory(`akmt-grad:${selectedMap.nodeId}`);
          akmtGradDragRef.current = { nodeId: selectedMap.nodeId, bbox: selectedMap.bounds, startPt: pt };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
        showToast('请先点击一个矢量图形（或选中 AKMT 渐变图层）以拖拽设置渐变');
        return;
      }
      if (!selectedVectorIds.includes(targetObj.id)) {
        setSelectedVectorIds([targetObj.id]);
        setSelectedNodeId(null);
      }
      const bbox = getObjectBBox(targetObj);
      recordHistory(`grad-drag:${targetObj.id}`);

      // Check if grabbing an existing gradient stop circle on the annotator bar
      if (targetObj.fill.type === 'linearGradient' || targetObj.fill.type === 'radialGradient') {
        const p1 =
          targetObj.fill.type === 'linearGradient'
            ? { x: bbox.x + targetObj.fill.x1 * bbox.w, y: bbox.y + targetObj.fill.y1 * bbox.h }
            : { x: bbox.x + targetObj.fill.cx * bbox.w, y: bbox.y + targetObj.fill.cy * bbox.h };
        const p2 =
          targetObj.fill.type === 'linearGradient'
            ? { x: bbox.x + targetObj.fill.x2 * bbox.w, y: bbox.y + targetObj.fill.y2 * bbox.h }
            : {
                x: bbox.x + targetObj.fill.cx * bbox.w + targetObj.fill.r * Math.max(bbox.w, bbox.h),
                y: bbox.y + targetObj.fill.cy * bbox.h,
              };
        const stopTol = Math.max(10, 12 * inv);
        for (let si = 0; si < targetObj.fill.stops.length; si++) {
          const st = targetObj.fill.stops[si];
          const sx = p1.x + (p2.x - p1.x) * st.offset;
          const sy = p1.y + (p2.y - p1.y) * st.offset;
          if (Math.hypot(pt.x - sx, pt.y - sy) <= stopTol) {
            vecGradientDragRef.current = { objId: targetObj.id, bbox, mode: 'stop', stopIndex: si, startPt: pt };
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
        }
      }

      // Otherwise start dragging a fresh gradient vector across the object
      const baseColor =
        targetObj.fill.type === 'solid'
          ? targetObj.fill.color
          : targetObj.fill.type === 'linearGradient' || targetObj.fill.type === 'radialGradient'
            ? targetObj.fill.stops[0]?.color || '#0eb1f4'
            : defaultFillColor;
      const endColor =
        targetObj.fill.type === 'linearGradient' || targetObj.fill.type === 'radialGradient'
          ? targetObj.fill.stops[targetObj.fill.stops.length - 1]?.color || '#1e3a8a'
          : '#1e3a8a';
      const nx = (pt.x - bbox.x) / Math.max(1, bbox.w);
      const ny = (pt.y - bbox.y) / Math.max(1, bbox.h);
      const stops =
        targetObj.fill.type === 'linearGradient' || targetObj.fill.type === 'radialGradient'
          ? targetObj.fill.stops
          : [
              { offset: 0, color: baseColor, alpha: 1 },
              { offset: 1, color: endColor, alpha: 1 },
            ];
      const nextFill =
        targetObj.fill.type === 'radialGradient'
          ? { type: 'radialGradient' as const, cx: nx, cy: ny, r: 0.05, stops }
          : { type: 'linearGradient' as const, x1: nx, y1: ny, x2: nx + 0.01, y2: ny, stops };
      setVectorObjects((prev) => prev.map((o) => (o.id === targetObj!.id ? { ...o, fill: nextFill } : o)));
      vecGradientDragRef.current = { objId: targetObj.id, bbox, mode: 'new', startPt: pt };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // --- SELECTION TOOL (V): Vector Transform Gizmo + Move + Marquee + AKMT Handles ---
    if (activeTool === 'select') {
      // 1. Check Vector selection bounding-box handles (rotate, corner radius, 8 scale handles)
      if (selectedVectorObjects.length > 0 && selectedVectorBBox) {
        const handleTol = Math.max(10, 12 * inv);
        const handles = getTransformHandles(selectedVectorBBox, inv);
        if (Math.hypot(pt.x - handles.rotate.x, pt.y - handles.rotate.y) <= handleTol) {
          recordHistory(`vec-rot:${selectedVectorIds.join(',')}`);
          const center = {
            x: selectedVectorBBox.x + selectedVectorBBox.w / 2,
            y: selectedVectorBBox.y + selectedVectorBBox.h / 2,
          };
          const origAngles = new Map<string, number>();
          for (const o of selectedVectorObjects) origAngles.set(o.id, o.rotationDeg || 0);
          vecRotateDragRef.current = {
            center,
            startAngle: Math.atan2(pt.y - center.y, pt.x - center.x),
            origAngles,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
        // Corner radius pill for single rect
        if (selectedVectorObjects.length === 1 && selectedVectorObjects[0].kind === 'rect') {
          const rObj = selectedVectorObjects[0];
          const inset = Math.min(rObj.w * 0.35, rObj.h * 0.35, Math.max(14 * inv, rObj.cornerRadius));
          if (Math.hypot(pt.x - (rObj.x + inset), pt.y - (rObj.y + inset)) <= handleTol) {
            recordHistory(`vec-corner:${rObj.id}`);
            vecCornerDragRef.current = { objId: rObj.id, box: { x: rObj.x, y: rObj.y, w: rObj.w, h: rObj.h } };
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
        }
        const scaleKeys: Array<'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'> = [
          'nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w',
        ];
        for (const k of scaleKeys) {
          const hp = handles[k];
          if (Math.hypot(pt.x - hp.x, pt.y - hp.y) <= handleTol) {
            recordHistory(`vec-scale:${selectedVectorIds.join(',')}`);
            const origObjs = new Map<string, VectorObject>();
            for (const o of selectedVectorObjects) origObjs.set(o.id, JSON.parse(JSON.stringify(o)));
            vecScaleDragRef.current = { handle: k, origBox: { ...selectedVectorBBox }, origObjs };
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
        }
      }

      // 2. Check AKMT barcode/icon resize handles / text maxWidth guide / AKMT box drag
      if (selectedMap && selectedMap.side === activeSide && (selectedMap.role === 'barcode' || selectedMap.role === 'icon')) {
        const b = selectedMap.bounds;
        const tol = Math.max(18, 12 * inv);
        const edgeHits: Array<{ edge: 'n' | 's' | 'w' | 'e'; dist: number }> = (
          [
            { edge: 'n' as const, dist: Math.hypot(pt.x - (b.x + b.w / 2), pt.y - b.y) },
            { edge: 's' as const, dist: Math.hypot(pt.x - (b.x + b.w / 2), pt.y - (b.y + b.h)) },
            { edge: 'w' as const, dist: Math.hypot(pt.x - b.x, pt.y - (b.y + b.h / 2)) },
            { edge: 'e' as const, dist: Math.hypot(pt.x - (b.x + b.w), pt.y - (b.y + b.h / 2)) },
          ]
        ).filter((h) => h.dist <= tol);
        if (edgeHits.length > 0) {
          edgeHits.sort((a, b2) => a.dist - b2.dist);
          recordHistory(`resize:${selectedMap.nodeId}`);
          resizeDragRef.current = {
            nodeId: selectedMap.nodeId,
            edge: edgeHits[0].edge,
            startX: pt.x,
            startY: pt.y,
            orig: { ...b },
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
      if (selectedMap && selectedMap.side === activeSide && selectedMap.role === 'text' && selectedMap.maxWidthPx > 0) {
        const b = selectedMap.bounds;
        if (selectedMap.verticalText) {
          const byLine = b.y + selectedMap.maxWidthPx;
          if (Math.abs(pt.y - byLine) <= 18 && pt.x >= b.x - 24 && pt.x <= b.x + b.w + 24) {
            recordHistory(`bound:${selectedMap.nodeId}`);
            boundDragRef.current = { nodeId: selectedMap.nodeId, vertical: true, align: selectedMap.textAlign, box: b };
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
        } else {
          const bxLine =
            selectedMap.textAlign === 'right'
              ? b.x + b.w - selectedMap.maxWidthPx
              : selectedMap.textAlign === 'center'
                ? b.x + b.w / 2 + selectedMap.maxWidthPx / 2
                : b.x + selectedMap.maxWidthPx;
          if (Math.abs(pt.x - bxLine) <= 18 && pt.y >= b.y - 28 && pt.y <= b.y + b.h + 28) {
            recordHistory(`bound:${selectedMap.nodeId}`);
            boundDragRef.current = { nodeId: selectedMap.nodeId, vertical: false, align: selectedMap.textAlign, box: b };
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
        }
      }
      if (selectedMap && selectedMap.side === activeSide && (selectedMap.role === 'text' || selectedMap.role === 'barcode' || selectedMap.role === 'icon')) {
        const b = selectedMap.bounds;
        if (pt.x >= b.x - 16 && pt.x <= b.x + b.w + 16 && pt.y >= b.y - 16 && pt.y <= b.y + b.h + 16) {
          recordHistory(`drag:${selectedMap.nodeId}`);
          boxDragRef.current = { nodeId: selectedMap.nodeId, startX: pt.x, startY: pt.y, origX: b.x, origY: b.y };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }

      // 3. Hit-test live VectorObject -> select & start dragging with Smart Guides
      const hitObj = hitTopVectorObject(pt);
      if (hitObj) {
        const groupIds = expandGroupSelection(hitObj);
        let nextSelIds: string[];
        if (e.shiftKey) {
          const already = selectedVectorIds.includes(hitObj.id);
          nextSelIds = already
            ? selectedVectorIds.filter((id) => !groupIds.includes(id))
            : Array.from(new Set([...selectedVectorIds, ...groupIds]));
        } else if (selectedVectorIds.includes(hitObj.id)) {
          nextSelIds = selectedVectorIds;
        } else {
          nextSelIds = groupIds;
        }
        setSelectedVectorIds(nextSelIds);
        setSelectedNodeId(null);
        setSelectedAnchor(null);
        if (nextSelIds.length > 0) {
          const movingObjs = sideVectorObjects.filter((o) => nextSelIds.includes(o.id));
          const selBox = getSelectionBBox(movingObjs);
          if (selBox) {
            recordHistory(`vec-move:${nextSelIds.join(',')}`);
            const origObjs = new Map<string, VectorObject>();
            for (const o of movingObjs) origObjs.set(o.id, JSON.parse(JSON.stringify(o)));
            vecMoveDragRef.current = { startPt: pt, origObjs, origSelectionBox: selBox };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }
        return;
      }

      // 4. Clicked empty space -> start marquee multi-select box
      if (!e.shiftKey) {
        setSelectedVectorIds([]);
        setSelectedAnchor(null);
      }
      vecMarqueeStartRef.current = pt;
      setMarqueeRect({ x: pt.x, y: pt.y, w: 1, h: 1 });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (activeTool === 'vectorPick') {
      if (visibleVectorElements.length === 0) {
        showToast('请先选中左侧带有「矢量元素」徽章的智能对象图层');
        return;
      }
      const hit = hitTestVectorElement(pt.x, pt.y);
      if (!hit) {
        if (!e.shiftKey) setSelectedVecIds([]);
        return;
      }
      if (e.shiftKey) {
        setSelectedVecIds((prev) =>
          prev.includes(hit.id) ? prev.filter((id) => id !== hit.id) : [...prev, hit.id]
        );
      } else {
        setSelectedVecIds([hit.id]);
      }
      return;
    }
    if (activeTool === 'eyedropper') {
      // Sample from VectorObject fill first, then layer/composite canvas
      const hitVec = hitTopVectorObject(pt);
      let sampledHex: string | null = null;
      let sourceLabel = '画布';
      if (hitVec) {
        if (hitVec.fill.type === 'solid') {
          sampledHex = hitVec.fill.color;
          sourceLabel = `矢量「${hitVec.name}」`;
        } else if (hitVec.fill.type === 'linearGradient' || hitVec.fill.type === 'radialGradient') {
          sampledHex = hitVec.fill.stops[0]?.color || null;
          sourceLabel = `渐变「${hitVec.name}」`;
        } else if (hitVec.stroke.paint.type === 'solid') {
          sampledHex = hitVec.stroke.paint.color;
          sourceLabel = `描边「${hitVec.name}」`;
        }
      }
      if (!sampledHex) {
        const targetCanvas = selectedItem?.node.canvas;
        let sampled = targetCanvas ? samplePixelHex(targetCanvas, pt.x, pt.y) : null;
        if (!sampled && canvasRef.current) {
          const cx = Math.round(pt.x * previewScale);
          const cy = Math.round(pt.y * previewScale);
          sampled = samplePixelHex(canvasRef.current, cx, cy);
        }
        if (sampled) sampledHex = sampled.hex;
      }
      if (sampledHex) {
        setPickedColor(sampledHex);
        if (e.shiftKey) {
          setDefaultStrokeColor(sampledHex);
          setDefaultHasStroke(true);
        } else {
          setDefaultFillColor(sampledHex);
          setDefaultHasFill(true);
        }
        if (selectedVectorIds.length > 0) {
          recordHistory();
          const idSet = new Set(selectedVectorIds);
          setVectorObjects((prev) =>
            prev.map((o) =>
              !idSet.has(o.id)
                ? o
                : e.shiftKey
                  ? {
                      ...o,
                      stroke: {
                        ...o.stroke,
                        width: Math.max(2, o.stroke.width || 4),
                        paint: { type: 'solid', color: sampledHex!, alpha: 1 },
                      },
                    }
                  : { ...o, fill: { type: 'solid', color: sampledHex!, alpha: 1 } }
            )
          );
          showToast(`已吸取 ${sampledHex} 并应用到所选矢量${e.shiftKey ? '描边' : '填色'}`);
        } else {
          showToast(`已从${sourceLabel}吸取颜色 ${sampledHex}`);
        }
      } else {
        showToast('点击处为透明背景，请点在有颜色的图形上');
      }
      return;
    }
    if (activeTool === 'rectSplit') {
      dragStartRef.current = pt;
      setSelectionRect({ x: pt.x, y: pt.y, w: 1, h: 1 });
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const stageRect = stageWrapRef.current?.getBoundingClientRect();
    const pt: Vec2 = {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * docSize.w,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * docSize.h,
    };
    if (activeTool === 'pen' && penDraft) {
      commitPenDraft(false);
      return;
    }
    if (activeTool === 'directSelect' && selectedAnchor) {
      handleToggleSelectedAnchorType();
      showToast('已切换所选锚点的平滑 / 尖角类型');
      return;
    }
    if (activeTool === 'select' || activeTool === 'text') {
      // 1. Double-click on a VectorTextObject -> open in-place floating editor right on canvas!
      const hit = hitTopVectorObject(pt);
      if (hit) {
        if (hit.kind === 'text' && stageRect) {
          setSelectedVectorIds([hit.id]);
          setSelectedNodeId(null);
          setInlineTextEdit({
            kind: 'vector',
            id: hit.id,
            text: hit.text,
            left: Math.max(24, rect.left - stageRect.left + (hit.x / docSize.w) * rect.width),
            top: Math.max(24, rect.top - stageRect.top + (hit.y / docSize.h) * rect.height),
            width: Math.max(180, Math.min(420, (hit.w / docSize.w) * rect.width + 24)),
          });
          return;
        }
        setSelectedVectorIds([hit.id]);
        setActiveTool('directSelect');
        showToast('已进入直接选择模式：拖动锚点/手柄，Alt+点击线段插入锚点，双击切换平滑/尖角');
        return;
      }
      // 2. Double-click on an AKMT adaptive text layer -> open in-place floating editor right on canvas!
      if (selectedMap && selectedMap.side === activeSide && selectedMap.role === 'text' && stageRect) {
        const b = selectedMap.bounds;
        if (pt.x >= b.x - 16 && pt.x <= b.x + b.w + 16 && pt.y >= b.y - 16 && pt.y <= b.y + b.h + 16) {
          setInlineTextEdit({
            kind: 'akmt',
            id: selectedMap.nodeId,
            text: selectedMap.defaultText,
            left: Math.max(24, rect.left - stageRect.left + (b.x / docSize.w) * rect.width),
            top: Math.max(24, rect.top - stageRect.top + (b.y / docSize.h) * rect.height),
            width: Math.max(180, Math.min(420, (b.w / docSize.w) * rect.width + 24)),
          });
        }
      }
    }
  };

  const commitInlineTextEdit = () => {
    if (!inlineTextEdit) return;
    if (inlineTextEdit.kind === 'vector') {
      handleUpdateVectorObject(inlineTextEdit.id, { text: inlineTextEdit.text } as Partial<VectorObject>);
    } else {
      updateMapping(inlineTextEdit.id, { defaultText: inlineTextEdit.text });
    }
    setInlineTextEdit(null);
  };

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const pt: Vec2 = {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * docSize.w,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * docSize.h,
    };
    const hit = hitTopVectorObject(pt);
    let selIds = selectedVectorIds;
    if (hit && !selectedVectorIds.includes(hit.id)) {
      selIds = expandGroupSelection(hit);
      setSelectedVectorIds(selIds);
      setSelectedNodeId(null);
    }
    const selObjs = sideVectorObjects.filter((o) => selIds.includes(o.id));
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      hasSelection: selObjs.length > 0,
      multiSelection: selObjs.length >= 2,
      canUngroup: selObjs.some((o) => Boolean(o.groupId)),
      canPaste: vectorClipboardRef.current.length > 0,
    });
  };

  const handleContextMenuAction = (action: string, payload?: string) => {
    if (action === 'vec-set-akmt-role' && payload && selectedVectorIds.length > 0) {
      recordHistory();
      const idSet = new Set(selectedVectorIds);
      const role = payload as NonNullable<VectorObject['akmt']>['role'];
      setVectorObjects((prev) =>
        prev.map((o) =>
          idSet.has(o.id)
            ? {
                ...o,
                akmt: {
                  ...o.akmt,
                  role,
                  fieldKey: o.akmt?.fieldKey || `vec_${o.id.slice(-4)}`,
                  fieldLabel: o.akmt?.fieldLabel || o.name,
                },
              }
            : o
        )
      );
      showToast(`已将所选 ${selectedVectorIds.length} 个矢量对象绑定为 AKMT「${ROLE_META[role].label}」`);
      return;
    }
    menuActionRef.current(action);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      setPan({ x: panDragRef.current.origX + dx, y: panDragRef.current.origY + dy });
      return;
    }
    const pt = clientToDocCoords(e);
    setCursorDocPos(pt);
    const inv = 1 / Math.max(0.05, stageMetrics.pxPerDoc || zoom * previewScale);

    // 1. Pen tool dragging symmetric cubic handles or rubber-band hover
    if (activeTool === 'pen') {
      if (vecPenDragRef.current && penDraft) {
        const idx = vecPenDragRef.current.anchorIndex;
        setPenDraft((prev) => {
          if (!prev) return prev;
          const nextAnchors = prev.subpath.anchors.map((a, i) => {
            if (i !== idx) return a;
            const dx = pt.x - a.x;
            const dy = pt.y - a.y;
            if (Math.hypot(dx, dy) < 3) return a;
            return {
              ...a,
              outHandle: { x: a.x + dx, y: a.y + dy },
              inHandle: { x: a.x - dx, y: a.y - dy },
              pointType: 'symmetric' as const,
            };
          });
          return { ...prev, subpath: { ...prev.subpath, anchors: nextAnchors }, cursor: pt };
        });
        return;
      }
      if (penDraft) {
        const first = penDraft.subpath.anchors[0];
        const closingHover =
          penDraft.subpath.anchors.length >= 2 &&
          Math.hypot(pt.x - first.x, pt.y - first.y) <= Math.max(10, 12 * inv);
        setPenDraft((prev) => (prev ? { ...prev, cursor: pt, closingHover } : prev));
      }
      return;
    }

    // 2. Shape live drawing
    if (vecShapeDrawRef.current) {
      const dr = vecShapeDrawRef.current;
      let dx = pt.x - dr.startPt.x;
      let dy = pt.y - dr.startPt.y;
      if (e.shiftKey && (dr.tool === 'rect' || dr.tool === 'ellipse')) {
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * m;
        dy = Math.sign(dy || 1) * m;
      }
      setVectorObjects((prev) =>
        prev.map((o) => {
          if (o.id !== dr.objId) return o;
          if (o.kind === 'rect' || o.kind === 'ellipse') {
            if (e.altKey) {
              return {
                ...o,
                x: dr.startPt.x - Math.abs(dx),
                y: dr.startPt.y - Math.abs(dy),
                w: Math.max(2, Math.abs(dx) * 2),
                h: Math.max(2, Math.abs(dy) * 2),
              };
            }
            return {
              ...o,
              x: Math.min(dr.startPt.x, dr.startPt.x + dx),
              y: Math.min(dr.startPt.y, dr.startPt.y + dy),
              w: Math.max(2, Math.abs(dx)),
              h: Math.max(2, Math.abs(dy)),
            };
          }
          if (o.kind === 'polygon') {
            return { ...o, radius: Math.max(4, Math.hypot(dx, dy)) };
          }
          if (o.kind === 'line') {
            let ex = pt.x;
            let ey = pt.y;
            if (e.shiftKey) {
              const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
              const len = Math.hypot(dx, dy);
              ex = dr.startPt.x + Math.cos(ang) * len;
              ey = dr.startPt.y + Math.sin(ang) * len;
            }
            return { ...o, x2: ex, y2: ey };
          }
          return o;
        })
      );
      return;
    }

    // 3. Direct Selection Bezier anchor / handle dragging
    if (vecAnchorDragRef.current) {
      const ad = vecAnchorDragRef.current;
      setVectorObjects((prev) =>
        prev.map((o) => {
          if (o.id !== ad.objectId || o.kind !== 'path') return o;
          const nextSubs = o.subpaths.map((sp, si) => {
            if (si !== ad.subpathIndex) return sp;
            const nextAnchors = sp.anchors.map((a, ai) => {
              if (ai !== ad.anchorIndex) return a;
              if (ad.part === 'anchor') {
                const dx = pt.x - ad.origAnchor.x;
                const dy = pt.y - ad.origAnchor.y;
                return {
                  ...a,
                  x: pt.x,
                  y: pt.y,
                  inHandle: ad.origAnchor.inHandle
                    ? { x: ad.origAnchor.inHandle.x + dx, y: ad.origAnchor.inHandle.y + dy }
                    : null,
                  outHandle: ad.origAnchor.outHandle
                    ? { x: ad.origAnchor.outHandle.x + dx, y: ad.origAnchor.outHandle.y + dy }
                    : null,
                };
              }
              if (ad.part === 'in') {
                const nextIn = { x: pt.x, y: pt.y };
                let nextOut = a.outHandle;
                if (!e.altKey && a.pointType !== 'corner' && a.outHandle) {
                  const lenOut = Math.hypot(a.outHandle.x - a.x, a.outHandle.y - a.y);
                  const dx = a.x - pt.x;
                  const dy = a.y - pt.y;
                  const lenIn = Math.hypot(dx, dy) || 1;
                  nextOut = { x: a.x + (dx / lenIn) * lenOut, y: a.y + (dy / lenIn) * lenOut };
                }
                return { ...a, inHandle: nextIn, outHandle: nextOut, pointType: e.altKey ? 'corner' : a.pointType };
              }
              const nextOut = { x: pt.x, y: pt.y };
              let nextIn = a.inHandle;
              if (!e.altKey && a.pointType !== 'corner' && a.inHandle) {
                const lenIn = Math.hypot(a.inHandle.x - a.x, a.inHandle.y - a.y);
                const dx = a.x - pt.x;
                const dy = a.y - pt.y;
                const lenOut = Math.hypot(dx, dy) || 1;
                nextIn = { x: a.x + (dx / lenOut) * lenIn, y: a.y + (dy / lenOut) * lenIn };
              }
              return { ...a, inHandle: nextIn, outHandle: nextOut, pointType: e.altKey ? 'corner' : a.pointType };
            });
            return { ...sp, anchors: nextAnchors };
          });
          return { ...o, subpaths: nextSubs };
        })
      );
      return;
    }

    // 4. Interactive Gradient Tool dragging (both VectorObject & AKMT gradientFill PSD layer!)
    if (akmtGradDragRef.current) {
      const gd = akmtGradDragRef.current;
      const dx = pt.x - gd.startPt.x;
      const dy = pt.y - gd.startPt.y;
      if (Math.hypot(dx, dy) >= 6) {
        let angleDeg = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) - 90);
        if (e.shiftKey) angleDeg = Math.round(angleDeg / 15) * 15;
        setMappings((prev) => {
          const cur = prev[gd.nodeId];
          if (!cur) return prev;
          return { ...prev, [gd.nodeId]: { ...cur, gradient: { ...cur.gradient, angleDeg } } };
        });
      }
      return;
    }
    if (vecGradientDragRef.current) {
      const gd = vecGradientDragRef.current;
      const b = gd.bbox;
      setVectorObjects((prev) =>
        prev.map((o) => {
          if (o.id !== gd.objId) return o;
          if (gd.mode === 'stop' && gd.stopIndex !== undefined && (o.fill.type === 'linearGradient' || o.fill.type === 'radialGradient')) {
            const p1 =
              o.fill.type === 'linearGradient'
                ? { x: b.x + o.fill.x1 * b.w, y: b.y + o.fill.y1 * b.h }
                : { x: b.x + o.fill.cx * b.w, y: b.y + o.fill.cy * b.h };
            const p2 =
              o.fill.type === 'linearGradient'
                ? { x: b.x + o.fill.x2 * b.w, y: b.y + o.fill.y2 * b.h }
                : { x: b.x + o.fill.cx * b.w + o.fill.r * Math.max(b.w, b.h), y: b.y + o.fill.cy * b.h };
            const vx = p2.x - p1.x;
            const vy = p2.y - p1.y;
            const lenSq = vx * vx + vy * vy || 1;
            const t = Math.max(0, Math.min(1, ((pt.x - p1.x) * vx + (pt.y - p1.y) * vy) / lenSq));
            const nextStops = o.fill.stops.map((s, i) => (i === gd.stopIndex ? { ...s, offset: t } : s));
            return { ...o, fill: { ...o.fill, stops: nextStops } };
          }
          if (o.fill.type === 'linearGradient') {
            const nx2 = (pt.x - b.x) / Math.max(1, b.w);
            const ny2 = (pt.y - b.y) / Math.max(1, b.h);
            return { ...o, fill: { ...o.fill, x2: nx2, y2: ny2 } };
          }
          if (o.fill.type === 'radialGradient') {
            const rNorm = Math.max(0.05, Math.hypot(pt.x - gd.startPt.x, pt.y - gd.startPt.y) / Math.max(1, b.w, b.h));
            return { ...o, fill: { ...o.fill, r: rNorm } };
          }
          return o;
        })
      );
      return;
    }

    // 5. Vector corner radius live drag
    if (vecCornerDragRef.current) {
      const cd = vecCornerDragRef.current;
      const distX = Math.max(0, pt.x - cd.box.x);
      const distY = Math.max(0, pt.y - cd.box.y);
      const nextR = Math.round(Math.min(cd.box.w / 2, cd.box.h / 2, Math.min(distX, distY)));
      setVectorObjects((prev) =>
        prev.map((o) => (o.id === cd.objId && o.kind === 'rect' ? { ...o, cornerRadius: nextR } : o))
      );
      return;
    }

    // 6. Vector rotation knob drag
    if (vecRotateDragRef.current) {
      const rd = vecRotateDragRef.current;
      const curAng = Math.atan2(pt.y - rd.center.y, pt.x - rd.center.x);
      let deltaDeg = ((curAng - rd.startAngle) * 180) / Math.PI;
      if (e.shiftKey) deltaDeg = Math.round(deltaDeg / 15) * 15;
      setVectorObjects((prev) =>
        prev.map((o) => {
          const orig = rd.origAngles.get(o.id);
          return orig !== undefined ? { ...o, rotationDeg: Math.round(orig + deltaDeg) } : o;
        })
      );
      return;
    }

    // 7. Vector 8-handle scale drag
    if (vecScaleDragRef.current) {
      const sd = vecScaleDragRef.current;
      const ob = sd.origBox;
      let x1 = ob.x;
      let y1 = ob.y;
      let x2 = ob.x + ob.w;
      let y2 = ob.y + ob.h;
      if (sd.handle.includes('w')) x1 = Math.min(x2 - 4, pt.x);
      if (sd.handle.includes('e')) x2 = Math.max(x1 + 4, pt.x);
      if (sd.handle.includes('n')) y1 = Math.min(y2 - 4, pt.y);
      if (sd.handle.includes('s')) y2 = Math.max(y1 + 4, pt.y);
      let nw = Math.max(4, x2 - x1);
      let nh = Math.max(4, y2 - y1);
      if (e.shiftKey && sd.handle.length === 2) {
        const ratio = ob.w / Math.max(1, ob.h);
        if (nw / nh > ratio) nh = nw / ratio;
        else nw = nh * ratio;
        if (sd.handle.includes('w')) x1 = x2 - nw;
        if (sd.handle.includes('n')) y1 = y2 - nh;
      }
      const nextBox: VectorRect = { x: x1, y: y1, w: nw, h: nh };
      setVectorObjects((prev) =>
        prev.map((o) => {
          const orig = sd.origObjs.get(o.id);
          return orig ? scaleObjectInBox(orig, ob, nextBox) : o;
        })
      );
      return;
    }

    // 8. Vector move drag with Smart Guides snapping
    if (vecMoveDragRef.current) {
      const md = vecMoveDragRef.current;
      let dx = pt.x - md.startPt.x;
      let dy = pt.y - md.startPt.y;
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      if (snapSmartGuides && !e.altKey) {
        const candidateBox: VectorRect = {
          x: md.origSelectionBox.x + dx,
          y: md.origSelectionBox.y + dy,
          w: md.origSelectionBox.w,
          h: md.origSelectionBox.h,
        };
        const otherBoxes = sideVectorObjects
          .filter((o) => !md.origObjs.has(o.id) && o.visible)
          .map((o) => getObjectBBox(o));
        const snapped = computeSmartGuides(candidateBox, otherBoxes, docSize, Math.max(6, 7 * inv));
        dx += snapped.dx;
        dy += snapped.dy;
        setSmartGuides(snapped.guides);
      } else {
        setSmartGuides([]);
      }
      setVectorObjects((prev) =>
        prev.map((o) => {
          const orig = md.origObjs.get(o.id);
          return orig ? translateObject(orig, dx, dy) : o;
        })
      );
      return;
    }

    // 9. Vector marquee selection box drag
    if (vecMarqueeStartRef.current) {
      const s = vecMarqueeStartRef.current;
      setMarqueeRect({
        x: Math.min(s.x, pt.x),
        y: Math.min(s.y, pt.y),
        w: Math.max(1, Math.abs(pt.x - s.x)),
        h: Math.max(1, Math.abs(pt.y - s.y)),
      });
      return;
    }

    // --- Existing AKMT Drag Handlers ---
    if (resizeDragRef.current) {
      const rd = resizeDragRef.current;
      const dx = pt.x - rd.startX;
      const dy = pt.y - rd.startY;
      const next: CanvasRect = { ...rd.orig };
      if (rd.edge === 'n') {
        const ny = Math.min(rd.orig.y + rd.orig.h - 24, Math.round(rd.orig.y + dy));
        next.y = Math.max(0, ny);
        next.h = Math.max(24, rd.orig.y + rd.orig.h - next.y);
      } else if (rd.edge === 's') {
        next.h = Math.max(24, Math.round(rd.orig.h + dy));
      } else if (rd.edge === 'w') {
        const nx = Math.min(rd.orig.x + rd.orig.w - 24, Math.round(rd.orig.x + dx));
        next.x = Math.max(0, nx);
        next.w = Math.max(24, rd.orig.x + rd.orig.w - next.x);
      } else if (rd.edge === 'e') {
        next.w = Math.max(24, Math.round(rd.orig.w + dx));
      }
      setMappings((prev) => {
        const cur = prev[rd.nodeId];
        if (!cur) return prev;
        return { ...prev, [rd.nodeId]: { ...cur, bounds: next } };
      });
      return;
    }
    if (boundDragRef.current) {
      const bd = boundDragRef.current;
      let nextMaxW = 100;
      if (bd.vertical) {
        nextMaxW = Math.max(40, Math.round(pt.y - bd.box.y));
      } else if (bd.align === 'right') {
        nextMaxW = Math.max(40, Math.round(bd.box.x + bd.box.w - pt.x));
      } else if (bd.align === 'center') {
        nextMaxW = Math.max(40, Math.round(Math.abs(pt.x - (bd.box.x + bd.box.w / 2)) * 2));
      } else {
        nextMaxW = Math.max(40, Math.round(pt.x - bd.box.x));
      }
      setMappings((prev) => {
        const cur = prev[bd.nodeId];
        if (!cur) return prev;
        return { ...prev, [bd.nodeId]: { ...cur, maxWidthPx: nextMaxW } };
      });
      return;
    }
    if (boxDragRef.current) {
      const bd = boxDragRef.current;
      const nx = Math.round(bd.origX + (pt.x - bd.startX));
      const ny = Math.round(bd.origY + (pt.y - bd.startY));
      setMappings((prev) => {
        const cur = prev[bd.nodeId];
        if (!cur) return prev;
        return { ...prev, [bd.nodeId]: { ...cur, bounds: { ...cur.bounds, x: nx, y: ny } } };
      });
      return;
    }
    if (activeTool === 'vectorPick') {
      const hit = hitTestVectorElement(pt.x, pt.y);
      setHoveredVecId(hit?.id ?? null);
      return;
    }
    if (activeTool === 'select' || activeTool === 'directSelect' || activeTool === 'gradient') {
      const hitObj = hitTopVectorObject(pt);
      setHoveredVectorObjId(hitObj?.id ?? null);
      return;
    }
    if (activeTool !== 'rectSplit' || !dragStartRef.current) return;
    const s = dragStartRef.current;
    setSelectionRect({
      x: Math.min(s.x, pt.x),
      y: Math.min(s.y, pt.y),
      w: Math.max(4, Math.abs(pt.x - s.x)),
      h: Math.max(4, Math.abs(pt.y - s.y)),
    });
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const release = () => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    };
    if (panDragRef.current) { panDragRef.current = null; release(); return; }
    if (vecPenDragRef.current) { vecPenDragRef.current = null; release(); return; }
    if (vecShapeDrawRef.current) { vecShapeDrawRef.current = null; release(); return; }
    if (vecAnchorDragRef.current) { vecAnchorDragRef.current = null; release(); return; }
    if (akmtGradDragRef.current) { akmtGradDragRef.current = null; release(); return; }
    if (vecGradientDragRef.current) { vecGradientDragRef.current = null; release(); return; }
    if (vecCornerDragRef.current) { vecCornerDragRef.current = null; release(); return; }
    if (vecRotateDragRef.current) { vecRotateDragRef.current = null; release(); return; }
    if (vecScaleDragRef.current) { vecScaleDragRef.current = null; release(); return; }
    if (vecMoveDragRef.current) {
      vecMoveDragRef.current = null;
      setSmartGuides([]);
      release();
      return;
    }
    if (vecMarqueeStartRef.current) {
      vecMarqueeStartRef.current = null;
      if (marqueeRect && marqueeRect.w > 4 && marqueeRect.h > 4) {
        const hits = sideVectorObjects
          .filter((o) => {
            if (!o.visible || o.locked) return false;
            const b = getObjectBBox(o);
            return (
              b.x < marqueeRect.x + marqueeRect.w &&
              b.x + b.w > marqueeRect.x &&
              b.y < marqueeRect.y + marqueeRect.h &&
              b.y + b.h > marqueeRect.y
            );
          })
          .map((o) => o.id);
        setSelectedVectorIds((prev) => (e.shiftKey ? Array.from(new Set([...prev, ...hits])) : hits));
        if (hits.length > 0) setSelectedNodeId(null);
      }
      setMarqueeRect(null);
      release();
      return;
    }
    if (resizeDragRef.current) { resizeDragRef.current = null; release(); return; }
    if (boundDragRef.current) { boundDragRef.current = null; release(); return; }
    if (boxDragRef.current) { boxDragRef.current = null; release(); return; }
    if (dragStartRef.current) { dragStartRef.current = null; release(); }
  };

  // --- Export .akmt (to file or straight into Built-in Generator) ---
  const handleExportAkmt = async (mode: 'save' | 'send-to-generator' = 'save') => {
    if (items.length === 0 && vectorObjects.length === 0) return;
    setBusyMsg(mode === 'send-to-generator' ? '正在打包并发送到内置生成器…' : '正在打包 .akmt 模板包…');
    try {
      const fieldsMap = new Map<string, AkmtFieldDef>();
      const assetsMap = new Map<string, Uint8Array>();
      const frontLayers: AkmtLayer[] = [];
      const backLayers: AkmtLayer[] = [];
      const psdGroupsOrder = new Map<string, { side: 'front' | 'back'; layerIds: string[] }>();
      const whiteInkSourceIds: string[] = [];
      const topLayerIds: string[] = [];
      const midLayerIds: string[] = [];
      const backLayerIds: string[] = [];
      const translucentLayerIds: string[] = [];

      let seq = 1;
      const clipBaseBySide: { front: HTMLCanvasElement | null; back: HTMLCanvasElement | null } = {
        front: null,
        back: null,
      };
      for (const item of items) {
        const m = mappings[item.node.id];
        if (!m || !m.visible || m.role === 'ignore') continue;
        const layerId = `L${seq++}`;
        const sideClipBase = clipBaseBySide[m.side];
        if (!item.node.clipping && item.node.canvas) {
          clipBaseBySide[m.side] = item.node.canvas;
        }

        let clipMaskAsset: string | undefined;
        if (m.usePsdMaskAsClip && item.node.maskCanvas) {
          const mb = await new Promise<Blob | null>((r) => item.node.maskCanvas!.toBlob(r, 'image/png'));
          if (mb) {
            clipMaskAsset = `assets/${layerId}_mask.png`;
            assetsMap.set(clipMaskAsset, new Uint8Array(await mb.arrayBuffer()));
          }
        }

        let layer: AkmtLayer | null = null;

        if (m.role === 'static' || m.role === 'solidTint' || m.role === 'gradientFill') {
          let assetPath: string | undefined;
          let bounds = m.bounds;
          if (item.node.canvas) {
            let exportCanvas = item.node.canvas;
            if (item.node.clipping && sideClipBase) {
              const clipped = document.createElement('canvas');
              clipped.width = docSize.w;
              clipped.height = docSize.h;
              const cctx = clipped.getContext('2d')!;
              cctx.drawImage(exportCanvas, 0, 0);
              cctx.globalCompositeOperation = 'destination-in';
              cctx.drawImage(sideClipBase, 0, 0);
              exportCanvas = clipped;
            }
            const trimmed = await canvasToTrimmedPngBytes(exportCanvas, docSize.w, docSize.h);
            if (trimmed) {
              assetPath = `assets/${layerId}.png`;
              assetsMap.set(assetPath, trimmed.pngBytes);
              bounds = trimmed.bounds;
            }
          }
          if (m.role === 'static' && assetPath) {
            layer = {
              id: layerId,
              name: item.node.name,
              type: 'static',
              visible: true,
              bounds,
              opacity: item.node.opacity,
              blendMode: item.node.blendMode,
              asset: assetPath,
            };
          } else if (m.role === 'solidTint' && assetPath) {
            const fid = m.fieldKey.trim() || `color_${layerId}`;
            if (!fieldsMap.has(fid)) {
              fieldsMap.set(fid, {
                id: fid,
                type: 'color',
                label: m.fieldLabel || item.node.name,
                group: '配色与渐变',
                defaultValue: m.colorHex,
              });
            }
            layer = {
              id: layerId,
              name: item.node.name,
              type: 'solidTint',
              visible: true,
              bounds,
              opacity: item.node.opacity,
              blendMode: item.node.blendMode,
              asset: assetPath,
              colorFieldId: fid,
            };
          } else if (m.role === 'gradientFill') {
            const fid = m.fieldKey.trim() || `grad_${layerId}`;
            if (!fieldsMap.has(fid)) {
              fieldsMap.set(fid, {
                id: fid,
                type: 'gradient',
                label: m.fieldLabel || item.node.name,
                group: '配色与渐变',
                defaultValue: m.gradient,
                allowNoise: m.noiseOverlay,
              });
            }
            layer = {
              id: layerId,
              name: item.node.name,
              type: 'gradientFill',
              visible: true,
              bounds,
              opacity: item.node.opacity,
              blendMode: item.node.blendMode,
              asset: assetPath,
              gradientFieldId: fid,
              noiseOverlay: m.noiseOverlay,
            };
          }
        } else if (m.role === 'imageSlot') {
          const fid = m.fieldKey.trim() || `slot_${layerId}`;
          if (!fieldsMap.has(fid)) {
            fieldsMap.set(fid, {
              id: fid,
              type: 'imageSlot',
              label: m.fieldLabel || item.node.name,
              group: '立绘与图片槽',
              allowPenMask: true,
            });
          }
          layer = {
            id: layerId,
            name: item.node.name,
            type: 'imageSlot',
            visible: true,
            bounds: { x: 0, y: 0, w: docSize.w, h: docSize.h },
            opacity: item.node.opacity,
            blendMode: item.node.blendMode,
            clipMaskAsset,
            slotFieldId: fid,
            fit: m.fit,
            mirrorX: m.mirrorX,
            useAlphaLevels: true,
            usePenMask: true,
          };
        } else if (m.role === 'text') {
          const fid = m.fieldKey.trim() || `text_${layerId}`;
          const colorFid = `${fid}_color`;
          const gradFid = `${fid}_grad`;
          if (!fieldsMap.has(fid)) {
            fieldsMap.set(fid, {
              id: fid,
              type: 'text',
              label: m.fieldLabel || item.node.name,
              group: '文字内容',
              defaultValue: m.defaultText,
              multiline: m.defaultText.includes('\n') || m.fontSizePx >= 56,
              allowFontPick: true,
              defaultFont: m.fontFamily,
            });
          }
          if (m.textUseGradient) {
            if (!fieldsMap.has(gradFid)) {
              fieldsMap.set(gradFid, {
                id: gradFid,
                type: 'gradient',
                label: `${m.fieldLabel || item.node.name}渐变`,
                group: '文字内容',
                defaultValue: m.gradient,
              });
            }
          } else if (!fieldsMap.has(colorFid)) {
            fieldsMap.set(colorFid, {
              id: colorFid,
              type: 'color',
              label: `${m.fieldLabel || item.node.name}颜色`,
              group: '文字内容',
              defaultValue: m.colorHex,
            });
          }
          const suffixFid = `${fid}_suffix`;
          if (m.alterSuffixEnabled && !fieldsMap.has(suffixFid)) {
            fieldsMap.set(suffixFid, {
              id: suffixFid,
              type: 'text',
              label: `${m.fieldLabel || item.node.name} · 异格后缀（留空为普通干员）`,
              group: '文字内容',
              defaultValue: m.alterSuffixText || '',
            });
          }
          layer = {
            id: layerId,
            name: item.node.name,
            type: 'text',
            visible: true,
            bounds: m.bounds,
            opacity: item.node.opacity,
            blendMode: item.node.blendMode,
            textFieldId: fid,
            fontSizePx: m.fontSizePx,
            fontWeight: m.fontWeight,
            fontStretch: m.fontStretch && m.fontStretch !== 'normal' ? m.fontStretch : undefined,
            fontFamily: m.fontFamily,
            colorFieldId: m.textUseGradient ? undefined : colorFid,
            gradientFieldId: m.textUseGradient ? gradFid : undefined,
            align: m.textAlign,
            letterSpacingPx: m.letterSpacingPx,
            lineHeight: m.lineHeight,
            vertical: m.verticalText,
            rotationDeg: m.rotationDeg,
            maxWidthPx: m.maxWidthPx,
            uppercase: m.uppercase,
            strokeWidthPx: m.strokeWidthPx > 0 ? m.strokeWidthPx : undefined,
            strokeColor: m.strokeWidthPx > 0 ? m.strokeColor : undefined,
            knockout: m.knockout || undefined,
            autoRule: m.autoRuleEnabled
              ? {
                  enabled: true,
                  position: m.autoRulePos,
                  gapPx: m.autoRuleGapPx,
                  thicknessPx: m.autoRuleThicknessPx,
                  color: m.autoRuleColor || undefined,
                  extraWidthPx: m.autoRuleExtraPx,
                }
              : undefined,
            alterSuffix: m.alterSuffixEnabled
              ? {
                  enabled: true,
                  suffixFieldId: suffixFid,
                  defaultSuffix: m.alterSuffixText || '',
                  scaleRatio: m.alterSuffixScale ?? 0.52,
                  gapPx: m.alterSuffixGapPx ?? 16,
                }
              : undefined,
          };
        } else if (m.role === 'barcode') {
          const fid = m.fieldKey.trim() || `barcode_${layerId}`;
          if (!fieldsMap.has(fid)) {
            fieldsMap.set(fid, {
              id: fid,
              type: 'text',
              label: m.fieldLabel || '条形码内容',
              group: '文字内容',
              defaultValue: m.defaultText || 'RHODES-ISLAND',
            });
          }
          layer = {
            id: layerId,
            name: item.node.name,
            type: 'barcode',
            visible: true,
            bounds: m.bounds,
            opacity: item.node.opacity,
            blendMode: item.node.blendMode,
            format: m.barcodeFormat || 'code128',
            textFieldId: fid,
            orientation: m.barcodeOrientation || (m.bounds.h > m.bounds.w ? 'vertical' : 'horizontal'),
            fixedColor: m.colorHex,
          };
        } else if (m.role === 'icon') {
          const fid = m.fieldKey.trim() || `icon_${layerId}`;
          if (!fieldsMap.has(fid)) {
            fieldsMap.set(fid, {
              id: fid,
              type: 'icon',
              label: m.fieldLabel || '图标选择',
              group: '图标与徽章',
              iconKind: m.iconKind,
              defaultValue: m.iconKind === 'faction' ? 'faction-00' : m.iconKind === 'class' ? 'GUARD' : '',
            });
          }
          layer = {
            id: layerId,
            name: item.node.name,
            type: 'icon',
            visible: true,
            bounds: m.bounds,
            opacity: item.node.opacity,
            blendMode: item.node.blendMode,
            iconFieldId: fid,
            iconKind: m.iconKind,
            fixedColor: m.colorHex,
          };
        }

        if (!layer) continue;
        if (m.side === 'front') frontLayers.push(layer);
        else backLayers.push(layer);

        const gKey = `${m.side}::${m.psdGroupName || (m.side === 'back' ? '背面' : '人物层')}`;
        const existingG = psdGroupsOrder.get(gKey);
        if (existingG) existingG.layerIds.push(layerId);
        else psdGroupsOrder.set(gKey, { side: m.side, layerIds: [layerId] });

        if (m.includeInWhiteInk) whiteInkSourceIds.push(layerId);
        if (m.acrylic3dSlot === 'top') topLayerIds.push(layerId);
        else if (m.acrylic3dSlot === 'mid') midLayerIds.push(layerId);
        else if (m.acrylic3dSlot === 'back') backLayerIds.push(layerId);
        else if (m.acrylic3dSlot === 'translucent') translucentLayerIds.push(layerId);
      }

      // Also export all live Illustrator Vector Objects according to their AKMT role
      for (const vObj of vectorObjects) {
        const layerId = `V${seq++}`;
        const vLayer = await exportVectorObjectToAkmtLayer(
          vObj,
          layerId,
          docSize.w,
          docSize.h,
          fieldsMap,
          assetsMap
        );
        if (!vLayer) continue;
        if (vObj.side === 'front') frontLayers.push(vLayer);
        else backLayers.push(vLayer);

        const defaultGroup =
          vObj.akmt?.psdGroupName ||
          (vObj.side === 'back' ? '背面' : vLayer.type === 'text' ? '文字层-白' : '矢量图层');
        const gKey = `${vObj.side}::${defaultGroup}`;
        const existingG = psdGroupsOrder.get(gKey);
        if (existingG) existingG.layerIds.push(layerId);
        else psdGroupsOrder.set(gKey, { side: vObj.side, layerIds: [layerId] });

        if (vObj.akmt?.includeInWhiteInk ?? vObj.side === 'back') whiteInkSourceIds.push(layerId);
        const slot = vObj.akmt?.acrylic3dSlot ?? (vObj.side === 'back' ? 'back' : 'top');
        if (slot === 'top') topLayerIds.push(layerId);
        else if (slot === 'mid') midLayerIds.push(layerId);
        else if (slot === 'back') backLayerIds.push(layerId);
        else if (slot === 'translucent') translucentLayerIds.push(layerId);
      }

      const psdGroups: AkmtPsdGroupSpec[] = [];
      if (whiteInkSourceIds.length > 0) {
        psdGroups.push({
          name: '背面白墨',
          side: 'back',
          kind: 'whiteInk',
          whiteInkSourceIds,
          mirrored: true,
        });
      }
      for (const [gKey, info] of psdGroupsOrder.entries()) {
        psdGroups.push({
          name: gKey.split('::')[1],
          side: info.side,
          kind: 'layers',
          layerIds: info.layerIds,
          mirrored: info.side === 'back',
        });
      }

      const cutline: AkmtCutlineSpec =
        cutlineMode === 'preset'
          ? { mode: 'preset', presetId: cutlinePreset }
          : { mode: 'rect', cornerRadiusPx };

      const fontDefs: Array<{ family: string; asset: string; weight?: string }> = [];
      for (const cf of customFonts) {
        const assetPath = `fonts/${cf.fileName}`;
        assetsMap.set(assetPath, cf.bytes);
        fontDefs.push({ family: cf.family, asset: assetPath, weight: '100 900' });
      }

      const manifest: AkmtManifestV1 = {
        schemaVersion: 1,
        meta: {
          id: `${tplName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '') || 'custom'}-${Date.now().toString(36)}`,
          name: tplName.trim() || '自定义模板',
          author: tplAuthor.trim() || undefined,
          version: '1.0.0',
          thumbnail: 'preview.png',
        },
        canvas: { width: docSize.w, height: docSize.h, dpi: 600, thicknessMm },
        cutline,
        fonts: fontDefs.length > 0 ? fontDefs : undefined,
        fields: Array.from(fieldsMap.values()),
        sides: { front: frontLayers, back: backLayers, backMirroredPrint: true },
        outputs: {
          psd: { groups: psdGroups },
          acrylic3d: {
            topLayerIds,
            midLayerIds,
            backLayerIds,
            translucentLayerIds: translucentLayerIds.length ? translucentLayerIds : undefined,
          },
          promo: { layout: backLayers.length > 0 ? 'side-by-side' : 'front-only', gapPx: 0 },
        },
      };

      let previewBytes: Uint8Array | undefined;
      if (canvasRef.current) {
        const pb = await new Promise<Blob | null>((r) => canvasRef.current!.toBlob(r, 'image/png'));
        if (pb) previewBytes = new Uint8Array(await pb.arrayBuffer());
      }

      const zipBytes = packAkmtZip(manifest, assetsMap, previewBytes);
      const fileName = `${manifest.meta.name}.akmt`;

      if (mode === 'send-to-generator' && onSendAkmtToGenerator) {
        onSendAkmtToGenerator(fileName, zipBytes);
        return;
      }

      if (window.akmtDesktop?.saveAkmtFile) {
        const res = await window.akmtDesktop.saveAkmtFile(fileName, zipBytes);
        if (res.saved) {
          showToast(`已导出模板包到：${res.filePath}`);
        }
      } else {
        const copy = new Uint8Array(zipBytes.byteLength);
        copy.set(zipBytes);
        const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 8000);
        showToast(`已导出 ${fileName}`);
      }
    } catch (err) {
      showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyMsg(null);
    }
  };

  const displayItems = useMemo(() => [...items].reverse(), [items]);

  const layerTreeRows = useMemo(() => {
    type FolderRow = { kind: 'folder'; key: string; path: string; name: string; depth: number; memberIds: string[] };
    type LayerRow = { kind: 'layer'; key: string; item: StudioLayerItem; depth: number; isClipBase: boolean };
    const rows: Array<FolderRow | LayerRow> = [];

    // Precompute member IDs per folder path prefix
    const folderMembers = new Map<string, string[]>();
    for (const it of displayItems) {
      if (!it.groupPath) continue;
      const segs = it.groupPath.split('/').filter(Boolean);
      let prefix = '';
      for (const seg of segs) {
        prefix = prefix ? `${prefix}/${seg}` : seg;
        const arr = folderMembers.get(prefix) ?? [];
        arr.push(it.node.id);
        folderMembers.set(prefix, arr);
      }
    }

    let prevSegs: string[] = [];
    for (let i = 0; i < displayItems.length; i++) {
      const it = displayItems[i];
      const segs = it.groupPath ? it.groupPath.split('/').filter(Boolean) : [];

      // Find first differing segment from previous item
      let common = 0;
      while (common < prevSegs.length && common < segs.length && prevSegs[common] === segs[common]) {
        common++;
      }

      // Emit folder headers for newly entered segments
      let prefix = segs.slice(0, common).join('/');
      let ancestorCollapsed = false;
      {
        let pCheck = '';
        for (let d = 0; d < common; d++) {
          pCheck = pCheck ? `${pCheck}/${segs[d]}` : segs[d];
          if (collapsedLayerGroups[pCheck]) {
            ancestorCollapsed = true;
            break;
          }
        }
      }

      for (let d = common; d < segs.length; d++) {
        prefix = prefix ? `${prefix}/${segs[d]}` : segs[d];
        if (!ancestorCollapsed) {
          rows.push({
            kind: 'folder',
            key: `folder:${i}:${prefix}`,
            path: prefix,
            name: segs[d],
            depth: d,
            memberIds: folderMembers.get(prefix) ?? [],
          });
        }
        if (collapsedLayerGroups[prefix]) {
          ancestorCollapsed = true;
        }
      }

      prevSegs = segs;
      if (ancestorCollapsed) continue;

      // A layer is a clipping base if the layer visually above it (i - 1) has clipping === true
      const itemAbove = i > 0 ? displayItems[i - 1] : null;
      const isClipBase = Boolean(!it.node.clipping && itemAbove && itemAbove.node.clipping);

      rows.push({
        kind: 'layer',
        key: it.node.id,
        item: it,
        depth: segs.length,
        isClipBase,
      });
    }
    return rows;
  }, [displayItems, collapsedLayerGroups]);

  const workspaceReady = items.length > 0 || vectorObjects.length > 0 || hasBlankArtboard;

  const liveTestFields = useMemo<LiveTestFieldItem[]>(() => {
    const map = new Map<string, LiveTestFieldItem>();
    for (const item of items) {
      const m = mappings[item.node.id];
      if (!m || !m.visible) continue;
      if (m.role === 'text') {
        const key = m.fieldKey || `text_${item.node.id}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            label: m.fieldLabel || item.node.name,
            kind: 'text',
            defaultText: m.defaultText,
            hasAlterSuffix: Boolean(m.alterSuffixEnabled),
            defaultSuffix: m.alterSuffixText || '',
          });
        }
      } else if (m.role === 'barcode') {
        const key = m.fieldKey || `barcode_${item.node.id}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            label: m.fieldLabel || item.node.name,
            kind: 'barcode',
            defaultText: m.defaultText || 'ARKNIGHTS - RHODES',
          });
        }
      } else if (m.role === 'solidTint') {
        const key = m.fieldKey || `color_${item.node.id}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            label: m.fieldLabel || item.node.name,
            kind: 'color',
            defaultColor: m.colorHex || '#0eb1f4',
          });
        }
      } else if (m.role === 'gradientFill') {
        const key = m.fieldKey || `grad_${item.node.id}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            label: m.fieldLabel || item.node.name,
            kind: 'gradient',
            defaultGradient: m.gradient,
          });
        }
      }
    }
    for (const o of vectorObjects) {
      if (!o.visible || !o.akmt) continue;
      const r = o.akmt.role;
      if (r === 'text' && o.kind === 'text') {
        const key = o.akmt.fieldKey || `vec_${o.id.slice(-4)}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            label: o.akmt.fieldLabel || o.name,
            kind: 'text',
            defaultText: o.text,
            hasAlterSuffix: Boolean(o.akmt.alterSuffixEnabled),
            defaultSuffix: o.akmt.alterSuffixText || '',
          });
        }
      } else if (r === 'barcode') {
        const key = o.akmt.fieldKey || `vec_${o.id.slice(-4)}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            label: o.akmt.fieldLabel || o.name,
            kind: 'barcode',
            defaultText: o.kind === 'text' ? o.text || 'ARKNIGHTS - RHODES' : 'ARKNIGHTS - RHODES',
          });
        }
      } else if (r === 'solidTint') {
        const key = o.akmt.fieldKey || `vec_${o.id.slice(-4)}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            label: o.akmt.fieldLabel || o.name,
            kind: 'color',
            defaultColor: o.fill.type === 'solid' ? o.fill.color : '#0eb1f4',
          });
        }
      } else if (r === 'gradientFill') {
        const key = o.akmt.fieldKey || `vec_${o.id.slice(-4)}`;
        if (!map.has(key)) {
          const defGrad: AkmtGradientValue =
            o.fill.type === 'linearGradient'
              ? {
                  angleDeg: Math.round((Math.atan2(o.fill.y2 - o.fill.y1, o.fill.x2 - o.fill.x1) * 180) / Math.PI - 90),
                  solidMode: false,
                  stops: o.fill.stops.map((s) => ({ offset: s.offset, color: s.color, alpha: s.alpha ?? 1 })),
                }
              : {
                  angleDeg: 0,
                  solidMode: false,
                  stops: [
                    { offset: 0, color: o.fill.type === 'solid' ? o.fill.color : '#0eb1f4', alpha: 1 },
                    { offset: 1, color: '#1e3a8a', alpha: 1 },
                  ],
                };
          map.set(key, {
            key,
            label: o.akmt.fieldLabel || o.name,
            kind: 'gradient',
            defaultGradient: defGrad,
          });
        }
      }
    }
    return Array.from(map.values());
  }, [items, mappings, vectorObjects]);

  const realZoomPct = Math.max(1, Math.round((stageMetrics.pxPerDoc || zoom * previewScale) * 100));

  const handleSelectZoomPreset = (preset: 'fit' | number) => {
    if (preset === 'fit') {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const basePxPerDoc = (stageMetrics.pxPerDoc || previewScale) / Math.max(0.05, zoom);
    const nextZoom = Math.max(0.15, Math.min(8, +(preset / Math.max(0.01, basePxPerDoc)).toFixed(3)));
    setZoom(nextZoom);
    setPan({ x: 0, y: 0 });
  };

  const selectionSummary = useMemo(() => {
    if (selectedVectorObjects.length > 1) return `已选 ${selectedVectorObjects.length} 个矢量对象`;
    if (selectedVectorObjects.length === 1) return `矢量：${selectedVectorObjects[0].name}`;
    if (selectedItem && selectedMap) return `图层：${selectedItem.node.name}（${ROLE_META[selectedMap.role].label}）`;
    return '';
  }, [selectedVectorObjects, selectedItem, selectedMap]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--bg)', color: 'var(--text)' }}>
      {/* Hidden inputs */}
      <input ref={mainPsdRef} type="file" accept=".psd" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleLoadPsd(f, 'main'); e.target.value = ''; }} />
      <input ref={backPsdRef} type="file" accept=".psd" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleLoadPsd(f, 'back'); e.target.value = ''; }} />
      <input ref={sidecarRef} type="file" accept=".ai,.svg,.pdf" multiple style={{ display: 'none' }} onChange={(e) => { if (e.target.files) void handleLoadSidecars(e.target.files); e.target.value = ''; }} />
      <input ref={importVectorFileRef} type="file" accept=".ai,.svg,.pdf" multiple style={{ display: 'none' }} onChange={(e) => { if (e.target.files) void handleImportStandaloneVector(e.target.files); e.target.value = ''; }} />
      <input
        ref={customFontRef}
        type="file"
        accept=".ttf,.otf,.woff2"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const buf = await f.arrayBuffer();
            const family = f.name.replace(/\.(ttf|otf|woff2)$/i, '').replace(/[^\w\u4e00-\u9fa5 -]/g, '').trim() || `CustomFont_${Date.now()}`;
            const face = new FontFace(family, buf);
            await face.load();
            document.fonts.add(face);
            setCustomFonts((prev) => [...prev.filter((x) => x.family !== family), { family, fileName: f.name, bytes: new Uint8Array(buf) }]);
            if (selectedNodeId && mappings[selectedNodeId]?.role === 'text') {
              updateMapping(selectedNodeId, { fontFamily: family });
            }
            setFontsReadyTick((t) => t + 1);
            showToast(`已导入字体「${family}」（导出 .akmt 时将自动随包打包）`);
          } catch (err) {
            showToast(`字体加载失败：${err instanceof Error ? err.message : String(err)}`);
          }
        }}
      />

      {/* Top Header */}
      <header
        style={{
          padding: '8px 14px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--panel)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {onSwitchToGenerator ? (
            <div className="mode-pills" role="tablist" aria-label="工作区切换">
              <button type="button" className="mode-pill active" title="当前：AKMT 矢量编辑与模板制作器">
                矢量与模板制作
              </button>
              <button
                type="button"
                className="mode-pill"
                onClick={onSwitchToGenerator}
                title="切换到内置明日方舟周边生成器（含 4 套精简版默认模板 + 外部 .akmt 导入）"
              >
                内置周边生成器
              </button>
            </div>
          ) : (
            <>
              <span style={{ fontWeight: 800, fontSize: 14.5, letterSpacing: '0.02em', color: 'var(--text)' }}>
                AKMT Vector Studio
              </span>
              <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 4, background: 'rgba(14,177,244,0.14)', color: 'var(--accent)', fontWeight: 700 }}>
                矢量编辑 + 模板制作
              </span>
            </>
          )}
          <button type="button" className="btn btn-sm" onClick={() => setNewArtboardOpen(true)} disabled={Boolean(busyMsg)} title="新建空白矢量画板 (Ctrl+N)">
            <FilePlus2 size={13} /> 新建画板
          </button>
          <button type="button" className="btn btn-sm" onClick={() => mainPsdRef.current?.click()} disabled={Boolean(busyMsg)}>
            <FileUp size={13} /> 导入 PSD
          </button>
          <button type="button" className="btn btn-sm" onClick={() => backPsdRef.current?.click()} disabled={Boolean(busyMsg)}>
            <FileUp size={13} /> 背面 PSD
          </button>
          <button type="button" className="btn btn-sm" onClick={() => importVectorFileRef.current?.click()} disabled={Boolean(busyMsg)} title="导入 .svg / .ai / .pdf 为可编辑矢量对象">
            <FileCode2 size={13} /> 导入矢量 .ai/.svg
          </button>
          {items.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={() => sidecarRef.current?.click()} disabled={Boolean(busyMsg)} title="匹配与 PSD 图层同名的 .ai / .svg 文件">
              <Sparkles size={12} /> 匹配同名 .ai
            </button>
          )}
          {busyMsg && <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>{busyMsg}</span>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div className="mode-pills">
            <button type="button" className={`mode-pill ${activeSide === 'front' ? 'active' : ''}`} onClick={() => setActiveSide('front')}>正面</button>
            <button type="button" className={`mode-pill ${activeSide === 'back' ? 'active' : ''}`} onClick={() => setActiveSide('back')}>背面</button>
          </div>

          <button
            type="button"
            className={`btn btn-sm ${testDrawerOpen || Object.keys(liveTestValues).length > 0 ? 'btn-primary' : ''}`}
            disabled={!workspaceReady}
            onClick={() => setTestDrawerOpen((v) => !v)}
            title="打开实时模板试填预览抽屉（不改动原模板默认值）"
          >
            <FlaskConical size={13} /> 试填预览
          </button>

          <button type="button" className="btn btn-sm" disabled={pastStack.length === 0} onClick={handleUndo} title="撤销 (Ctrl+Z)" style={{ padding: '4px 7px' }}>
            <Undo2 size={13} />
          </button>
          <button type="button" className="btn btn-sm" disabled={futureStack.length === 0} onClick={handleRedo} title="恢复 (Ctrl+Y)" style={{ padding: '4px 7px' }}>
            <Redo2 size={13} />
          </button>

          {onToggleLang && (
            <button
              type="button"
              className="btn btn-sm"
              data-no-i18n="1"
              onClick={onToggleLang}
              title={lang === 'zh' ? 'Switch to English UI' : '切换为中文界面'}
              style={{ padding: '4px 8px', fontWeight: 700, fontSize: 11 }}
            >
              {lang === 'zh' ? 'EN' : '中'}
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={toggleTheme}
            title={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}
            style={{ padding: '4px 7px' }}
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            disabled={vectorObjects.length === 0}
            onClick={() => void handleExportSvg()}
            title="导出当前面所有矢量对象为标准 SVG 文件"
          >
            <FileCode2 size={12} /> SVG
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={items.length === 0 && vectorObjects.length === 0 && !hasBlankArtboard}
            onClick={() => void handleExportPng()}
            title="导出当前画布高清 PNG"
          >
            <FileImage size={12} /> PNG
          </button>
          {onSendAkmtToGenerator && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={(items.length === 0 && vectorObjects.length === 0) || Boolean(busyMsg)}
              onClick={() => void handleExportAkmt('send-to-generator')}
              title="将当前模板打包并直接发送到内置周边生成器中上传立绘试做与 3D 预览"
              style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
            >
              <Send size={12} /> 发送到生成器
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={(items.length === 0 && vectorObjects.length === 0) || Boolean(busyMsg)}
            onClick={() => void handleExportAkmt('save')}
          >
            <Download size={13} /> 导出 .akmt
          </button>
        </div>
      </header>

      {/* Illustrator-style Contextual Control Bar */}
      {(items.length > 0 || vectorObjects.length > 0 || hasBlankArtboard) && (
        <div className="ai-control-bar">
          <span style={{ fontWeight: 700, color: 'var(--accent)' }}>
            {activeTool === 'select' ? '选择 (V)' :
              activeTool === 'directSelect' ? '直接选择 (A)' :
              activeTool === 'pen' ? '钢笔 (P)' :
              activeTool === 'rect' ? '矩形 (M)' :
              activeTool === 'ellipse' ? '椭圆 (L)' :
              activeTool === 'polygon' ? (polygonIsStar ? '星形 (Y)' : '多边形 (Y)') :
              activeTool === 'line' ? '直线 (\\)' :
              activeTool === 'text' ? '文字 (T)' :
              activeTool === 'gradient' ? '渐变 (G)' :
              activeTool === 'eyedropper' ? '吸管 (I)' :
              activeTool === 'vectorPick' ? '智能对象点选 (S)' :
              activeTool === 'rectSplit' ? '框选切片 (K)' :
              activeTool === 'hand' ? '抓手 (H)' : '缩放 (Z)'}
          </span>
          <div className="ai-control-sep" />

          {activeTool === 'polygon' && (
            <>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                边/角数
                <input
                  type="number"
                  min={3}
                  max={24}
                  value={polygonSides}
                  onChange={(e) => setPolygonSides(Math.max(3, Math.min(24, Number(e.target.value) || 6)))}
                  style={{ width: 44, padding: '2px 4px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--input-bg)', color: 'var(--text)', fontSize: 11 }}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                <input type="checkbox" checked={polygonIsStar} onChange={(e) => setPolygonIsStar(e.target.checked)} />
                星形
              </label>
              <div className="ai-control-sep" />
            </>
          )}

          {activeTool === 'pen' && penDraft && (
            <>
              <span style={{ color: 'var(--text)' }}>钢笔锚点：{penDraft.subpath.anchors.length}</span>
              <button type="button" className="btn btn-sm" onClick={() => commitPenDraft(false)}>完成开放路径 (Enter)</button>
              <button type="button" className="btn btn-sm btn-primary" disabled={penDraft.subpath.anchors.length < 3} onClick={() => commitPenDraft(true)}>闭合路径</button>
              <button type="button" className="btn btn-sm" onClick={() => setPenDraft(null)}>取消</button>
              <div className="ai-control-sep" />
            </>
          )}

          <button type="button" className={`btn btn-sm ${showRulers ? 'btn-primary' : ''}`} onClick={() => setShowRulers((v) => !v)} title="显示/隐藏像素标尺 (Ctrl+R)">
            <Ruler size={11} /> 标尺
          </button>
          <button type="button" className={`btn btn-sm ${showGrid ? 'btn-primary' : ''}`} onClick={() => setShowGrid((v) => !v)} title="显示/隐藏网格 (Ctrl+')">
            <Grid3x3 size={11} /> 网格
          </button>
          <button type="button" className={`btn btn-sm ${snapSmartGuides ? 'btn-primary' : ''}`} onClick={() => setSnapSmartGuides((v) => !v)} title="智能参考线自动对齐吸附 (Ctrl+U)">
            <Magnet size={11} /> 智能参考线
          </button>

          <div className="ai-control-sep" />
          <span>画板：{docSize.w} × {docSize.h} px</span>
          {cursorDocPos && (
            <span style={{ fontFamily: 'Consolas, monospace', color: 'var(--text)' }}>
              X:{Math.round(cursorDocPos.x)} Y:{Math.round(cursorDocPos.y)}
            </span>
          )}
          <span style={{ marginLeft: 'auto', opacity: 0.8 }}>
            V选择 · A锚点 · P钢笔 · M矩形 · L椭圆 · G渐变 · Alt+滚轮缩放 · 空格拖动
          </span>
        </div>
      )}

      {/* Main Body */}
      {items.length === 0 && vectorObjects.length === 0 && !hasBlankArtboard ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleDropFiles(e.dataTransfer.files);
          }}
          style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32 }}
        >
          <div style={{ width: 'min(820px, 95%)', display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>
                AKMT Vector Studio — 桌面矢量编辑与模板制作器
              </div>
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                完整复刻 Adobe Illustrator 核心矢量编辑能力（钢笔贝塞尔、锚点编辑、图形、交互渐变、布尔路径查找器、SVG 双向读写），无缝融合明日方舟 PSD/AI 模板制作与 .akmt 导出
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
              <button
                type="button"
                className="ai-welcome-card"
                onClick={() => setNewArtboardOpen(true)}
              >
                <FilePlus2 size={30} color="var(--accent)" />
                <div style={{ fontSize: 15, fontWeight: 700 }}>新建空白矢量画板</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.6 }}>
                  像 Illustrator 一样从零绘制：钢笔曲线、形状、实时文字、交互渐变、布尔运算，内置内存条/通行证/软盘预设。
                </div>
              </button>

              <button
                type="button"
                className="ai-welcome-card"
                onClick={() => mainPsdRef.current?.click()}
                style={{ borderStyle: 'dashed', borderColor: 'var(--accent)' }}
              >
                <Upload size={30} color="#34d399" />
                <div style={{ fontSize: 15, fontWeight: 700 }}>导入 PSD 模板工程</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.6 }}>
                  稳吃 8/16-bit 多层 PSD 与内嵌 .ai 智能对象，一键转可编辑矢量、拆渐变、自适应文字/条码并导出 .akmt。
                </div>
              </button>

              <button
                type="button"
                className="ai-welcome-card"
                onClick={() => importVectorFileRef.current?.click()}
              >
                <FileCode2 size={30} color="#f472b6" />
                <div style={{ fontSize: 15, fontWeight: 700 }}>直接打开 .ai / .svg 矢量</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.6 }}>
                  无损读取贝塞尔路径、渐变与字体排版，支持自由增删锚点、路径布尔、导出 SVG / PNG 或 .akmt。
                </div>
              </button>
            </div>

            {onSwitchToGenerator && (
              <button
                type="button"
                className="ai-welcome-card"
                onClick={onSwitchToGenerator}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '16px 20px',
                  borderColor: 'rgba(14, 177, 244, 0.45)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <Sparkles size={26} color="var(--accent)" />
                  <div>
                    <div style={{ fontSize: 14.5, fontWeight: 700, marginBottom: 2 }}>
                      打开内置明日方舟周边生成器（精简版 4 套默认模板 + 外部 .akmt 导入）
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      内置内存条、通行证·精一、通行证·精二、通行证·精英干员 4 套模板，支持 2D/3D 亚克力实时预览、抠图蒙版与 600 DPI 印刷 PSD 一键导出。
                    </div>
                  </div>
                </div>
                <span className="btn btn-primary btn-sm" style={{ flexShrink: 0 }}>立即进入 →</span>
              </button>
            )}

            <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
              提示：也可直接把 .psd / .ai / .svg 文件拖入此窗口
            </div>
          </div>
        </div>
      ) : (
        <div className="ai-workspace-grid">
          {/* Far Left: Adobe Illustrator Vertical Tool Rail */}
          <AiToolRail
            activeTool={activeTool}
            onSelectTool={(t) => {
              if (penDraft && t !== 'pen') commitPenDraft(false);
              setActiveTool(t);
            }}
            fillColor={defaultFillColor}
            strokeColor={defaultStrokeColor}
            hasFill={defaultHasFill}
            hasStroke={defaultHasStroke}
            onSwapFillStroke={handleSwapFillStroke}
            onResetDefaultColors={handleResetDefaultColors}
          />

          {/* Left: Dual-Tab Layers (PSD/AKMT) & Editable Vector Objects (AI) */}
          <div style={{ borderRight: '1px solid var(--border)', background: 'var(--panel)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div className="ai-left-tabs">
              <button
                type="button"
                className={`ai-left-tab ${leftPanelTab === 'vector' ? 'active' : ''}`}
                onClick={() => setLeftPanelTab('vector')}
              >
                <Shapes size={12} /> 矢量对象 ({sideVectorObjects.length})
              </button>
              <button
                type="button"
                className={`ai-left-tab ${leftPanelTab === 'psd' ? 'active' : ''}`}
                onClick={() => setLeftPanelTab('psd')}
              >
                <Layers size={12} /> PSD图层 ({displayItems.length})
              </button>
            </div>

            {leftPanelTab === 'vector' ? (
              <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
                {sideVectorObjects.length === 0 ? (
                  <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 12, color: 'var(--muted)', lineHeight: 1.7 }}>
                    当前面暂无可编辑矢量对象。<br />
                    使用最左侧工具栏（钢笔 P / 矩形 M / 椭圆 L / 文字 T）直接绘制，或导入 .svg/.ai，或在 PSD 智能对象点击「转为可编辑矢量」。
                  </div>
                ) : (
                  [...sideVectorObjects].reverse().map((obj) => {
                    const isSel = selectedVectorIds.includes(obj.id);
                    const swatchColor =
                      obj.fill.type === 'solid'
                        ? obj.fill.color
                        : obj.fill.type === 'linearGradient' || obj.fill.type === 'radialGradient'
                          ? `linear-gradient(135deg, ${obj.fill.stops.map((s) => s.color).join(', ')})`
                          : 'transparent';
                    const kindLabel =
                      obj.kind === 'path' ? '路径' :
                      obj.kind === 'rect' ? '矩形' :
                      obj.kind === 'ellipse' ? '椭圆' :
                      obj.kind === 'polygon' ? (obj.isStar ? '星形' : '多边') :
                      obj.kind === 'line' ? '直线' : '文字';
                    return (
                      <div
                        key={obj.id}
                        className={`ai-vec-row ${isSel ? 'selected' : ''}`}
                        style={{ opacity: obj.visible ? 1 : 0.5 }}
                        onClick={(e) => {
                          setSelectedNodeId(null);
                          if (e.shiftKey) {
                            setSelectedVectorIds((prev) =>
                              prev.includes(obj.id) ? prev.filter((id) => id !== obj.id) : [...prev, obj.id]
                            );
                          } else {
                            setSelectedVectorIds([obj.id]);
                          }
                        }}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUpdateVectorObject(obj.id, { visible: !obj.visible });
                          }}
                          style={{ background: 'transparent', border: 'none', padding: 2, color: obj.visible ? 'var(--text)' : 'var(--muted)', cursor: 'pointer', display: 'inline-flex' }}
                          title={obj.visible ? '隐藏对象' : '显示对象'}
                        >
                          {obj.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUpdateVectorObject(obj.id, { locked: !obj.locked });
                          }}
                          style={{ background: 'transparent', border: 'none', padding: 2, color: obj.locked ? '#f59e0b' : 'var(--muted)', cursor: 'pointer', display: 'inline-flex' }}
                          title={obj.locked ? '解锁' : '锁定'}
                        >
                          {obj.locked ? <Lock size={11} /> : <Unlock size={11} />}
                        </button>
                        <span
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: 3,
                            border: '1px solid var(--border)',
                            background: swatchColor,
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {obj.name}
                          </div>
                          <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
                            <span style={{ fontSize: 9.5, padding: '0 4px', borderRadius: 3, background: 'rgba(14,177,244,0.14)', color: 'var(--accent)' }}>
                              {kindLabel}
                            </span>
                            {obj.groupId && (
                              <span style={{ fontSize: 9.5, padding: '0 4px', borderRadius: 3, background: 'rgba(168,85,247,0.15)', color: '#c084fc' }}>
                                编组
                              </span>
                            )}
                            {obj.akmt?.role && obj.akmt.role !== 'static' && (
                              <span style={{ fontSize: 9.5, padding: '0 4px', borderRadius: 3, background: ROLE_META[obj.akmt.role].bg, color: ROLE_META[obj.akmt.role].color }}>
                                {ROLE_META[obj.akmt.role].label}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            recordHistory();
                            setVectorObjects((prev) => prev.filter((x) => x.id !== obj.id));
                            setSelectedVectorIds((prev) => prev.filter((id) => id !== obj.id));
                          }}
                          style={{ background: 'transparent', border: 'none', padding: 2, color: 'var(--muted)', cursor: 'pointer' }}
                          title="删除对象"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <>
            <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, fontWeight: 700 }}>
                <span>快速新增 AKMT 动态层</span>
                <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>{docSize.w}×{docSize.h}</span>
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <button type="button" className="btn btn-sm" style={{ flex: 1, fontSize: 11 }} onClick={() => handleAddManualLayer('text')}>
                  <Plus size={11} /><Type size={11} /> 文字
                </button>
                <button type="button" className="btn btn-sm" style={{ flex: 1, fontSize: 11 }} onClick={() => handleAddManualLayer('barcode')}>
                  <Plus size={11} /><Barcode size={11} /> 条码
                </button>
                <button type="button" className="btn btn-sm" style={{ flex: 1, fontSize: 11 }} onClick={() => handleAddManualLayer('icon')}>
                  <Plus size={11} /><Shield size={11} /> 图标
                </button>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {layerTreeRows.map((row) => {
                if (row.kind === 'folder') {
                  const isCollapsed = Boolean(collapsedLayerGroups[row.path]);
                  const anyVisible = row.memberIds.some((id) => mappings[id]?.visible !== false);
                  return (
                    <div
                      key={row.key}
                      onClick={() => setCollapsedLayerGroups((p) => ({ ...p, [row.path]: !p[row.path] }))}
                      style={{
                        marginLeft: row.depth * 12,
                        padding: '5px 7px',
                        borderRadius: 6,
                        border: '1px solid var(--border)',
                        background: 'var(--panel)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        cursor: 'pointer',
                        flexShrink: 0,
                        opacity: anyVisible ? 1 : 0.55,
                      }}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          recordHistory();
                          const nextVis = !anyVisible;
                          setMappings((prev) => {
                            const next = { ...prev };
                            for (const id of row.memberIds) {
                              if (next[id]) next[id] = { ...next[id], visible: nextVis };
                            }
                            return next;
                          });
                        }}
                        style={{ background: 'transparent', border: 'none', padding: 2, color: anyVisible ? 'var(--text)' : 'var(--muted)', cursor: 'pointer', display: 'inline-flex' }}
                        title={anyVisible ? '隐藏整个图层组' : '显示整个图层组'}
                      >
                        {anyVisible ? <Eye size={13} /> : <EyeOff size={13} />}
                      </button>
                      {isCollapsed ? <ChevronRight size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} /> : <ChevronDown size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />}
                      <Folder size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      <span style={{ fontSize: 12, fontWeight: 700, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.path}>
                        {row.name}
                      </span>
                      <span style={{ fontSize: 10, color: 'var(--muted)' }}>{row.memberIds.length}</span>
                    </div>
                  );
                }

                const item = row.item;
                const m = mappings[item.node.id];
                if (!m) return null;
                const isSel = selectedNodeId === item.node.id;
                const rMeta = ROLE_META[m.role];
                const blendLabel = BLEND_MODE_LABELS[item.node.blendMode];
                return (
                  <div
                    key={row.key}
                    onClick={() => {
                      setSelectedNodeId(item.node.id);
                      setActiveSide(m.side);
                    }}
                    style={{
                      marginLeft: row.depth * 12,
                      padding: '6px 8px',
                      borderRadius: 7,
                      border: isSel ? '1px solid var(--accent)' : '1px solid var(--border)',
                      borderLeft: item.node.clipping ? '2px solid var(--accent)' : isSel ? '1px solid var(--accent)' : '1px solid var(--border)',
                      background: isSel ? 'rgba(14,177,244,0.09)' : 'var(--panel-alt)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      flexShrink: 0,
                      opacity: m.visible && m.role !== 'ignore' ? 1 : 0.55,
                    }}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateMapping(item.node.id, { visible: !m.visible });
                      }}
                      style={{ background: 'transparent', border: 'none', padding: 2, color: m.visible ? 'var(--text)' : 'var(--muted)', cursor: 'pointer', flexShrink: 0 }}
                    >
                      {m.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>

                    {item.node.clipping && (
                      <span title="剪贴蒙版（裁剪到下方图层轮廓）" style={{ color: 'var(--accent)', display: 'inline-flex', flexShrink: 0, marginLeft: 2 }}>
                        <CornerDownRight size={13} />
                      </span>
                    )}

                    <div
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 4,
                        border: '1px solid var(--border)',
                        background: 'repeating-conic-gradient(var(--checker-a) 0% 25%, var(--checker-b) 0% 50%) 50% / 10px 10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        flexShrink: 0,
                      }}
                    >
                      {item.node.thumbUrl ? (
                        <img src={item.node.thumbUrl} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                      ) : m.role === 'text' ? (
                        <Type size={14} style={{ color: '#34d399' }} />
                      ) : m.role === 'barcode' ? (
                        <Barcode size={14} style={{ color: '#fbbf24' }} />
                      ) : (
                        <Layers size={14} style={{ color: 'var(--muted)' }} />
                      )}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          textDecoration: row.isClipBase ? 'underline' : 'none',
                          textUnderlineOffset: 2,
                        }}
                        title={row.isClipBase ? `${item.node.name}（下方剪贴基图层）` : item.node.name}
                      >
                        {item.node.name}
                      </div>
                      <div style={{ display: 'flex', gap: 4, marginTop: 3, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 3, background: m.side === 'front' ? 'rgba(14,177,244,0.14)' : 'rgba(245,158,11,0.16)', color: m.side === 'front' ? 'var(--accent)' : '#fbbf24', fontWeight: 600 }}>
                          {m.side === 'front' ? '正面' : '背面'}
                        </span>
                        <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 3, background: rMeta.bg, color: rMeta.color, fontWeight: 600 }}>
                          {rMeta.label}
                        </span>
                        {(item.node.hasPixelMask || item.node.hasVectorMask) && (
                          <span style={{ fontSize: 9.5, padding: '1px 4px', borderRadius: 3, background: 'rgba(168,85,247,0.14)', color: '#c084fc', fontWeight: 600 }}>
                            蒙版
                          </span>
                        )}
                        {blendLabel && (
                          <span style={{ fontSize: 9.5, padding: '1px 4px', borderRadius: 3, background: 'rgba(148,163,184,0.14)', color: 'var(--muted)', fontWeight: 600 }}>
                            {blendLabel}
                          </span>
                        )}
                        {item.node.vectorElements && item.node.vectorElements.length > 0 && (
                          <span
                            style={{
                              fontSize: 10,
                              padding: '1px 5px',
                              borderRadius: 3,
                              background: 'rgba(14,177,244,0.16)',
                              color: '#38bdf8',
                              fontWeight: 600,
                            }}
                            title="已解析内嵌矢量元素，可在画布直接点选拆分"
                          >
                            ✦ {item.node.vectorElements.filter((e) => !e.hidden).length} 矢量
                          </span>
                        )}
                        {item.node.sidecarFileName && (
                          <span style={{ fontSize: 10, color: '#34d399', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                            <CheckCircle2 size={10} /> .ai
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 1, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveLayer(item.node.id, 'up');
                        }}
                        style={{ background: 'transparent', border: 'none', padding: 1, color: 'var(--muted)', cursor: 'pointer', display: 'inline-flex' }}
                        title="上移图层"
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveLayer(item.node.id, 'down');
                        }}
                        style={{ background: 'transparent', border: 'none', padding: 1, color: 'var(--muted)', cursor: 'pointer', display: 'inline-flex' }}
                        title="下移图层"
                      >
                        <ArrowDown size={11} />
                      </button>
                    </div>
                    {item.sourceDoc === 'manual' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteManualLayer(item.node.id);
                        }}
                        style={{ background: 'transparent', border: 'none', padding: 3, color: 'var(--muted)', cursor: 'pointer' }}
                        title="删除此子图层"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
              </>
            )}
          </div>

          {/* Center: Interactive Canvas Stage (AI-style rulers, zoom & pan) */}
          <div
            ref={stageWrapRef}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleDropFiles(e.dataTransfer.files);
            }}
            onWheel={(e) => {
              if (e.altKey) {
                e.preventDefault();
                const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
                const nextZoom = Math.max(0.15, Math.min(8, +(zoom * factor).toFixed(3)));
                const ratio = nextZoom / Math.max(0.05, zoom);
                const cr = canvasRef.current?.getBoundingClientRect();
                if (cr && Math.abs(ratio - 1) > 1e-4) {
                  const cx = cr.left + cr.width / 2;
                  const cy = cr.top + cr.height / 2;
                  const dx = e.clientX - cx;
                  const dy = e.clientY - cy;
                  setPan((p) => ({
                    x: p.x - dx * (ratio - 1),
                    y: p.y - dy * (ratio - 1),
                  }));
                }
                setZoom(nextZoom);
              } else if (e.ctrlKey || e.shiftKey) {
                e.preventDefault();
                setPan((p) => ({ ...p, x: p.x - e.deltaY * 0.7 }));
              } else if (zoom > 1.01) {
                e.preventDefault();
                setPan((p) => ({ x: p.x - e.deltaX * 0.7, y: p.y - e.deltaY * 0.7 }));
              }
            }}
            style={{
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: showRulers ? '28px 18px 18px 28px' : '18px',
              background: 'var(--stage-bg)',
              overflow: 'hidden',
            }}
          >
            <CanvasRulers
              visible={showRulers}
              stageWidth={stageMetrics.stageW}
              stageHeight={stageMetrics.stageH}
              canvasScreenLeft={stageMetrics.canvasLeft}
              canvasScreenTop={stageMetrics.canvasTop}
              pixelsPerDocPx={stageMetrics.pxPerDoc}
              cursorDocX={cursorDocPos?.x ?? null}
              cursorDocY={cursorDocPos?.y ?? null}
              theme={theme}
            />

            {/* Top floating hint & zoom bar */}
            <div
              style={{
                position: 'absolute',
                top: showRulers ? 26 : 10,
                left: showRulers ? 28 : 14,
                right: 14,
                zIndex: 10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                pointerEvents: 'none',
              }}
            >
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--muted)',
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  padding: '4px 10px',
                  borderRadius: 6,
                  pointerEvents: 'auto',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '64%',
                }}
              >
                {activeTool === 'pen'
                  ? '钢笔模式：点击落尖角点 · 拖拽拉平滑贝塞尔曲线 · 点首锚点闭合 · Enter 结束'
                  : activeTool === 'directSelect'
                    ? '直接选择：拖动锚点或手柄 · Alt+点击线段插入锚点 · 双击锚点切换平滑/尖角 · Delete 删点'
                    : activeTool === 'gradient'
                      ? '交互渐变：在选中矢量图形上拖拽拉出渐变方向，或拖动渐变条上的色标圆点'
                      : activeTool === 'vectorPick'
                        ? visibleVectorElements.length > 0
                          ? `智能对象点选：点击元素（Shift 多选，已选 ${selectedVecIds.length} 项）· 右侧可一键转为可编辑矢量`
                          : '请先在左侧「PSD图层」选中带「✦ 矢量」徽章的智能对象'
                        : activeTool === 'eyedropper'
                          ? '吸管模式：点击取色并应用到所选矢量填色（Shift 改描边）'
                          : activeTool === 'rectSplit'
                            ? '框选切片模式：拖动矩形框切出子图层 / 挖空 / 框选条码'
                            : `${activeSide === 'front' ? '正面' : '背面'} · 双击图形编辑锚点 · Alt+滚轮缩放 · 空格拖动`}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  padding: '3px 6px',
                  borderRadius: 6,
                  pointerEvents: 'auto',
                }}
              >
                <button type="button" className="btn btn-sm" style={{ padding: '2px 5px' }} onClick={() => setZoom((z) => Math.max(0.15, +(z / 1.2).toFixed(2)))} title="缩小 (Ctrl -)">
                  <ZoomOut size={12} />
                </button>
                <span style={{ fontSize: 11, fontWeight: 600, minWidth: 42, textAlign: 'center' }}>
                  {realZoomPct}%
                </span>
                <button type="button" className="btn btn-sm" style={{ padding: '2px 5px' }} onClick={() => setZoom((z) => Math.min(8, +(z * 1.2).toFixed(2)))} title="放大 (Ctrl +)">
                  <ZoomIn size={12} />
                </button>
                <button type="button" className="btn btn-sm" style={{ padding: '2px 6px', fontSize: 11 }} onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} title="适应窗口 (Ctrl 0)">
                  适应
                </button>
              </div>
            </div>

            <div
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: 'center center',
                transition: 'none',
              }}
            >
              <div className="ai-canvas-stack">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onDoubleClick={handleCanvasDoubleClick}
                  onContextMenu={handleCanvasContextMenu}
                  onPointerLeave={() => {
                    setHoveredVecId(null);
                    setHoveredVectorObjId(null);
                    setCursorDocPos(null);
                  }}
                  style={{
                    maxHeight: '72vh',
                    maxWidth: '86vw',
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    cursor: spacePressed || activeTool === 'hand'
                      ? 'grab'
                      : activeTool === 'zoom'
                        ? 'zoom-in'
                        : activeTool === 'vectorPick'
                          ? 'pointer'
                          : activeTool === 'text'
                            ? 'text'
                            : activeTool === 'pen' || activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'polygon' || activeTool === 'line' || activeTool === 'gradient' || activeTool === 'eyedropper' || activeTool === 'rectSplit'
                              ? 'crosshair'
                              : 'default',
                    background: 'repeating-conic-gradient(var(--checker-a) 0% 25%, var(--checker-b) 0% 50%) 50% / 16px 16px',
                    boxShadow: '0 14px 36px var(--card-shadow)',
                  }}
                />
                <canvas ref={overlayCanvasRef} className="ai-overlay-canvas" />
              </div>
            </div>

            {inlineTextEdit && (
              <textarea
                className="ai-inline-text-editor"
                autoFocus
                value={inlineTextEdit.text}
                style={{
                  left: Math.max(24, Math.min(stageMetrics.stageW - 220, inlineTextEdit.left)),
                  top: Math.max(28, Math.min(stageMetrics.stageH - 80, inlineTextEdit.top)),
                  width: inlineTextEdit.width,
                }}
                onChange={(e) => setInlineTextEdit((cur) => (cur ? { ...cur, text: e.target.value } : null))}
                onBlur={commitInlineTextEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setInlineTextEdit(null);
                  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    commitInlineTextEdit();
                  }
                }}
              />
            )}

            <TemplateTestDrawer
              open={testDrawerOpen}
              fields={liveTestFields}
              values={liveTestValues}
              onChangeValue={(key, val) => setLiveTestValues((prev) => ({ ...prev, [key]: val }))}
              onResetAll={() => {
                setLiveTestValues({});
                showToast('已恢复模板默认试填参数');
              }}
              onClose={() => setTestDrawerOpen(false)}
            />
          </div>

          {/* Right: Properties, Illustrator Vector Inspector & AKMT Split Tools */}
          <div style={{ borderLeft: '1px solid var(--border)', background: 'var(--panel)', overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Live Illustrator Vector Object Inspector */}
            {selectedVectorObjects.length > 0 && (
              <VectorInspector
                selectedObjects={selectedVectorObjects}
                selectionBBox={selectedVectorBBox}
                fontOptions={allFontOptions}
                onUpdateObject={handleUpdateVectorObject}
                onUpdateSelectedBounds={handleUpdateSelectedVectorBounds}
                onAlign={handleVectorAlign}
                onFlip={handleVectorFlip}
                onBooleanOp={handleVectorBoolean}
                onConvertToPath={handleVectorConvertToPath}
                onGroup={handleVectorGroup}
                onUngroup={handleVectorUngroup}
                onArrange={handleVectorArrange}
                onDeleteSelected={handleVectorDelete}
                hasSelectedAnchor={Boolean(selectedAnchor)}
                onToggleSelectedAnchorType={handleToggleSelectedAnchorType}
                onDeleteSelectedAnchor={handleDeleteSelectedAnchor}
                onActivateGradientTool={() => setActiveTool('gradient')}
              />
            )}

            {/* Direct Vector Element Picker Card */}
            {selectedItem && allVectorElements.length > 0 && (
              <section className="panel-section" style={{ borderColor: 'rgba(56,189,248,0.45)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#38bdf8', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Sparkles size={13} /> 矢量智能对象内部元素（{visibleVectorElements.length}/{allVectorElements.length}）
                  </span>
                  <button
                    type="button"
                    className={`btn btn-sm ${activeTool === 'vectorPick' ? 'btn-primary' : ''}`}
                    style={{ fontSize: 10.5, padding: '2px 7px' }}
                    onClick={() => setActiveTool(activeTool === 'vectorPick' ? 'select' : 'vectorPick')}
                  >
                    {activeTool === 'vectorPick' ? '点选中' : '画布点选'}
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleConvertSmartObjectToEditableVectors(selectedVecIds.length > 0)}
                    style={{ fontSize: 11, borderColor: '#38bdf8', color: '#38bdf8', fontWeight: 600 }}
                    title="将当前选中（或全部）智能对象矢量元素转为可编辑贝塞尔对象，支持锚点编辑/布尔/拉渐变"
                  >
                    <Wand2 size={11} /> {selectedVecIds.length > 0 ? `选中转可编辑矢量 (${selectedVecIds.length})` : '全部转为可编辑矢量 (AI)'}
                  </button>
                  {visibleVectorElements.some((el) => el.kind === 'shading' && !el.locked) && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleExtractAllNativeGradients}
                      style={{ fontSize: 11, borderColor: '#f472b6', color: '#f472b6' }}
                      title="自动拆出该智能对象里所有原生渐变块为可调渐变层"
                    >
                      一键拆出原生渐变
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={selectedVecIds.length === 0}
                    onClick={() => handleExtractVectorElements('gradientFill')}
                    style={{ fontSize: 11 }}
                  >
                    拆出为独立渐变层
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={selectedVecIds.length === 0}
                    onClick={() => handleExtractVectorElements('solidTint')}
                    style={{ fontSize: 11 }}
                  >
                    拆出为单色层
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!visibleVectorElements.some((el) => selectedVecIds.includes(el.id) && el.kind === 'text')}
                    onClick={handleConvertVectorTextToDynamic}
                    style={{ fontSize: 11 }}
                  >
                    转为自适应文字
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!visibleVectorElements.some((el) => selectedVecIds.includes(el.id) && el.kind === 'path')}
                    onClick={handleConvertVectorToBarcode}
                    style={{ fontSize: 11, borderColor: '#fbbf24', color: '#fbbf24' }}
                    title="点选条形码里的任意一根条纹，自动聚合整组条码转为自适应动态条形码"
                  >
                    转为动态条码
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!visibleVectorElements.some((el) => el.kind === 'path' && !el.locked)}
                    onClick={handleAutoScanBarcode}
                    style={{ fontSize: 11, borderColor: '#34d399', color: '#34d399' }}
                    title="自动扫描并高置信度选中智能对象中的 1D 条形码条纹组（自动排除装饰框线）"
                  >
                    <Barcode size={11} /> 自动扫条码
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={selectedVecIds.length === 0}
                    onClick={() => handleExtractVectorElements('hide')}
                    style={{ fontSize: 11 }}
                  >
                    隐藏
                  </button>
                </div>

                <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, paddingRight: 2 }}>
                  {groupedVectorElements.map(([gName, gElements]) => {
                    const isCollapsed = Boolean(collapsedVecGroups[gName]);
                    const allLocked = gElements.every((e) => e.locked);
                    return (
                      <div key={gName} style={{ flexShrink: 0, border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden' }}>
                        {/* Group header */}
                        <div
                          onClick={() => setCollapsedVecGroups((p) => ({ ...p, [gName]: !p[gName] }))}
                          style={{
                            padding: '4px 7px',
                            background: 'var(--panel-alt)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                          <Folder size={11} style={{ color: 'var(--accent)' }} />
                          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {gName} ({gElements.length})
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ padding: '1px 5px', fontSize: 10 }}
                            title="选中此分组内所有未锁定元素"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveTool('vectorPick');
                              setSelectedVecIds(gElements.filter((el) => !el.locked).map((el) => el.id));
                            }}
                          >
                            全选
                          </button>
                          <button
                            type="button"
                            title={allLocked ? '解锁整组' : '锁定整组'}
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextLock = !allLocked;
                              for (const el of gElements) el.locked = nextLock;
                              if (nextLock) {
                                const ids = new Set(gElements.map((el) => el.id));
                                setSelectedVecIds((prev) => prev.filter((id) => !ids.has(id)));
                              }
                              setItems((prev) => [...prev]);
                            }}
                            style={{ background: 'transparent', border: 'none', padding: 2, color: allLocked ? '#fbbf24' : 'var(--muted)', cursor: 'pointer', display: 'inline-flex' }}
                          >
                            {allLocked ? <Lock size={11} /> : <Unlock size={11} />}
                          </button>
                        </div>

                        {!isCollapsed && (
                          <div style={{ padding: 4, display: 'flex', flexDirection: 'column', gap: 3 }}>
                            {gElements.map((el) => {
                              const checked = selectedVecIds.includes(el.id);
                              return (
                                <div
                                  key={el.id}
                                  onMouseEnter={() => {
                                    setActiveTool('vectorPick');
                                    setHoveredVecId(el.id);
                                  }}
                                  onMouseLeave={() => setHoveredVecId(null)}
                                  onClick={(e) => {
                                    setActiveTool('vectorPick');
                                    if (e.shiftKey) {
                                      setSelectedVecIds((prev) =>
                                        prev.includes(el.id) ? prev.filter((id) => id !== el.id) : [...prev, el.id]
                                      );
                                    } else {
                                      setSelectedVecIds((prev) =>
                                        prev.includes(el.id) && prev.length === 1 ? [] : [el.id]
                                      );
                                    }
                                  }}
                                  style={{
                                    padding: '4px 6px',
                                    borderRadius: 5,
                                    border: checked ? '1px solid #f472b6' : '1px solid var(--border)',
                                    background: checked ? 'rgba(244,114,182,0.12)' : 'var(--input-bg)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    fontSize: 11,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <span
                                    style={{
                                      width: 10,
                                      height: 10,
                                      borderRadius: 2,
                                      border: '1px solid var(--border)',
                                      background: el.kind === 'text' ? '#34d399' : el.kind === 'shading' ? 'linear-gradient(135deg,#0eb1f4,#f472b6)' : el.fillColor || el.strokeColor || '#fff',
                                      flexShrink: 0,
                                    }}
                                  />
                                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: el.hidden ? 0.35 : el.locked ? 0.55 : 1, textDecoration: el.hidden ? 'line-through' : 'none' }}>
                                    {el.label}
                                  </span>
                                  <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                                    {Math.round(el.bbox.w)}×{Math.round(el.bbox.h)}
                                  </span>
                                  <button
                                    type="button"
                                    title={el.locked ? '解锁（允许画布点选）' : '锁定（画布点选穿透此元素）'}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      el.locked = !el.locked;
                                      if (el.locked) {
                                        setSelectedVecIds((prev) => prev.filter((id) => id !== el.id));
                                      }
                                      setItems((prev) => [...prev]);
                                    }}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      padding: 2,
                                      color: el.locked ? '#fbbf24' : 'var(--muted)',
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                    }}
                                  >
                                    {el.locked ? <Lock size={11} /> : <Unlock size={11} />}
                                  </button>
                                  <button
                                    type="button"
                                    title={el.hidden ? '恢复显示此元素' : '隐藏此元素'}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      recordHistory();
                                      if (selectedItem) {
                                        el.hidden = !el.hidden;
                                        rebuildCanvasFromHiddenVectors(selectedItem.node);
                                        if (el.hidden) {
                                          setSelectedVecIds((prev) => prev.filter((id) => id !== el.id));
                                        }
                                        setItems((prev) => [...prev]);
                                      }
                                    }}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      padding: 2,
                                      color: el.hidden ? 'var(--muted)' : 'var(--text)',
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                    }}
                                  >
                                    {el.hidden ? <EyeOff size={11} /> : <Eye size={11} />}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Smart Object / Layer Split Toolbox */}
            {selectedItem && selectedItem.node.canvas && (
              <section className="panel-section" style={{ borderColor: 'rgba(244,114,182,0.35)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#f472b6', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Scissors size={13} /> 智能对象 / 图层拆分工具
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {/* Color split */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="color" value={pickedColor} onChange={(e) => setPickedColor(e.target.value)} />
                    <HexColorInput value={pickedColor} onChange={setPickedColor} />
                    <button
                      type="button"
                      className={`btn btn-sm ${activeTool === 'eyedropper' ? 'btn-primary' : ''}`}
                      onClick={() => setActiveTool(activeTool === 'eyedropper' ? 'select' : 'eyedropper')}
                      title="点选画布取色"
                    >
                      <Pipette size={12} />
                    </button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)', minWidth: 56 }}>容差 {colorTolerance}</span>
                    <input type="range" min={5} max={100} value={colorTolerance} onChange={(e) => setColorTolerance(Number(e.target.value))} style={{ flex: 1 }} />
                    <button type="button" className="btn btn-sm" onClick={handleColorSplit}>
                      按色拆出子层
                    </button>
                  </div>

                  {/* Rect split */}
                  <div style={{ display: 'flex', gap: 6, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${activeTool === 'rectSplit' ? 'btn-primary' : ''}`}
                      onClick={() => setActiveTool(activeTool === 'rectSplit' ? 'select' : 'rectSplit')}
                      style={{ flex: 1 }}
                    >
                      <Crop size={12} /> 框选区域
                    </button>
                    <button type="button" className="btn btn-sm" disabled={!selectionRect} onClick={() => handleRectSplit(false)}>
                      <Scissors size={12} /> 切出子层
                    </button>
                    <button type="button" className="btn btn-sm" disabled={!selectionRect} onClick={() => handleRectSplit(true)} title="清除框选区域的像素（用于擦掉原 .ai 写死的旧文字）">
                      <Eraser size={12} /> 挖空
                    </button>
                    <button type="button" className="btn btn-sm" disabled={!selectionRect} onClick={handleRectToBarcode} title="挖空框选区域并在原位生成自适应动态条形码">
                      <Barcode size={12} /> 转条码
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Selected Layer Mapping */}
            {selectedItem && selectedMap && (
              <section className="panel-section">
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                  图层标定：{selectedItem.node.name}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div className="field">
                      <label>图层角色</label>
                      <select value={selectedMap.role} onChange={(e) => updateMapping(selectedItem.node.id, { role: e.target.value as LayerRole })}>
                        <option value="static">静态保留</option>
                        <option value="imageSlot">人物 / 图片槽位</option>
                        <option value="solidTint">主题色单色</option>
                        <option value="gradientFill">渐变填充</option>
                        <option value="text">自适应动态文字</option>
                        <option value="barcode">条形码</option>
                        <option value="icon">阵营 / 职业图标</option>
                        <option value="ignore">忽略不导出</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>归属面</label>
                      <select
                        value={selectedMap.side}
                        onChange={(e) => {
                          const s = e.target.value as 'front' | 'back';
                          updateMapping(selectedItem.node.id, {
                            side: s,
                            includeInWhiteInk: s === 'back',
                            psdGroupName: s === 'back' ? '背面' : '人物层',
                            acrylic3dSlot: s === 'back' ? 'back' : 'mid',
                          });
                          setActiveSide(s);
                        }}
                      >
                        <option value="front">正面</option>
                        <option value="back">背面</option>
                      </select>
                    </div>
                  </div>

                  {selectedMap.role !== 'static' && selectedMap.role !== 'ignore' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div className="field">
                        <label>参数显示名</label>
                        <input type="text" value={selectedMap.fieldLabel} onChange={(e) => updateMapping(selectedItem.node.id, { fieldLabel: e.target.value })} />
                      </div>
                      <div className="field">
                        <label title="填相同标识可让多个图层共用同一控件">联动标识 Key</label>
                        <input type="text" value={selectedMap.fieldKey} onChange={(e) => updateMapping(selectedItem.node.id, { fieldKey: e.target.value })} />
                      </div>
                    </div>
                  )}

                  {/* Bounds editor for dynamic elements */}
                  {(selectedMap.role === 'text' || selectedMap.role === 'barcode' || selectedMap.role === 'icon') && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
                      {(['x', 'y', 'w', 'h'] as const).map((k) => (
                        <div className="field" key={k}>
                          <label>{k.toUpperCase()}</label>
                          <input
                            type="number"
                            value={Math.round(selectedMap.bounds[k])}
                            onChange={(e) =>
                              updateMapping(selectedItem.node.id, {
                                bounds: { ...selectedMap.bounds, [k]: Number(e.target.value) || 0 },
                              })
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Color picker */}
                  {(selectedMap.role === 'solidTint' || (selectedMap.role === 'text' && !selectedMap.textUseGradient) || selectedMap.role === 'barcode' || selectedMap.role === 'icon') && (
                    <div className="field">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Palette size={12} style={{ color: 'var(--accent)' }} /> 默认颜色
                      </label>
                      <div className="color-row">
                        <input type="color" value={selectedMap.colorHex} onChange={(e) => updateMapping(selectedItem.node.id, { colorHex: e.target.value })} />
                        <HexColorInput value={selectedMap.colorHex} onChange={(hex) => updateMapping(selectedItem.node.id, { colorHex: hex })} />
                      </div>
                    </div>
                  )}

                  {/* Gradient controls (for gradientFill or gradient text) */}
                  {(selectedMap.role === 'gradientFill' || (selectedMap.role === 'text' && selectedMap.textUseGradient)) && (
                    <div style={{ padding: 9, borderRadius: 7, border: '1px solid var(--border)', background: 'var(--input-bg)', display: 'flex', flexDirection: 'column', gap: 7 }}>
                      <div style={{ height: 14, borderRadius: 4, border: '1px solid var(--border)', background: buildLinearGradientCss(selectedMap.gradient) }} />
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 11, color: 'var(--muted)' }}>角度 {selectedMap.gradient.angleDeg}°</span>
                        <input type="range" min={0} max={360} value={selectedMap.gradient.angleDeg} onChange={(e) => updateMapping(selectedItem.node.id, { gradient: { ...selectedMap.gradient, angleDeg: Number(e.target.value) } })} style={{ flex: 1 }} />
                      </div>
                      {selectedMap.gradient.stops.map((stop, idx) => (
                        <div key={idx} className="color-row" style={{ gap: 6 }}>
                          <span style={{ fontSize: 11, color: 'var(--muted)', minWidth: 34 }}>色标{idx + 1}</span>
                          <input type="color" value={stop.color} onChange={(e) => updateMapping(selectedItem.node.id, { gradient: { ...selectedMap.gradient, stops: selectedMap.gradient.stops.map((s, i) => (i === idx ? { ...s, color: e.target.value } : s)) } })} />
                          <HexColorInput value={stop.color} onChange={(hex) => updateMapping(selectedItem.node.id, { gradient: { ...selectedMap.gradient, stops: selectedMap.gradient.stops.map((s, i) => (i === idx ? { ...s, color: hex } : s)) } })} />
                        </div>
                      ))}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        {selectedMap.role === 'gradientFill' && (
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--muted)', cursor: 'pointer' }}>
                            <input type="checkbox" checked={selectedMap.noiseOverlay} onChange={(e) => updateMapping(selectedItem.node.id, { noiseOverlay: e.target.checked })} />
                            叠加噪点纹理
                          </label>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ fontSize: 10.5, padding: '2px 6px' }}
                          onClick={() =>
                            updateMapping(selectedItem.node.id, {
                              gradient: {
                                ...selectedMap.gradient,
                                stops:
                                  selectedMap.gradient.stops.length < 3
                                    ? [selectedMap.gradient.stops[0], { offset: 0.5, color: '#6366f1', alpha: 1 }, selectedMap.gradient.stops[1]]
                                    : [selectedMap.gradient.stops[0], selectedMap.gradient.stops[selectedMap.gradient.stops.length - 1]],
                              },
                            })
                          }
                        >
                          {selectedMap.gradient.stops.length < 3 ? '+ 3色渐变' : '改为 2 色'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Full Adaptive Text Controls */}
                  {selectedMap.role === 'text' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 8, borderRadius: 7, border: '1px solid var(--border)', background: 'var(--input-bg)' }}>
                      <div className="field">
                        <label>测试 / 默认文本（支持回车换行写异格双行名，超长自动缩字）</label>
                        <textarea
                          rows={2}
                          value={selectedMap.defaultText}
                          onChange={(e) => updateMapping(selectedItem.node.id, { defaultText: e.target.value })}
                          style={{
                            width: '100%',
                            resize: 'vertical',
                            minHeight: 46,
                            fontFamily: 'inherit',
                            fontSize: 12,
                            padding: '5px 7px',
                            borderRadius: 5,
                            border: '1px solid var(--border)',
                            background: 'var(--panel)',
                            color: 'var(--text)',
                          }}
                        />
                      </div>
                      <div className="field">
                        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>字体</span>
                          <button
                            type="button"
                            style={{ background: 'transparent', border: 'none', color: 'var(--accent)', fontSize: 10.5, padding: 0, cursor: 'pointer', fontWeight: 600 }}
                            title="直接读取电脑里的 .ttf / .otf 字体文件并随 .akmt 打包"
                            onClick={() => customFontRef.current?.click()}
                          >
                            + 导入本机字体
                          </button>
                        </label>
                        <select value={selectedMap.fontFamily} onChange={(e) => updateMapping(selectedItem.node.id, { fontFamily: e.target.value })}>
                          {FONT_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                          {customFonts.map((cf) => <option key={cf.family} value={cf.family}>{cf.family}（已导入）</option>)}
                        </select>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <div className="field">
                          <label>字重</label>
                          <select value={selectedMap.fontWeight} onChange={(e) => updateMapping(selectedItem.node.id, { fontWeight: Number(e.target.value) || 700 })}>
                            <option value={300}>300 细体</option>
                            <option value={400}>400 常规</option>
                            <option value={500}>500 中等</option>
                            <option value={600}>600 半粗</option>
                            <option value={700}>700 粗体</option>
                            <option value={800}>800 特粗</option>
                            <option value={900}>900 黑体</option>
                          </select>
                        </div>
                        <div className="field">
                          <label>字宽</label>
                          <select value={selectedMap.fontStretch || 'normal'} onChange={(e) => updateMapping(selectedItem.node.id, { fontStretch: e.target.value })}>
                            <option value="ultra-condensed">极窄 (50%)</option>
                            <option value="extra-condensed">超窄 (62.5%)</option>
                            <option value="condensed">窄体 (75%)</option>
                            <option value="semi-condensed">微窄 (87.5%)</option>
                            <option value="normal">标准 (100%)</option>
                            <option value="expanded">宽体 (125%)</option>
                          </select>
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                        <div className="field">
                          <label>基准字号</label>
                          <input type="number" value={selectedMap.fontSizePx} onChange={(e) => updateMapping(selectedItem.node.id, { fontSizePx: Number(e.target.value) || 48 })} />
                        </div>
                        <div className="field">
                          <label title="超出此像素宽度自动等比缩字（橙色虚线可在画布拖动）" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>最大适应宽</span>
                            <button
                              type="button"
                              style={{ background: 'transparent', border: 'none', color: 'var(--accent)', fontSize: 10, padding: 0, cursor: 'pointer', fontWeight: 600 }}
                              title="自动检测同水平/垂直带上的画布装饰元素并留出安全边距"
                              onClick={() => {
                                const autoW = computeObstacleAwareMaxWidth(
                                  selectedMap.bounds,
                                  selectedMap.verticalText,
                                  selectedMap.textAlign,
                                  selectedMap.side
                                );
                                updateMapping(selectedItem.node.id, { maxWidthPx: autoW });
                                showToast(`已自动避让画布元素，最大适应宽调整为 ${autoW}px`);
                              }}
                            >
                              自动避让
                            </button>
                          </label>
                          <input type="number" value={selectedMap.maxWidthPx} onChange={(e) => updateMapping(selectedItem.node.id, { maxWidthPx: Number(e.target.value) || 0 })} />
                        </div>
                        <div className="field">
                          <label>字距 px</label>
                          <input type="number" value={selectedMap.letterSpacingPx} onChange={(e) => updateMapping(selectedItem.node.id, { letterSpacingPx: Number(e.target.value) || 0 })} />
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 5 }}>
                        <div className="field">
                          <label>对齐</label>
                          <select value={selectedMap.textAlign} onChange={(e) => updateMapping(selectedItem.node.id, { textAlign: e.target.value as 'left' | 'center' | 'right' })}>
                            <option value="left">左对齐</option>
                            <option value="center">居中</option>
                            <option value="right">右对齐</option>
                          </select>
                        </div>
                        <div className="field">
                          <label title="双行异格名可调小到 0.9~1.05">行高</label>
                          <input type="number" step={0.05} min={0.6} max={2.5} value={selectedMap.lineHeight} onChange={(e) => updateMapping(selectedItem.node.id, { lineHeight: Math.max(0.5, Number(e.target.value) || 1.15) })} />
                        </div>
                        <div className="field">
                          <label>旋转 °</label>
                          <input type="number" value={selectedMap.rotationDeg} onChange={(e) => updateMapping(selectedItem.node.id, { rotationDeg: Number(e.target.value) || 0 })} />
                        </div>
                        <div className="field">
                          <label>描边 px</label>
                          <input type="number" min={0} value={selectedMap.strokeWidthPx} onChange={(e) => updateMapping(selectedItem.node.id, { strokeWidthPx: Number(e.target.value) || 0 })} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 11.5 }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                          <input type="checkbox" checked={selectedMap.verticalText} onChange={(e) => updateMapping(selectedItem.node.id, { verticalText: e.target.checked })} /> 竖排 90°
                        </label>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                          <input type="checkbox" checked={selectedMap.uppercase} onChange={(e) => updateMapping(selectedItem.node.id, { uppercase: e.target.checked })} /> 自动大写
                        </label>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                          <input type="checkbox" checked={selectedMap.textUseGradient} onChange={(e) => updateMapping(selectedItem.node.id, { textUseGradient: e.target.checked })} /> 渐变文字
                        </label>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                          <input type="checkbox" checked={selectedMap.knockout} onChange={(e) => updateMapping(selectedItem.node.id, { knockout: e.target.checked })} /> 镂空挖洞
                        </label>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 5, borderTop: '1px solid var(--border)' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', color: '#f472b6', fontWeight: 600, fontSize: 11.5 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(selectedMap.alterSuffixEnabled)}
                            onChange={(e) =>
                              updateMapping(selectedItem.node.id, {
                                alterSuffixEnabled: e.target.checked,
                                alterSuffixScale: selectedMap.alterSuffixScale ?? 0.52,
                                alterSuffixGapPx: selectedMap.alterSuffixGapPx ?? 16,
                              })
                            }
                          />
                          异格双字号（主名大字 + 同行小字后缀）
                        </label>
                        {selectedMap.alterSuffixEnabled && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <div className="field">
                              <label>异格小字后缀（如 S NOIR CORNE，留空则显示单字号）</label>
                              <input
                                type="text"
                                placeholder="例如 S NOIR CORNE / THE OMERTOSA"
                                value={selectedMap.alterSuffixText || ''}
                                onChange={(e) => updateMapping(selectedItem.node.id, { alterSuffixText: e.target.value })}
                              />
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                              <div className="field">
                                <label>小字比例（0.3~0.9）</label>
                                <input
                                  type="number"
                                  step={0.02}
                                  min={0.25}
                                  max={0.95}
                                  value={selectedMap.alterSuffixScale ?? 0.52}
                                  onChange={(e) => updateMapping(selectedItem.node.id, { alterSuffixScale: Math.max(0.25, Math.min(0.95, Number(e.target.value) || 0.52)) })}
                                />
                              </div>
                              <div className="field">
                                <label>主名与后缀间距 px</label>
                                <input
                                  type="number"
                                  value={selectedMap.alterSuffixGapPx ?? 16}
                                  onChange={(e) => updateMapping(selectedItem.node.id, { alterSuffixGapPx: Number(e.target.value) || 0 })}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingTop: 5, borderTop: '1px solid var(--border)' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', color: 'var(--accent)', fontWeight: 600, fontSize: 11.5 }}>
                          <input type="checkbox" checked={selectedMap.autoRuleEnabled} onChange={(e) => updateMapping(selectedItem.node.id, { autoRuleEnabled: e.target.checked })} /> 联动装饰线
                        </label>
                        <button
                          type="button"
                          className={`btn btn-sm ${pickingRuleForNodeId === selectedItem.node.id ? 'btn-primary' : ''}`}
                          style={{ fontSize: 10.5, padding: '2px 7px' }}
                          title="点击画布上的原装饰线元素，自动移除静态旧线并绑定为随文字伸缩的联动线"
                          onClick={() => {
                            if (pickingRuleForNodeId === selectedItem.node.id) {
                              setPickingRuleForNodeId(null);
                            } else {
                              setPickingRuleForNodeId(selectedItem.node.id);
                              showToast('请直接点击画布上的原装饰线元素（自动替换旧线，按 Esc 取消）');
                            }
                          }}
                        >
                          {pickingRuleForNodeId === selectedItem.node.id ? '取消拾取' : '绑定画布原装饰线'}
                        </button>
                      </div>
                      {selectedMap.autoRuleBoundLabel && selectedMap.autoRuleEnabled && (
                        <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                          已绑定：{selectedMap.autoRuleBoundLabel}（原静态线已移除）
                        </div>
                      )}
                      {selectedMap.autoRuleEnabled && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 5, paddingTop: 5, borderTop: '1px solid var(--border)' }}>
                          <div className="field">
                            <label>位置</label>
                            <select value={selectedMap.autoRulePos} onChange={(e) => updateMapping(selectedItem.node.id, { autoRulePos: e.target.value as 'bottom' | 'top' | 'left' | 'right' })}>
                              <option value="bottom">下方</option>
                              <option value="top">上方</option>
                              <option value="left">左侧</option>
                              <option value="right">右侧</option>
                            </select>
                          </div>
                          <div className="field">
                            <label>间距</label>
                            <input type="number" value={selectedMap.autoRuleGapPx} onChange={(e) => updateMapping(selectedItem.node.id, { autoRuleGapPx: Number(e.target.value) || 0 })} />
                          </div>
                          <div className="field">
                            <label>粗细</label>
                            <input type="number" min={1} value={selectedMap.autoRuleThicknessPx} onChange={(e) => updateMapping(selectedItem.node.id, { autoRuleThicknessPx: Math.max(1, Number(e.target.value) || 1) })} />
                          </div>
                          <div className="field">
                            <label>延展</label>
                            <input type="number" value={selectedMap.autoRuleExtraPx} onChange={(e) => updateMapping(selectedItem.node.id, { autoRuleExtraPx: Number(e.target.value) || 0 })} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Adaptive Barcode Controls */}
                  {selectedMap.role === 'barcode' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 8, borderRadius: 7, border: '1px solid var(--border)', background: 'var(--input-bg)' }}>
                      <div className="field">
                        <label>内容来源（可一键联动干员代号，生成器改一次正反全同步）</label>
                        <select
                          value={
                            Object.values(mappings).some(
                              (m) => m.role === 'text' && m.fieldKey === selectedMap.fieldKey
                            )
                              ? selectedMap.fieldKey
                              : '__independent__'
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '__independent__') {
                              updateMapping(selectedItem.node.id, {
                                fieldKey: `barcode_${selectedItem.node.id.replace(/\W/g, '').slice(-5)}`,
                                fieldLabel: '条形码内容',
                              });
                            } else {
                              const targetText = Object.values(mappings).find(
                                (m) => m.role === 'text' && m.fieldKey === val
                              );
                              if (targetText) {
                                updateMapping(selectedItem.node.id, {
                                  fieldKey: targetText.fieldKey,
                                  fieldLabel: targetText.fieldLabel,
                                  defaultText: targetText.defaultText,
                                });
                              }
                            }
                          }}
                        >
                          <option value="__independent__">独立条码内容（生成器单独输入）</option>
                          {Array.from(
                            new Map(
                              Object.values(mappings)
                                .filter((m) => m.role === 'text' && m.fieldKey)
                                .map((m) => [m.fieldKey, m])
                            ).values()
                          ).map((tm) => (
                            <option key={tm.fieldKey} value={tm.fieldKey}>
                              联动文字：{tm.fieldLabel || tm.defaultText} ({tm.fieldKey})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label>测试 / 默认条码内容（输入长短字符可实时预览自适应）</label>
                        <input
                          type="text"
                          value={selectedMap.defaultText}
                          onChange={(e) => updateMapping(selectedItem.node.id, { defaultText: e.target.value })}
                        />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <div className="field">
                          <label title="横向条码为自适应最大宽，纵向条码为条纹宽度（画布橙色圆点可直接拖动）">条码宽度 W (px)</label>
                          <input
                            type="number"
                            min={20}
                            value={Math.round(selectedMap.bounds.w)}
                            onChange={(e) =>
                              updateMapping(selectedItem.node.id, {
                                bounds: { ...selectedMap.bounds, w: Math.max(20, Number(e.target.value) || 20) },
                              })
                            }
                          />
                        </div>
                        <div className="field">
                          <label title="纵向条码为自适应上限高度，横向条码为条纹高度（画布橙色圆点可直接拖动）">条码高度 / 上限 H (px)</label>
                          <input
                            type="number"
                            min={20}
                            value={Math.round(selectedMap.bounds.h)}
                            onChange={(e) => {
                              const nextH = Math.max(20, Number(e.target.value) || 20);
                              const isVert = (selectedMap.barcodeOrientation || (selectedMap.bounds.h > selectedMap.bounds.w ? 'vertical' : 'horizontal')) === 'vertical';
                              const nextY = isVert ? Math.max(0, Math.round(selectedMap.bounds.y + selectedMap.bounds.h - nextH)) : selectedMap.bounds.y;
                              updateMapping(selectedItem.node.id, {
                                bounds: { ...selectedMap.bounds, y: nextY, h: nextH },
                              });
                            }}
                          />
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                        <div className="field">
                          <label>码制</label>
                          <select
                            value={selectedMap.barcodeFormat || 'code128'}
                            onChange={(e) => updateMapping(selectedItem.node.id, { barcodeFormat: e.target.value as 'code128' | 'code39' })}
                          >
                            <option value="code128">Code 128</option>
                            <option value="code39">Code 39</option>
                          </select>
                        </div>
                        <div className="field">
                          <label>方向</label>
                          <select
                            value={selectedMap.barcodeOrientation || (selectedMap.bounds.h > selectedMap.bounds.w ? 'vertical' : 'horizontal')}
                            onChange={(e) => updateMapping(selectedItem.node.id, { barcodeOrientation: e.target.value as 'horizontal' | 'vertical' })}
                          >
                            <option value="vertical">纵向</option>
                            <option value="horizontal">横向</option>
                          </select>
                        </div>
                        <div className="field">
                          <label>自适应模式</label>
                          <select
                            value={selectedMap.barcodeFitMode || 'adaptive'}
                            onChange={(e) => updateMapping(selectedItem.node.id, { barcodeFitMode: e.target.value as 'adaptive' | 'stretch' })}
                          >
                            <option value="adaptive">自适应防溢出</option>
                            <option value="stretch">撑满选框</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Image slot */}
                  {selectedMap.role === 'imageSlot' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="field">
                        <label>适配方式</label>
                        <select value={selectedMap.fit} onChange={(e) => updateMapping(selectedItem.node.id, { fit: e.target.value as 'cover' | 'contain' | 'fullHeight' })}>
                          <option value="fullHeight">高度撑满（立绘推荐）</option>
                          <option value="cover">铺满裁切 Cover</option>
                          <option value="contain">完整居中 Contain</option>
                        </select>
                      </div>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                        <input type="checkbox" checked={selectedMap.mirrorX} onChange={(e) => updateMapping(selectedItem.node.id, { mirrorX: e.target.checked })} /> 水平镜像
                      </label>
                      {selectedItem.node.maskCanvas && (
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                          <input type="checkbox" checked={selectedMap.usePsdMaskAsClip} onChange={(e) => updateMapping(selectedItem.node.id, { usePsdMaskAsClip: e.target.checked })} /> 保留原 PSD 蒙版裁剪
                        </label>
                      )}
                    </div>
                  )}

                  {/* Icon kind */}
                  {selectedMap.role === 'icon' && (
                    <div className="field">
                      <label>图标库类型</label>
                      <select value={selectedMap.iconKind} onChange={(e) => updateMapping(selectedItem.node.id, { iconKind: e.target.value as 'faction' | 'class' | 'branch' | 'brand' })}>
                        <option value="faction">阵营 Logo</option>
                        <option value="class">职业图标</option>
                        <option value="branch">分支图标</option>
                        <option value="brand">时装品牌</option>
                      </select>
                    </div>
                  )}

                  {/* Output routing */}
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div className="field">
                        <label>印刷 PSD 层组</label>
                        <input type="text" value={selectedMap.psdGroupName} onChange={(e) => updateMapping(selectedItem.node.id, { psdGroupName: e.target.value })} />
                      </div>
                      <div className="field">
                        <label>3D 亚克力层级</label>
                        <select value={selectedMap.acrylic3dSlot} onChange={(e) => updateMapping(selectedItem.node.id, { acrylic3dSlot: e.target.value as Acrylic3dSlot })}>
                          <option value="top">顶面</option>
                          <option value="mid">中间层</option>
                          <option value="back">背面</option>
                          <option value="translucent">半透明层</option>
                        </select>
                      </div>
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                      <input type="checkbox" checked={selectedMap.includeInWhiteInk} onChange={(e) => updateMapping(selectedItem.node.id, { includeInWhiteInk: e.target.checked })} /> 计入「背面白墨」通道
                    </label>
                  </div>
                </div>
              </section>
            )}

            {/* Template Meta */}
            <section className="panel-section">
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>模板基础属性</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="field">
                  <label>模板名称</label>
                  <input type="text" value={tplName} onChange={(e) => setTplName(e.target.value)} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 8 }}>
                  <div className="field">
                    <label>作者（可选）</label>
                    <input type="text" value={tplAuthor} onChange={(e) => setTplAuthor(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>板厚 mm</label>
                    <select value={thicknessMm} onChange={(e) => setThicknessMm(Number(e.target.value))}>
                      <option value={2}>2 mm</option>
                      <option value={3}>3 mm</option>
                      <option value={4}>4 mm</option>
                    </select>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div className="field">
                    <label>3D 刀线</label>
                    <select value={cutlineMode} onChange={(e) => setCutlineMode(e.target.value as 'preset' | 'rect')}>
                      <option value="preset">复用内置刀线</option>
                      <option value="rect">圆角矩形</option>
                    </select>
                  </div>
                  {cutlineMode === 'preset' ? (
                    <div className="field">
                      <label>内置形状</label>
                      <select value={cutlinePreset} onChange={(e) => setCutlinePreset(e.target.value as TemplateId)}>
                        {(Object.keys(TEMPLATES) as TemplateId[]).map((tid) => (
                          <option key={tid} value={tid}>{TEMPLATES[tid].label}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="field">
                      <label>圆角 px</label>
                      <input type="number" value={cornerRadiusPx} onChange={(e) => setCornerRadiusPx(Number(e.target.value) || 0)} />
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {workspaceReady && (
        <StudioStatusBar
          docW={docSize.w}
          docH={docSize.h}
          activeSide={activeSide}
          realZoomPct={realZoomPct}
          cursorPos={cursorDocPos}
          psdLayerCount={items.length}
          vectorCount={sideVectorObjects.length}
          selectionSummary={selectionSummary}
          liveTestActive={Object.keys(liveTestValues).length > 0}
          onSelectZoomPreset={handleSelectZoomPreset}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />
      )}

      <NewArtboardModal
        open={newArtboardOpen}
        onClose={() => setNewArtboardOpen(false)}
        onCreate={handleCreateBlankArtboard}
      />

      <CanvasContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onAction={handleContextMenuAction}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      {toast && <div className="status-toast">{toast}</div>}
    </div>
  );
}
