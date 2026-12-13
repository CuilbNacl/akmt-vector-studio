import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileDown,
  Image as ImageIcon,
  Layers,
  Moon,
  PackagePlus,
  Palette,
  PenTool,
  Plus,
  Redo2,
  RotateCcw,
  Sliders,
  Sun,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import { Acrylic3DView } from './components/Acrylic3DView';
import { BlendModeSelect } from './components/BlendModeSelect';
import { CanvasGuide, CanvasGuidesOverlay } from './components/CanvasGuidesOverlay';
import { CustomLibraryModal, LibraryModalTab } from './components/CustomLibraryModal';
import { CutoutStudioView } from './components/CutoutStudioView';
import { DynamicTemplateSidebar } from './components/DynamicTemplateSidebar';
import { EditableNumber } from './components/EditableNumber';
import { HexColorInput } from './components/HexColorInput';
import { LogoTransformBox } from './components/LogoTransformBox';
import { PenMaskModal } from './components/PenMaskModal';
import { TabErrorBoundary } from './components/TabErrorBoundary';
import { TemplateManagerModal } from './components/TemplateManagerModal';
import {
  createDefaultExternalState,
  ExternalTemplateRuntimeState,
  LoadedExternalTemplate,
} from './engine/akmtTypes';
import {
  renderExternalBackUnmirrored,
  renderExternalFrontPreview,
  renderExternalPrintBundle,
  renderExternalPromoCanvas,
} from './engine/declarativeCompositor';
import {
  initExternalTemplates,
  installAkmtZip,
  listLoadedExternalTemplates,
  removeExternalTemplate,
  subscribeExternalTemplates,
} from './engine/templateRegistry';
import { DEFAULT_PORTRAIT_MASK, PortraitMaskConfig } from './engine/maskEngine';
import FACTION_LOGOS from './templates/factions.json';
import OUTFIT_BRANDS from './templates/outfitBrands.json';
import {
  clearCustomFactionCache,
  CustomFactionEntry,
  CustomRegionEntry,
  CustomSubClassEntry,
  CustomSubClassMap,
  loadCustomFactions,
  loadCustomRegions,
  loadCustomSubClasses,
  saveCustomFactions,
  saveCustomRegions,
  saveCustomSubClasses,
} from './engine/customLibrary';
import {
  AnyTemplateId,
  ENABLED_TEMPLATE_IDS,
  ExternalTemplateId,
  getTemplate,
  IS_LITE_EDITION,
  isExternalTemplateId,
  TEMPLATES,
  setActiveTemplateId,
  setNameplateHasHole,
} from './engine/templates';
import { getPreviewProxy } from './engine/alphaLevels';
import {
  renderBackUnmirrored,
  renderFrontPreview,
  renderMaskEditorContext,
  renderPrintLayers,
  renderPromoCanvas,
} from './engine/compositor';
import { buildCustomPrintPsdBuffer, buildPrintPsdBuffer, canvasToPngBlob, downloadBlob } from './engine/psdExporter';
import { loadPass2PsdFile } from './engine/psdLoader';
import { prepareCode39 } from './engine/code39';
import {
  cardHeight,
  cardWidth,
  CardConfig,
  DEFAULT_CONFIG,
  EndfieldBlendMode,
  LoadedAssets,
  PrintLayersResult,
} from './engine/types';

type ViewTab = 'cards' | 'promo' | '3d' | 'layers' | 'cutout';

interface HistorySnapshot {
  config: CardConfig;
  frontSource: HTMLImageElement | null;
  frontFileName: string;
  backSource: HTMLImageElement | null;
  backFileName: string;
  pass2BgSource: HTMLImageElement | null;
  pass2BgFileName: string;
  customLogoSource: HTMLImageElement | null;
  customLogoFileName: string;
}

const BUILTIN_PC_FONTS = [
  'MiSansVF',
  'MiSans',
  'Microsoft YaHei',
  'SimHei',
  'SimSun',
  'HarmonyOS Sans SC',
  'Source Han Sans CN',
  'Noto Sans SC',
  'Noto Serif SC',
  'Arial',
  'Arial Black',
  'Impact',
  'Segoe UI',
  'DIN Alternate',
  'Consolas',
];

const PREVIEW_SCALE = 0.5;

const COLOR_PRESETS = [
  { name: '结城理蓝', top: '#0eb1f4', bottom: '#5066a0' },
  { name: '罗德岛青', top: '#22d3ee', bottom: '#0284c7' },
  { name: '博士银灰', top: '#94a3b8', bottom: '#475569' },
  { name: '赤红', top: '#f43f5e', bottom: '#9f1239' },
  { name: '琥珀金', top: '#fbbf24', bottom: '#b45309' },
  { name: '幻紫', top: '#c084fc', bottom: '#6b21a8' },
];

const PS_BLEND_GROUPS: Array<{
  label: string;
  items: Array<{ value: EndfieldBlendMode; label: string }>;
}> = [
  {
    label: '基础',
    items: [{ value: 'normal', label: '正常' }],
  },
  {
    label: '变暗',
    items: [
      { value: 'darken', label: '变暗' },
      { value: 'multiply', label: '正片叠底' },
      { value: 'color-burn', label: '颜色加深' },
      { value: 'linear-burn', label: '线性加深' },
      { value: 'darker-color', label: '深色' },
    ],
  },
  {
    label: '变亮',
    items: [
      { value: 'lighten', label: '变亮' },
      { value: 'screen', label: '滤色' },
      { value: 'color-dodge', label: '颜色减淡' },
      { value: 'linear-dodge', label: '线性减淡（添加）' },
      { value: 'lighter-color', label: '浅色' },
    ],
  },
  {
    label: '对比度',
    items: [
      { value: 'overlay', label: '叠加' },
      { value: 'soft-light', label: '柔光' },
      { value: 'hard-light', label: '强光' },
      { value: 'vivid-light', label: '亮光' },
      { value: 'linear-light', label: '线性光' },
      { value: 'pin-light', label: '点光' },
      { value: 'hard-mix', label: '实色混合' },
    ],
  },
  {
    label: '差值',
    items: [
      { value: 'difference', label: '差值' },
      { value: 'exclusion', label: '排除' },
      { value: 'subtract', label: '减去' },
      { value: 'divide', label: '划分' },
    ],
  },
  {
    label: '色彩',
    items: [
      { value: 'hue', label: '色相' },
      { value: 'saturation', label: '饱和度' },
      { value: 'color', label: '颜色' },
      { value: 'luminosity', label: '明度' },
    ],
  },
];

const ARKNIGHTS_CLASSES = [
  { value: 'VANGUARD', label: '先锋 (VANGUARD)' },
  { value: 'GUARD', label: '近卫 (GUARD)' },
  { value: 'DEFENDER', label: '重装 (DEFENDER)' },
  { value: 'SNIPER', label: '狙击 (SNIPER)' },
  { value: 'CASTER', label: '术师 (CASTER)' },
  { value: 'MEDIC', label: '医疗 (MEDIC)' },
  { value: 'SUPPORTER', label: '辅助 (SUPPORTER)' },
  { value: 'SPECIALIST', label: '特种 (SPECIALIST)' },
];

const ARKNIGHTS_SUBCLASSES: Record<string, Array<{ value: string; label: string }>> = {
  VANGUARD: [
    { value: 'PIONEER', label: '尖兵 (PIONEER)' },
    { value: 'CHARGER', label: '冲锋手 (CHARGER)' },
    { value: 'STANDARD BEARER', label: '执旗手 (STANDARD BEARER)' },
    { value: 'TACTICIAN', label: '战术家 (TACTICIAN)' },
    { value: 'AGENT', label: '情报官 (AGENT)' },
  ],
  GUARD: [
    { value: 'DREADNOUGHT', label: '无畏者 (DREADNOUGHT)' },
    { value: 'CENTURION', label: '强攻手 (CENTURION)' },
    { value: 'LORD', label: '领主 (LORD)' },
    { value: 'ARTS FIGHTER', label: '术战者 (ARTS FIGHTER)' },
    { value: 'INSTRUCTOR', label: '教官 (INSTRUCTOR)' },
    { value: 'FIGHTER', label: '斗士 (FIGHTER)' },
    { value: 'SWORDMASTER', label: '剑豪 (SWORDMASTER)' },
    { value: 'MUSHA', label: '武者 (MUSHA)' },
    { value: 'LIBERATOR', label: '解放者 (LIBERATOR)' },
    { value: 'REAPER', label: '收割者 (REAPER)' },
    { value: 'CRUSHER', label: '重剑手 (CRUSHER)' },
    { value: 'EARTHSHAKER', label: '撼地者 (EARTHSHAKER)' },
  ],
  DEFENDER: [
    { value: 'PROTECTOR', label: '铁卫 (PROTECTOR)' },
    { value: 'GUARDIAN', label: '守护者 (GUARDIAN)' },
    { value: 'JUGGERNAUT', label: '不屈者 (JUGGERNAUT)' },
    { value: 'ARTS PROTECTOR', label: '驭法铁卫 (ARTS PROTECTOR)' },
    { value: 'DUELIST', label: '决战者 (DUELIST)' },
    { value: 'FORTRESS', label: '要塞 (FORTRESS)' },
    { value: 'SENTINEL PROTECTOR', label: '哨戒铁卫 (SENTINEL PROTECTOR)' },
    { value: 'PRIMAL PROTECTOR', label: '本源铁卫 (PRIMAL PROTECTOR)' },
  ],
  SNIPER: [
    { value: 'MARKSMAN', label: '速射手 (MARKSMAN)' },
    { value: 'HEAVYSHOOTER', label: '重射手 (HEAVYSHOOTER)' },
    { value: 'SPREADSHOOTER', label: '散射手 (SPREADSHOOTER)' },
    { value: 'ARTILLERYMAN', label: '炮手 (ARTILLERYMAN)' },
    { value: 'DEADEYE', label: '神射手 (DEADEYE)' },
    { value: 'BESIEGER', label: '攻城手 (BESIEGER)' },
    { value: 'FLINGER', label: '投掷手 (FLINGER)' },
    { value: 'HUNTER', label: '猎手 (HUNTER)' },
    { value: 'LOOPSHOOTER', label: '回环射手 (LOOPSHOOTER)' },
  ],
  CASTER: [
    { value: 'CORE CASTER', label: '中坚术师 (CORE CASTER)' },
    { value: 'SPLASH CASTER', label: '扩散术师 (SPLASH CASTER)' },
    { value: 'BLAST CASTER', label: '轰击术师 (BLAST CASTER)' },
    { value: 'CHAIN CASTER', label: '链术师 (CHAIN CASTER)' },
    { value: 'MYSTIC CASTER', label: '秘术师 (MYSTIC CASTER)' },
    { value: 'PHALANX CASTER', label: '阵法术师 (PHALANX CASTER)' },
    { value: 'MECH-ACCORD CASTER', label: '驭械术师 (MECH-ACCORD CASTER)' },
    { value: 'PRIMAL CASTER', label: '本源术师 (PRIMAL CASTER)' },
    { value: 'SHAPER CASTER', label: '塑灵术师 (SHAPER CASTER)' },
  ],
  MEDIC: [
    { value: 'MEDIC', label: '医师 (MEDIC)' },
    { value: 'MULTI-TARGET MEDIC', label: '群愈师 (MULTI-TARGET MEDIC)' },
    { value: 'THERAPIST', label: '疗养师 (THERAPIST)' },
    { value: 'WANDERING MEDIC', label: '行医 (WANDERING MEDIC)' },
    { value: 'INCANTATION MEDIC', label: '咒愈师 (INCANTATION MEDIC)' },
    { value: 'CHAIN MEDIC', label: '链愈师 (CHAIN MEDIC)' },
  ],
  SUPPORTER: [
    { value: 'DECEL BINDER', label: '凝滞师 (DECEL BINDER)' },
    { value: 'SUMMONER', label: '召唤师 (SUMMONER)' },
    { value: 'HEXER', label: '削弱者 (HEXER)' },
    { value: 'BARD', label: '吟游者 (BARD)' },
    { value: 'ABJURER', label: '护佑者 (ABJURER)' },
    { value: 'ARTIFICER', label: '工匠 (ARTIFICER)' },
    { value: 'RITUALIST', label: '巫役 (RITUALIST)' },
  ],
  SPECIALIST: [
    { value: 'EXECUTOR', label: '处决者 (EXECUTOR)' },
    { value: 'PUSH STROKER', label: '推击手 (PUSH STROKER)' },
    { value: 'AMBUSHER', label: '伏击客 (AMBUSHER)' },
    { value: 'HOOKMASTER', label: '钩索师 (HOOKMASTER)' },
    { value: 'GEEK', label: '怪杰 (GEEK)' },
    { value: 'MERCHANT', label: '行商 (MERCHANT)' },
    { value: 'TRAPMASTER', label: '陷阱师 (TRAPMASTER)' },
    { value: 'DOLLKEEPER', label: '傀儡师 (DOLLKEEPER)' },
    { value: 'SKY RANGER', label: '巡空者 (SKY RANGER)' },
    { value: 'ALCHEMIST', label: '炼金师 (ALCHEMIST)' },
  ],
};

const ARKNIGHTS_REGIONS = [
  { value: 'UNK', label: '未知 (UNK)' },
  { value: 'RHODES ISLAND', label: '罗德岛 (RHODES ISLAND)' },
  { value: 'YAN', label: '炎 (YAN)' },
  { value: 'LUNGMEN', label: '龙门 (LUNGMEN)' },
  { value: 'VICTORIA', label: '维多利亚 (VICTORIA)' },
  { value: 'COLUMBIA', label: '哥伦比亚 (COLUMBIA)' },
  { value: 'URSUS', label: '乌萨斯 (URSUS)' },
  { value: 'KAZIMIERZ', label: '卡西米尔 (KAZIMIERZ)' },
  { value: 'LATERANO', label: '拉特兰 (LATERANO)' },
  { value: 'LEITHANIEN', label: '莱塔尼亚 (LEITHANIEN)' },
  { value: 'SIRACUSA', label: '叙拉古 (SIRACUSA)' },
  { value: 'IBERIA', label: '伊比利亚 (IBERIA)' },
  { value: 'AEGIR', label: '阿戈尔 (AEGIR)' },
  { value: 'KJERAG', label: '谢拉格 (KJERAG)' },
  { value: 'SARGON', label: '萨尔贡 (SARGON)' },
  { value: 'SAMI', label: '萨米 (SAMI)' },
  { value: 'HIGASHI', label: '东 (HIGASHI)' },
  { value: 'BOLIVAR', label: '玻利瓦尔 (BOLIVAR)' },
  { value: 'RIM BILLITON', label: '雷姆必拓 (RIM BILLITON)' },
  { value: 'MINOS', label: '米诺斯 (MINOS)' },
  { value: 'KAZDEL', label: '卡兹戴尔 (KAZDEL)' },
  { value: 'SIESTA', label: '汐斯塔 (SIESTA)' },
  { value: 'TARA', label: '塔拉 (TARA)' },
  { value: 'BABEL', label: '巴别塔 (BABEL)' },
];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function readFileAsImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

