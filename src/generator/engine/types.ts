import { TEMPLATES, TemplateId, AnyTemplateId, ExternalTemplateId, getTemplate, isExternalTemplateId } from './templates';
import { DEFAULT_PORTRAIT_MASK, PortraitMaskConfig } from './maskEngine';

export const CARD_DPI = 600;

/**
 * Canvas size for the CURRENTLY ACTIVE template.
 */
export function cardWidth(): number {
  return getTemplate().width;
}

export function cardHeight(): number {
  return getTemplate().height;
}

// Kept for call sites that still import the constants directly; they are
// re-evaluated per module load and only used in the RAM template path.
export const CARD_WIDTH = TEMPLATES.ram.width;
export const CARD_HEIGHT = TEMPLATES.ram.height;

export type { TemplateId, AnyTemplateId, ExternalTemplateId };
export { isExternalTemplateId };
export interface AlphaLevelsConfig {
  enabled: boolean;
  black: number; // 0..254, default 175
  gamma: number; // 0.1..3.0, default 1.0
  white: number; // 1..255, default 241
}

export interface ImageTransform {
  x: number;
  y: number;
  scale: number;
}

export interface LogoConfig {
  mode: 'default' | 'image' | 'text';
  text: string;
  fontFamily: string;
  tintImage: boolean;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

export interface WatermarkConfig {
  text: string;
  fontFamily: string;
  color: '#ffffff' | '#000000';
  x: number;
  y: number;
  scale: number;
  letterSpacing: number;
  opacity: number;
  hatched: boolean;
  outline: boolean;
  stripeSpacing: number;
  stripeWidth: number;
  mirror: boolean;
}

export type EndfieldBlendMode =
  | 'normal'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'linear-burn'
  | 'darker-color'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'linear-dodge'
  | 'lighter-color'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'vivid-light'
  | 'linear-light'
  | 'pin-light'
  | 'hard-mix'
  | 'difference'
  | 'exclusion'
  | 'subtract'
  | 'divide'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export interface CardConfig {
  characterName: string;
  englishName: string;
  codeText: string;
  barcodeText: string;
  barcodeSyncEnglish: boolean;
  classText: string;
  cardSubClass: string;
  cardTag: string;
  cardSignature: string;
  cardSignatureColor: string;
  cardFactionLogo: string;
  factionText: string;
  topLabel1: string;
  topLabel2: string;
  sideLabel: string;
  sideLabelBold: string;
  sideLabelLight: string;
  copyrightText: string;
  fontFamily: string;
  colorTop: string;
  colorBottom: string;
  solidColorMode: boolean;
  pass1StripColorTop: string;
  pass1StripColorMid: string;
  pass1StripColorBottom: string;
  pass1GradColorTop: string;
  pass1GradColorBottom: string;
  pass1GradOpacity: number;
  pass1BarcodeSyncTheme: boolean;
  pass1BarcodeColor: string;
  passBarcodeRatio: number;
  passBarcodeStartStop: boolean;
  passBarcodeEdgeStroke: number;
  passAlterSubName: string;
  pass2BgOpacity: number; // 3D translucent no-white-ink background opacity (0.15..1.0, default 0.70)
  endfieldBgBlend: EndfieldBlendMode;
  endfieldLogoBlend: EndfieldBlendMode;
  eliteTopStripColor: string;
  badgeDataNo: string;
  badgeThemeColor: string;
  badgeInkColor: '#000000' | '#ffffff';
  badgeNewOpColor: '#000000' | '#ffffff';
  badgeLogoColor: '#000000' | '#ffffff';
  nameplateHasHole: boolean;
  nameplateBgVariant: 1 | 2 | 3;
  nameplatePrimaryColor: string;
  nameplateSecondaryColor: string;
  nameplateBackBlockColor: string;
  nameplateLine1: {
    text: string;
    x: number;
    y: number;
    scale: number;
    color: string;
  };
  nameplateLine2: {
    text: string;
    x: number;
    y: number;
    scale: number;
    color: string;
  };
  pass2BackText: {
    x: number;
    y: number;
    scale: number;
  };
  floppyShutterColor: string;
  floppyFrontSig: {
    x: number;
    y: number;
    scale: number;
  };
  floppyBackSig: {
    x: number;
    y: number;
    scale: number;
  };
  hangtagSkinName: string;
  hangtagBrand: string;
  hangtagTheme: string;
  hangtagKeywords: string;
  hangtagLayoutMode: '3col' | 'brandTop';
  hangtagBrandLogo: string;
  hangtagBrandTransform: {
    x: number;
    y: number;
    scale: number;
  };
  hangtagBackInkColor: '#000000' | '#ffffff';
  hangtagBackGradBottom: string;
  as25BackBadge: {
    x: number;
    y: number;
    scale: number;
  };
  as25BottomColorLeft: string;
  as25BottomColorRight: string;
  skinpassBrandLogo: string;
  skinpassFrontBrandTransform: {
    x: number;
    y: number;
    scale: number;
  };
  skinpassBackPortraitOpacity: number;
  barTopTextColor: '#ffffff' | '#000000';
  barBottomTextColor: '#ffffff' | '#000000';
  logoColor: '#ffffff' | '#000000';
  barcodeColor: '#ffffff' | '#000000';
  promoBgColor: string;
  frontImage: ImageTransform & {
    alphaLevels: AlphaLevelsConfig;
    mask?: PortraitMaskConfig;
  };
  backImage: ImageTransform & {
    opacity: number; // 0..1, default 0.30 (NO alpha levels)
  };
  backSilhouette: ImageTransform & {
    syncWithFront: boolean;
    opacity: number;
  };
  textScale: {
    characterName: number;
    englishName: number;
  };
  logo: LogoConfig;
  watermark: WatermarkConfig;
}

export const DEFAULT_CONFIG: CardConfig = {
  characterName: 'Mon3tr',
  englishName: 'MON3TR',
  codeText: 'ARKNIGHTS - R003',
  barcodeText: 'MON3TR',
  barcodeSyncEnglish: true,
  classText: 'MEDIC',
  cardSubClass: 'CHAIN MEDIC',
  cardTag: 'RHODES ISLAND',
  cardSignature: 'Mon3tr',
  cardSignatureColor: '#5b9028',
  cardFactionLogo: 'rhodes-default',
  factionText: 'RHODES ISLAND',
  topLabel1: 'SECRET',
  topLabel2: 'OPERATION',
  sideLabel: 'RHODES ISLAND INC.',
  sideLabelBold: 'RHODES',
  sideLabelLight: 'ISLAND INC.',
  copyrightText: '© HYPERGRYPH',
  fontFamily: 'MiSansVF',
  colorTop: '#dce16a',
  colorBottom: '#5b9028',
  solidColorMode: false,
  pass1StripColorTop: '#6e9d41',
  pass1StripColorMid: '#dce16a',
  pass1StripColorBottom: '#ffff37',
  pass1GradColorTop: '#ffffff',
  pass1GradColorBottom: '#6e9d41',
  pass1GradOpacity: 0.7,
  pass1BarcodeSyncTheme: false,
  pass1BarcodeColor: '#5b9028',
  passBarcodeRatio: 3.0,
  passBarcodeStartStop: false,
  passBarcodeEdgeStroke: -0.25,
  passAlterSubName: '',
  pass2BgOpacity: 0.7,
  endfieldBgBlend: 'linear-burn',
  endfieldLogoBlend: 'overlay',
  eliteTopStripColor: '#82bf25',
  badgeDataNo: 'R003',
  badgeThemeColor: '#6e9d41',
  badgeInkColor: '#000000',
  badgeNewOpColor: '#ffffff',
  badgeLogoColor: '#000000',
  nameplateHasHole: true,
  nameplateBgVariant: 1,
  nameplatePrimaryColor: '#5b9028',
  nameplateSecondaryColor: '#a1e01a',
  nameplateBackBlockColor: '#5b9028',
  nameplateLine1: {
    text: 'MON3TR',
    x: 0,
    y: 0,
    scale: 1,
    color: '#5b9028',
  },
  nameplateLine2: {
    text: '',
    x: 0,
    y: 0,
    scale: 1,
    color: '#5b9028',
  },
  pass2BackText: {
    x: 0,
    y: 0,
    scale: 1,
  },
  floppyShutterColor: '#a1e01a',
  floppyFrontSig: {
    x: 0,
    y: 0,
    scale: 1,
  },
  floppyBackSig: {
    x: 0,
    y: 0,
    scale: 1,
  },
  hangtagSkinName: '见证荣光',
  hangtagBrand: 'CROSSOVER',
  hangtagTheme: '女神异闻录3\nRELOAD',
  hangtagKeywords: 'FRIENDSHIP',
  hangtagLayoutMode: '3col',
  hangtagBrandLogo: 'brand-14',
  hangtagBrandTransform: {
    x: 0,
    y: 0,
    scale: 1,
  },
  hangtagBackInkColor: '#000000',
  hangtagBackGradBottom: '#ffffff',
  as25BackBadge: {
    x: 0,
    y: 0,
    scale: 1,
  },
  as25BottomColorLeft: '#dce16a',
  as25BottomColorRight: '#5b9028',
  skinpassBrandLogo: 'brand-11',
  skinpassFrontBrandTransform: {
    x: 0,
    y: 0,
    scale: 1,
  },
  skinpassBackPortraitOpacity: 0.3,
  barTopTextColor: '#000000',
  barBottomTextColor: '#000000',
  logoColor: '#000000',
  barcodeColor: '#000000',
  promoBgColor: '#282828',
  frontImage: {
    x: 0,
    y: 0,
    scale: 1,
    alphaLevels: {
      enabled: true,
      black: 175,
      gamma: 1.0,
      white: 241,
    },
    mask: { ...DEFAULT_PORTRAIT_MASK },
  },
  backImage: {
    x: 0,
    y: 0,
    scale: 1,
    opacity: 0.3,
  },
  backSilhouette: {
    syncWithFront: true,
    x: 0,
    y: 0,
    scale: 1,
    opacity: 1,
  },
  textScale: {
    characterName: 1,
    englishName: 1,
  },
  logo: {
    mode: 'default',
    text: '明日方舟',
    fontFamily: 'MiSansVF',
    tintImage: true,
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
  },
  watermark: {
    text: 'RHODES ISLAND',
    fontFamily: 'MiSansVF',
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
    mirror: true,
  },
};

export interface LoadedAssets {
  ai1ColorSvg: string;
  ai1WhiteDecoSvg: string;
  ai2Svg: string;
  ai3Svg: string;
  cardFrontFrameSvg: string;
  cardFrontDecoSvg: string;
  cardBackDecoSvg: string;
  cardLogoRhodesSvg: string;
  pass1FrontDecoSvg: string;
  pass1BackDecoSvg: string;
  pass2BackDecoSvg: string;
  pass2BackTextSvg: string;
  endfieldFrontColorSvg: string;
  endfieldFrontWhiteSvg: string;
  endfieldBackDecoSvg: string;
  endfieldBackBgImg: HTMLImageElement;
  endfieldBackLogoImg: HTMLImageElement;
  eliteFrontWhiteSvg: string;
  eliteFrontColorSvg: string;
  eliteBackDecoSvg: string;
  eliteBackRhodesImg: HTMLImageElement;
  badgeFrontDecoSvg: string;
  badgeBackDecoSvg: string;
  badgeFrontBjImg: HTMLImageElement;
  badgeBackWatermarkImg: HTMLImageElement;
  badgePromoMask: HTMLImageElement;
  badgePromoOverlay: HTMLImageElement;
  nameplateFrontBgDecoSvg: string;
  nameplateFrontFgDecoSvg: string;
  nameplateBackDecoSvg: string;
  nameplateBg1Img: HTMLImageElement;
  nameplateBg2Img: HTMLImageElement;
  nameplateBg3Img: HTMLImageElement;
  nameplateBackClipImg: HTMLImageElement;
  floppyFrontShutterMaskImg: HTMLImageElement;
  floppyFrontOverlayImg: HTMLImageElement;
  floppyBackShutterMaskImg: HTMLImageElement;
  floppyBackShellMaskImg: HTMLImageElement;
  floppyBackOverlayImg: HTMLImageElement;
  floppyStickerMaskImg: HTMLImageElement;
  hangtagFrontStaticImg: HTMLImageElement;
  hangtagBackStaticImg: HTMLImageElement;
  hangtagBackGridImg: HTMLImageElement;
  as25FrontThemeMaskImg: HTMLImageElement;
  as25FrontStaticImg: HTMLImageElement;
  as25FrontWhiteStaticImg: HTMLImageElement;
  as25BackThemeMaskImg: HTMLImageElement;
  as25BackStaticImg: HTMLImageElement;
  as25BackBadgeImg: HTMLImageElement;
  skinpassArchMaskImg: HTMLImageElement;
  skinpassFrontStaticImg: HTMLImageElement;
  skinpassFrontBarMaskImg: HTMLImageElement;
  skinpassFrontBarWhiteImg: HTMLImageElement;
  skinpassBackStaticImg: HTMLImageElement;
  skinpassBackBarMaskImg: HTMLImageElement;
  skinpassBackBarWhiteImg: HTMLImageElement;
  customBrandLogoSource?: HTMLImageElement | null;
  logoArknightsSvg: string;
  promoMask: HTMLImageElement;
  promoOverlay: HTMLImageElement;
  cardPromoMask: HTMLImageElement;
  cardPromoOverlay: HTMLImageElement;
  pass1PromoMask: HTMLImageElement;
  pass1PromoOverlay: HTMLImageElement;
  frontSource: HTMLImageElement | null;
  backSource: HTMLImageElement | null;
  pass2BgSource: HTMLImageElement | null;
  customLogoSource: HTMLImageElement | null;
}

export interface PrintLayersResult {
  whiteInkBack: HTMLCanvasElement; // 背面白墨
  back: HTMLCanvasElement; // 背面
  character: HTMLCanvasElement; // 人物层（完整含背景，用于印刷 PSD）
  characterOpaque?: HTMLCanvasElement; // 仅人物抠图（含白墨，用于 3D 不透明主体）
  characterNoWhiteInk?: HTMLCanvasElement; // 仅背景区域（无白墨，用于 3D 半透明渲染）
  textColor: HTMLCanvasElement; // 文字层-彩
  textWhite: HTMLCanvasElement; // 文字层-白
  textOverlay?: HTMLCanvasElement; // 文字层（含渐变透色，精一/精二第 6 层）
}