async function readLogoFileAsImage(file: File): Promise<HTMLImageElement> {
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  if (!isSvg) return readFileAsImage(file);

  let text = await file.text();
  const vbMatch = text.match(/viewBox\s*=\s*["']\s*[\d.\-]+\s+[\d.\-]+\s+([\d.\-]+)\s+([\d.\-]+)\s*["']/i);
  let targetW = 2048;
  let targetH = 2048;
  if (vbMatch) {
    const vw = Number(vbMatch[1]) || 1;
    const vh = Number(vbMatch[2]) || 1;
    if (vw >= vh) {
      targetW = 2048;
      targetH = Math.max(1, Math.round((2048 * vh) / vw));
    } else {
      targetH = 2048;
      targetW = Math.max(1, Math.round((2048 * vw) / vh));
    }
  }
  text = text.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const cleaned = attrs
      .replace(/\s+(?:width|height)\s*=\s*["'][^"']*["']/gi, '');
    return `<svg${cleaned} width="${targetW}" height="${targetH}">`;
  });

  const blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

export interface GeneratorAppProps {
  active: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  lang?: 'zh' | 'en';
  onToggleLang?: () => void;
  onSwitchToStudio: () => void;
  incomingAkmt?: { name: string; bytes: Uint8Array; nonce: number } | null;
}

export const GeneratorApp: React.FC<GeneratorAppProps> = ({
  active,
  theme,
  onToggleTheme,
  lang = 'zh',
  onToggleLang,
  onSwitchToStudio,
  incomingAkmt,
}) => {
  const activeRef = useRef(active);
  activeRef.current = active;
  const lastIncomingNonceRef = useRef<number>(0);

  const [config, setConfig] = useState<CardConfig>(DEFAULT_CONFIG);
  const [blendPreview, setBlendPreview] = useState<{
    bg?: EndfieldBlendMode | null;
    logo?: EndfieldBlendMode | null;
  }>({});
  const effectiveConfig = useMemo<CardConfig>(() => {
    if (!blendPreview.bg && !blendPreview.logo) return config;
    return {
      ...config,
      ...(blendPreview.bg ? { endfieldBgBlend: blendPreview.bg } : {}),
      ...(blendPreview.logo ? { endfieldLogoBlend: blendPreview.logo } : {}),
    };
  }, [config, blendPreview]);
  // Which product the generator is currently laying out. Switching re-derives
  // canvas size, cutline, UV mapping and the 3D scene.
  const [templateId, setTemplateId] = useState<AnyTemplateId>(() => {
    const saved = localStorage.getItem('arknights-template');
    if (saved && (ENABLED_TEMPLATE_IDS as string[]).includes(saved)) {
      return saved as AnyTemplateId;
    }
    return 'ram';
  });
  const [externalTemplates, setExternalTemplates] = useState<LoadedExternalTemplate[]>([]);
  const [externalStates, setExternalStates] = useState<Record<string, ExternalTemplateRuntimeState>>({});
  const [selectedExtSlotId, setSelectedExtSlotId] = useState<string | null>(null);
  const [templateManagerOpen, setTemplateManagerOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    void initExternalTemplates().then((loaded) => {
      if (!alive) return;
      setExternalTemplates(loaded);
      const saved = localStorage.getItem('arknights-template');
      if (saved && isExternalTemplateId(saved) && loaded.some((t) => t.id === saved)) {
        setTemplateId(saved);
      }
    });
    const unsub = subscribeExternalTemplates(() => {
      setExternalTemplates(listLoadedExternalTemplates());
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const activeExternalTemplate = useMemo(
    () => (isExternalTemplateId(templateId) ? externalTemplates.find((t) => t.id === templateId) ?? null : null),
    [templateId, externalTemplates]
  );

  const activeExternalState = useMemo(() => {
    if (!activeExternalTemplate) return null;
    return externalStates[activeExternalTemplate.id] ?? createDefaultExternalState(activeExternalTemplate.manifest);
  }, [activeExternalTemplate, externalStates]);

  const updateActiveExternalState = useCallback(
    (updater: (prev: ExternalTemplateRuntimeState) => ExternalTemplateRuntimeState) => {
      if (!activeExternalTemplate) return;
      setExternalStates((prev) => {
        const cur = prev[activeExternalTemplate.id] ?? createDefaultExternalState(activeExternalTemplate.manifest);
        return { ...prev, [activeExternalTemplate.id]: updater(cur) };
      });
    },
    [activeExternalTemplate]
  );
  const [assets, setAssets] = useState<LoadedAssets | null>(null);
  const [activeTab, setActiveTab] = useState<ViewTab>('cards');
  const [selectedLayer, setSelectedLayer] = useState<'none' | 'front' | 'back' | 'watermark' | 'logo'>('none');
  const [showRulers, setShowRulers] = useState(true);
  const [guidesByCanvas, setGuidesByCanvas] = useState<Record<'front' | 'back' | 'promo' | 'layers', CanvasGuide[]>>({
    front: [],
    back: [],
    promo: [],
    layers: [],
  });
  const [activeSnap, setActiveSnap] = useState<{ canvas: 'front' | 'back'; h: string | null; v: string | null } | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [pcFonts, setPcFonts] = useState<string[]>(BUILTIN_PC_FONTS);
  const [customLogoFileName, setCustomLogoFileName] = useState<string>(
    '点击或拖入 Logo（支持 PNG / JPG / SVG 矢量图）'
  );
  // Zero-re-render GPU camera state:
  // - Caps transform updates to max 60 FPS (smooth & predictable on high-Hz displays)
  // - Drops preview canvas backing resolution to 0.35x during active pan/zoom, then restores full 600 DPI on idle
  const cameraRef = useRef<{ x: number; y: number; scale: number }>({ x: 0, y: 0, scale: 0.85 });
  const stageWorldRef = useRef<HTMLDivElement | null>(null);
  const zoomReadoutRef = useRef<HTMLSpanElement | null>(null);
  const statusZoomRef = useRef<HTMLSpanElement | null>(null);
  const cameraRafRef = useRef<number | null>(null);
  const lastZoomPctRef = useRef<number>(85);
  const lastCameraFlushMsRef = useRef<number>(0);
  const cameraMovingRef = useRef<boolean>(false);
  const cameraIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFrontCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastBackCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const setPreviewCanvasResolution = useCallback((mode: 'low' | 'full') => {
    const scale = mode === 'low' ? 0.35 : 1;
    const fullW = cardWidth();
    const fullH = cardHeight();
    const targetH = Math.max(1, Math.round(fullH * scale));
    const targetW = Math.max(1, Math.round(fullW * (targetH / fullH)));

    const syncOne = (canvas: HTMLCanvasElement | null, src: HTMLCanvasElement | null) => {
      if (!canvas) return;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      if (src) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(src, 0, 0, targetW, targetH);
        }
      }
    };

    syncOne(frontCanvasRef.current, lastFrontCanvasRef.current);
    syncOne(backCanvasRef.current, lastBackCanvasRef.current);
    if (stageRef.current) {
      stageRef.current.classList.toggle('is-camera-moving', mode === 'low');
    }
  }, []);

  const scheduleCameraIdleRestore = useCallback(() => {
    if (cameraIdleTimerRef.current) clearTimeout(cameraIdleTimerRef.current);
    cameraIdleTimerRef.current = setTimeout(() => {
      cameraIdleTimerRef.current = null;
      if (panStateRef.current.active) {
        scheduleCameraIdleRestore();
        return;
      }
      if (cameraMovingRef.current) {
        cameraMovingRef.current = false;
        setPreviewCanvasResolution('full');
      }
    }, 200);
  }, [setPreviewCanvasResolution]);

  const flushCameraDom = useCallback((now: number) => {
    cameraRafRef.current = null;
    // Cap camera updates cleanly to <= 60 FPS (15.5ms tolerance avoids skipping frames on 60Hz monitors)
    if (now - lastCameraFlushMsRef.current < 15.5) {
      cameraRafRef.current = requestAnimationFrame(flushCameraDom);
      return;
    }
    lastCameraFlushMsRef.current = now;
    const c = cameraRef.current;
    if (stageWorldRef.current) {
      stageWorldRef.current.style.transform = `translate3d(${c.x}px, ${c.y}px, 0) scale(${c.scale})`;
    }
    const pctNum = Math.round(c.scale * 100);
    if (pctNum !== lastZoomPctRef.current) {
      lastZoomPctRef.current = pctNum;
      if (zoomReadoutRef.current) zoomReadoutRef.current.textContent = `${pctNum}%`;
      if (statusZoomRef.current) statusZoomRef.current.textContent = `视图 ${pctNum}%`;
    }
  }, []);

  const setCamera = useCallback(
    (
      next:
        | { x: number; y: number; scale: number }
        | ((prev: { x: number; y: number; scale: number }) => { x: number; y: number; scale: number }),
      isInteractiveMotion = true
    ) => {
      cameraRef.current = typeof next === 'function' ? next(cameraRef.current) : next;
      if (isInteractiveMotion) {
        if (!cameraMovingRef.current) {
          cameraMovingRef.current = true;
          setPreviewCanvasResolution('low');
        }
        scheduleCameraIdleRestore();
      }
      if (cameraRafRef.current === null) {
        cameraRafRef.current = requestAnimationFrame(flushCameraDom);
      }
    },
    [flushCameraDom, scheduleCameraIdleRestore, setPreviewCanvasResolution]
  );

  useEffect(() => {
    return () => {
      if (cameraRafRef.current !== null) {
        cancelAnimationFrame(cameraRafRef.current);
        cameraRafRef.current = null;
      }
      if (cameraIdleTimerRef.current) {
        clearTimeout(cameraIdleTimerRef.current);
        cameraIdleTimerRef.current = null;
      }
    };
  }, []);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [frontFileName, setFrontFileName] = useState<string>('未上传（请拖入立绘1）');
  const [backFileName, setBackFileName] = useState<string>('未上传（请拖入立绘2）');
  const [customSubClasses, setCustomSubClasses] = useState<CustomSubClassMap>(() =>
    loadCustomSubClasses()
  );
  const [customRegions, setCustomRegions] = useState<CustomRegionEntry[]>(() =>
    loadCustomRegions()
  );
  const [customFactions, setCustomFactions] = useState<CustomFactionEntry[]>(() =>
    loadCustomFactions()
  );
  const [libraryModal, setLibraryModal] = useState<{ open: boolean; tab: LibraryModalTab }>({
    open: false,
    tab: 'subclass',
  });
  const [penMaskState, setPenMaskState] = useState<{
    open: boolean;
    bgCanvas: HTMLCanvasElement | null;
    portraitCanvas: HTMLCanvasElement | null;
    defaultFrameRect?: { x: number; y: number; w: number; h: number };
  }>({ open: false, bgCanvas: null, portraitCanvas: null });
  const [cutoutRefLayers, setCutoutRefLayers] = useState<{
    textWhite?: HTMLCanvasElement | null;
    textColor?: HTMLCanvasElement | null;
    textOverlay?: HTMLCanvasElement | null;
  } | null>(null);

  // Live-render current template's front text/deco layers as non-destructive reference guides for Cutout Studio
  useEffect(() => {
    if (activeTab !== 'cutout' || !assets) return;
    let cancelled = false;
    void renderPrintLayers(effectiveConfig, {
      ...assets,
      frontSource: null,
      pass2BgSource: null,
    }).then((layers) => {
      if (cancelled) return;
      if (templateId === 'nameplate') {
        setCutoutRefLayers({
          textWhite: layers.character,
          textColor: null,
          textOverlay: null,
        });
      } else if (templateId === 'skinpass') {
        // Include semi-transparent arch window guide in `textColor` so user can align character & background in Cutout Studio!
        const refColor = document.createElement('canvas');
        refColor.width = cardWidth();
        refColor.height = cardHeight();
        const rCtx = refColor.getContext('2d')!;
        if (assets.skinpassArchMaskImg) {
          const archTmp = document.createElement('canvas');
          archTmp.width = refColor.width;
          archTmp.height = refColor.height;
          const aCtx = archTmp.getContext('2d')!;
          aCtx.drawImage(assets.skinpassArchMaskImg, 0, 0, archTmp.width, archTmp.height);
          aCtx.globalCompositeOperation = 'source-in';
          aCtx.fillStyle = '#38bdf8';
          aCtx.fillRect(0, 0, archTmp.width, archTmp.height);
          rCtx.save();
          rCtx.globalAlpha = 0.28;
          rCtx.drawImage(archTmp, 0, 0);
          rCtx.restore();
        }
        rCtx.drawImage(layers.textColor, 0, 0);
        setCutoutRefLayers({
          textWhite: layers.textWhite,
          textColor: refColor,
          textOverlay: null,
        });
      } else {
        setCutoutRefLayers({
          textWhite: layers.textWhite,
          textColor: layers.textColor,
          textOverlay: layers.textOverlay ?? null,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, assets, effectiveConfig, templateId]);

  const openPenMaskEditor = async () => {
    if (!assets) return;
    if (!assets.frontSource) {
      showToast('请先上传正面立绘，再使用钢笔蒙版工具');
      return;
    }
    const ctxData = await renderMaskEditorContext(effectiveConfig, assets);
    setPenMaskState({
      open: true,
      bgCanvas: ctxData.bgCanvas,
      portraitCanvas: ctxData.portraitCanvas,
      defaultFrameRect: ctxData.defaultFrameRect,
    });
  };

  const getSubClassesFor = useCallback(
    (cls: string) => {
      const base = ARKNIGHTS_SUBCLASSES[cls] || [];
      const extra = customSubClasses[cls] || [];
      const seen = new Set(base.map((b) => b.value));
      return [...base, ...extra.filter((e) => !seen.has(e.value))];
    },
    [customSubClasses]
  );

  const handleAddCustomSubClass = (parentClass: string, entry: CustomSubClassEntry) => {
    setCustomSubClasses((prev) => {
      const list = prev[parentClass] || [];
      const filtered = list.filter((i) => i.value !== entry.value);
      const next = { ...prev, [parentClass]: [...filtered, entry] };
      saveCustomSubClasses(next);
      return next;
    });
    updateConfig((p) => ({
      ...p,
      classText: parentClass,
      cardSubClass: entry.value,
    }));
    showToast(`已添加职业分支：${entry.label}`);
  };

  const handleDeleteCustomSubClass = (parentClass: string, value: string) => {
    setCustomSubClasses((prev) => {
      const next = {
        ...prev,
        [parentClass]: (prev[parentClass] || []).filter((i) => i.value !== value),
      };
      saveCustomSubClasses(next);
      return next;
    });
    showToast(`已删除自定义职业分支：${value}`);
  };

  const allRegions = useMemo(() => {
    const seen = new Set(ARKNIGHTS_REGIONS.map((r) => r.value));
    return [...ARKNIGHTS_REGIONS, ...customRegions.filter((r) => !seen.has(r.value))];
  }, [customRegions]);

  const handleAddCustomRegion = (entry: CustomRegionEntry) => {
    setCustomRegions((prev) => {
      const next = [...prev.filter((r) => r.value !== entry.value), entry];
      saveCustomRegions(next);
      return next;
    });
    updateConfig((p) => ({ ...p, cardTag: entry.value }));
    showToast(`已添加地区：${entry.label}`);
  };

  const handleDeleteCustomRegion = (value: string) => {
    setCustomRegions((prev) => {
      const next = prev.filter((r) => r.value !== value);
      saveCustomRegions(next);
      return next;
    });
    showToast(`已删除自定义地区：${value}`);
  };

  const handleAddCustomFaction = (entry: CustomFactionEntry) => {
    const next = [...customFactions, entry];
    saveCustomFactions(next);
    clearCustomFactionCache(entry.id);
    setCustomFactions(next);
    updateConfig((p) => ({
      ...p,
      cardFactionLogo: entry.id,
      logo: { ...p.logo, x: 0, y: 0, scale: 1 },
    }));
    showToast(`已添加自定义阵营 Logo：${entry.label}`);
  };

  const handleDeleteCustomFaction = (id: string) => {
    const next = customFactions.filter((f) => f.id !== id);
    saveCustomFactions(next);
    clearCustomFactionCache(id);
    setCustomFactions(next);
    if (config.cardFactionLogo === id) {
      updateConfig((p) => ({ ...p, cardFactionLogo: 'rhodes-default' }));
    }
    showToast('已删除自定义阵营 Logo');
  };
  const [pass2BgFileName, setPass2BgFileName] = useState<string>(
    '未上传（可选：拖入完整立绘 / 背景图，或直接拖入分层 PSD）'
  );

  const [past, setPast] = useState<HistorySnapshot[]>([]);
  const [future, setFuture] = useState<HistorySnapshot[]>([]);
  const lastCoalesceRef = useRef<{ key: string; time: number }>({ key: '', time: 0 });
  const currentStateRef = useRef<HistorySnapshot>({
    config,
    frontSource: assets?.frontSource ?? null,
    frontFileName,
    backSource: assets?.backSource ?? null,
    backFileName,
    pass2BgSource: assets?.pass2BgSource ?? null,
    pass2BgFileName,
    customLogoSource: assets?.customLogoSource ?? null,
    customLogoFileName,
  });
  currentStateRef.current = {
    config,
    frontSource: assets?.frontSource ?? null,
    frontFileName,
    backSource: assets?.backSource ?? null,
    backFileName,
    pass2BgSource: assets?.pass2BgSource ?? null,
    pass2BgFileName,
    customLogoSource: assets?.customLogoSource ?? null,
    customLogoFileName,
  };

  const [visibleLayers, setVisibleLayers] = useState({
    whiteInkBack: true,
    back: true,
    character: true,
    textColor: true,
    textWhite: true,
    textOverlay: true,
  });

  const frontCanvasRef = useRef<HTMLCanvasElement>(null);
  const backCanvasRef = useRef<HTMLCanvasElement>(null);
  const promoCanvasRef = useRef<HTMLCanvasElement>(null);
  const layersCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const dragStateRef = useRef<{
    target: 'front' | 'back' | 'watermark' | 'logo' | null;
    lastX: number;
    lastY: number;
    dragId: string;
  }>({ target: null, lastX: 0, lastY: 0, dragId: '' });
  const printLayersCacheRef = useRef<PrintLayersResult | null>(null);

  const frontInputRef = useRef<HTMLInputElement>(null);
  const backInputRef = useRef<HTMLInputElement>(null);
  const pass2BgInputRef = useRef<HTMLInputElement>(null);
  const customLogoInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  // Auto-install and open templates sent directly from AKMT Studio
  useEffect(() => {
    if (!incomingAkmt || incomingAkmt.nonce === lastIncomingNonceRef.current) return;
    lastIncomingNonceRef.current = incomingAkmt.nonce;
    let cancelled = false;
    void installAkmtZip(incomingAkmt.bytes, true)
      .then((installed) => {
        if (cancelled) return;
        setExternalTemplates(listLoadedExternalTemplates());
        setTemplateId(installed.id);
        setSelectedLayer('none');
        setSelectedExtSlotId(null);
        setActiveTab('cards');
        showToast(`已从模板制作器载入「${installed.manifest.meta.name}」，可立即上传立绘试做与导出`);
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(`载入制作器模板失败：${err instanceof Error ? err.message : String(err)}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [incomingAkmt, showToast]);

  const applySnapshot = useCallback((snap: HistorySnapshot) => {
    setConfig(snap.config);
    setFrontFileName(snap.frontFileName);
    setBackFileName(snap.backFileName);
    setPass2BgFileName(snap.pass2BgFileName);
    setCustomLogoFileName(snap.customLogoFileName);
    setAssets((prev) =>
      prev
        ? {
            ...prev,
            frontSource: snap.frontSource,
            backSource: snap.backSource,
            pass2BgSource: snap.pass2BgSource,
            customLogoSource: snap.customLogoSource,
          }
        : prev
    );
  }, []);

  const recordHistory = useCallback((coalesceKey?: string) => {
    const now = Date.now();
    if (
      coalesceKey &&
      lastCoalesceRef.current.key === coalesceKey &&
      now - lastCoalesceRef.current.time < 450
    ) {
      lastCoalesceRef.current.time = now;
      return;
    }
    lastCoalesceRef.current = { key: coalesceKey ?? '', time: now };
    const snap = currentStateRef.current;
    setPast((p) => [...p, snap]);
    setFuture([]);
  }, []);

  const updateConfig = useCallback(
    (updater: (prev: CardConfig) => CardConfig, coalesceKey?: string) => {
      recordHistory(coalesceKey);
      setConfig(updater);
    },
    [recordHistory]
  );

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const prevSnap = p[p.length - 1];
      const curSnap = currentStateRef.current;
      setFuture((f) => [curSnap, ...f]);
      applySnapshot(prevSnap);
      lastCoalesceRef.current = { key: '', time: 0 };
      return p.slice(0, -1);
    });
  }, [applySnapshot]);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const nextSnap = f[0];
      const curSnap = currentStateRef.current;
      setPast((p) => [...p, curSnap]);
      applySnapshot(nextSnap);
      lastCoalesceRef.current = { key: '', time: 0 };
      return f.slice(1);
    });
  }, [applySnapshot]);

  // Load Lite edition SVG & promo templates on mount (ram / pass1 / pass2 / elite)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [
        ai1ColorSvg,
        ai1WhiteDecoSvg,
        ai2Svg,
        ai3Svg,
        pass1FrontDecoSvg,
        pass1BackDecoSvg,
        pass2BackDecoSvg,
        pass2BackTextSvg,
        eliteFrontWhiteSvg,
        eliteFrontColorSvg,
        eliteBackDecoSvg,
        eliteBackRhodesImg,
        logoArknightsSvg,
        promoMask,
        promoOverlay,
        pass1PromoMask,
        pass1PromoOverlay,
      ] = await Promise.all([
        fetch('./templates/ai1-color.svg').then((r) => r.text()),
        fetch('./templates/ai1-white-deco.svg').then((r) => r.text()),
        fetch('./templates/ai2.svg').then((r) => r.text()),
        fetch('./templates/ai3.svg').then((r) => r.text()),
        fetch('./templates/pass1-front-deco.svg').then((r) => r.text()),
        fetch('./templates/pass1-back-deco.svg').then((r) => r.text()),
        fetch('./templates/pass2-back-deco.svg').then((r) => r.text()),
        fetch('./templates/pass2-back-text.svg').then((r) => r.text()),
        fetch('./templates/elite-front-white.svg').then((r) => r.text()),
        fetch('./templates/elite-front-color.svg').then((r) => r.text()),
        fetch('./templates/elite-back-deco.svg').then((r) => r.text()),
        loadImage('./templates/elite-back-rhodes-default.png'),
        fetch('./templates/logo-arknights.svg').then((r) => r.text()),
        loadImage('./templates/promo-mask.png'),
        loadImage('./templates/promo-overlay.png'),
        loadImage('./templates/pass1-promo-mask.png'),
        loadImage('./templates/pass1-promo-overlay.png'),
      ]);
      const emptyImg = null as unknown as HTMLImageElement;
      if (!cancelled) {
        setAssets({
          ai1ColorSvg,
          ai1WhiteDecoSvg,
          ai2Svg,
          ai3Svg,
          cardFrontFrameSvg: '',
          cardFrontDecoSvg: '',
          cardBackDecoSvg: '',
          cardLogoRhodesSvg: '',
          pass1FrontDecoSvg,
          pass1BackDecoSvg,
          pass2BackDecoSvg,
          pass2BackTextSvg,
          endfieldFrontColorSvg: '',
          endfieldFrontWhiteSvg: '',
          endfieldBackDecoSvg: '',
          endfieldBackBgImg: emptyImg,
          endfieldBackLogoImg: emptyImg,
          eliteFrontWhiteSvg,
          eliteFrontColorSvg,
          eliteBackDecoSvg,
          eliteBackRhodesImg,
          badgeFrontDecoSvg: '',
          badgeBackDecoSvg: '',
          badgeFrontBjImg: emptyImg,
          badgeBackWatermarkImg: emptyImg,
          badgePromoMask: emptyImg,
          badgePromoOverlay: emptyImg,
          nameplateFrontBgDecoSvg: '',
          nameplateFrontFgDecoSvg: '',
          nameplateBackDecoSvg: '',
          nameplateBg1Img: emptyImg,
          nameplateBg2Img: emptyImg,
          nameplateBg3Img: emptyImg,
          nameplateBackClipImg: emptyImg,
          floppyFrontShutterMaskImg: emptyImg,
          floppyFrontOverlayImg: emptyImg,
          floppyBackShutterMaskImg: emptyImg,
          floppyBackShellMaskImg: emptyImg,
          floppyBackOverlayImg: emptyImg,
          floppyStickerMaskImg: emptyImg,
          hangtagFrontStaticImg: emptyImg,
          hangtagBackStaticImg: emptyImg,
          hangtagBackGridImg: emptyImg,
          as25FrontThemeMaskImg: emptyImg,
          as25FrontStaticImg: emptyImg,
          as25FrontWhiteStaticImg: emptyImg,
          as25BackThemeMaskImg: emptyImg,
          as25BackStaticImg: emptyImg,
          as25BackBadgeImg: emptyImg,
          skinpassArchMaskImg: emptyImg,
          skinpassFrontStaticImg: emptyImg,
          skinpassFrontBarMaskImg: emptyImg,
          skinpassFrontBarWhiteImg: emptyImg,
          skinpassBackStaticImg: emptyImg,
          skinpassBackBarMaskImg: emptyImg,
          skinpassBackBarWhiteImg: emptyImg,
          logoArknightsSvg,
          promoMask,
          promoOverlay,
          cardPromoMask: emptyImg,
          cardPromoOverlay: emptyImg,
          pass1PromoMask,
          pass1PromoOverlay,
          frontSource: null,
          backSource: null,
          pass2BgSource: null,
          customLogoSource: null,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep module-level template state in sync. Engine modules (compositor,
  // vectorRenderer, acrylic3d) read the active template through getTemplate(),
  // so it must be updated before any render happens.
  // Applied during render, not in an effect: the paint effects below read the
  // active template through getTemplate(), and effects run in declaration order,
  // so an effect-based write here would be visible only on the SECOND pass.
  // A plain module assignment is idempotent and has no React side effects.
  setActiveTemplateId(templateId);
  setNameplateHasHole(config.nameplateHasHole !== false);

  useEffect(() => {
    localStorage.setItem('arknights-template', templateId);
    if (templateId === 'nameplate') {
      setConfig((prev) =>
        prev.cardFactionLogo === 'rhodes-default'
          ? { ...prev, cardFactionLogo: 'faction-37' }
          : prev
      );
    }
  }, [templateId]);

  // Remember per-faction logo position & scale in business card mode
  useEffect(() => {
    if (templateId !== 'card') return;
    const key = config.cardFactionLogo || 'rhodes-default';
    try {
      const saved = JSON.parse(localStorage.getItem('arknights-card-faction-transforms') || '{}');
      saved[key] = { x: config.logo.x, y: config.logo.y, scale: config.logo.scale };
      localStorage.setItem('arknights-card-faction-transforms', JSON.stringify(saved));
    } catch {
      // ignore storage errors
    }
  }, [templateId, config.cardFactionLogo, config.logo.x, config.logo.y, config.logo.scale]);

  // Remember per-brand logo position & scale in outfit hangtag mode
  useEffect(() => {
    if (templateId !== 'hangtag') return;
    const key = config.hangtagBrandLogo || 'brand-14';
    const cur = config.hangtagBrandTransform || { x: 0, y: 0, scale: 1 };
    try {
      const saved = JSON.parse(localStorage.getItem('arknights-hangtag-brand-transforms') || '{}');
      saved[key] = { x: cur.x, y: cur.y, scale: cur.scale };
      localStorage.setItem('arknights-hangtag-brand-transforms', JSON.stringify(saved));
    } catch {
      // ignore storage errors
    }
  }, [templateId, config.hangtagBrandLogo, config.hangtagBrandTransform?.x, config.hangtagBrandTransform?.y, config.hangtagBrandTransform?.scale]);

  // Remember per-brand logo position & scale in outfit pass (`skinpass`) mode
  useEffect(() => {
    if (templateId !== 'skinpass') return;
    const key = config.skinpassBrandLogo || 'brand-11';
    const cur = config.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 };
    try {
      const saved = JSON.parse(localStorage.getItem('arknights-skinpass-brand-transforms') || '{}');
      saved[key] = { x: cur.x, y: cur.y, scale: cur.scale };
      localStorage.setItem('arknights-skinpass-brand-transforms', JSON.stringify(saved));
    } catch {
      // ignore storage errors
    }
  }, [templateId, config.skinpassBrandLogo, config.skinpassFrontBrandTransform?.x, config.skinpassFrontBrandTransform?.y, config.skinpassFrontBrandTransform?.scale]);

  // Dual-pass preview rendering: instant 0.5x proxy during drag/slider, then crisp 1.0x (600 DPI) on idle
  useEffect(() => {
    if (!assets) return;
    let cancelled = false;
    let hdTimer: ReturnType<typeof setTimeout> | null = null;

    const drawCards = async (scale: number) => {
      const [front, back] = activeExternalTemplate && activeExternalState
        ? await Promise.all([
            renderExternalFrontPreview(activeExternalTemplate, activeExternalState, scale, assets),
            renderExternalBackUnmirrored(activeExternalTemplate, activeExternalState, scale, assets),
          ])
        : await Promise.all([
            renderFrontPreview(effectiveConfig, assets, scale),
            renderBackUnmirrored(effectiveConfig, assets, scale),
          ]);
      if (cancelled) return;
      lastFrontCanvasRef.current = front;
      lastBackCanvasRef.current = back;
      const targetScale = cameraMovingRef.current ? 0.35 : 1;
      const fullW = cardWidth();
      const fullH = cardHeight();
      const targetH = Math.max(1, Math.round(fullH * targetScale));
      const targetW = Math.max(1, Math.round(fullW * (targetH / fullH)));
      if (frontCanvasRef.current) {
        if (frontCanvasRef.current.width !== targetW || frontCanvasRef.current.height !== targetH) {
          frontCanvasRef.current.width = targetW;
          frontCanvasRef.current.height = targetH;
        }
        const ctx = frontCanvasRef.current.getContext('2d')!;
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(front, 0, 0, targetW, targetH);
      }
      if (backCanvasRef.current) {
        if (backCanvasRef.current.width !== targetW || backCanvasRef.current.height !== targetH) {
          backCanvasRef.current.width = targetW;
          backCanvasRef.current.height = targetH;
        }
        const ctx = backCanvasRef.current.getContext('2d')!;
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(back, 0, 0, targetW, targetH);
      }
    };

    const rafId = requestAnimationFrame(async () => {
      if (activeTab === 'cards') {
        await drawCards(PREVIEW_SCALE);
        if (cancelled) return;
        hdTimer = setTimeout(() => {
          if (!cancelled) void drawCards(1);
        }, 320);
      } else if (activeTab === 'promo') {
        const promo = activeExternalTemplate && activeExternalState
          ? await renderExternalPromoCanvas(activeExternalTemplate, activeExternalState, assets)
          : await renderPromoCanvas(effectiveConfig, assets);
        if (cancelled) return;
        if (promoCanvasRef.current) {
          if (promoCanvasRef.current.width !== promo.width) promoCanvasRef.current.width = promo.width;
          if (promoCanvasRef.current.height !== promo.height) promoCanvasRef.current.height = promo.height;
          const ctx = promoCanvasRef.current.getContext('2d')!;
          ctx.clearRect(0, 0, promo.width, promo.height);
          ctx.drawImage(promo, 0, 0);
        }
      } else if (activeTab === 'layers') {
        if (activeExternalTemplate && activeExternalState) {
          const bundle = await renderExternalPrintBundle(activeExternalTemplate, activeExternalState, assets);
          if (cancelled) return;
          printLayersCacheRef.current = bundle.printLayers;
          if (layersCanvasRef.current) {
            const ctx = layersCanvasRef.current.getContext('2d')!;
            ctx.clearRect(0, 0, cardWidth(), cardHeight());
            if (visibleLayers.whiteInkBack) ctx.drawImage(bundle.printLayers.whiteInkBack, 0, 0);
            if (visibleLayers.back) ctx.drawImage(bundle.printLayers.back, 0, 0);
            if (visibleLayers.character) ctx.drawImage(bundle.printLayers.character, 0, 0);
            if (visibleLayers.textColor) ctx.drawImage(bundle.printLayers.textColor, 0, 0);
          }
          return;
        }
        const layers = await renderPrintLayers(effectiveConfig, assets);
        if (cancelled) return;
        printLayersCacheRef.current = layers;
        if (layersCanvasRef.current) {
          const ctx = layersCanvasRef.current.getContext('2d')!;
          ctx.clearRect(0, 0, cardWidth(), cardHeight());
          if (templateId === 'card') {
            if (visibleLayers.back) ctx.drawImage(layers.back, 0, 0);
            if (visibleLayers.character) {
              ctx.drawImage(layers.character, 0, 0);
              ctx.drawImage(layers.textColor, 0, 0);
            }
            if (visibleLayers.textWhite) ctx.drawImage(layers.textWhite, 0, 0);
          } else if (templateId === 'nameplate') {
            if (visibleLayers.back) ctx.drawImage(layers.back, 0, 0);
            if (visibleLayers.textColor) ctx.drawImage(layers.textColor, 0, 0);
            if (visibleLayers.character) ctx.drawImage(layers.character, 0, 0);
          } else if (templateId === 'floppy') {
            if (visibleLayers.whiteInkBack) ctx.drawImage(layers.whiteInkBack, 0, 0);
            if (visibleLayers.back) ctx.drawImage(layers.back, 0, 0);
            if (visibleLayers.textColor) ctx.drawImage(layers.textColor, 0, 0);
            if (visibleLayers.character) ctx.drawImage(layers.character, 0, 0);
          } else if (templateId === 'hangtag') {
            if (visibleLayers.back) ctx.drawImage(layers.back, 0, 0);
            if (visibleLayers.character) ctx.drawImage(layers.character, 0, 0);
            if (visibleLayers.textWhite) ctx.drawImage(layers.textWhite, 0, 0);
          } else {
            if (templateId !== 'badge' && templateId !== 'skinpass' && visibleLayers.whiteInkBack) {
              ctx.drawImage(layers.whiteInkBack, 0, 0);
            }
            if (visibleLayers.back) ctx.drawImage(layers.back, 0, 0);
            if (visibleLayers.character) ctx.drawImage(layers.character, 0, 0);
            if (visibleLayers.textColor) ctx.drawImage(layers.textColor, 0, 0);
            if (visibleLayers.textWhite) ctx.drawImage(layers.textWhite, 0, 0);
            if ((templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite') && visibleLayers.textOverlay && layers.textOverlay) {
              ctx.drawImage(layers.textOverlay, 0, 0);
            }
          }
        }
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (hdTimer) clearTimeout(hdTimer);
    };
  }, [effectiveConfig, assets, activeTab, visibleLayers, templateId, activeExternalTemplate, activeExternalState]);

  const handleFrontUpload = async (file: File) => {
    if (/\.psd$/i.test(file.name)) {
      try {
        showToast(`正在解析 PSD：${file.name}...`);
        const parsed = await loadPass2PsdFile(file);
        getPreviewProxy(parsed.cutoutImage);
        if (parsed.backgroundImage) getPreviewProxy(parsed.backgroundImage);
        recordHistory();
        setAssets((prev) =>
          prev
            ? {
                ...prev,
                frontSource: parsed.cutoutImage,
                pass2BgSource: parsed.backgroundImage,
              }
            : prev
        );
        setFrontFileName(`${file.name}（人物抠图）`);
        setPass2BgFileName(
          parsed.backgroundImage
            ? `${file.name}（背景层 · 无白墨）`
            : 'PSD 仅含单层（无独立背景）'
        );
        if (templateId === 'pass2' || templateId === 'endfield') {
          setConfig((p) => ({
            ...p,
            frontImage: { ...p.frontImage, x: 0, y: 0, scale: 1 },
          }));
        }
        showToast(
          parsed.backgroundImage
            ? `已从 PSD 自动分离人物与背景（${parsed.width}×${parsed.height} · ${parsed.bitsPerChannel}-bit）`
            : `已从 PSD 载入人物抠图（${parsed.width}×${parsed.height} · ${parsed.bitsPerChannel}-bit）`
        );
      } catch (err) {
        console.error('PSD parse failed:', err);
        showToast(`PSD 解析失败：${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    const img = await readFileAsImage(file);
    getPreviewProxy(img); // Pre-warm fast preview proxy once on upload
    recordHistory();
    setAssets((prev) => (prev ? { ...prev, frontSource: img } : prev));
    setFrontFileName(file.name);
    showToast(`已载入正面立绘：${file.name}`);
  };

  const handlePass2BgUpload = async (file: File) => {
    if (/\.psd$/i.test(file.name)) {
      await handleFrontUpload(file);
      return;
    }
    const img = await readFileAsImage(file);
    getPreviewProxy(img);
    recordHistory();
    setAssets((prev) => (prev ? { ...prev, pass2BgSource: img } : prev));
    setPass2BgFileName(file.name);
    showToast(`已载入精二背景图（无白墨）：${file.name}`);
  };

  const handleClearFront = () => {
    recordHistory();
    setAssets((prev) => (prev ? { ...prev, frontSource: null } : prev));
    setFrontFileName('未上传（请拖入立绘1）');
    showToast('已清除正面立绘');
  };

  const handleClearBack = () => {
    recordHistory();
    setAssets((prev) => (prev ? { ...prev, backSource: null } : prev));
    setBackFileName('未上传（请拖入立绘2）');
    showToast('已清除背面立绘');
  };

  const handleClearPass2Bg = () => {
    recordHistory();
    setAssets((prev) => (prev ? { ...prev, pass2BgSource: null } : prev));
    setPass2BgFileName('未上传（可选：拖入完整立绘 / 背景图，或直接拖入分层 PSD）');
    showToast('已移除精二背景图');
  };

  const handleBackUpload = async (file: File) => {
    const img = await readFileAsImage(file);
    getPreviewProxy(img); // Pre-warm fast preview proxy once on upload
    recordHistory();
    setAssets((prev) => (prev ? { ...prev, backSource: img } : prev));
    setBackFileName(file.name);
    showToast(`已载入背面立绘：${file.name}`);
  };

  const handleCustomLogoUpload = async (file: File) => {
    try {
      const img = await readLogoFileAsImage(file);
      recordHistory();
      setAssets((prev) => (prev ? { ...prev, customLogoSource: img } : prev));
      setCustomLogoFileName(file.name);
      setConfig((p) => ({ ...p, logo: { ...p.logo, mode: 'image' } }));
      showToast(`已载入自定义 Logo：${file.name}`);
    } catch {
      showToast('Logo 文件读取失败，请确认格式为 PNG / JPG / SVG');
    }
  };

  const handleLoadLocalFonts = async () => {
    const w = window as unknown as {
      queryLocalFonts?: () => Promise<Array<{ family: string }>>;
    };
    if (!w.queryLocalFonts) {
      showToast('当前浏览器不支持读取系统字体列表，可直接手动输入字体名');
      return;
    }
    try {
      const fonts = await w.queryLocalFonts();
      const unique = Array.from(new Set([...BUILTIN_PC_FONTS, ...fonts.map((f) => f.family)])).sort();
      setPcFonts(unique);
      showToast(`已读取电脑字体库（共 ${unique.length} 个字体）`);
    } catch {
      showToast('读取系统字体被拒绝，可点击允许权限或手动输入字体名');
    }
  };

  const resetCameraToFit = useCallback(() => {
    const stageEl = stageRef.current;
    if (!stageEl) {
      setCamera({ x: 0, y: 0, scale: 0.85 }, false);
      return;
    }
    const { width, height } = stageEl.getBoundingClientRect();
    const baseH = 940;
    const baseW = activeTab === 'cards' ? 820 : activeTab === 'promo' ? 760 : 660;
    const fitScale = Math.min((height - 40) / baseH, (width - 40) / baseW);
    setCamera(
      {
        x: 0,
        y: 0,
        scale: Number(Math.max(0.2, Math.min(2.0, fitScale)).toFixed(3)),
      },
      false
    );
  }, [activeTab, setCamera]);

  useEffect(() => {
    resetCameraToFit();
  }, [resetCameraToFit]);

  // Esc key deselects; Spacebar enables hand-panning (ignored when typing in inputs)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRef.current) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
          return;
        }
        if (key === 'y') {
          e.preventDefault();
          redo();
          return;
        }
      }
      if (e.key === 'Alt' && !isTypingTarget(e.target)) {
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        setSelectedLayer('none');
      } else if (e.code === 'Space' && !isTypingTarget(e.target)) {
        e.preventDefault();
        if (document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur();
        }
        setSpacePressed(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!activeRef.current) return;
      if (e.key === 'Alt' && !isTypingTarget(e.target)) {
        e.preventDefault();
      }
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    const onBlur = () => setSpacePressed(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [undo, redo]);

  // Attach non-passive wheel listener on stage:
  // - If an illustration is selected and pointer is over that card, zoom the illustration
  // - Otherwise zoom the entire template viewport anchored at the cursor
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const targetNode = e.target as Node | null;
      const overFront = frontCanvasRef.current && targetNode === frontCanvasRef.current;
      const overBack = backCanvasRef.current && targetNode === backCanvasRef.current;

      // Alt + wheel: always zoom the entire template camera anchored at cursor (AI behavior)
      if (e.altKey) {
        const rect = stageEl.getBoundingClientRect();
        const mx = e.clientX - (rect.left + rect.width / 2);
        const my = e.clientY - (rect.top + rect.height / 2);
        const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;

        setCamera((prev) => {
          const nextScale = Math.max(0.15, Math.min(4.0, prev.scale * zoomFactor));
          const factor = nextScale / prev.scale;
          return {
            scale: nextScale,
            x: mx - (mx - prev.x) * factor,
            y: my - (my - prev.y) * factor,
          };
        });
        return;
      }

      // Ctrl/Cmd + wheel: pan horizontally (PS / Cutout Studio consistent)
      if (e.ctrlKey || e.metaKey) {
        const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        setCamera((prev) => ({ ...prev, x: prev.x - delta }));
        return;
      }

      // Without Alt/Ctrl: if an illustration is selected and pointer is over it, zoom the illustration
      if (activeTab === 'cards' && selectedLayer === 'front' && overFront) {
        const delta = e.deltaY < 0 ? 1.05 : 0.95;
        updateConfig(
          (prev) => ({
            ...prev,
            frontImage: {
              ...prev.frontImage,
              scale: Number(Math.max(0.1, Math.min(5, prev.frontImage.scale * delta)).toFixed(3)),
            },
          }),
          'wheel-front-scale'
        );
        return;
      }

      if (activeTab === 'cards' && selectedLayer === 'back' && (overBack || (templateId === 'floppy' && overFront))) {
        const delta = e.deltaY < 0 ? 1.05 : 0.95;
        if (templateId === 'as25') {
          updateConfig(
            (prev) => {
              const cur = prev.as25BackBadge || { x: 0, y: 0, scale: 1 };
              return {
                ...prev,
                as25BackBadge: {
                  ...cur,
                  scale: Number(Math.max(0.2, Math.min(3.5, cur.scale * delta)).toFixed(3)),
                },
              };
            },
            'wheel-as25-back-badge-scale'
          );
          return;
        }
        if (templateId === 'pass2') {
          updateConfig(
            (prev) => {
              const cur = prev.pass2BackText || { x: 0, y: 0, scale: 1 };
              return {
                ...prev,
                pass2BackText: {
                  ...cur,
                  scale: Number(Math.max(0.2, Math.min(4, cur.scale * delta)).toFixed(3)),
                },
              };
            },
            'wheel-pass2-back-text-scale'
          );
          return;
        }
        updateConfig(
          (prev) => ({
            ...prev,
            backImage: {
              ...prev.backImage,
              scale: Number(Math.max(0.1, Math.min(5, prev.backImage.scale * delta)).toFixed(3)),
            },
          }),
          'wheel-back-scale'
        );
        return;
      }

      if (activeTab === 'cards' && selectedLayer === 'logo' && (templateId === 'elite' || templateId === 'floppy' || templateId === 'hangtag' ? overBack : overFront)) {
        const delta = e.deltaY < 0 ? 1.05 : 0.95;
        if (templateId === 'skinpass') {
          updateConfig(
            (prev) => {
              const cur = prev.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 };
              return {
                ...prev,
                skinpassFrontBrandTransform: {
                  ...cur,
                  scale: Number(Math.max(0.25, Math.min(3, cur.scale * delta)).toFixed(3)),
                },
              };
            },
            'wheel-skinpass-brand-scale'
          );
          return;
        }
        if (templateId === 'hangtag') {
          updateConfig(
            (prev) => {
              const cur = prev.hangtagBrandTransform || { x: 0, y: 0, scale: 1 };
              return {
                ...prev,
                hangtagBrandTransform: {
                  ...cur,
                  scale: Number(Math.max(0.25, Math.min(3, cur.scale * delta)).toFixed(3)),
                },
              };
            },
            'wheel-hangtag-brand-scale'
          );
          return;
        }
        updateConfig(
          (prev) => ({
            ...prev,
            logo: {
              ...prev.logo,
              scale: Number(Math.max(0.2, Math.min(3, prev.logo.scale * delta)).toFixed(3)),
            },
          }),
          'wheel-logo-scale'
        );
        return;
      }

      if (activeTab === 'cards' && selectedLayer === 'watermark' && overBack) {
        const delta = e.deltaY < 0 ? 1.05 : 0.95;
        updateConfig(
          (prev) => ({
            ...prev,
            watermark: {
              ...prev.watermark,
              scale: Number(Math.max(0.2, Math.min(4, prev.watermark.scale * delta)).toFixed(3)),
            },
          }),
          'wheel-watermark-scale'
        );
        return;
      }

      // Otherwise: plain wheel pans vertically, Shift+wheel pans horizontally (AI behavior)
      setCamera((prev) => {
        if (e.shiftKey) {
          return { ...prev, x: prev.x - e.deltaY };
        }
        return { ...prev, x: prev.x - e.deltaX, y: prev.y - e.deltaY };
      });
    };

    stageEl.addEventListener('wheel', onWheel, { passive: false });
    return () => stageEl.removeEventListener('wheel', onWheel);
  }, [activeTab, selectedLayer, updateConfig, templateId]);

  // Unified Free Transform box geometry for whichever element is selected on 'front' or 'back' canvas
  const getTransformBoxSpec = (side: 'front' | 'back') => {
    if (selectedLayer === 'none' || spacePressed) return null;
    const W = cardWidth();
    const H = cardHeight();

    const imgDims = (img: HTMLImageElement | null, baseScaleFn: (sw: number, sh: number) => number, baseCx: number, baseCy: number) => {
      if (!img) return { baseCx, baseCy, baseW: W * 0.55, baseH: H * 0.55 };
      const sw = img.naturalWidth || img.width || W;
      const sh = img.naturalHeight || img.height || H;
      const s = baseScaleFn(sw, sh);
      return { baseCx, baseCy, baseW: sw * s, baseH: sh * s };
    };

    if (selectedLayer === 'front' && side === 'front') {
      if (!assets?.frontSource) return null;
      let dims: { baseCx: number; baseCy: number; baseW: number; baseH: number };
      if (templateId === 'pass1') {
        dims = imgDims(assets?.frontSource ?? null, (_sw, sh) => (H * 0.72) / sh, W / 2, H * 0.31);
      } else if (templateId === 'elite') {
        dims = imgDims(assets?.frontSource ?? null, (_sw, sh) => (H * 0.88) / sh, W / 2, H - (H * 0.88) / 2);
      } else if (templateId === 'nameplate') {
        dims = imgDims(assets?.frontSource ?? null, (_sw, sh) => (H * 0.92) / sh, (544.5 / 2117) * W, H * 0.52);
      } else if (templateId === 'floppy') {
        const stickerH = H - (968 / 2315) * H;
        dims = imgDims(assets?.frontSource ?? null, (_sw, sh) => (stickerH * 1.15) / sh, W / 2, (968 / 2315) * H + stickerH / 2);
      } else if (templateId === 'hangtag') {
        dims = imgDims(assets?.frontSource ?? null, (sw, sh) => Math.max(W / sw, H / sh), W / 2, H / 2);
      } else {
        dims = imgDims(assets?.frontSource ?? null, (_sw, sh) => H / sh, W / 2, H / 2);
      }
      return {
        ...dims,
        x: config.frontImage.x,
        y: config.frontImage.y,
        scale: config.frontImage.scale,
        onChange: (next: { x: number; y: number; scale: number }) =>
          updateConfig((p) => ({ ...p, frontImage: { ...p.frontImage, ...next } }), 'box-front'),
      };
    }

    if (selectedLayer === 'back') {
      if (templateId === 'floppy' && side === 'front') {
        if (!assets?.backSource) return null;
        const stickerH = H - (968 / 2315) * H;
        const dims = imgDims(assets?.backSource ?? null, (_sw, sh) => (stickerH * 1.15) / sh, W / 2, (968 / 2315) * H + stickerH / 2);
        return {
          ...dims,
          x: config.backImage.x,
          y: config.backImage.y,
          scale: config.backImage.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, backImage: { ...p.backImage, ...next } }), 'box-back'),
        };
      }
      if (templateId === 'as25' && side === 'back') {
        const cur = config.as25BackBadge || { x: 0, y: 0, scale: 1 };
        return {
          baseCx: 968.5 * (W / 1275),
          baseCy: 2027.5 * (H / 2457),
          baseW: 393 * (W / 1275),
          baseH: 423 * (H / 2457),
          x: cur.x,
          y: cur.y,
          scale: cur.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, as25BackBadge: next }), 'box-as25-badge'),
        };
      }
      if (templateId === 'pass2' && side === 'back') {
        const cur = config.pass2BackText || { x: 0, y: 0, scale: 1 };
        return {
          baseCx: (292 + 301.5) * (W / 1275),
          baseCy: (1209 + 48.5) * (H / 2457),
          baseW: 603 * (W / 1275),
          baseH: 97 * (H / 2457),
          x: cur.x,
          y: cur.y,
          scale: cur.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, pass2BackText: next }), 'box-pass2-text'),
        };
      }
      if (side === 'back' && (templateId === 'ram' || templateId === 'card' || templateId === 'nameplate' || templateId === 'skinpass')) {
        const srcImg = templateId === 'skinpass' ? (assets?.frontSource ?? null) : (assets?.backSource ?? null);
        if (!srcImg) return null;
        const dims = imgDims(srcImg, (_sw, sh) => H / sh, W / 2, H / 2);
        return {
          ...dims,
          x: config.backImage.x,
          y: config.backImage.y,
          scale: config.backImage.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, backImage: { ...p.backImage, ...next } }), 'box-back'),
        };
      }
    }

    if (selectedLayer === 'watermark' && side === 'back' && templateId === 'ram') {
      return {
        baseCx: W / 2,
        baseCy: H / 2,
        baseW: W * 0.72,
        baseH: H * 0.16,
        x: config.watermark.x,
        y: config.watermark.y,
        scale: config.watermark.scale,
        onChange: (next: { x: number; y: number; scale: number }) =>
          updateConfig((p) => ({ ...p, watermark: { ...p.watermark, ...next } }), 'box-watermark'),
      };
    }

    if (selectedLayer === 'logo') {
      if (templateId === 'hangtag' && side === 'back') {
        const cur = config.hangtagBrandTransform || { x: 0, y: 0, scale: 1 };
        return {
          baseCx: 1102 * (W / 2102),
          baseCy: 1835 * (H / 2457),
          baseW: 680 * (W / 2102),
          baseH: 340 * (H / 2457),
          x: cur.x,
          y: cur.y,
          scale: cur.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, hangtagBrandTransform: next }), 'box-hangtag-brand'),
        };
      }
      if (templateId === 'floppy' && side === 'back') {
        return {
          baseCx: 1360 * (W / 2220),
          baseCy: 1520 * (H / 2315),
          baseW: 1200 * (W / 2220),
          baseH: 1200 * (H / 2315),
          x: config.logo.x,
          y: config.logo.y,
          scale: config.logo.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, logo: { ...p.logo, ...next } }), 'box-logo'),
        };
      }
      if (templateId === 'elite' && side === 'back') {
        return {
          baseCx: 638 * (W / 1275),
          baseCy: 1920 * (H / 2457),
          baseW: 620 * (W / 1275),
          baseH: 620 * (H / 2457),
          x: config.logo.x,
          y: config.logo.y,
          scale: config.logo.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, logo: { ...p.logo, ...next } }), 'box-logo'),
        };
      }
      if (templateId === 'nameplate' && side === 'front') {
        return {
          baseCx: 1465 * (W / 2117),
          baseCy: 505 * (H / 1370),
          baseW: 600 * (W / 2117),
          baseH: 600 * (H / 1370),
          x: config.logo.x,
          y: config.logo.y,
          scale: config.logo.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, logo: { ...p.logo, ...next } }), 'box-logo'),
        };
      }
      if (templateId === 'pass1' && side === 'front') {
        return {
          baseCx: 715 * (W / 1275),
          baseCy: 1945 * (H / 2457),
          baseW: 720 * (W / 1275),
          baseH: 720 * (H / 2457),
          x: config.logo.x,
          y: config.logo.y,
          scale: config.logo.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, logo: { ...p.logo, ...next } }), 'box-logo'),
        };
      }
      if (templateId === 'skinpass' && side === 'front') {
        const cur = config.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 };
        return {
          baseCx: 964 * (W / 1275),
          baseCy: 2199 * (H / 2457),
          baseW: 444 * (W / 1275),
          baseH: 240 * (H / 2457),
          x: cur.x,
          y: cur.y,
          scale: cur.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, skinpassFrontBrandTransform: next }), 'box-skinpass-brand'),
        };
      }
      if (templateId === 'card' && side === 'front') {
        return {
          baseCx: 1614 * (W / 1984),
          baseCy: 460 * (H / 1276),
          baseW: 520 * (W / 1984),
          baseH: 520 * (H / 1276),
          x: config.logo.x,
          y: config.logo.y,
          scale: config.logo.scale,
          onChange: (next: { x: number; y: number; scale: number }) =>
            updateConfig((p) => ({ ...p, logo: { ...p.logo, ...next } }), 'box-logo'),
        };
      }
    }

    return null;
  };

  // Interactive drag on Front / Back canvases (skipped during Space/middle-click pan)
  const attachDragHandlers = (target: 'front' | 'back') => ({
    onPointerDown: (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (spacePressed || e.button === 1) return;
      if (target === 'back' && (templateId === 'pass1' || templateId === 'endfield' || templateId === 'badge')) return;
      if (target === 'back' && (templateId === 'elite' || templateId === 'floppy' || templateId === 'hangtag') && selectedLayer !== 'logo') return;
      e.stopPropagation();
      const activeTarget: 'front' | 'back' | 'watermark' | 'logo' =
        target === 'back' && selectedLayer === 'watermark' && templateId === 'ram'
          ? 'watermark'
          : target === 'back' && selectedLayer === 'logo' && (templateId === 'elite' || templateId === 'floppy' || templateId === 'hangtag')
            ? 'logo'
            : target === 'front' && selectedLayer === 'back' && templateId === 'floppy'
              ? 'back'
              : target === 'front' && selectedLayer === 'logo' && (templateId === 'card' || templateId === 'pass1' || templateId === 'nameplate' || templateId === 'skinpass')
                ? 'logo'
                : target;
      if (activeTarget === 'front' && !assets?.frontSource) return;
      if (
        activeTarget === 'back' &&
        (templateId === 'ram' || templateId === 'card' || templateId === 'nameplate' || templateId === 'floppy') &&
        !assets?.backSource
      ) return;
      if (activeTarget === 'back' && templateId === 'skinpass' && !assets?.frontSource) return;
      if (selectedLayer !== activeTarget) {
        setSelectedLayer(activeTarget);
      }
      dragStateRef.current = {
        target: activeTarget,
        lastX: e.clientX,
        lastY: e.clientY,
        dragId: `drag-${activeTarget}-${Date.now()}`,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLCanvasElement>) => {
      const activeTarget = dragStateRef.current.target;
      if (!activeTarget) return;
      if (target === 'front' && activeTarget !== 'front' && activeTarget !== 'logo' && !(templateId === 'floppy' && activeTarget === 'back')) return;
      if (target === 'back' && activeTarget !== 'back' && activeTarget !== 'watermark' && activeTarget !== 'logo') return;

      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = cardWidth() / rect.width;
      const dx = (e.clientX - dragStateRef.current.lastX) * ratio;
      const dy = (e.clientY - dragStateRef.current.lastY) * ratio;
      dragStateRef.current.lastX = e.clientX;
      dragStateRef.current.lastY = e.clientY;

      updateConfig((prev) => {
        if (activeTarget === 'logo') {
          if (templateId === 'skinpass') {
            const cur = prev.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 };
            return {
              ...prev,
              skinpassFrontBrandTransform: {
                ...cur,
                x: Math.round(cur.x + dx),
                y: Math.round(cur.y + dy),
              },
            };
          }
          if (templateId === 'hangtag') {
            const cur = prev.hangtagBrandTransform || { x: 0, y: 0, scale: 1 };
            return {
              ...prev,
              hangtagBrandTransform: {
                ...cur,
                x: Math.round(cur.x + dx),
                y: Math.round(cur.y + dy),
              },
            };
          }
          return {
            ...prev,
            logo: {
              ...prev.logo,
              x: Math.round(prev.logo.x + dx),
              y: Math.round(prev.logo.y + dy),
            },
          };
        }
        if (activeTarget === 'front') {
          return {
            ...prev,
            frontImage: {
              ...prev.frontImage,
              x: Math.round(prev.frontImage.x + dx),
              y: Math.round(prev.frontImage.y + dy),
            },
          };
        }
        if (activeTarget === 'watermark') {
          return {
            ...prev,
            watermark: {
              ...prev.watermark,
              x: Math.round(prev.watermark.x + dx),
              y: Math.round(prev.watermark.y + dy),
            },
          };
        }
        if (templateId === 'as25') {
          const cur = prev.as25BackBadge || { x: 0, y: 0, scale: 1 };
          return {
            ...prev,
            as25BackBadge: {
              ...cur,
              x: Math.round(cur.x + dx),
              y: Math.round(cur.y + dy),
            },
          };
        }
        if (templateId === 'pass2') {
          const cur = prev.pass2BackText || { x: 0, y: 0, scale: 1 };
          return {
            ...prev,
            pass2BackText: {
              ...cur,
              x: Math.round(cur.x + dx),
              y: Math.round(cur.y + dy),
            },
          };
        }
        return {
          ...prev,
          backImage: {
            ...prev.backImage,
            x: Math.round(prev.backImage.x + dx),
            y: Math.round(prev.backImage.y + dy),
          },
        };
      }, dragStateRef.current.dragId);
    },
    onPointerUp: (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (dragStateRef.current.target) {
        dragStateRef.current.target = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }
    },
    onPointerCancel: (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (dragStateRef.current.target) {
        dragStateRef.current.target = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }
    },
  });

  const handleExportPsd = async () => {
    if (!assets) return;
    setExporting(true);
    try {
      const tmplLabel = getTemplate(templateId).label;
      let buffer: ArrayBuffer;
      if (activeExternalTemplate && activeExternalState) {
        const bundle = await renderExternalPrintBundle(activeExternalTemplate, activeExternalState, assets);
        buffer = buildCustomPrintPsdBuffer(
          bundle.psdGroups,
          activeExternalTemplate.manifest.canvas.width,
          activeExternalTemplate.manifest.canvas.height,
          activeExternalTemplate.manifest.canvas.dpi
        );
      } else {
        const layers = await renderPrintLayers(config, assets);
        buffer = buildPrintPsdBuffer(layers);
      }
      const blob = new Blob([buffer], { type: 'application/octet-stream' });
      const baseName = activeExternalTemplate ? tmplLabel : (config.characterName || config.englishName || tmplLabel);
      downloadBlob(blob, `${baseName}-${tmplLabel}.psd`);
      showToast('已导出 8-bit 600DPI 印刷用 PSD');
    } catch (err) {
      console.error('Export PSD failed:', err);
      showToast(`导出 PSD 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const handleExportPromo = async () => {
    if (!assets) return;
    setExporting(true);
    try {
      const promo = activeExternalTemplate && activeExternalState
        ? await renderExternalPromoCanvas(activeExternalTemplate, activeExternalState, assets)
        : await renderPromoCanvas(config, assets);
      const blob = await canvasToPngBlob(promo);
      const tmplLabel = getTemplate(templateId).label;
      const baseName = activeExternalTemplate ? tmplLabel : (config.characterName || config.englishName || tmplLabel);
      downloadBlob(blob, `${baseName}-${tmplLabel}-宣传图.png`);
      showToast('已导出宣传图 PNG');
    } catch (err) {
      console.error('Export Promo failed:', err);
      showToast(`导出宣传图失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const handleExportAll = async () => {
    await handleExportPsd();
    await new Promise((r) => setTimeout(r, 350));
    await handleExportPromo();
  };

  const handleSaveConfig = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const tmplLabel = getTemplate(templateId).label;
    const baseName = config.characterName || config.englishName || tmplLabel;
    downloadBlob(blob, `${baseName}-${tmplLabel}-配置.json`);
    showToast('配置已保存为 JSON');
  };

  const handleLoadConfig = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as Partial<CardConfig>;
      updateConfig(() => ({
        ...DEFAULT_CONFIG,
        ...parsed,
        frontImage: {
          ...DEFAULT_CONFIG.frontImage,
          ...parsed.frontImage,
          alphaLevels: {
            ...DEFAULT_CONFIG.frontImage.alphaLevels,
            ...parsed.frontImage?.alphaLevels,
          },
        },
        backImage: { ...DEFAULT_CONFIG.backImage, ...parsed.backImage },
        backSilhouette: { ...DEFAULT_CONFIG.backSilhouette, ...parsed.backSilhouette },
        textScale: { ...DEFAULT_CONFIG.textScale, ...parsed.textScale },
        logo: { ...DEFAULT_CONFIG.logo, ...parsed.logo },
        watermark: { ...DEFAULT_CONFIG.watermark, ...parsed.watermark },
      }));
      showToast(`已导入配置：${file.name}`);
    } catch {
      showToast('配置文件格式无效');
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-main">
          <div className="brand">
            <div className="mode-pills" style={{ marginRight: 4 }} role="tablist" aria-label="工作区切换">
              <button
                type="button"
                className="mode-pill"
                onClick={onSwitchToStudio}
                title="切换到 AKMT 矢量编辑与模板制作器"
              >
                矢量与模板制作
              </button>
              <button
                type="button"
                className="mode-pill active"
                title="当前：内置明日方舟周边生成器"
              >
                内置周边生成器
              </button>
            </div>
            <span>
              {activeExternalTemplate
                ? `${activeExternalTemplate.manifest.meta.name}`
                : templateId === 'pass1'
                  ? '精一通行证'
                  : templateId === 'pass2'
                    ? '精二通行证'
                    : templateId === 'elite'
                      ? '精英干员通行证'
                      : '内存条'}
            </span>
            <span className="brand-badge">
              {IS_LITE_EDITION ? '600 DPI · 内置精简版' : '600 DPI · 8-bit PSD'}
            </span>
          </div>
          <div className="topbar-actions">
            {onToggleLang && (
              <button
                type="button"
                className="btn"
                data-no-i18n="1"
                title={lang === 'zh' ? 'Switch to English UI' : '切换为中文界面'}
                onClick={onToggleLang}
                style={{ fontWeight: 700 }}
              >
                {lang === 'zh' ? 'EN' : '中'}
              </button>
            )}
            <button
              className="btn"
              title={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}
              onClick={onToggleTheme}
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              {theme === 'dark' ? '亮色' : '暗色'}
            </button>
            <button
              className="btn"
              disabled={past.length === 0}
              title="撤回 (Ctrl+Z)"
              onClick={undo}
            >
              <Undo2 size={14} /> 撤回 ({past.length})
            </button>
            <button
              className="btn"
              disabled={future.length === 0}
              title="恢复 (Ctrl+Shift+Z)"
              onClick={redo}
            >
              <Redo2 size={14} /> 恢复 ({future.length})
            </button>
            <span className="topbar-divider" />
            <button className="btn" onClick={handleSaveConfig}>
              <FileDown size={14} /> 保存配置
            </button>
            <button className="btn" onClick={() => jsonInputRef.current?.click()}>
              <Upload size={14} /> 读取配置
            </button>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleLoadConfig(f);
                e.target.value = '';
              }}
            />
            <span className="topbar-divider" />
            <button className="btn" disabled={exporting || !assets} onClick={handleExportPromo}>
              <ImageIcon size={14} /> 导出宣传图 PNG
            </button>
            <button className="btn" disabled={exporting || !assets} onClick={handleExportPsd}>
              <Layers size={14} /> 导出印刷用 PSD
            </button>
            <button
              className="btn btn-primary"
              disabled={exporting || !assets}
              onClick={handleExportAll}
            >
              <Download size={14} /> {exporting ? '导出中...' : '一键全部导出'}
            </button>
          </div>
        </div>
        <div className="topbar-templates">
          <div className="template-switch" role="group" aria-label="模板切换">
            {ENABLED_TEMPLATE_IDS.map((id) => (
              <button
                key={id}
                className={`template-pill ${templateId === id ? 'active' : ''}`}
                onClick={() => {
                  setTemplateId(id);
                  setSelectedLayer('none');
                  setSelectedExtSlotId(null);
                }}
                title={`切换到${TEMPLATES[id].label}模板`}
              >
                {TEMPLATES[id].label}
              </button>
            ))}
            {externalTemplates.map((ext) => (
              <button
                key={ext.id}
                className={`template-pill ${templateId === ext.id ? 'active' : ''}`}
                onClick={() => {
                  setTemplateId(ext.id);
                  setSelectedLayer('none');
                  setSelectedExtSlotId(null);
                }}
                title={`外部模板：${ext.manifest.meta.name}`}
              >
                ✦ {ext.manifest.meta.name}
              </button>
            ))}
            <button
              type="button"
              className="template-pill"
              onClick={() => setTemplateManagerOpen(true)}
              title="导入或管理外部 .akmt 模板包"
              style={{ borderStyle: 'dashed' }}
            >
              <PackagePlus size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
              导入模板
            </button>
          </div>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          {activeExternalTemplate && activeExternalState ? (
            <DynamicTemplateSidebar
              template={activeExternalTemplate}
              state={activeExternalState}
              selectedSlotId={selectedExtSlotId}
              onSelectSlot={setSelectedExtSlotId}
              onChangeState={updateActiveExternalState}
              fontOptions={pcFonts.map((f) => ({ value: f, label: f }))}
            />
          ) : (
            <>
          {/* 立绘素材 */}
          <section className="section">
            <div className="section-title">
              <span>正面立绘（立绘 1）</span>
              <div style={{ display: 'flex', gap: 4 }}>
                {assets?.frontSource && (
                  <button className="btn btn-sm" onClick={handleClearFront}>
                    清除立绘
                  </button>
                )}
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    updateConfig((p) => ({
                      ...p,
                      frontImage: { ...p.frontImage, x: 0, y: 0, scale: 1 },
                    }))
                  }
                >
                  <RotateCcw size={11} /> 重置位置
                </button>
              </div>
            </div>
            <div
              className="dropzone"
              onClick={() => frontInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) handleFrontUpload(f);
              }}
            >
              {(templateId === 'pass2' || templateId === 'endfield') && !assets?.frontSource
                ? '点击或拖入人物抠图（PNG）或分层 PSD（自动分离人物与背景）'
                : frontFileName}
              <input
                ref={frontInputRef}
                type="file"
                accept={templateId === 'pass2' || templateId === 'endfield' ? 'image/*,.psd' : 'image/*'}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFrontUpload(f);
                  e.target.value = '';
                }}
              />
            </div>

            {(templateId === 'pass2' || templateId === 'endfield' || templateId === 'as25' || templateId === 'skinpass') && (
              <>
                <div className="section-title" style={{ marginTop: 10 }}>
                  <span>{templateId === 'skinpass' ? '拱形窗背景立绘（自动裁切在拱形内 · 可选）' : templateId === 'pass2' ? '精二背景 / 完整立绘（无白墨 · 3D 半透明）' : '背景 / 完整立绘（无白墨 · 3D 半透明）'}</span>
                  {assets?.pass2BgSource && (
                    <button className="btn btn-sm" onClick={handleClearPass2Bg}>
                      清除背景
                    </button>
                  )}
                </div>
                <div
                  className="dropzone"
                  onClick={() => pass2BgInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) handlePass2BgUpload(f);
                  }}
                >
                  {pass2BgFileName}
                  <input
                    ref={pass2BgInputRef}
                    type="file"
                    accept="image/*,.psd"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handlePass2BgUpload(f);
                      e.target.value = '';
                    }}
                  />
                </div>
                <div className="field-hint" style={{ marginBottom: 8 }}>
                  支持直接上传带矢量蒙版/双层的 .psd，或分别上传「透明底人物抠图」+「完整背景图」。印刷时背面白墨仅保留人物，人物层保留全部，3D 预览中背景呈半透明无白墨效果。
                </div>
                {assets?.pass2BgSource && (
                  <div className="slider-row">
                    <div className="slider-row-head">
                      <span>3D 无白墨背景不透明度</span>
                      <EditableNumber
                        value={Math.round((config.pass2BgOpacity ?? 0.7) * 100)}
                        min={0}
                        max={100}
                        suffix="%"
                        onChange={(v) =>
                          updateConfig((p) => ({ ...p, pass2BgOpacity: v / 100 }), 'pass2BgOpacity')
                        }
                      />
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1.0}
                      step={0.01}
                      value={config.pass2BgOpacity ?? 0.7}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          pass2BgOpacity: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                )}
              </>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
              <button
                type="button"
                className={`btn btn-sm ${config.frontImage.mask?.enabled ? 'btn-primary' : ''}`}
                style={{ flex: 1 }}
                onClick={() => void openPenMaskEditor()}
                title="打开钢笔框选蒙版工具（支持贝塞尔曲线与合并/减去/交叉/排除布尔运算）"
              >
                <PenTool size={12} />
                钢笔蒙版
                {config.frontImage.mask && config.frontImage.mask.shapes.length > 0
                  ? ` (${config.frontImage.mask.shapes.length})`
                  : ''}
              </button>
              {config.frontImage.mask && (config.frontImage.mask.shapes.length > 0 || config.frontImage.mask.enabled) && (
                <>
                  <label style={{ fontSize: 11, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 4, margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(config.frontImage.mask.enabled)}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          frontImage: {
                            ...p.frontImage,
                            mask: {
                              ...(p.frontImage.mask || DEFAULT_PORTRAIT_MASK),
                              enabled: e.target.checked,
                            },
                          },
                        }))
                      }
                    />
                    启用
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm"
                    title="清空钢笔蒙版"
                    onClick={() =>
                      updateConfig((p) => ({
                        ...p,
                        frontImage: {
                          ...p.frontImage,
                          mask: { ...DEFAULT_PORTRAIT_MASK },
                        },
                      }))
                    }
                  >
                    清除
                  </button>
                </>
              )}
            </div>

            <div className="slider-row">
              <div className="slider-row-head">
                <span>立绘 1 缩放</span>
                <EditableNumber
                  value={Math.round(config.frontImage.scale * 100)}
                  min={10}
                  max={500}
                  suffix="%"
                  onChange={(v) =>
                    updateConfig(
                      (p) => ({ ...p, frontImage: { ...p.frontImage, scale: v / 100 } }),
                      'frontScale'
                    )
                  }
                />
              </div>
              <input
                type="range"
                min={0.1}
                max={3.0}
                step={0.01}
                value={config.frontImage.scale}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    frontImage: { ...p.frontImage, scale: Number(e.target.value) },
                  }))
                }
              />
            </div>
            <div className="field-grid">
              <div className="field">
                <label>X 偏移</label>
                <input
                  type="number"
                  value={config.frontImage.x}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      frontImage: { ...p.frontImage, x: Number(e.target.value) || 0 },
                    }))
                  }
                />
              </div>
              <div className="field">
                <label>Y 偏移</label>
                <input
                  type="number"
                  value={config.frontImage.y}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      frontImage: { ...p.frontImage, y: Number(e.target.value) || 0 },
                    }))
                  }
                />
              </div>
            </div>

            <div className="toggle-row">
              <span>透明通道去阴影（Alpha 色阶）</span>
                  <input
                    type="checkbox"
                    checked={config.frontImage.alphaLevels.enabled}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        frontImage: {
                          ...p.frontImage,
                          alphaLevels: { ...p.frontImage.alphaLevels, enabled: e.target.checked },
                        },
                      }))
                    }
                  />
                </div>

                {config.frontImage.alphaLevels.enabled && (
                  <>
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>黑场（切除半透阴影）</span>
                        <EditableNumber
                          value={config.frontImage.alphaLevels.black}
                          min={0}
                          max={254}
                          onChange={(v) =>
                            updateConfig((p) => ({
                              ...p,
                              frontImage: {
                                ...p.frontImage,
                                alphaLevels: { ...p.frontImage.alphaLevels, black: v },
                              },
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={254}
                        value={config.frontImage.alphaLevels.black}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            frontImage: {
                              ...p.frontImage,
                              alphaLevels: {
                                ...p.frontImage.alphaLevels,
                                black: Number(e.target.value),
                              },
                            },
                          }))
                        }
                      />
                    </div>
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>灰场（Gamma）</span>
                        <EditableNumber
                          value={config.frontImage.alphaLevels.gamma}
                          min={0.1}
                          max={3.0}
                          step={0.05}
                          decimals={2}
                          onChange={(v) =>
                            updateConfig((p) => ({
                              ...p,
                              frontImage: {
                                ...p.frontImage,
                                alphaLevels: { ...p.frontImage.alphaLevels, gamma: v },
                              },
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={3.0}
                        step={0.05}
                        value={config.frontImage.alphaLevels.gamma}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            frontImage: {
                              ...p.frontImage,
                              alphaLevels: {
                                ...p.frontImage.alphaLevels,
                                gamma: Number(e.target.value),
                              },
                            },
                          }))
                        }
                      />
                    </div>
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>白场（实心阈值）</span>
                        <EditableNumber
                          value={config.frontImage.alphaLevels.white}
                          min={1}
                          max={255}
                          onChange={(v) =>
                            updateConfig((p) => ({
                              ...p,
                              frontImage: {
                                ...p.frontImage,
                                alphaLevels: { ...p.frontImage.alphaLevels, white: v },
                              },
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={255}
                        value={config.frontImage.alphaLevels.white}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            frontImage: {
                              ...p.frontImage,
                              alphaLevels: {
                                ...p.frontImage.alphaLevels,
                                white: Number(e.target.value),
                              },
                            },
                          }))
                        }
                      />
                    </div>
                    <button
                      className="btn btn-sm"
                      onClick={() =>
                        updateConfig((p) => ({
                          ...p,
                          frontImage: {
                            ...p.frontImage,
                            alphaLevels: { enabled: true, black: 175, gamma: 1.0, white: 241 },
                          },
                        }))
                      }
                    >
                      恢复默认色阶 (175 / 1.00 / 241)
                    </button>
                  </>
                )}
          </section>

          {/* 背面立绘（通行证、干员工牌与时装吊牌模板不需要） */}
          {templateId !== 'pass1' && templateId !== 'pass2' && templateId !== 'endfield' && templateId !== 'elite' && templateId !== 'as25' && templateId !== 'skinpass' && templateId !== 'badge' && templateId !== 'hangtag' && (
          <section className="section">
            <div className="section-title">
              <span>{templateId === 'floppy' ? '背景立绘（立绘 2）' : '背面立绘（立绘 2）'}</span>
              <div style={{ display: 'flex', gap: 4 }}>
                {templateId === 'floppy' && (
                  <button
                    className={`btn btn-sm ${selectedLayer === 'back' ? 'btn-primary' : ''}`}
                    title="选中后可在正面画布直接拖动和滚轮缩放背景立绘"
                    onClick={() => setSelectedLayer((s) => (s === 'back' ? 'none' : 'back'))}
                  >
                    {selectedLayer === 'back' ? '缩放中' : '自由缩放'}
                  </button>
                )}
                {assets?.backSource && (
                  <button className="btn btn-sm" onClick={handleClearBack}>
                    清除
                  </button>
                )}
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    updateConfig((p) => ({
                      ...p,
                      backImage: { ...p.backImage, x: 0, y: 0, scale: 1 },
                    }))
                  }
                >
                  <RotateCcw size={11} /> 重置
                </button>
              </div>
            </div>
            <div
              className="dropzone"
              onClick={() => backInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) handleBackUpload(f);
              }}
            >
              {backFileName}
              <input
                ref={backInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleBackUpload(f);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="slider-row">
              <div className="slider-row-head">
                <span>立绘 2 缩放</span>
                <EditableNumber
                  value={Math.round(config.backImage.scale * 100)}
                  min={10}
                  max={500}
                  suffix="%"
                  onChange={(v) =>
                    updateConfig(
                      (p) => ({ ...p, backImage: { ...p.backImage, scale: v / 100 } }),
                      'backScale'
                    )
                  }
                />
              </div>
              <input
                type="range"
                min={0.1}
                max={3.0}
                step={0.01}
                value={config.backImage.scale}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    backImage: { ...p.backImage, scale: Number(e.target.value) },
                  }))
                }
              />
            </div>
            <div className="field-grid">
              <div className="field">
                <label>X 偏移</label>
                <input
                  type="number"
                  value={config.backImage.x}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      backImage: { ...p.backImage, x: Number(e.target.value) || 0 },
                    }))
                  }
                />
              </div>
              <div className="field">
                <label>Y 偏移</label>
                <input
                  type="number"
                  value={config.backImage.y}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      backImage: { ...p.backImage, y: Number(e.target.value) || 0 },
                    }))
                  }
                />
              </div>
            </div>

            {templateId !== 'nameplate' && (
              <>
                <div className="slider-row">
                  <div className="slider-row-head">
                    <span>{templateId === 'floppy' ? '背景立绘不透明度（明度混合）' : '背面立绘不透明度（明度混合）'}</span>
                    <EditableNumber
                      value={Math.round(config.backImage.opacity * 100)}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) =>
                        updateConfig(
                          (p) => ({ ...p, backImage: { ...p.backImage, opacity: v / 100 } }),
                          'backOpacity'
                        )
                      }
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={config.backImage.opacity}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        backImage: { ...p.backImage, opacity: Number(e.target.value) },
                      }))
                    }
                  />
                </div>

                {templateId !== 'floppy' && (
                  <>
                <div className="toggle-row">
                  <span>背面剪影位置同步正面立绘</span>
                  <input
                    type="checkbox"
                    checked={config.backSilhouette.syncWithFront}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        backSilhouette: { ...p.backSilhouette, syncWithFront: e.target.checked },
                      }))
                    }
                  />
                </div>

                {!config.backSilhouette.syncWithFront && (
                  <>
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>背面剪影缩放</span>
                        <EditableNumber
                          value={Math.round(config.backSilhouette.scale * 100)}
                          min={10}
                          max={500}
                          suffix="%"
                          onChange={(v) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                backSilhouette: { ...p.backSilhouette, scale: v / 100 },
                              }),
                              'backSilScale'
                            )
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={3.0}
                        step={0.01}
                        value={config.backSilhouette.scale}
                        onChange={(e) =>
                          updateConfig(
                            (p) => ({
                              ...p,
                              backSilhouette: {
                                ...p.backSilhouette,
                                scale: Number(e.target.value),
                              },
                            }),
                            'silScale'
                          )
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <div className="field">
                        <label>剪影 X</label>
                        <input
                          type="number"
                          value={config.backSilhouette.x}
                          onChange={(e) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                backSilhouette: {
                                  ...p.backSilhouette,
                                  x: Number(e.target.value) || 0,
                                },
                              }),
                              'silX'
                            )
                          }
                        />
                      </div>
                      <div className="field">
                        <label>剪影 Y</label>
                        <input
                          type="number"
                          value={config.backSilhouette.y}
                          onChange={(e) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                backSilhouette: {
                                  ...p.backSilhouette,
                                  y: Number(e.target.value) || 0,
                                },
                              }),
                              'silY'
                            )
                          }
                        />
                      </div>
                    </div>
                  </>
                )}
                  </>
                )}
              </>
            )}
          </section>
          )}

          {/* 主题配色 */}
          <section className="section">
            <div className="section-title">
              <span>
                <Palette size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
                主题配色
              </span>
              {templateId !== 'pass1' && templateId !== 'pass2' && templateId !== 'endfield' && templateId !== 'elite' && templateId !== 'badge' && templateId !== 'nameplate' && (
                <label style={{ fontSize: 11, fontWeight: 400, color: 'var(--muted)' }}>
                  <input
                    type="checkbox"
                    checked={config.solidColorMode}
                    onChange={(e) =>
                      updateConfig((p) => ({ ...p, solidColorMode: e.target.checked }))
                    }
                  />{' '}
                  单色
                </label>
              )}
            </div>
            <div className="color-row">
              <div className="field" style={{ flex: 1 }}>
                <label>
                  {templateId === 'nameplate'
                    ? '主主题色'
                    : templateId === 'floppy'
                      ? '浅色（贴纸左上 / 凹槽右）'
                      : templateId === 'hangtag'
                        ? '主题上色（正背顶部）'
                        : templateId === 'as25'
                          ? '浅色（底部渐变）'
                          : templateId === 'pass1' || templateId === 'elite' || templateId === 'badge'
                        ? '主题底色（纯色）'
                        : templateId === 'pass2' || templateId === 'endfield'
                          ? '背面剪影色（纯色）'
                          : '顶部色'}
                </label>
                <HexColorInput
                  value={
                    templateId === 'nameplate'
                      ? config.nameplatePrimaryColor || '#5b9028'
                      : templateId === 'badge'
                        ? config.badgeThemeColor || '#6e9d41'
                        : config.colorTop
                  }
                  onChange={(hex) =>
                    updateConfig(
                      (p) =>
                        templateId === 'nameplate'
                          ? { ...p, nameplatePrimaryColor: hex }
                          : templateId === 'badge'
                            ? { ...p, badgeThemeColor: hex }
                            : { ...p, colorTop: hex },
                      'colorTop'
                    )
                  }
                />
              </div>
              {templateId === 'nameplate' && (
                <div className="field" style={{ flex: 1 }}>
                  <label>副色调（人物框 / 黑条）</label>
                  <HexColorInput
                    value={config.nameplateSecondaryColor || '#a1e01a'}
                    onChange={(hex) =>
                      updateConfig((p) => ({ ...p, nameplateSecondaryColor: hex }), 'nameplateSecondary')
                    }
                  />
                </div>
              )}
              {templateId !== 'pass1' && templateId !== 'pass2' && templateId !== 'endfield' && templateId !== 'elite' && templateId !== 'badge' && templateId !== 'nameplate' && !config.solidColorMode && (
                <div className="field" style={{ flex: 1 }}>
                  <label>{templateId === 'floppy' ? '深色（贴纸右下 / 凹槽左）' : templateId === 'hangtag' ? '正面底色（底部渐变）' : templateId === 'as25' ? '深色（主色 / 顶部渐变）' : '底部色'}</label>
                  <HexColorInput
                    value={config.colorBottom}
                    onChange={(hex) =>
                      updateConfig((p) => ({ ...p, colorBottom: hex }), 'colorBottom')
                    }
                  />
                </div>
              )}
            </div>
            <div className="presets">
              {COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  title={preset.name}
                  className="preset-dot"
                  style={{
                    background: `linear-gradient(180deg, ${preset.top}, ${preset.bottom})`,
                  }}
                  onClick={() =>
                    updateConfig((p) =>
                      templateId === 'badge'
                        ? { ...p, badgeThemeColor: preset.top }
                        : {
                            ...p,
                            colorTop: preset.top,
                            colorBottom: preset.bottom,
                          }
                    )
                  }
                />
              ))}
            </div>
            {templateId === 'skinpass' && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>背面人物（不镜像）</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      className={`btn btn-sm ${selectedLayer === 'back' ? 'btn-primary' : ''}`}
                      onClick={() => setSelectedLayer((s) => (s === 'back' ? 'none' : 'back'))}
                    >
                      {selectedLayer === 'back' ? '缩放中' : '自由缩放'}
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() =>
                        updateConfig((p) => ({
                          ...p,
                          backImage: { ...p.backImage, x: 0, y: 0, scale: 1 },
                        }))
                      }
                    >
                      <RotateCcw size={11} /> 重置
                    </button>
                  </div>
                </div>
                <div className="slider-row">
                  <div className="slider-row-head">
                    <span>背面立绘叠层不透明度</span>
                    <EditableNumber
                      value={Math.round((config.skinpassBackPortraitOpacity ?? 0.3) * 100)}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) =>
                        updateConfig((p) => ({ ...p, skinpassBackPortraitOpacity: v / 100 }))
                      }
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={config.skinpassBackPortraitOpacity ?? 0.3}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        skinpassBackPortraitOpacity: Number(e.target.value),
                      }))
                    }
                  />
                </div>
              </div>
            )}
            {templateId === 'as25' && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>
                  底部几何色块渐变（独立 · 左 → 右）
                </div>
                <div className="color-row">
                  <div className="field" style={{ flex: 1 }}>
                    <label>左侧色</label>
                    <HexColorInput
                      value={config.as25BottomColorLeft || '#dce16a'}
                      onChange={(hex) =>
                        updateConfig((p) => ({ ...p, as25BottomColorLeft: hex }), 'as25BotLeft')
                      }
                    />
                  </div>
                  <div className="field" style={{ flex: 1 }}>
                    <label>右侧色</label>
                    <HexColorInput
                      value={config.as25BottomColorRight || '#5b9028'}
                      onChange={(hex) =>
                        updateConfig((p) => ({ ...p, as25BottomColorRight: hex }), 'as25BotRight')
                      }
                    />
                  </div>
                </div>
              </div>
            )}
            {templateId === 'hangtag' && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="field">
                  <label>背面下色（默认纯白 · 顶部跟随主题上色）</label>
                  <HexColorInput
                    value={config.hangtagBackGradBottom || '#ffffff'}
                    onChange={(hex) =>
                      updateConfig((p) => ({ ...p, hangtagBackGradBottom: hex }), 'hangtagBackBot')
                    }
                  />
                </div>
                <div className="field">
                  <label>背面排版与品牌 Logo 颜色</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${(config.hangtagBackInkColor || '#000000') === '#000000' ? 'btn-primary' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => updateConfig((p) => ({ ...p, hangtagBackInkColor: '#000000' }))}
                    >
                      纯黑 #000000
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${config.hangtagBackInkColor === '#ffffff' ? 'btn-primary' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => updateConfig((p) => ({ ...p, hangtagBackInkColor: '#ffffff' }))}
                    >
                      纯白 #FFFFFF
                    </button>
                  </div>
                </div>
              </div>
            )}
            {templateId === 'floppy' && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="field">
                  <label>滑盖亮色（独立 · 正背面金属滑盖）</label>
                  <HexColorInput
                    value={config.floppyShutterColor || '#a1e01a'}
                    onChange={(hex) =>
                      updateConfig((p) => ({ ...p, floppyShutterColor: hex }), 'floppyShutter')
                    }
                  />
                </div>
              </div>
            )}
            {templateId === 'nameplate' && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="field">
                  <label>背面色块颜色（独立）</label>
                  <HexColorInput
                    value={config.nameplateBackBlockColor || '#5b9028'}
                    onChange={(hex) =>
                      updateConfig((p) => ({ ...p, nameplateBackBlockColor: hex }), 'nameplateBackBlock')
                    }
                  />
                </div>
                <div className="toggle-row">
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>顶部挂绳开孔（3D / 宣传图同步）</span>
                  <div className="mode-pills">
                    <button
                      className={`mode-pill ${config.nameplateHasHole !== false ? 'active' : ''}`}
                      onClick={() => updateConfig((p) => ({ ...p, nameplateHasHole: true }))}
                    >
                      开孔
                    </button>
                    <button
                      className={`mode-pill ${config.nameplateHasHole === false ? 'active' : ''}`}
                      onClick={() => updateConfig((p) => ({ ...p, nameplateHasHole: false }))}
                    >
                      无开孔
                    </button>
                  </div>
                </div>
                <div className="toggle-row">
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>底纹款式</span>
                  <div className="mode-pills">
                    {([1, 2, 3] as const).map((v) => (
                      <button
                        key={v}
                        className={`mode-pill ${(config.nameplateBgVariant || 1) === v ? 'active' : ''}`}
                        onClick={() => updateConfig((p) => ({ ...p, nameplateBgVariant: v }))}
                      >
                        底纹 {v}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 左侧竖排双行大英文名独立调节 */}
                <div style={{ marginTop: 4, paddingTop: 8, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>左侧竖排大英文名（双行独立）</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="按空格将英文代号自动拆分为第一排与第二排"
                        onClick={() =>
                          updateConfig((p) => {
                            const parts = (p.englishName || 'MON3TR').trim().split(/\s+/).filter(Boolean);
                            const t1 = parts[0] || '';
                            const t2 = parts.length > 1 ? parts.slice(1).join(' ') : '';
                            return {
                              ...p,
                              nameplateLine1: { ...(p.nameplateLine1 || { text: '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), text: t1 },
                              nameplateLine2: { ...(p.nameplateLine2 || { text: '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), text: t2 },
                            };
                          })
                        }
                      >
                        从代号拆行
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="将第二排字号同步为与第一排相同"
                        onClick={() =>
                          updateConfig((p) => ({
                            ...p,
                            nameplateLine2: {
                              ...(p.nameplateLine2 || { text: '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }),
                              scale: p.nameplateLine1?.scale ?? 1,
                            },
                          }))
                        }
                      >
                        同步两排大小
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="重置位置、大小与颜色"
                        onClick={() =>
                          updateConfig((p) => ({
                            ...p,
                            nameplateLine1: { text: p.nameplateLine1?.text ?? p.englishName ?? 'MON3TR', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' },
                            nameplateLine2: { text: p.nameplateLine2?.text ?? '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' },
                          }))
                        }
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>

                  {/* 第一排 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '6px 8px', borderRadius: 6, background: 'var(--panel-alt)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>第一排（左）</span>
                      <HexColorInput
                        compact
                        value={config.nameplateLine1?.color || config.nameplatePrimaryColor || '#5b9028'}
                        onChange={(hex) =>
                          updateConfig((p) => ({
                            ...p,
                            nameplateLine1: { ...(p.nameplateLine1 || { text: p.englishName || 'MON3TR', x: 0, y: 0, scale: 1, color: '#5b9028' }), color: hex },
                          }), 'npL1Col')
                        }
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="第一排英文（如 TOGAWA 或 MON3TR）"
                      value={config.nameplateLine1?.text ?? ''}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          nameplateLine1: { ...(p.nameplateLine1 || { text: '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), text: e.target.value },
                        }), 'npL1Txt')
                      }
                    />
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>字号缩放</span>
                        <EditableNumber
                          value={Math.round((config.nameplateLine1?.scale ?? 1) * 100)}
                          min={30}
                          max={250}
                          suffix="%"
                          onChange={(v) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                nameplateLine1: {
                                  ...(p.nameplateLine1 || { x: 0, y: 0, scale: 1, color: '#000000' }),
                                  scale: v / 100,
                                },
                              }),
                              'npL1Scale'
                            )
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={2.0}
                        step={0.01}
                        value={config.nameplateLine1?.scale ?? 1}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            nameplateLine1: { ...(p.nameplateLine1 || { text: p.englishName || 'MON3TR', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), scale: Number(e.target.value) },
                          }), 'npL1Scale')
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <div className="field">
                        <label>X 偏移</label>
                        <input
                          type="number"
                          value={config.nameplateLine1?.x ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              nameplateLine1: { ...(p.nameplateLine1 || { text: p.englishName || 'MON3TR', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), x: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Y 偏移</label>
                        <input
                          type="number"
                          value={config.nameplateLine1?.y ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              nameplateLine1: { ...(p.nameplateLine1 || { text: p.englishName || 'MON3TR', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), y: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {/* 第二排 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '6px 8px', borderRadius: 6, background: 'var(--panel-alt)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>第二排（右 · 可留空单排）</span>
                      <HexColorInput
                        compact
                        value={config.nameplateLine2?.color || config.nameplatePrimaryColor || '#5b9028'}
                        onChange={(hex) =>
                          updateConfig((p) => ({
                            ...p,
                            nameplateLine2: { ...(p.nameplateLine2 || { text: '', x: 0, y: 0, scale: 1, color: '#5b9028' }), color: hex },
                          }), 'npL2Col')
                        }
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="第二排英文（如 SAKIKO 或异格副名，留空即单排）"
                      value={config.nameplateLine2?.text ?? ''}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          nameplateLine2: { ...(p.nameplateLine2 || { text: '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), text: e.target.value },
                        }), 'npL2Txt')
                      }
                    />
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>字号缩放</span>
                        <EditableNumber
                          value={Math.round((config.nameplateLine2?.scale ?? 1) * 100)}
                          min={30}
                          max={250}
                          suffix="%"
                          onChange={(v) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                nameplateLine2: {
                                  ...(p.nameplateLine2 || { x: 0, y: 0, scale: 1, color: '#000000' }),
                                  scale: v / 100,
                                },
                              }),
                              'npL2Scale'
                            )
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={2.0}
                        step={0.01}
                        value={config.nameplateLine2?.scale ?? 1}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            nameplateLine2: { ...(p.nameplateLine2 || { text: '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), scale: Number(e.target.value) },
                          }), 'npL2Scale')
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <div className="field">
                        <label>X 偏移</label>
                        <input
                          type="number"
                          value={config.nameplateLine2?.x ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              nameplateLine2: { ...(p.nameplateLine2 || { text: '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), x: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Y 偏移</label>
                        <input
                          type="number"
                          value={config.nameplateLine2?.y ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              nameplateLine2: { ...(p.nameplateLine2 || { text: '', x: 0, y: 0, scale: 1, color: p.nameplatePrimaryColor || '#5b9028' }), y: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
            {templateId === 'badge' && (
              <>
                <div className="toggle-row" style={{ marginTop: 8 }}>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>底条与背面文字 / 图标</span>
                  <div className="mode-pills">
                    <button
                      className={`mode-pill ${(config.badgeInkColor || '#000000') === '#000000' ? 'active' : ''}`}
                      onClick={() => updateConfig((p) => ({ ...p, badgeInkColor: '#000000' }))}
                    >
                      黑色
                    </button>
                    <button
                      className={`mode-pill ${config.badgeInkColor === '#ffffff' ? 'active' : ''}`}
                      onClick={() => updateConfig((p) => ({ ...p, badgeInkColor: '#ffffff' }))}
                    >
                      白色
                    </button>
                  </div>
                </div>
                <div className="toggle-row">
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>背面 NEW OPERATOR 文字</span>
                  <div className="mode-pills">
                    <button
                      className={`mode-pill ${(config.badgeNewOpColor || '#ffffff') === '#ffffff' ? 'active' : ''}`}
                      onClick={() => updateConfig((p) => ({ ...p, badgeNewOpColor: '#ffffff' }))}
                    >
                      白色
                    </button>
                    <button
                      className={`mode-pill ${config.badgeNewOpColor === '#000000' ? 'active' : ''}`}
                      onClick={() => updateConfig((p) => ({ ...p, badgeNewOpColor: '#000000' }))}
                    >
                      黑色
                    </button>
                  </div>
                </div>
                <div className="toggle-row">
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>背面明日方舟 Logo</span>
                  <div className="mode-pills">
                    <button
                      className={`mode-pill ${(config.badgeLogoColor || '#000000') === '#000000' ? 'active' : ''}`}
                      onClick={() => updateConfig((p) => ({ ...p, badgeLogoColor: '#000000' }))}
                    >
                      黑色
                    </button>
                    <button
                      className={`mode-pill ${config.badgeLogoColor === '#ffffff' ? 'active' : ''}`}
                      onClick={() => updateConfig((p) => ({ ...p, badgeLogoColor: '#ffffff' }))}
                    >
                      白色
                    </button>
                  </div>
                </div>
              </>
            )}
            {templateId === 'endfield' && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                <div className="field-grid">
                  <div className="field">
                    <label>背面纹理 (bg) 混合</label>
                    <BlendModeSelect
                      value={config.endfieldBgBlend || 'linear-burn'}
                      groups={PS_BLEND_GROUPS}
                      onPreview={(mode) => setBlendPreview((prev) => ({ ...prev, bg: mode }))}
                      onChange={(mode) =>
                        updateConfig((p) => ({ ...p, endfieldBgBlend: mode }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label>背面标志 (logo) 混合</label>
                    <BlendModeSelect
                      value={config.endfieldLogoBlend || 'overlay'}
                      groups={PS_BLEND_GROUPS}
                      onPreview={(mode) => setBlendPreview((prev) => ({ ...prev, logo: mode }))}
                      onChange={(mode) =>
                        updateConfig((p) => ({ ...p, endfieldLogoBlend: mode }))
                      }
                    />
                  </div>
                </div>
              </div>
            )}
            {templateId === 'elite' && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                <div className="field">
                  <label>左上竖条底色（正反同步）</label>
                  <HexColorInput
                    value={config.eliteTopStripColor || '#82bf25'}
                    onChange={(hex) =>
                      updateConfig((p) => ({ ...p, eliteTopStripColor: hex }), 'eliteTopStrip')
                    }
                  />
                </div>
              </div>
            )}
            {(templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite') && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>杂色条渐变（独立）</span>
                  <div
                    style={{
                      width: 72,
                      height: 10,
                      borderRadius: 4,
                      border: '1px solid var(--border)',
                      background: `linear-gradient(90deg, ${config.pass1StripColorTop || '#bc4d40'}, ${config.pass1StripColorMid || '#fed072'}, ${config.pass1StripColorBottom || '#fafafb'})`,
                    }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="color-row" style={{ gap: 6 }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)', width: 16 }}>顶</span>
                    <HexColorInput
                      value={config.pass1StripColorTop || '#6e9d41'}
                      onChange={(hex) =>
                        updateConfig((p) => ({ ...p, pass1StripColorTop: hex }), 'pass1StripTop')
                      }
                    />
                  </div>
                  <div className="color-row" style={{ gap: 6 }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)', width: 16 }}>中</span>
                    <HexColorInput
                      value={config.pass1StripColorMid || '#dce16a'}
                      onChange={(hex) =>
                        updateConfig((p) => ({ ...p, pass1StripColorMid: hex }), 'pass1StripMid')
                      }
                    />
                  </div>
                  <div className="color-row" style={{ gap: 6 }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)', width: 16 }}>底</span>
                    <HexColorInput
                      value={config.pass1StripColorBottom || '#ffff37'}
                      onChange={(hex) =>
                        updateConfig((p) => ({ ...p, pass1StripColorBottom: hex }), 'pass1StripBot')
                      }
                    />
                  </div>
                </div>

                {/* 渐变透色（原版 0%~40% 全透明 → 100% 单色颜色叠加） */}
                <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>渐变透色（颜色叠加）</span>
                    <div
                      style={{
                        width: 72,
                        height: 10,
                        borderRadius: 4,
                        border: '1px solid var(--border)',
                        background: `linear-gradient(135deg, transparent 40%, ${config.pass1GradColorBottom || '#6e9d41'} 100%)`,
                        opacity: Math.max(0.15, config.pass1GradOpacity ?? 0.7),
                      }}
                    />
                  </div>
                  <HexColorInput
                    value={config.pass1GradColorBottom || '#6e9d41'}
                    onChange={(hex) =>
                      updateConfig((p) => ({ ...p, pass1GradColorBottom: hex }), 'pass1GradBot')
                    }
                  />
                  <div className="slider-row" style={{ marginTop: 6 }}>
                    <div className="slider-row-head">
                      <span>叠加不透明度</span>
                      <EditableNumber
                        value={Math.round((config.pass1GradOpacity ?? 0.7) * 100)}
                        min={0}
                        max={100}
                        suffix="%"
                        onChange={(v) =>
                          updateConfig((p) => ({ ...p, pass1GradOpacity: v / 100 }), 'pass1GradOpacity')
                        }
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={config.pass1GradOpacity ?? 0.7}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, pass1GradOpacity: Number(e.target.value) }), 'pass1GradOp')
                      }
                    />
                  </div>
                </div>

                {/* 条码与编号颜色（仅精一模式可调；精二模式固定纯黑） */}
                {templateId === 'pass1' && (
                <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>条码与编号颜色</span>
                    <label style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={config.pass1BarcodeSyncTheme ?? true}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            pass1BarcodeSyncTheme: e.target.checked,
                            pass1BarcodeColor: e.target.checked ? p.colorTop : (p.pass1BarcodeColor || p.colorTop),
                          }))
                        }
                      />
                      跟随主题色
                    </label>
                  </div>
                  <HexColorInput
                    value={
                      (config.pass1BarcodeSyncTheme ?? false)
                        ? config.colorTop
                        : config.pass1BarcodeColor || config.colorTop
                    }
                    onChange={(hex) =>
                      updateConfig(
                        (p) => ({
                          ...p,
                          pass1BarcodeSyncTheme: false,
                          pass1BarcodeColor: hex,
                        }),
                        'pass1BarcodeColor'
                      )
                    }
                  />
                </div>
                )}

                {/* 背面三行文字（仅精二模式：可自由拖动 / 滚轮缩放） */}
                {templateId === 'pass2' && (
                  <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 6 }}>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>背面三行文字</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className={`btn btn-sm ${selectedLayer === 'back' ? 'btn-primary' : ''}`}
                          onClick={() => setSelectedLayer((s) => (s === 'back' ? 'none' : 'back'))}
                        >
                          {selectedLayer === 'back' ? '缩放中' : '自由缩放'}
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            updateConfig((p) => ({
                              ...p,
                              pass2BackText: { x: 0, y: 0, scale: 1 },
                            }))
                          }
                        >
                          <RotateCcw size={11} /> 重置
                        </button>
                      </div>
                    </div>
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>文字缩放</span>
                        <EditableNumber
                          value={Math.round((config.pass2BackText?.scale ?? 1) * 100)}
                          min={20}
                          max={400}
                          suffix="%"
                          onChange={(v) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                pass2BackText: {
                                  ...(p.pass2BackText || { x: 0, y: 0, scale: 1 }),
                                  scale: v / 100,
                                },
                              }),
                              'pass2BackTextScale'
                            )
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={2.5}
                        step={0.01}
                        value={config.pass2BackText?.scale ?? 1}
                        onChange={(e) =>
                          updateConfig(
                            (p) => ({
                              ...p,
                              pass2BackText: {
                                ...(p.pass2BackText || { x: 0, y: 0, scale: 1 }),
                                scale: Number(e.target.value),
                              },
                            }),
                            'pass2BackTextScale'
                          )
                        }
                      />
                    </div>
                    <div className="field-grid" style={{ marginTop: 4 }}>
                      <div className="field">
                        <label>X 偏移</label>
                        <input
                          type="number"
                          value={config.pass2BackText?.x ?? 0}
                          onChange={(e) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                pass2BackText: {
                                  ...(p.pass2BackText || { x: 0, y: 0, scale: 1 }),
                                  x: Number(e.target.value) || 0,
                                },
                              }),
                              'pass2BackTextX'
                            )
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Y 偏移</label>
                        <input
                          type="number"
                          value={config.pass2BackText?.y ?? 0}
                          onChange={(e) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                pass2BackText: {
                                  ...(p.pass2BackText || { x: 0, y: 0, scale: 1 }),
                                  y: Number(e.target.value) || 0,
                                },
                              }),
                              'pass2BackTextY'
                            )
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
            {templateId === 'ram' && (
              <>
            <div className="toggle-row" style={{ marginTop: 4 }}>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>色条上部文字</span>
              <div className="mode-pills">
                <button
                  className={`mode-pill ${config.barTopTextColor === '#ffffff' ? 'active' : ''}`}
                  onClick={() => updateConfig((p) => ({ ...p, barTopTextColor: '#ffffff' }))}
                >
                  白色
                </button>
                <button
                  className={`mode-pill ${config.barTopTextColor === '#000000' ? 'active' : ''}`}
                  onClick={() => updateConfig((p) => ({ ...p, barTopTextColor: '#000000' }))}
                >
                  黑色
                </button>
              </div>
            </div>
            <div className="toggle-row">
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>色条下部文字</span>
              <div className="mode-pills">
                <button
                  className={`mode-pill ${config.barBottomTextColor === '#ffffff' ? 'active' : ''}`}
                  onClick={() => updateConfig((p) => ({ ...p, barBottomTextColor: '#ffffff' }))}
                >
                  白色
                </button>
                <button
                  className={`mode-pill ${config.barBottomTextColor === '#000000' ? 'active' : ''}`}
                  onClick={() => updateConfig((p) => ({ ...p, barBottomTextColor: '#000000' }))}
                >
                  黑色
                </button>
              </div>
            </div>
            <div className="toggle-row">
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>明日方舟 Logo</span>
              <div className="mode-pills">
                <button
                  className={`mode-pill ${config.logoColor === '#ffffff' ? 'active' : ''}`}
                  onClick={() => updateConfig((p) => ({ ...p, logoColor: '#ffffff' }))}
                >
                  白色
                </button>
                <button
                  className={`mode-pill ${config.logoColor === '#000000' ? 'active' : ''}`}
                  onClick={() => updateConfig((p) => ({ ...p, logoColor: '#000000' }))}
                >
                  黑色
                </button>
              </div>
            </div>
            <div className="toggle-row">
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>条形码</span>
              <div className="mode-pills">
                <button
                  className={`mode-pill ${config.barcodeColor === '#ffffff' ? 'active' : ''}`}
                  onClick={() => updateConfig((p) => ({ ...p, barcodeColor: '#ffffff' }))}
                >
                  白色
                </button>
                <button
                  className={`mode-pill ${config.barcodeColor === '#000000' ? 'active' : ''}`}
                  onClick={() => updateConfig((p) => ({ ...p, barcodeColor: '#000000' }))}
                >
                  黑色
                </button>
              </div>
            </div>
              </>
            )}
          </section>

          {/* 文字内容 */}
          <section className="section">
            <div className="section-title">
              <span>
                <Type size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
                文字内容
              </span>
            </div>
            <div className="field-grid">
              {templateId === 'skinpass' ? (
                <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="field-grid">
                    <div className="field">
                      <label>中文名（20pt 思源宋体镂空）</label>
                      <input
                        type="text"
                        value={config.characterName}
                        placeholder="例如 凯尔希"
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, characterName: e.target.value }), 'charName')
                        }
                      />
                    </div>
                    <div className="field">
                      <label>英文名（10pt 差集 · 保留大小写）</label>
                      <input
                        type="text"
                        value={config.cardSignature}
                        placeholder="例如 Kal'tsit"
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, cardSignature: e.target.value }), 'cardSig')
                        }
                      />
                    </div>
                  </div>
                  <div className="field-grid">
                    <div className="field">
                      <label>异格副名（可选 · 不计入条码）</label>
                      <input
                        type="text"
                        value={config.passAlterSubName || ''}
                        placeholder="如 the Omertosa（留空不显示）"
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, passAlterSubName: e.target.value }), 'alterSub')
                        }
                      />
                    </div>
                    <div className="field">
                      <label>编号（固定 ARKNIGHTS - ）</label>
                      <input
                        type="text"
                        value={config.badgeDataNo}
                        placeholder="例如 B003"
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, badgeDataNo: e.target.value }), 'skinpassCode')
                        }
                      />
                    </div>
                  </div>
                </div>
              ) : templateId === 'as25' ? (
                <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="field-grid">
                    <div className="field">
                      <label>英文代号（17pt）</label>
                      <input
                        type="text"
                        value={config.englishName}
                        placeholder="例如 AMIYA"
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, englishName: e.target.value }), 'engName')
                        }
                      />
                    </div>
                    <div className="field">
                      <label>异格副名（可选 · 10pt）</label>
                      <input
                        type="text"
                        value={config.passAlterSubName || ''}
                        placeholder="留空则不显示"
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, passAlterSubName: e.target.value }), 'alterSub')
                        }
                      />
                    </div>
                  </div>
                  <div className="field-grid">
                    <div className="field">
                      <label>编号（固定 ARKNIGHTS - ）</label>
                      <input
                        type="text"
                        value={config.badgeDataNo}
                        placeholder="例如 R001"
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, badgeDataNo: e.target.value }), 'as25Code')
                        }
                      />
                    </div>
                    <div className="field">
                      <label>阵营（固定 STAFF / ）</label>
                      <input
                        type="text"
                        value={config.factionText}
                        placeholder="例如 RHODES ISLAND"
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, factionText: e.target.value }), 'as25Faction')
                        }
                      />
                    </div>
                  </div>
                  <div style={{ padding: 8, borderRadius: 6, background: 'var(--bg-muted, rgba(255,255,255,0.03))', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, fontWeight: 600 }}>
                      <span>背面徽标（SPECIAL GUESTS）</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${selectedLayer === 'back' ? 'btn-primary' : ''}`}
                          onClick={() => setSelectedLayer((s) => (s === 'back' ? 'none' : 'back'))}
                        >
                          {selectedLayer === 'back' ? '缩放中' : '自由缩放'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => updateConfig((p) => ({ ...p, as25BackBadge: { x: 0, y: 0, scale: 1 } }))}
                        >
                          <RotateCcw size={10} /> 重置
                        </button>
                      </div>
                    </div>
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>缩放</span>
                        <EditableNumber
                          value={Math.round((config.as25BackBadge?.scale ?? 1) * 100)}
                          min={20}
                          max={350}
                          suffix="%"
                          onChange={(v) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                as25BackBadge: {
                                  ...(p.as25BackBadge || { x: 0, y: 0, scale: 1 }),
                                  scale: v / 100,
                                },
                              }),
                              'as25BackBadgeScale'
                            )
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={2.5}
                        step={0.02}
                        value={config.as25BackBadge?.scale ?? 1}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            as25BackBadge: { ...(p.as25BackBadge || { x: 0, y: 0, scale: 1 }), scale: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <div className="field">
                        <label>X 偏移</label>
                        <input
                          type="number"
                          value={config.as25BackBadge?.x ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              as25BackBadge: { ...(p.as25BackBadge || { x: 0, y: 0, scale: 1 }), x: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Y 偏移</label>
                        <input
                          type="number"
                          value={config.as25BackBadge?.y ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              as25BackBadge: { ...(p.as25BackBadge || { x: 0, y: 0, scale: 1 }), y: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : templateId === 'hangtag' ? (
                <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="field">
                    <label>底部信息排版模式</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${(config.hangtagLayoutMode || '3col') === '3col' ? 'btn-primary' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => updateConfig((p) => ({ ...p, hangtagLayoutMode: '3col' }))}
                      >
                        标准三栏
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${config.hangtagLayoutMode === 'brandTop' ? 'btn-primary' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => updateConfig((p) => ({ ...p, hangtagLayoutMode: 'brandTop' }))}
                      >
                        BRAND 上移（长文）
                      </button>
                    </div>
                  </div>
                  <div className="field-grid">
                    <div className="field">
                      <label>干员名</label>
                      <input
                        type="text"
                        value={config.characterName}
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, characterName: e.target.value }), 'charName')
                        }
                      />
                    </div>
                    <div className="field">
                      <label>时装名</label>
                      <input
                        type="text"
                        value={config.hangtagSkinName}
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, hangtagSkinName: e.target.value }), 'skinName')
                        }
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label>BRAND（回车手动换行 · 切换品牌自动联动）</label>
                    <textarea
                      rows={2}
                      style={{ width: '100%', resize: 'vertical', padding: '6px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--input-bg, var(--bg))', color: 'var(--text)', fontFamily: 'inherit', fontSize: 12 }}
                      value={config.hangtagBrand}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, hangtagBrand: e.target.value }), 'hangtagBrand')
                      }
                    />
                  </div>
                  <div className="field">
                    <label>THEME（回车手动换行）</label>
                    <textarea
                      rows={2}
                      style={{ width: '100%', resize: 'vertical', padding: '6px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--input-bg, var(--bg))', color: 'var(--text)', fontFamily: 'inherit', fontSize: 12 }}
                      value={config.hangtagTheme}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, hangtagTheme: e.target.value }), 'hangtagTheme')
                      }
                    />
                  </div>
                  <div className="field">
                    <label>KEYWORDS（回车手动换行）</label>
                    <textarea
                      rows={2}
                      style={{ width: '100%', resize: 'vertical', padding: '6px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--input-bg, var(--bg))', color: 'var(--text)', fontFamily: 'inherit', fontSize: 12 }}
                      value={config.hangtagKeywords}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, hangtagKeywords: e.target.value }), 'hangtagKeywords')
                      }
                    />
                  </div>
                </div>
              ) : templateId === 'floppy' ? (
                <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="field">
                    <label>手写签名（Northwell · 保留大小写，正背同步）</label>
                    <input
                      type="text"
                      value={config.cardSignature}
                      placeholder="例如 Mon3tr"
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, cardSignature: e.target.value }), 'cardSig')
                      }
                    />
                  </div>
                  <div style={{ padding: 8, borderRadius: 6, background: 'var(--bg-muted, rgba(255,255,255,0.03))', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, fontWeight: 600 }}>
                      <span>正面白色签名微调</span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => updateConfig((p) => ({ ...p, floppyFrontSig: { x: 0, y: 0, scale: 1 } }))}
                      >
                        <RotateCcw size={10} /> 重置
                      </button>
                    </div>
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>缩放</span>
                        <EditableNumber
                          value={Math.round((config.floppyFrontSig?.scale ?? 1) * 100)}
                          min={30}
                          max={300}
                          suffix="%"
                          onChange={(v) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                floppyFrontSig: {
                                  ...(p.floppyFrontSig || { x: 0, y: 0, scale: 1 }),
                                  scale: v / 100,
                                },
                              }),
                              'floppyFrontSigScale'
                            )
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.4}
                        max={2.2}
                        step={0.02}
                        value={config.floppyFrontSig?.scale ?? 1}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            floppyFrontSig: { ...(p.floppyFrontSig || { x: 0, y: 0, scale: 1 }), scale: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <div className="field">
                        <label>X 偏移</label>
                        <input
                          type="number"
                          value={config.floppyFrontSig?.x ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              floppyFrontSig: { ...(p.floppyFrontSig || { x: 0, y: 0, scale: 1 }), x: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Y 偏移</label>
                        <input
                          type="number"
                          value={config.floppyFrontSig?.y ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              floppyFrontSig: { ...(p.floppyFrontSig || { x: 0, y: 0, scale: 1 }), y: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                  <div style={{ padding: 8, borderRadius: 6, background: 'var(--bg-muted, rgba(255,255,255,0.03))', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, fontWeight: 600 }}>
                      <span>背面黑色签名微调</span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => updateConfig((p) => ({ ...p, floppyBackSig: { x: 0, y: 0, scale: 1 } }))}
                      >
                        <RotateCcw size={10} /> 重置
                      </button>
                    </div>
                    <div className="slider-row">
                      <div className="slider-row-head">
                        <span>缩放</span>
                        <EditableNumber
                          value={Math.round((config.floppyBackSig?.scale ?? 1) * 100)}
                          min={30}
                          max={300}
                          suffix="%"
                          onChange={(v) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                floppyBackSig: {
                                  ...(p.floppyBackSig || { x: 0, y: 0, scale: 1 }),
                                  scale: v / 100,
                                },
                              }),
                              'floppyBackSigScale'
                            )
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.4}
                        max={2.2}
                        step={0.02}
                        value={config.floppyBackSig?.scale ?? 1}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            floppyBackSig: { ...(p.floppyBackSig || { x: 0, y: 0, scale: 1 }), scale: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <div className="field">
                        <label>X 偏移</label>
                        <input
                          type="number"
                          value={config.floppyBackSig?.x ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              floppyBackSig: { ...(p.floppyBackSig || { x: 0, y: 0, scale: 1 }), x: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Y 偏移</label>
                        <input
                          type="number"
                          value={config.floppyBackSig?.y ?? 0}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              floppyBackSig: { ...(p.floppyBackSig || { x: 0, y: 0, scale: 1 }), y: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : templateId === 'card' || templateId === 'nameplate' ? (
                <>
                  <div className="field">
                    <label>
                      <span>{templateId === 'nameplate' ? '所属地区 (POST)' : '地区名称'}</span>
                      <button
                        type="button"
                        className="lib-inline-add"
                        title="管理或新增自定义地区名称"
                        onClick={() => setLibraryModal({ open: true, tab: 'region' })}
                      >
                        <Plus size={10} /> 新增
                      </button>
                    </label>
                    <select
                      value={config.cardTag}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, cardTag: e.target.value }))
                      }
                    >
                      {allRegions.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                      {!allRegions.some((r) => r.value === config.cardTag) && (
                        <option value={config.cardTag}>{config.cardTag}</option>
                      )}
                    </select>
                  </div>
                  <div className="field">
                    <label>{templateId === 'nameplate' ? '英文代号 (CODE NAME)' : '英文代号'}</label>
                    <input
                      type="text"
                      value={config.englishName}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, englishName: e.target.value }), 'engName')
                      }
                    />
                  </div>
                  {templateId === 'card' && (
                    <div className="field">
                      <label>异格副名（可选 · 不计入条码）</label>
                      <input
                        type="text"
                        placeholder="如 THE OMERTOSA（留空不显示）"
                        value={config.passAlterSubName || ''}
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, passAlterSubName: e.target.value }), 'alterSubName')
                        }
                      />
                    </div>
                  )}
                  <div className="field">
                    <label>
                      <span>{templateId === 'nameplate' ? '职业分支 (BRANCH)' : '子职业'}</span>
                      <button
                        type="button"
                        className="lib-inline-add"
                        title="管理或新增自定义职业分支"
                        onClick={() => setLibraryModal({ open: true, tab: 'subclass' })}
                      >
                        <Plus size={10} /> 新增
                      </button>
                    </label>
                    <select
                      value={config.cardSubClass}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, cardSubClass: e.target.value }))
                      }
                    >
                      {getSubClassesFor(config.classText).map((sc) => (
                        <option key={sc.value} value={sc.value}>
                          {sc.label}
                        </option>
                      ))}
                      {!getSubClassesFor(config.classText).some(
                        (sc) => sc.value === config.cardSubClass
                      ) && (
                        <option value={config.cardSubClass}>{config.cardSubClass}</option>
                      )}
                    </select>
                  </div>
                  {templateId === 'card' && (
                  <div className="field">
                    <label>手写签名</label>
                    <input
                      type="text"
                      value={config.cardSignature}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, cardSignature: e.target.value }), 'cardSig')
                      }
                    />
                    <div style={{ marginTop: 6 }}>
                      <HexColorInput
                        compact
                        title="手写签名颜色"
                        value={config.cardSignatureColor || config.colorTop}
                        onChange={(hex) =>
                          updateConfig((p) => ({ ...p, cardSignatureColor: hex }), 'cardSigColor')
                        }
                      />
                    </div>
                  </div>
                  )}
                </>
              ) : (
                <>
                  {(templateId === 'ram' || templateId === 'endfield') && (
                    <div className="field">
                      <label>{templateId === 'endfield' ? '中文名（自动加 [ ]）' : '中文名'}</label>
                      <input
                        type="text"
                        value={config.characterName}
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, characterName: e.target.value }), 'charName')
                        }
                      />
                    </div>
                  )}
                  <div className="field">
                    <label>{templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite' || templateId === 'badge' ? '干员代号' : '英文名'}</label>
                    <input
                      type="text"
                      value={config.englishName}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, englishName: e.target.value }), 'engName')
                      }
                    />
                  </div>
                  {(templateId === 'ram' || templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite' || templateId === 'badge') && (
                    <div className="field">
                      <label>
                        {templateId === 'ram'
                          ? '异格副名（可选 · 不计入条码）'
                          : '异格副名（小字，可选）'}
                      </label>
                      <input
                        type="text"
                        placeholder={
                          templateId === 'elite'
                            ? '如 THE DAWNSTREAK'
                            : templateId === 'badge'
                              ? '如 THE HVÍT ASKA'
                              : templateId === 'ram'
                                ? '如 THE OMERTOSA（留空不显示）'
                                : '如 S NOIR CORNE'
                        }
                        value={config.passAlterSubName || ''}
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, passAlterSubName: e.target.value }), 'alterSubName')
                        }
                      />
                    </div>
                  )}
                  {templateId === 'badge' || templateId === 'elite' ? (
                    <div className="field">
                      <label>{templateId === 'elite' ? '编号（自动加 STAFF - ）' : '编号 (DATA NO.)'}</label>
                      <input
                        type="text"
                        placeholder="如 R003"
                        value={config.badgeDataNo || ''}
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, badgeDataNo: e.target.value }), 'badgeDataNo')
                        }
                      />
                    </div>
                  ) : templateId !== 'endfield' ? (
                    <div className="field">
                      <label>编号</label>
                      <input
                        type="text"
                        value={config.codeText}
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, codeText: e.target.value }), 'codeText')
                        }
                      />
                    </div>
                  ) : null}
                </>
              )}
              {(templateId === 'ram' || templateId === 'card' || templateId === 'pass1' || templateId === 'pass2' || templateId === 'badge' || templateId === 'nameplate') && (
              <div className="field">
                <label>职业</label>
                <select
                  value={config.classText}
                  onChange={(e) => {
                    const nextClass = e.target.value;
                    const subs = getSubClassesFor(nextClass);
                    updateConfig((p) => ({
                      ...p,
                      classText: nextClass,
                      cardSubClass:
                        subs.length > 0 && !subs.some((s) => s.value === p.cardSubClass)
                          ? subs[0].value
                          : p.cardSubClass,
                    }));
                  }}
                >
                  {ARKNIGHTS_CLASSES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              )}
              {templateId !== 'endfield' && templateId !== 'badge' && templateId !== 'nameplate' && templateId !== 'floppy' && templateId !== 'hangtag' && templateId !== 'as25' && templateId !== 'skinpass' && (
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>
                  <span>
                    条形码 ({templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite' ? 'Code 39' : 'Code 128'})
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={config.barcodeSyncEnglish}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          barcodeSyncEnglish: e.target.checked,
                          barcodeText: e.target.checked ? p.englishName : p.barcodeText,
                        }))
                      }
                    />
                    {templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite' ? '同步干员正名' : '同步英文正名'}
                  </span>
                </label>
                <input
                  type="text"
                  value={config.barcodeSyncEnglish ? config.englishName : config.barcodeText}
                  onChange={(e) =>
                    updateConfig(
                      (p) => ({
                        ...p,
                        barcodeSyncEnglish: false,
                        barcodeText: e.target.value,
                      }),
                      'barcodeText'
                    )
                  }
                />
                {(templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite') && (() => {
                  const rawCode = config.barcodeSyncEnglish ? config.englishName : config.barcodeText;
                  const c39 = prepareCode39(rawCode || 'KESTREL', {
                    ratio: config.passBarcodeRatio ?? 3.0,
                    startStop: config.passBarcodeStartStop ?? false,
                    edgeStroke: config.passBarcodeEdgeStroke ?? -0.25,
                  });
                  return (
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--muted)', margin: 0 }}>
                          <input
                            type="checkbox"
                            checked={config.passBarcodeStartStop ?? false}
                            onChange={(e) =>
                              updateConfig((p) => ({ ...p, passBarcodeStartStop: e.target.checked }))
                            }
                          />
                          带首尾 * 符（可扫码）
                        </label>
                        <span
                          style={{
                            padding: '1px 6px',
                            borderRadius: 4,
                            fontSize: 10,
                            background: c39.scannable ? 'rgba(16,185,129,0.16)' : 'rgba(148,163,184,0.16)',
                            color: c39.scannable ? '#10b981' : 'var(--muted)',
                          }}
                        >
                          {c39.scannable ? '可扫码' : '官方观感 · 不可扫'}
                        </span>
                      </div>
                      {c39.invalidChars.length > 0 && (
                        <div style={{ fontSize: 11, color: '#f59e0b' }}>
                          Code 39 不支持字符已跳过：{c39.invalidChars.join(' ')}（仅支持 A-Z 0-9 - . $ / + % 空格）
                        </div>
                      )}
                      <div className="slider-row">
                        <div className="slider-row-head">
                          <span>宽窄比 (ratio)</span>
                          <EditableNumber
                            value={config.passBarcodeRatio ?? 3.0}
                            min={2.0}
                            max={3.5}
                            step={0.1}
                            decimals={1}
                            suffix=": 1"
                            width={42}
                            onChange={(v) =>
                              updateConfig((p) => ({ ...p, passBarcodeRatio: v }), 'passBarcodeRatio')
                            }
                          />
                        </div>
                        <input
                          type="range"
                          min={1.8}
                          max={4.5}
                          step={0.1}
                          value={config.passBarcodeRatio ?? 3.0}
                          onChange={(e) =>
                            updateConfig((p) => ({ ...p, passBarcodeRatio: Number(e.target.value) }), 'c39Ratio')
                          }
                        />
                      </div>
                      <div className="slider-row">
                        <div className="slider-row-head">
                          <span>线条粗细微调（负值更细更透气）</span>
                          <EditableNumber
                            value={config.passBarcodeEdgeStroke ?? -0.25}
                            min={-0.6}
                            max={0.4}
                            step={0.05}
                            decimals={2}
                            width={48}
                            onChange={(v) =>
                              updateConfig(
                                (p) => ({ ...p, passBarcodeEdgeStroke: v }),
                                'passBarcodeEdgeStroke'
                              )
                            }
                          />
                        </div>
                        <input
                          type="range"
                          min={-0.5}
                          max={0.5}
                          step={0.05}
                          value={config.passBarcodeEdgeStroke ?? -0.25}
                          onChange={(e) =>
                            updateConfig((p) => ({ ...p, passBarcodeEdgeStroke: Number(e.target.value) }), 'c39Stroke')
                          }
                        />
                      </div>
                    </div>
                  );
                })()}
              </div>
              )}
            </div>

            {(templateId === 'ram' || templateId === 'endfield') && (
              <div className="slider-row">
                <div className="slider-row-head">
                  <span>中文名字号缩放</span>
                  <EditableNumber
                    value={Math.round(config.textScale.characterName * 100)}
                    min={50}
                    max={140}
                    suffix="%"
                    onChange={(v) =>
                      updateConfig(
                        (p) => ({
                          ...p,
                          textScale: { ...p.textScale, characterName: v / 100 },
                        }),
                        'scaleCharName'
                      )
                    }
                  />
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.4}
                  step={0.01}
                  value={config.textScale.characterName}
                  onChange={(e) =>
                    updateConfig(
                      (p) => ({
                        ...p,
                        textScale: { ...p.textScale, characterName: Number(e.target.value) },
                      }),
                      'scaleCharName'
                    )
                  }
                />
              </div>
            )}

            {templateId !== 'skinpass' && templateId !== 'nameplate' && templateId !== 'floppy' && templateId !== 'hangtag' && (
              <div className="slider-row">
                <div className="slider-row-head">
                  <span>英文名字号缩放</span>
                  <EditableNumber
                    value={Math.round(config.textScale.englishName * 100)}
                    min={50}
                    max={140}
                    suffix="%"
                    onChange={(v) =>
                      updateConfig(
                        (p) => ({
                          ...p,
                          textScale: { ...p.textScale, englishName: v / 100 },
                        }),
                        'scaleEngName'
                      )
                    }
                  />
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.4}
                  step={0.01}
                  value={config.textScale.englishName}
                  onChange={(e) =>
                    updateConfig(
                      (p) => ({
                        ...p,
                        textScale: { ...p.textScale, englishName: Number(e.target.value) },
                      }),
                      'scaleEngName'
                    )
                  }
                />
              </div>
            )}
          </section>

          {/* 时装通行证品牌 Logo（24 款内置 SVG + 自定义上传 · 正面自由缩放 + 自动记忆 · 背面自动适配条码宽 & <=2.55cm） */}
          {templateId === 'skinpass' && (
            <section className="section">
              <div className="section-title">
                <span>
                  <ImageIcon size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
                  时装品牌 Logo
                </span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    className={`btn btn-sm ${selectedLayer === 'logo' ? 'btn-primary' : ''}`}
                    onClick={() => setSelectedLayer((s) => (s === 'logo' ? 'none' : 'logo'))}
                  >
                    {selectedLayer === 'logo' ? '缩放中' : '自由缩放'}
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      updateConfig((p) => ({
                        ...p,
                        skinpassFrontBrandTransform: { x: 0, y: 0, scale: 1 },
                      }))
                    }
                  >
                    <RotateCcw size={11} /> 重置
                  </button>
                </div>
              </div>
              <div className="field">
                <label>选择时装品牌（共 {OUTFIT_BRANDS.length} 款 · 自动记忆正面大小位置）</label>
                <select
                  value={config.skinpassBrandLogo || 'brand-11'}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    let restored = { x: 0, y: 0, scale: 1 };
                    try {
                      const saved = JSON.parse(
                        localStorage.getItem('arknights-skinpass-brand-transforms') || '{}'
                      );
                      if (saved[nextId]) restored = saved[nextId];
                    } catch {
                      // ignore storage errors
                    }
                    updateConfig((p) => ({
                      ...p,
                      skinpassBrandLogo: nextId,
                      skinpassFrontBrandTransform: restored,
                    }));
                  }}
                >
                  {OUTFIT_BRANDS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label} ({b.brandEn.replace(/\n/g, ' ')})
                    </option>
                  ))}
                  <option value="custom">自定义上传品牌 SVG / PNG</option>
                </select>
              </div>
              <div style={{ marginTop: 6 }}>
                <label className="btn btn-sm" style={{ width: '100%', justifyContent: 'center', cursor: 'pointer' }}>
                  <Upload size={11} /> 上传自定义品牌 SVG / PNG
                  <input
                    type="file"
                    accept="image/svg+xml,image/png,image/webp"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = URL.createObjectURL(f);
                      loadImage(url)
                        .then((img) => {
                          setAssets((prev) => (prev ? { ...prev, customBrandLogoSource: img } : prev));
                          updateConfig((p) => ({ ...p, skinpassBrandLogo: 'custom' }));
                          showToast(`已载入自定义品牌 Logo：${f.name}`);
                        })
                        .catch(() => showToast('品牌 Logo 读取失败'));
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <div className="slider-row" style={{ marginTop: 8 }}>
                <div className="slider-row-head">
                  <span>正面 Logo 缩放</span>
                  <EditableNumber
                    value={Math.round((config.skinpassFrontBrandTransform?.scale ?? 1) * 100)}
                    min={25}
                    max={300}
                    suffix="%"
                    onChange={(v) =>
                      updateConfig(
                        (p) => ({
                          ...p,
                          skinpassFrontBrandTransform: {
                            ...(p.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 }),
                            scale: v / 100,
                          },
                        }),
                        'skinpassBrandScale'
                      )
                    }
                  />
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.2}
                  step={0.02}
                  value={config.skinpassFrontBrandTransform?.scale ?? 1}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      skinpassFrontBrandTransform: {
                        ...(p.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 }),
                        scale: Number(e.target.value),
                      },
                    }))
                  }
                />
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>正面 X 偏移</label>
                  <input
                    type="number"
                    value={config.skinpassFrontBrandTransform?.x ?? 0}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        skinpassFrontBrandTransform: {
                          ...(p.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 }),
                          x: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </div>
                <div className="field">
                  <label>正面 Y 偏移</label>
                  <input
                    type="number"
                    value={config.skinpassFrontBrandTransform?.y ?? 0}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        skinpassFrontBrandTransform: {
                          ...(p.skinpassFrontBrandTransform || { x: 0, y: 0, scale: 1 }),
                          y: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                背面品牌 Logo 自动等比适配条形码宽度（竖长型上限 2.55 cm，不拉伸）
              </div>
            </section>
          )}

          {/* 时装吊牌背面品牌 Logo（24 款内置 SVG + 自定义上传） */}
          {templateId === 'hangtag' && (
            <section className="section">
              <div className="section-title">
                <span>
                  <ImageIcon size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
                  背面时装品牌 Logo
                </span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    className={`btn btn-sm ${selectedLayer === 'logo' ? 'btn-primary' : ''}`}
                    onClick={() => setSelectedLayer((s) => (s === 'logo' ? 'none' : 'logo'))}
                  >
                    {selectedLayer === 'logo' ? '缩放中' : '自由缩放'}
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      updateConfig((p) => ({
                        ...p,
                        hangtagBrandTransform: { x: 0, y: 0, scale: 1 },
                      }))
                    }
                  >
                    <RotateCcw size={11} /> 重置
                  </button>
                </div>
              </div>
              <div className="field">
                <label>选择时装品牌（共 {OUTFIT_BRANDS.length} 款 · 自动记忆位置大小并联动 BRAND）</label>
                <select
                  value={config.hangtagBrandLogo || 'brand-14'}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const found = OUTFIT_BRANDS.find((b) => b.id === nextId);
                    let restored = { x: 0, y: 0, scale: 1 };
                    try {
                      const saved = JSON.parse(
                        localStorage.getItem('arknights-hangtag-brand-transforms') || '{}'
                      );
                      if (saved[nextId]) restored = saved[nextId];
                    } catch {
                      // ignore storage errors
                    }
                    updateConfig((p) => ({
                      ...p,
                      hangtagBrandLogo: nextId,
                      hangtagBrandTransform: restored,
                      ...(found ? { hangtagBrand: found.brandEn } : {}),
                    }));
                  }}
                >
                  {OUTFIT_BRANDS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label} ({b.brandEn.replace(/\n/g, ' ')})
                    </option>
                  ))}
                  <option value="custom">自定义上传品牌 SVG / PNG</option>
                </select>
              </div>
              <div style={{ marginTop: 6 }}>
                <label className="btn btn-sm" style={{ width: '100%', justifyContent: 'center', cursor: 'pointer' }}>
                  <Upload size={11} /> 上传自定义品牌 SVG / PNG
                  <input
                    type="file"
                    accept="image/svg+xml,image/png,image/webp"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = URL.createObjectURL(f);
                      loadImage(url).then((img) => {
                        setAssets((prev) => (prev ? { ...prev, customBrandLogoSource: img } : prev));
                        updateConfig((p) => ({ ...p, hangtagBrandLogo: 'custom' }));
                        showToast(`已载入自定义品牌 Logo：${f.name}`);
                      }).catch(() => showToast('品牌 Logo 读取失败'));
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <div className="slider-row" style={{ marginTop: 8 }}>
                <div className="slider-row-head">
                  <span>品牌 Logo 缩放</span>
                  <EditableNumber
                    value={Math.round((config.hangtagBrandTransform?.scale ?? 1) * 100)}
                    min={25}
                    max={300}
                    suffix="%"
                    onChange={(v) =>
                      updateConfig(
                        (p) => ({
                          ...p,
                          hangtagBrandTransform: {
                            ...(p.hangtagBrandTransform || { x: 0, y: 0, scale: 1 }),
                            scale: v / 100,
                          },
                        }),
                        'hangtagBrandScale'
                      )
                    }
                  />
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.2}
                  step={0.02}
                  value={config.hangtagBrandTransform?.scale ?? 1}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      hangtagBrandTransform: {
                        ...(p.hangtagBrandTransform || { x: 0, y: 0, scale: 1 }),
                        scale: Number(e.target.value),
                      },
                    }))
                  }
                />
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>X 偏移</label>
                  <input
                    type="number"
                    value={config.hangtagBrandTransform?.x ?? 0}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        hangtagBrandTransform: {
                          ...(p.hangtagBrandTransform || { x: 0, y: 0, scale: 1 }),
                          x: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Y 偏移</label>
                  <input
                    type="number"
                    value={config.hangtagBrandTransform?.y ?? 0}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        hangtagBrandTransform: {
                          ...(p.hangtagBrandTransform || { x: 0, y: 0, scale: 1 }),
                          y: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </div>
              </div>
            </section>
          )}

          {/* 阵营 Logo（名片、精一通行证、精英干员通行证、干员名札与软盘挂件背面大水印） */}
          {(templateId === 'card' || templateId === 'pass1' || templateId === 'elite' || templateId === 'nameplate' || templateId === 'floppy') && (
            <section className="section">
              <div className="section-title">
                <span>
                  <ImageIcon size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
                  {templateId === 'floppy' ? '背面大水印 · 阵营 Logo' : '阵营 Logo'}
                </span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    className="btn btn-sm"
                    title="新增或管理自定义阵营 Logo"
                    onClick={() => setLibraryModal({ open: true, tab: 'faction' })}
                  >
                    <Plus size={11} /> 新增
                  </button>
                  <button
                    className={`btn btn-sm ${selectedLayer === 'logo' ? 'btn-primary' : ''}`}
                    onClick={() =>
                      setSelectedLayer((s) => (s === 'logo' ? 'none' : 'logo'))
                    }
                  >
                    {selectedLayer === 'logo' ? '缩放中' : '自由缩放'}
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      updateConfig((p) => ({
                        ...p,
                        logo: { ...p.logo, x: 0, y: 0, scale: 1 },
                      }))
                    }
                  >
                    <RotateCcw size={11} /> 重置
                  </button>
                </div>
              </div>
              <div className="field">
                <label>
                  选择阵营（共 {FACTION_LOGOS.length + 1 + customFactions.length} 款 · 自动记忆位置大小）
                </label>
                <select
                  value={config.cardFactionLogo || 'rhodes-default'}
                  onChange={(e) => {
                    const nextKey = e.target.value;
                    let restored = { x: 0, y: 0, scale: 1 };
                    try {
                      const saved = JSON.parse(
                        localStorage.getItem('arknights-card-faction-transforms') || '{}'
                      );
                      if (saved[nextKey]) {
                        restored = {
                          x: Number(saved[nextKey].x) || 0,
                          y: Number(saved[nextKey].y) || 0,
                          scale: Number(saved[nextKey].scale) || 1,
                        };
                      }
                    } catch {
                      // ignore
                    }
                    updateConfig((p) => ({
                      ...p,
                      cardFactionLogo: nextKey,
                      logo: { ...p.logo, ...restored },
                    }));
                  }}
                >
                  <option value="rhodes-default">罗德岛（原版带环字）</option>
                  {customFactions.length > 0 && (
                    <optgroup label="自定义阵营">
                      {customFactions.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="内置阵营">
                    {FACTION_LOGOS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </optgroup>
                  <option value="custom">临时上传图片（进阶里上传）</option>
                </select>
              </div>
              <div className="slider-row">
                <div className="slider-row-head">
                  <span>Logo 缩放</span>
                  <EditableNumber
                    value={Math.round(config.logo.scale * 100)}
                    min={20}
                    max={300}
                    suffix="%"
                    onChange={(v) =>
                      updateConfig(
                        (p) => ({ ...p, logo: { ...p.logo, scale: v / 100 } }),
                        'logoScale'
                      )
                    }
                  />
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.0}
                  step={0.01}
                  value={config.logo.scale}
                  onChange={(e) =>
                    updateConfig(
                      (p) => ({ ...p, logo: { ...p.logo, scale: Number(e.target.value) } }),
                      'logoScale'
                    )
                  }
                />
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>X 偏移</label>
                  <input
                    type="number"
                    value={Math.round(config.logo.x)}
                    onChange={(e) =>
                      updateConfig(
                        (p) => ({ ...p, logo: { ...p.logo, x: Number(e.target.value) || 0 } }),
                        'logoX'
                      )
                    }
                  />
                </div>
                <div className="field">
                  <label>Y 偏移</label>
                  <input
                    type="number"
                    value={Math.round(config.logo.y)}
                    onChange={(e) =>
                      updateConfig(
                        (p) => ({ ...p, logo: { ...p.logo, y: Number(e.target.value) || 0 } }),
                        'logoY'
                      )
                    }
                  />
                </div>
              </div>
            </section>
          )}

          {/* 进阶模块（可折叠） */}
          <section className="section">
            <div
              className="section-title"
              style={{ cursor: 'pointer', userSelect: 'none' }}
              onClick={() => setAdvancedOpen((o) => !o)}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Sliders size={13} />
                进阶自定义（全部文字 / Logo / 水印 / 字体）
              </span>
              {advancedOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </div>

            {advancedOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 4 }}>
                {/* 电脑字体库 */}
                <div className="sub-group">
                  <div className="sub-group-title">
                    <span>字体设置</span>
                    <button className="btn btn-sm" onClick={handleLoadLocalFonts}>
                      读取电脑全部字体 ({pcFonts.length})
                    </button>
                  </div>
                  <div className="field">
                    <label>全局字体（从列表选择）</label>
                    <select
                      value={config.fontFamily}
                      onChange={(e) =>
                        updateConfig((p) => ({ ...p, fontFamily: e.target.value }))
                      }
                    >
                      {!pcFonts.includes(config.fontFamily) && (
                        <option value={config.fontFamily}>{config.fontFamily}</option>
                      )}
                      {pcFonts.map((f) => (
                        <option key={f} value={f} style={{ fontFamily: f }}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 全部固定文字自定义 */}
                <div className="sub-group">
                  <div className="sub-group-title">
                    <span>全部文字内容</span>
                  </div>
                  <div className="field-grid">
                    {templateId === 'ram' && (
                      <>
                        <div className="field">
                          <label>顶部标语 1</label>
                          <input
                            type="text"
                            value={config.topLabel1}
                            onChange={(e) =>
                              updateConfig((p) => ({ ...p, topLabel1: e.target.value }), 'topLabel1')
                            }
                          />
                        </div>
                        <div className="field">
                          <label>顶部标语 2</label>
                          <input
                            type="text"
                            value={config.topLabel2}
                            onChange={(e) =>
                              updateConfig((p) => ({ ...p, topLabel2: e.target.value }), 'topLabel2')
                            }
                          />
                        </div>
                        <div className="field">
                          <label>侧标粗体</label>
                          <input
                            type="text"
                            value={config.sideLabelBold}
                            onChange={(e) =>
                              updateConfig(
                                (p) => ({ ...p, sideLabelBold: e.target.value }),
                                'sideBold'
                              )
                            }
                          />
                        </div>
                        <div className="field">
                          <label>侧标细体</label>
                          <input
                            type="text"
                            value={config.sideLabelLight}
                            onChange={(e) =>
                              updateConfig(
                                (p) => ({ ...p, sideLabelLight: e.target.value }),
                                'sideLight'
                              )
                            }
                          />
                        </div>
                        <div className="field">
                          <label>版权文字</label>
                          <input
                            type="text"
                            value={config.copyrightText}
                            onChange={(e) =>
                              updateConfig(
                                (p) => ({ ...p, copyrightText: e.target.value }),
                                'copyright'
                              )
                            }
                          />
                        </div>
                      </>
                    )}
                    {(templateId === 'ram' || templateId === 'pass1' || templateId === 'pass2') && (
                      <div className="field">
                        <label>阵营文字</label>
                        <input
                          type="text"
                          value={config.factionText}
                          onChange={(e) =>
                            updateConfig(
                              (p) => ({ ...p, factionText: e.target.value }),
                              'factionText'
                            )
                          }
                        />
                      </div>
                    )}
                    {(templateId === 'ram' || templateId === 'card' || templateId === 'pass1' || templateId === 'pass2' || templateId === 'badge' || templateId === 'nameplate') && (
                    <div className="field" style={{ gridColumn: '1 / -1' }}>
                      <label>自定义职业文字</label>
                      <input
                        type="text"
                        value={config.classText}
                        onChange={(e) =>
                          updateConfig((p) => ({ ...p, classText: e.target.value }), 'customClass')
                        }
                      />
                    </div>
                    )}
                  </div>
                </div>

                {/* 正反面 Logo 与背面水印（仅内存条模板） */}
                {templateId === 'ram' && (
                  <>
                {/* 正反面 Logo */}
                <div className="sub-group">
                  <div className="sub-group-title">
                    <span>正反面 Logo</span>
                    <button
                      className="btn btn-sm"
                      onClick={() =>
                        updateConfig((p) => ({
                          ...p,
                          logo: { ...p.logo, x: 0, y: 0, scale: 1, rotation: 0 },
                        }))
                      }
                    >
                      重置位置
                    </button>
                  </div>
                  <div className="mode-pills" style={{ width: '100%' }}>
                    {(
                      [
                        ['default', '默认方舟'],
                        ['image', '自定义图片'],
                        ['text', '自定义文字'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        className={`mode-pill ${config.logo.mode === m ? 'active' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() =>
                          updateConfig((p) => ({ ...p, logo: { ...p.logo, mode: m } }))
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {config.logo.mode === 'image' && (
                    <>
                      <div
                        className="dropzone"
                        onClick={() => customLogoInputRef.current?.click()}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const f = e.dataTransfer.files?.[0];
                          if (f) handleCustomLogoUpload(f);
                        }}
                      >
                        {customLogoFileName}
                        <input
                          ref={customLogoInputRef}
                          type="file"
                          accept="image/*,.svg"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleCustomLogoUpload(f);
                            e.target.value = '';
                          }}
                        />
                      </div>
                      <div className="toggle-row">
                        <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                          按 Logo 黑白开关染色
                        </span>
                        <input
                          type="checkbox"
                          checked={config.logo.tintImage}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              logo: { ...p.logo, tintImage: e.target.checked },
                            }))
                          }
                        />
                      </div>
                    </>
                  )}

                  {config.logo.mode === 'text' && (
                    <div className="field-grid">
                      <div className="field">
                        <label>Logo 文字</label>
                        <input
                          type="text"
                          value={config.logo.text}
                          onChange={(e) =>
                            updateConfig(
                              (p) => ({ ...p, logo: { ...p.logo, text: e.target.value } }),
                              'logoText'
                            )
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Logo 字体</label>
                        <select
                          value={config.logo.fontFamily}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              logo: { ...p.logo, fontFamily: e.target.value },
                            }))
                          }
                        >
                          {!pcFonts.includes(config.logo.fontFamily) && (
                            <option value={config.logo.fontFamily}>{config.logo.fontFamily}</option>
                          )}
                          {pcFonts.map((f) => (
                            <option key={f} value={f} style={{ fontFamily: f }}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="slider-row">
                    <div className="slider-row-head">
                      <span>Logo 缩放</span>
                      <EditableNumber
                        value={Math.round(config.logo.scale * 100)}
                        min={20}
                        max={250}
                        suffix="%"
                        onChange={(v) =>
                          updateConfig(
                            (p) => ({ ...p, logo: { ...p.logo, scale: v / 100 } }),
                            'logoScale'
                          )
                        }
                      />
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={2.5}
                      step={0.01}
                      value={config.logo.scale}
                      onChange={(e) =>
                        updateConfig(
                          (p) => ({ ...p, logo: { ...p.logo, scale: Number(e.target.value) } }),
                          'logoScale'
                        )
                      }
                    />
                  </div>
                  <div className="field-grid">
                    <div className="field">
                      <label>X 偏移</label>
                      <input
                        type="number"
                        value={config.logo.x}
                        onChange={(e) =>
                          updateConfig(
                            (p) => ({ ...p, logo: { ...p.logo, x: Number(e.target.value) || 0 } }),
                            'logoX'
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Y 偏移</label>
                      <input
                        type="number"
                        value={config.logo.y}
                        onChange={(e) =>
                          updateConfig(
                            (p) => ({ ...p, logo: { ...p.logo, y: Number(e.target.value) || 0 } }),
                            'logoY'
                          )
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* 背面水印（剪切蒙版） */}
                <div className="sub-group">
                  <div className="sub-group-title">
                    <span>背面水印（剪切蒙版）</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className={`btn btn-sm ${selectedLayer === 'watermark' ? 'btn-primary' : ''}`}
                        onClick={() =>
                          setSelectedLayer((s) => (s === 'watermark' ? 'none' : 'watermark'))
                        }
                      >
                        {selectedLayer === 'watermark' ? '缩放中' : '自由缩放'}
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() =>
                          updateConfig((p) => ({
                            ...p,
                            watermark: {
                              ...p.watermark,
                              color: '#ffffff',
                              x: 0,
                              y: 0,
                              scale: 1,
                              letterSpacing: 6,
                              opacity: 0.6,
                              hatched: true,
                              outline: false,
                              stripeSpacing: 10,
                              stripeWidth: 3.5,
                            },
                          }))
                        }
                      >
                        重置
                      </button>
                    </div>
                  </div>
                  <div className="field-grid">
                    <div className="field">
                      <label>水印文字</label>
                      <input
                        type="text"
                        value={config.watermark.text}
                        onChange={(e) =>
                          updateConfig(
                            (p) => ({
                              ...p,
                              watermark: { ...p.watermark, text: e.target.value },
                            }),
                            'wmText'
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label>水印字体</label>
                      <select
                        value={config.watermark.fontFamily}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            watermark: { ...p.watermark, fontFamily: e.target.value },
                          }))
                        }
                      >
                        {!pcFonts.includes(config.watermark.fontFamily) && (
                          <option value={config.watermark.fontFamily}>
                            {config.watermark.fontFamily}
                          </option>
                        )}
                        {pcFonts.map((f) => (
                          <option key={f} value={f} style={{ fontFamily: f }}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="toggle-row">
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>水印颜色</span>
                    <div className="mode-pills">
                      <button
                        className={`mode-pill ${config.watermark.color === '#ffffff' ? 'active' : ''}`}
                        onClick={() =>
                          updateConfig((p) => ({
                            ...p,
                            watermark: { ...p.watermark, color: '#ffffff' },
                          }))
                        }
                      >
                        白色
                      </button>
                      <button
                        className={`mode-pill ${config.watermark.color === '#000000' ? 'active' : ''}`}
                        onClick={() =>
                          updateConfig((p) => ({
                            ...p,
                            watermark: { ...p.watermark, color: '#000000' },
                          }))
                        }
                      >
                        黑色
                      </button>
                    </div>
                  </div>
                  <div className="toggle-row">
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>斜纹填充</span>
                    <input
                      type="checkbox"
                      checked={config.watermark.hatched}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          watermark: { ...p.watermark, hatched: e.target.checked },
                        }))
                      }
                    />
                  </div>
                  {config.watermark.hatched && (
                    <>
                      <div className="toggle-row">
                        <span style={{ fontSize: 11, color: 'var(--muted)' }}>文字外描边</span>
                        <input
                          type="checkbox"
                          checked={config.watermark.outline}
                          onChange={(e) =>
                            updateConfig((p) => ({
                              ...p,
                              watermark: { ...p.watermark, outline: e.target.checked },
                            }))
                          }
                        />
                      </div>
                      <div className="slider-row">
                        <div className="slider-row-head">
                          <span>条纹间距</span>
                          <EditableNumber
                            value={config.watermark.stripeSpacing}
                            min={5}
                            max={24}
                            suffix="px"
                            onChange={(v) =>
                              updateConfig(
                                (p) => ({
                                  ...p,
                                  watermark: { ...p.watermark, stripeSpacing: v },
                                }),
                                'wmStripeSpacing'
                              )
                            }
                          />
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={24}
                          step={1}
                          value={config.watermark.stripeSpacing}
                          onChange={(e) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                watermark: {
                                  ...p.watermark,
                                  stripeSpacing: Number(e.target.value),
                                },
                              }),
                              'wmStripeSpacing'
                            )
                          }
                        />
                      </div>
                      <div className="slider-row">
                        <div className="slider-row-head">
                          <span>条纹粗细</span>
                          <EditableNumber
                            value={config.watermark.stripeWidth}
                            min={1}
                            max={10}
                            step={0.5}
                            decimals={1}
                            suffix="px"
                            onChange={(v) =>
                              updateConfig(
                                (p) => ({
                                  ...p,
                                  watermark: { ...p.watermark, stripeWidth: v },
                                }),
                                'wmStripeWidth'
                              )
                            }
                          />
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          step={0.5}
                          value={config.watermark.stripeWidth}
                          onChange={(e) =>
                            updateConfig(
                              (p) => ({
                                ...p,
                                watermark: {
                                  ...p.watermark,
                                  stripeWidth: Number(e.target.value),
                                },
                              }),
                              'wmStripeWidth'
                            )
                          }
                        />
                      </div>
                    </>
                  )}
                  <div className="toggle-row">
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>水平镜像（原版风格）</span>
                    <input
                      type="checkbox"
                      checked={config.watermark.mirror}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          watermark: { ...p.watermark, mirror: e.target.checked },
                        }))
                      }
                    />
                  </div>
                  <div className="slider-row">
                    <div className="slider-row-head">
                      <span>水印缩放</span>
                      <EditableNumber
                        value={Math.round(config.watermark.scale * 100)}
                        min={20}
                        max={300}
                        suffix="%"
                        onChange={(v) =>
                          updateConfig(
                            (p) => ({ ...p, watermark: { ...p.watermark, scale: v / 100 } }),
                            'wmScale'
                          )
                        }
                      />
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.01}
                      value={config.watermark.scale}
                      onChange={(e) =>
                        updateConfig(
                          (p) => ({
                            ...p,
                            watermark: { ...p.watermark, scale: Number(e.target.value) },
                          }),
                          'wmScale'
                        )
                      }
                    />
                  </div>
                  <div className="slider-row">
                    <div className="slider-row-head">
                      <span>水印不透明度</span>
                      <EditableNumber
                        value={Math.round(config.watermark.opacity * 100)}
                        min={0}
                        max={100}
                        suffix="%"
                        onChange={(v) =>
                          updateConfig(
                            (p) => ({ ...p, watermark: { ...p.watermark, opacity: v / 100 } }),
                            'wmOpacity'
                          )
                        }
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={config.watermark.opacity}
                      onChange={(e) =>
                        updateConfig(
                          (p) => ({
                            ...p,
                            watermark: { ...p.watermark, opacity: Number(e.target.value) },
                          }),
                          'wmOpacity'
                        )
                      }
                    />
                  </div>
                  <div className="field-grid">
                    <div className="field">
                      <label>X 偏移</label>
                      <input
                        type="number"
                        value={config.watermark.x}
                        onChange={(e) =>
                          updateConfig(
                            (p) => ({
                              ...p,
                              watermark: { ...p.watermark, x: Number(e.target.value) || 0 },
                            }),
                            'wmX'
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Y 偏移</label>
                      <input
                        type="number"
                        value={config.watermark.y}
                        onChange={(e) =>
                          updateConfig(
                            (p) => ({
                              ...p,
                              watermark: { ...p.watermark, y: Number(e.target.value) || 0 },
                            }),
                            'wmY'
                          )
                        }
                      />
                    </div>
                  </div>
                </div>
                  </>
                )}
              </div>
            )}
          </section>
            </>
          )}
        </aside>

        <main className="preview-area">
          <div className="tabs-bar">
            <div className="tabs">
              <button
                className={`tab-btn ${activeTab === 'cards' ? 'active' : ''}`}
                onClick={() => setActiveTab('cards')}
              >
                正面 & 背面
              </button>
              <button
                className={`tab-btn ${activeTab === 'promo' ? 'active' : ''}`}
                onClick={() => setActiveTab('promo')}
              >
                宣传图预览
              </button>
              <button
                className={`tab-btn ${activeTab === '3d' ? 'active' : ''}`}
                onClick={() => setActiveTab('3d')}
              >
                3D 亚克力
              </button>
              <button
                className={`tab-btn ${activeTab === 'layers' ? 'active' : ''}`}
                onClick={() => setActiveTab('layers')}
              >
                印刷 {templateId === 'card' || templateId === 'nameplate' || templateId === 'hangtag' ? '3' : templateId === 'badge' || templateId === 'floppy' || templateId === 'skinpass' ? '4' : templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite' ? '6' : '5'} 层检查
              </button>
              <button
                className={`tab-btn ${activeTab === 'cutout' ? 'active' : ''}`}
                onClick={() => setActiveTab('cutout')}
                title="专用钢笔抠图工作台：裁切重采样、分离主人物与背景层，一键应用至精二/终末地或导出双层 PSD"
              >
                <PenTool size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
                抠图工作台
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {activeTab === 'cards' && (
                <div className="mode-pills">
                  <button
                    className={`mode-pill ${selectedLayer === 'none' ? 'active' : ''}`}
                    onClick={() => setSelectedLayer('none')}
                  >
                    缩放模板
                  </button>
                  <button
                    className={`mode-pill ${selectedLayer === 'front' ? 'active' : ''}`}
                    onClick={() => setSelectedLayer('front')}
                  >
                    选中正面立绘
                  </button>
                  {(templateId === 'ram' || templateId === 'card' || templateId === 'nameplate' || templateId === 'floppy' || templateId === 'skinpass') && (
                    <button
                      className={`mode-pill ${selectedLayer === 'back' ? 'active' : ''}`}
                      onClick={() => setSelectedLayer('back')}
                    >
                      {templateId === 'floppy' ? '选中背景立绘' : '选中背面立绘'}
                    </button>
                  )}
                  {(templateId === 'pass2' || templateId === 'as25') && (
                    <button
                      className={`mode-pill ${selectedLayer === 'back' ? 'active' : ''}`}
                      onClick={() => setSelectedLayer('back')}
                    >
                      {templateId === 'as25' ? '选中背面徽标' : '选中背面三行文字'}
                    </button>
                  )}
                  {templateId === 'ram' && (
                    <button
                      className={`mode-pill ${selectedLayer === 'watermark' ? 'active' : ''}`}
                      onClick={() => setSelectedLayer('watermark')}
                    >
                      选中背面水印
                    </button>
                  )}
                  {(templateId === 'card' || templateId === 'pass1' || templateId === 'elite' || templateId === 'nameplate' || templateId === 'floppy' || templateId === 'hangtag' || templateId === 'skinpass') && (
                    <button
                      className={`mode-pill ${selectedLayer === 'logo' ? 'active' : ''}`}
                      onClick={() => setSelectedLayer('logo')}
                    >
                      {templateId === 'hangtag' || templateId === 'skinpass' ? '选中品牌 Logo' : '选中阵营 Logo'}
                    </button>
                  )}
                  <button
                    className={`mode-pill ${showRulers ? 'active' : ''}`}
                    title="显示/隐藏标尺与基准线（从顶/左侧标尺拖出基准线，拖动元素自动吸附）"
                    onClick={() => setShowRulers((v) => !v)}
                  >
                    标尺/基准线
                  </button>
                  {(guidesByCanvas.front.length > 0 || guidesByCanvas.back.length > 0) && (
                    <button
                      className="mode-pill"
                      title="清除正背面画布上的所有基准线"
                      onClick={() =>
                        setGuidesByCanvas((prev) => ({ ...prev, front: [], back: [] }))
                      }
                    >
                      清除基准线
                    </button>
                  )}
                </div>
              )}
              {activeTab === 'promo' && (
                <div className="promo-bg-picker">
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>宣传图底色</span>
                  <HexColorInput
                    compact
                    title="宣传图底色"
                    value={config.promoBgColor}
                    onChange={(hex) =>
                      updateConfig((p) => ({ ...p, promoBgColor: hex }), 'promoBgColor')
                    }
                  />
                  <button
                    className="btn btn-sm"
                    onClick={() => updateConfig((p) => ({ ...p, promoBgColor: '#282828' }))}
                  >
                    重置
                  </button>
                </div>
              )}
              <div className="hint-text">
                {activeTab === 'cards'
                  ? selectedLayer === 'none'
                    ? 'Alt+滚轮缩放 · Ctrl+滚轮左右移 · 滚轮/空格拖动 · 点击卡面选中'
                    : selectedLayer === 'logo'
                      ? `已选中${templateId === 'hangtag' || templateId === 'skinpass' ? '品牌' : '阵营'} Logo：在${templateId === 'elite' || templateId === 'floppy' || templateId === 'hangtag' ? '背面' : '正面'}画布拖拽移动 / 滚轮缩放（Esc 退出）`
                      : selectedLayer === 'watermark'
                        ? '已选中背面水印：在背面画布拖拽移动 / 滚轮缩放（Esc 退出）'
                      : selectedLayer === 'back' && templateId === 'pass2'
                        ? '已选中背面三行文字：在背面画布拖拽移动 / 滚轮缩放（Esc 退出）'
                      : selectedLayer === 'back' && templateId === 'as25'
                        ? '已选中背面徽标：在背面画布拖拽移动 / 滚轮缩放（Esc 退出）'
                      : selectedLayer === 'back' && templateId === 'floppy'
                        ? '已选中背景立绘（立绘 2）：在正面画布拖拽移动 / 滚轮缩放（Esc 退出）'
                        : `已选中${selectedLayer === 'front' ? '正面' : '背面'}立绘：拖拽移动 / 滚轮缩放（Alt+滚轮缩放视图，Esc 退出）`
                  : activeTab === 'promo'
                    ? `宣传图：${templateId === 'card' ? '1983 × 2551' : templateId === 'nameplate' ? '2117 × 2740' : templateId === 'floppy' ? '4441 × 2315' : templateId === 'hangtag' ? '4205 × 2457' : templateId === 'badge' ? '2740 × 2150' : templateId === 'pass1' || templateId === 'pass2' || templateId === 'endfield' || templateId === 'elite' || templateId === 'as25' || templateId === 'skinpass' ? '2551 × 2457' : '2409 × 2929'} px · Alt+滚轮缩放 · Ctrl+滚轮左右移`
                    : `印刷 PSD：${cardWidth()} × ${cardHeight()} px · Alt+滚轮缩放 · Ctrl+滚轮左右移`}
              </div>
              <div className="zoom-controls">
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    setCamera((c) => ({
                      ...c,
                      scale: Math.max(0.15, c.scale * 0.85),
                    }))
                  }
                >
                  -
                </button>
                <span ref={zoomReadoutRef} className="zoom-readout">
                  {Math.round(cameraRef.current.scale * 100)}%
                </span>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    setCamera((c) => ({
                      ...c,
                      scale: Math.min(4.0, c.scale * 1.15),
                    }))
                  }
                >
                  +
                </button>
                <button className="btn btn-sm" onClick={resetCameraToFit}>
                  适应
                </button>
              </div>
            </div>
          </div>

          {activeTab === 'cutout' ? (
            <TabErrorBoundary label="抠图工作台">
              <CutoutStudioView
                canvasW={cardWidth()}
                canvasH={cardHeight()}
                templateLabel={getTemplate(templateId).label}
                supportsBgLayer={templateId === 'pass2' || templateId === 'endfield' || templateId === 'as25' || templateId === 'skinpass'}
                templateOverlayLayers={cutoutRefLayers}
                showToast={showToast}
                onApplyToTemplate={async ({ characterDataUrl, backgroundDataUrl, fileName, includeBackground }) => {
                  const charImg = await loadImage(characterDataUrl);
                  const bgImg = includeBackground ? await loadImage(backgroundDataUrl) : null;
                  setAssets((prev) =>
                    prev
                      ? {
                          ...prev,
                          frontSource: charImg,
                          ...(bgImg ? { pass2BgSource: bgImg } : {}),
                        }
                      : prev
                  );
                  setFrontFileName(`${fileName}（抠图人物）`);
                  if (bgImg) {
                    setPass2BgFileName(`${fileName}（完整背景）`);
                  }
                  updateConfig((p) => ({
                    ...p,
                    frontImage: {
                      ...p.frontImage,
                      x: 0,
                      y: 0,
                      scale: 1,
                      mask: { ...DEFAULT_PORTRAIT_MASK },
                    },
                  }));
                  setActiveTab('cards');
                  showToast(
                    includeBackground
                      ? `已将「${fileName}」人物抠图 + 完整背景应用至「${getTemplate(templateId).label}」`
                      : `已将「${fileName}」人物抠图应用至正面立绘`
                  );
                }}
              />
            </TabErrorBoundary>
          ) : activeTab === '3d' && assets ? (
            <TabErrorBoundary label="3D 亚克力">
              <Acrylic3DView
                key={`${templateId}-${templateId === 'nameplate' ? String(config.nameplateHasHole !== false) : 'std'}`}
                config={effectiveConfig}
                assets={assets}
                showToast={showToast}
                templateId={templateId}
                theme={theme}
                externalTemplate={activeExternalTemplate}
                externalState={activeExternalState}
              />
            </TabErrorBoundary>
          ) : (
            <div
              ref={stageRef}
              className={`stage ${spacePressed ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
            onPointerDown={(e) => {
              if (spacePressed || e.button === 1) {
                e.preventDefault();
                panStateRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
                setIsPanning(true);
                e.currentTarget.setPointerCapture(e.pointerId);
                return;
              }
              if (selectedLayer !== 'none') setSelectedLayer('none');
            }}
            onPointerMove={(e) => {
              if (!panStateRef.current.active) return;
              const dx = e.clientX - panStateRef.current.lastX;
              const dy = e.clientY - panStateRef.current.lastY;
              panStateRef.current.lastX = e.clientX;
              panStateRef.current.lastY = e.clientY;
              setCamera((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
            }}
            onPointerUp={(e) => {
              if (panStateRef.current.active) {
                panStateRef.current.active = false;
                setIsPanning(false);
                scheduleCameraIdleRestore();
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }
            }}
          >
            <div
              ref={stageWorldRef}
              className="stage-world"
              style={{
                transform: `translate3d(${cameraRef.current.x}px, ${cameraRef.current.y}px, 0) scale(${cameraRef.current.scale})`,
              }}
            >
              {activeTab === 'cards' && (
                <>
                  <div className="card-frame">
                    <div className="card-label" style={{ marginBottom: showRulers ? 22 : undefined }}>
                      正面预览 · 立绘 {Math.round(config.frontImage.scale * 100)}%{' '}
                      <span className={selectedLayer === 'front' ? 'tag-selected' : 'tag-idle'}>
                        {selectedLayer === 'front' ? '已选中（可四角边缘缩放/拖拽）' : '点击选中立绘'}
                      </span>
                    </div>
                    <div style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
                      <canvas
                        ref={frontCanvasRef}
                        width={cardWidth()}
                        height={cardHeight()}
                        className={`checkerboard interactive-canvas ${
                          spacePressed
                            ? 'canvas-pan-override'
                            : selectedLayer === 'front'
                              ? 'canvas-selected'
                              : 'canvas-unselected'
                        }`}
                        {...attachDragHandlers('front')}
                      />
                      <CanvasGuidesOverlay
                        canvasW={cardWidth()}
                        canvasH={cardHeight()}
                        guides={guidesByCanvas.front}
                        onChangeGuides={(next) =>
                          setGuidesByCanvas((prev) => ({ ...prev, front: next }))
                        }
                        showRulers={showRulers}
                        activeSnapIds={activeSnap?.canvas === 'front' ? activeSnap : undefined}
                      />
                      {(() => {
                        const spec = getTransformBoxSpec('front');
                        if (!spec) return null;
                        return (
                          <LogoTransformBox
                            canvasW={cardWidth()}
                            canvasH={cardHeight()}
                            baseCx={spec.baseCx}
                            baseCy={spec.baseCy}
                            baseW={spec.baseW}
                            baseH={spec.baseH}
                            x={spec.x}
                            y={spec.y}
                            scale={spec.scale}
                            guides={guidesByCanvas.front}
                            onChange={spec.onChange}
                            onSnapChange={(s) =>
                              setActiveSnap(s.h || s.v ? { canvas: 'front', ...s } : null)
                            }
                          />
                        );
                      })()}
                    </div>
                  </div>
                  <div className="card-frame">
                    <div className="card-label" style={{ marginBottom: showRulers ? 22 : undefined }}>
                      {templateId === 'pass1' ? (
                        <>背面预览</>
                      ) : templateId === 'as25' ? (
                        <>
                          背面预览 · 徽标 {Math.round((config.as25BackBadge?.scale ?? 1) * 100)}%{' '}
                          <span className={selectedLayer === 'back' ? 'tag-selected' : 'tag-idle'}>
                            {selectedLayer === 'back' ? '已选中（可四角边缘缩放/拖拽）' : '点击选中背面徽标'}
                          </span>
                        </>
                      ) : templateId === 'pass2' ? (
                        <>
                          背面预览 · 三行文字 {Math.round((config.pass2BackText?.scale ?? 1) * 100)}%{' '}
                          <span className={selectedLayer === 'back' ? 'tag-selected' : 'tag-idle'}>
                            {selectedLayer === 'back' ? '已选中（可拖拽/滚轮缩放）' : '点击选中三行文字'}
                          </span>
                        </>
                      ) : (
                        <>
                          背面预览 ·{' '}
                          {selectedLayer === 'watermark' && templateId === 'ram'
                            ? `水印 ${Math.round(config.watermark.scale * 100)}%`
                            : `立绘 ${Math.round(config.backImage.scale * 100)}%`}{' '}
                          <span
                            className={
                              selectedLayer === 'back' || (selectedLayer === 'watermark' && templateId === 'ram')
                                ? 'tag-selected'
                                : 'tag-idle'
                            }
                          >
                            {selectedLayer === 'watermark' && templateId === 'ram'
                              ? '水印已选中（可拖拽/滚轮缩放）'
                              : selectedLayer === 'back'
                                ? '立绘已选中（可拖拽/滚轮缩放）'
                                : '点击选中立绘'}
                          </span>
                        </>
                      )}
                    </div>
                    <div style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
                      <canvas
                        ref={backCanvasRef}
                        width={cardWidth()}
                        height={cardHeight()}
                        className={`checkerboard interactive-canvas ${
                          spacePressed
                            ? 'canvas-pan-override'
                            : selectedLayer === 'back' || selectedLayer === 'watermark'
                              ? 'canvas-selected'
                              : 'canvas-unselected'
                        }`}
                        {...attachDragHandlers('back')}
                      />
                      <CanvasGuidesOverlay
                        canvasW={cardWidth()}
                        canvasH={cardHeight()}
                        guides={guidesByCanvas.back}
                        onChangeGuides={(next) =>
                          setGuidesByCanvas((prev) => ({ ...prev, back: next }))
                        }
                        showRulers={showRulers}
                        activeSnapIds={activeSnap?.canvas === 'back' ? activeSnap : undefined}
                      />
                      {(() => {
                        const spec = getTransformBoxSpec('back');
                        if (!spec) return null;
                        return (
                          <LogoTransformBox
                            canvasW={cardWidth()}
                            canvasH={cardHeight()}
                            baseCx={spec.baseCx}
                            baseCy={spec.baseCy}
                            baseW={spec.baseW}
                            baseH={spec.baseH}
                            x={spec.x}
                            y={spec.y}
                            scale={spec.scale}
                            guides={guidesByCanvas.back}
                            onChange={spec.onChange}
                            onSnapChange={(s) =>
                              setActiveSnap(s.h || s.v ? { canvas: 'back', ...s } : null)
                            }
                          />
                        );
                      })()}
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'promo' && (
                <div style={{ position: 'relative', display: 'inline-block', lineHeight: 0, marginTop: showRulers ? 18 : 0, marginLeft: showRulers ? 18 : 0 }}>
                  <canvas
                    ref={promoCanvasRef}
                    width={templateId === 'card' ? 1983 : templateId === 'nameplate' ? 2117 : templateId === 'floppy' ? 4441 : templateId === 'hangtag' ? 4205 : templateId === 'badge' ? 2740 : templateId === 'pass1' || templateId === 'pass2' || templateId === 'endfield' || templateId === 'elite' || templateId === 'as25' || templateId === 'skinpass' ? 2551 : 2409}
                    height={templateId === 'card' ? 2551 : templateId === 'nameplate' ? 2740 : templateId === 'floppy' ? 2315 : templateId === 'hangtag' ? 2457 : templateId === 'badge' ? 2150 : templateId === 'pass1' || templateId === 'pass2' || templateId === 'endfield' || templateId === 'elite' || templateId === 'as25' || templateId === 'skinpass' ? 2457 : 2929}
                    className="promo-canvas"
                  />
                  <CanvasGuidesOverlay
                    canvasW={promoCanvasRef.current?.width || 2409}
                    canvasH={promoCanvasRef.current?.height || 2929}
                    guides={guidesByCanvas.promo}
                    onChangeGuides={(next) =>
                      setGuidesByCanvas((prev) => ({ ...prev, promo: next }))
                    }
                    showRulers={showRulers}
                  />
                </div>
              )}

              {activeTab === 'layers' && (
                <>
                  <div style={{ position: 'relative', display: 'inline-block', lineHeight: 0, marginTop: showRulers ? 18 : 0, marginLeft: showRulers ? 18 : 0 }}>
                    <canvas
                      ref={layersCanvasRef}
                      width={cardWidth()}
                      height={cardHeight()}
                      style={{ cursor: spacePressed ? 'inherit' : 'default' }}
                      className="checkerboard interactive-canvas"
                    />
                    <CanvasGuidesOverlay
                      canvasW={cardWidth()}
                      canvasH={cardHeight()}
                      guides={guidesByCanvas.layers}
                      onChangeGuides={(next) =>
                        setGuidesByCanvas((prev) => ({ ...prev, layers: next }))
                      }
                      showRulers={showRulers}
                    />
                  </div>
                  <div className="layer-checklist" onPointerDown={(e) => e.stopPropagation()}>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>印刷 PSD 图层顺序</div>
                    {templateId === 'hangtag'
                      ? (
                          [
                            ['textWhite', '文字层'],
                            ['character', '人物层'],
                            ['back', '背面（已镜像）'],
                          ] as const
                        ).map(([key, label]) => (
                          <label key={key} className="layer-item">
                            <span>{label}</span>
                            <input
                              type="checkbox"
                              checked={visibleLayers[key]}
                              onChange={(e) =>
                                setVisibleLayers((p) => ({ ...p, [key]: e.target.checked }))
                              }
                            />
                          </label>
                        ))
                      : templateId === 'floppy'
                      ? (
                          [
                            ['character', '文字人物层'],
                            ['textColor', '背景层'],
                            ['back', '背面（已镜像）'],
                            ['whiteInkBack', '背面白墨'],
                          ] as const
                        ).map(([key, label]) => (
                          <label key={key} className="layer-item">
                            <span>{label}</span>
                            <input
                              type="checkbox"
                              checked={visibleLayers[key]}
                              onChange={(e) =>
                                setVisibleLayers((p) => ({ ...p, [key]: e.target.checked }))
                              }
                            />
                          </label>
                        ))
                      : templateId === 'nameplate'
                      ? (
                          [
                            ['character', '文字人物层'],
                            ['textColor', '背景层'],
                            ['back', '背面（已镜像）'],
                          ] as const
                        ).map(([key, label]) => (
                          <label key={key} className="layer-item">
                            <span>{label}</span>
                            <input
                              type="checkbox"
                              checked={visibleLayers[key]}
                              onChange={(e) =>
                                setVisibleLayers((p) => ({ ...p, [key]: e.target.checked }))
                              }
                            />
                          </label>
                        ))
                      : templateId === 'card'
                      ? (
                          [
                            ['textWhite', '文字层'],
                            ['character', '人物层'],
                            ['back', '背面（已镜像）'],
                          ] as const
                        ).map(([key, label]) => (
                          <label key={key} className="layer-item">
                            <span>{label}</span>
                            <input
                              type="checkbox"
                              checked={visibleLayers[key]}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setVisibleLayers((p) =>
                                  key === 'character'
                                    ? { ...p, character: checked, textColor: checked }
                                    : { ...p, [key]: checked }
                                );
                              }}
                            />
                          </label>
                        ))
                      : templateId === 'badge' || templateId === 'skinpass'
                        ? (
                            [
                              ['textWhite', '文字层-白'],
                              ['textColor', '文字层-彩'],
                              ['character', '人物层'],
                              ['back', '背面（已镜像）'],
                            ] as const
                          ).map(([key, label]) => (
                            <label key={key} className="layer-item">
                              <span>{label}</span>
                              <input
                                type="checkbox"
                                checked={visibleLayers[key]}
                                onChange={(e) =>
                                  setVisibleLayers((p) => ({ ...p, [key]: e.target.checked }))
                                }
                              />
                            </label>
                          ))
                        : templateId === 'pass1' || templateId === 'pass2' || templateId === 'elite'
                        ? (
                            [
                              ['textOverlay', '文字层（含渐变透色）'],
                              ['textWhite', '文字层-白'],
                              ['textColor', '文字层-彩'],
                              ['character', '人物层'],
                              ['back', '背面（已镜像）'],
                              ['whiteInkBack', '背面白墨（纯黑 Alpha）'],
                            ] as const
                          ).map(([key, label]) => (
                            <label key={key} className="layer-item">
                              <span>{label}</span>
                              <input
                                type="checkbox"
                                checked={visibleLayers[key]}
                                onChange={(e) =>
                                  setVisibleLayers((p) => ({ ...p, [key]: e.target.checked }))
                                }
                              />
                            </label>
                          ))
                        : (
                            [
                              ['textWhite', '文字层-白'],
                              ['textColor', '文字层-彩'],
                              ['character', '人物层'],
                              ['back', '背面（已镜像）'],
                              ['whiteInkBack', '背面白墨（纯黑 Alpha）'],
                            ] as const
                          ).map(([key, label]) => (
                            <label key={key} className="layer-item">
                              <span>{label}</span>
                              <input
                                type="checkbox"
                                checked={visibleLayers[key]}
                                onChange={(e) =>
                                  setVisibleLayers((p) => ({ ...p, [key]: e.target.checked }))
                                }
                              />
                            </label>
                          ))}
                  </div>
                </>
              )}
            </div>
          </div>
          )}
        </main>
      </div>

      <CustomLibraryModal
        open={libraryModal.open}
        initialTab={libraryModal.tab}
        initialClass={config.classText}
        classes={ARKNIGHTS_CLASSES}
        customSubClasses={customSubClasses}
        customRegions={customRegions}
        customFactions={customFactions}
        onClose={() => setLibraryModal((m) => ({ ...m, open: false }))}
        onAddSubClass={handleAddCustomSubClass}
        onDeleteSubClass={handleDeleteCustomSubClass}
        onAddRegion={handleAddCustomRegion}
        onDeleteRegion={handleDeleteCustomRegion}
        onAddFaction={handleAddCustomFaction}
        onDeleteFaction={handleDeleteCustomFaction}
        showToast={showToast}
      />

      <PenMaskModal
        open={penMaskState.open}
        canvasW={cardWidth()}
        canvasH={cardHeight()}
        defaultFrameRect={penMaskState.defaultFrameRect}
        bgCanvas={penMaskState.bgCanvas}
        portraitCanvas={penMaskState.portraitCanvas}
        initialMask={
          config.frontImage.mask ?? {
            ...DEFAULT_PORTRAIT_MASK,
            baseMode: templateId === 'nameplate' ? 'frame' : 'full',
          }
        }
        onApply={(nextMask: PortraitMaskConfig) => {
          updateConfig((p) => ({
            ...p,
            frontImage: { ...p.frontImage, mask: nextMask },
          }));
          setPenMaskState((s) => ({ ...s, open: false }));
          showToast(
            nextMask.enabled
              ? `已应用钢笔蒙版（共 ${nextMask.shapes.length} 条布尔路径）`
              : '已关闭钢笔蒙版'
          );
        }}
        onClose={() => setPenMaskState((s) => ({ ...s, open: false }))}
      />

      <TemplateManagerModal
        open={templateManagerOpen}
        onClose={() => setTemplateManagerOpen(false)}
        templates={externalTemplates}
        activeTemplateId={templateId}
        onSelectTemplate={(id: ExternalTemplateId) => {
          setTemplateId(id);
          setSelectedLayer('none');
          setSelectedExtSlotId(null);
        }}
        onImportFiles={async (files) => {
          const arr = Array.from(files);
          let last: LoadedExternalTemplate | null = null;
          for (const f of arr) {
            const bytes = new Uint8Array(await f.arrayBuffer());
            last = await installAkmtZip(bytes, true);
          }
          setExternalTemplates(listLoadedExternalTemplates());
          if (last) {
            setTemplateId(last.id);
            setActiveTab('cards');
            showToast(`已导入模板「${last.manifest.meta.name}」`);
          }
        }}
        onDeleteTemplate={async (id) => {
          await removeExternalTemplate(id);
          setExternalTemplates(listLoadedExternalTemplates());
          if (templateId === id) setTemplateId('ram');
          showToast('已删除外部模板');
        }}
        onExportTemplate={(tpl) => {
          const copy = new Uint8Array(tpl.rawZipBytes.byteLength);
          copy.set(tpl.rawZipBytes);
          downloadBlob(
            new Blob([copy], { type: 'application/octet-stream' }),
            `${tpl.manifest.meta.name}.akmt`
          );
          showToast(`已导出 ${tpl.manifest.meta.name}.akmt`);
        }}
      />

      <footer className="app-statusbar">
        <div className="app-statusbar-group">
          <span className="app-statusbar-dot" />
          <span>
            当前模板：<strong>{getTemplate(templateId).label}</strong>
          </span>
          <span>·</span>
          <span>
            {cardWidth()} × {cardHeight()} px · 600 DPI · {getTemplate(templateId).thicknessMm} mm 亚克力
          </span>
        </div>
        <div className="app-statusbar-group">
          <span>Alt + 滚轮 缩放</span>
          <span>·</span>
          <span>Ctrl / Shift + 滚轮 左右平移</span>
          <span>·</span>
          <span>空格 + 拖动 平移画布</span>
          <span>·</span>
          <span>拖标尺 拉参考线</span>
        </div>
        <div className="app-statusbar-group">
          <span ref={statusZoomRef}>视图 {Math.round(cameraRef.current.scale * 100)}%</span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '1px 7px', fontSize: 10 }}
            onClick={resetCameraToFit}
          >
            适应画布
          </button>
        </div>
      </footer>

      {toast && <div className="status-toast">{toast}</div>}
    </div>
  );
}
