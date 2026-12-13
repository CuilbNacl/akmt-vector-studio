/// <reference types="vite/client" />
/**
 * Product templates.
 *
 * The generator originally targeted a single product (the RAM-stick acrylic)
 * with its dimensions baked into module constants. Supporting both the RAM
 * stick and the business card means geometry now comes from a template, and
 * the active template is switchable at runtime.
 *
 * This module imports nothing, so it can be consumed from types.ts without
 * creating an import cycle.
 */

export type TemplateId = 'ram' | 'card' | 'pass1' | 'pass2' | 'endfield' | 'elite' | 'as25' | 'skinpass' | 'badge' | 'nameplate' | 'floppy' | 'hangtag';

export type ExternalTemplateId = `ext:${string}`;
export type AnyTemplateId = TemplateId | ExternalTemplateId;

export function isExternalTemplateId(id: string): id is ExternalTemplateId {
  return id.startsWith('ext:');
}

/** A closed polyline in PDF points (y-up). */
export type Loop = Array<[number, number]>;

export interface TemplateDef {
  id: AnyTemplateId;
  label: string;
  /** Render canvas size in px at 600 DPI. */
  width: number;
  height: number;
  /** Artboard size in points, matching the AI source. */
  artboardW: number;
  artboardH: number;
  /** Sheet thickness in mm. */
  thicknessMm: number;
  /** Outer cut contour. */
  outer: Loop;
  /** Holes punched through the sheet. */
  holes: Loop[];
  /** Centre of the contour, in points, used to recentre on the artboard. */
  originX: number;
  originY: number;
}

// ---- RAM stick -----------------------------------------------------------
// 1205 x 2929 px = 51 x 124 mm, artboard 144.567 x 351.496 pt.
// Rounded corners flattened to their tangents; capsule hanging slot.
const RAM_CX = 95.6693;
const RAM_CY = 326.8347;
const RAM_OUTER: Loop = ([
  [30.472, -63.213], [30.472, 14.74], [28.569, 17.088], [26.22, 18.992],
  [-76.677, 18.992], [-79.025, 18.992], [-80.929, 17.088], [-80.929, 14.74],
  [-80.929, -173.764], [-90, -179.433], [-90, -319.748],
  [-89.365, -320.531], [-88.583, -321.165], [41.811, -321.165],
  [42.594, -321.165], [43.228, -320.531], [43.228, -319.748], [43.228, -71.717],
] as Loop).map(([x, y]) => [x + RAM_CX, y + RAM_CY]);

const RAM_HOLE: Loop = ([
  [0, 0], [-50.457, 0], [-52.962, 0], [-54.992, 2.031], [-54.992, 4.535],
  [-54.992, 7.04], [-52.962, 9.071], [-50.457, 9.071],
  [-41.669, 9.071], [-30.518, 9.071], [-29.904, 9.071], [-29.393, 9.478],
  [-29.171, 10.05], [-28.556, 11.632], [-27.029, 12.756], [-25.228, 12.756],
  [-23.427, 12.756], [-21.901, 11.632], [-21.286, 10.05],
  [-21.063, 9.478], [-20.553, 9.071], [-19.939, 9.071],
  [-8.787, 9.071], [0, 9.071], [2.505, 9.071], [4.535, 7.04], [4.535, 4.535],
  [4.535, 2.031], [2.505, 0], [0, 0],
] as Loop).map(([x, y]) => [x + RAM_CX, y + RAM_CY]);

// ---- Business card -------------------------------------------------------
// Trim 226.77 x 141.73 pt = 80 x 50 mm, four mitred corners, no slot.
// Extracted verbatim from the AI cutline (translate 226.9701, 130.2981).
const CARD_TX = 226.9701;
const CARD_TY = 130.2981;
const CARD_RAW: Loop = [
  [-2.466, 17.104], [-194.372, 17.104], [-221.301, -9.826], [-221.301, -116.692],
  [-213.364, -124.629], [-125.858, -124.629], [-117.921, -116.692],
  [-40.252, -116.692], [-32.315, -124.629], [-2.466, -124.629],
  [5.471, -116.692], [5.471, 9.167],
];
const CARD_OUTER: Loop = CARD_RAW.map(([x, y]) => [x + CARD_TX, y + CARD_TY] as [number, number]);

export const CARD_ARTBOARD = { w: 238.11, h: 153.071 } as const;

// ---- Pass E1 (通行证·精一) -------------------------------------------------
// 1275 x 2457 px @ 600 DPI, artboard 153.071 x 294.803 pt (54 x 104 mm), 4mm.
const PASS1_TX = 147.4016;
const PASS1_TY = 119.0551;
const PASS1_OUTER: Loop = ([
  [0, 0],
  [-4.252, 5.669],
  [-4.252, 143.15],
  [0, 148.819],
  [0, 168.803],
  [-1.276, 170.079],
  [-140.457, 170.079],
  [-141.732, 168.803],
  [-141.732, -112.11],
  [-140.457, -113.386],
  [-2.835, -113.386],
  [0, -110.551],
] as Loop).map(([x, y]) => [x + PASS1_TX, y + PASS1_TY]);

function makeCircleLoop(cx: number, cy: number, r: number, segs = 16): Loop {
  const pts: Loop = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function makeCapsuleLoop(xL: number, xR: number, cy: number, r: number, segs = 10): Loop {
  const pts: Loop = [];
  for (let i = 0; i <= segs; i++) {
    const a = -Math.PI / 2 + (i / segs) * Math.PI;
    pts.push([xR + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI / 2 + (i / segs) * Math.PI;
    pts.push([xL + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

const PASS1_HOLES: Loop[] = [
  makeCircleLoop(17.0078, 277.7953, 4.819),
  makeCircleLoop(136.0629, 277.7953, 4.819),
  makeCapsuleLoop(48.756, 104.315, 277.7954, 4.819),
];

export const PASS1_ARTBOARD = { w: 153.071, h: 294.803 } as const;

// ---- Badge (干员工牌) ------------------------------------------------------
// 1370 x 2150 px @ 600 DPI, artboard 164.409 x 257.953 pt (~58 x 91 mm), 2mm.
export const BADGE_ARTBOARD = { w: 164.409, h: 257.953 } as const;
const BADGE_OUTER: Loop = [
  [155.905, 248.032],
  [119.665, 248.032],
  [114.803, 252.284],
  [49.606, 252.284],
  [44.744, 248.032],
  [8.504, 248.032],
  [6.5, 247.203],
  [5.669, 245.197],
  [5.669, 8.504],
  [6.5, 6.5],
  [8.504, 5.67],
  [155.905, 5.67],
  [157.91, 6.5],
  [158.74, 8.504],
  [158.74, 245.197],
  [157.91, 247.203],
];
const BADGE_HOLES: Loop[] = [
  makeCapsuleLoop(54.425, 109.984, 257.953 - 14.74, 4.819),
];

// ---- Nameplate (干员名札) ---------------------------------------------------
// 2117 x 1370 px @ 600 DPI, artboard 253.984 x 164.409 pt (89.6 x 58 mm), 2mm.
export const NAMEPLATE_ARTBOARD = { w: 253.984, h: 164.409 } as const;
function makeRoundedRectLoop(x0: number, y0: number, x1: number, y1: number, r: number, segs = 8): Loop {
  const pts: Loop = [];
  const corners: Array<[number, number, number, number]> = [
    [x1 - r, y0 + r, -Math.PI / 2, 0],
    [x1 - r, y1 - r, 0, Math.PI / 2],
    [x0 + r, y1 - r, Math.PI / 2, Math.PI],
    [x0 + r, y0 + r, Math.PI, Math.PI * 1.5],
  ];
  for (const [cx, cy, a0, a1] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return pts;
}
const NAMEPLATE_OUTER: Loop = makeRoundedRectLoop(5.67, 5.669, 248.315, 158.74, 9.014, 8);
const NAMEPLATE_HOLE: Loop = makeCapsuleLoop(99.2127, 154.7717, 148.6515, 4.819);

export function setNameplateHasHole(hasHole: boolean): void {
  TEMPLATES.nameplate.holes = hasHole ? [NAMEPLATE_HOLE] : [];
}

// ---- Floppy Disk Keychain (软盘挂件) ----------------------------------------
// 2220 x 2315 px @ 600 DPI, artboard 266.457 x 277.795 pt (94 x 98 mm w/ 2mm bleed), 2mm.
// Extracted verbatim from `软盘挂件 刀线.ai` (translate 252.2834, 30.4725).
export const FLOPPY_ARTBOARD = { w: 266.457, h: 277.795 } as const;
const FLOPPY_TX = 252.2834;
const FLOPPY_TY = 30.4725;
const FLOPPY_OUTER: Loop = ([
  [-5.669, 241.653],
  [-17.008, 241.653],
  [-17.008, 240.236],
  [-36.85, 240.236],
  [-41.102, 235.984],
  [-53.858, 235.984],
  [-53.858, 241.653],
  [-188.504, 241.653],
  [-188.504, 240.236],
  [-208.346, 240.236],
  [-212.598, 235.984],
  [-221.102, 235.984],
  [-221.102, 241.653],
  [-242.362, 241.653],
  [-245.37, 240.407],
  [-246.614, 237.402],
  [-246.614, -20.551],
  [-245.37, -23.556],
  [-242.362, -24.803],
  [4.252, -24.803],
  [7.258, -23.556],
  [8.504, -20.551],
  [8.504, 227.48],
] as Loop).map(([x, y]) => [x + FLOPPY_TX, y + FLOPPY_TY]);

const FLOPPY_HOLES: Loop[] = [
  makeCircleLoop(FLOPPY_TX - 11.339, FLOPPY_TY + 224.646, 5.9525, 20),
  makeCapsuleLoop(FLOPPY_TX - 7.795, FLOPPY_TX - 4.961, FLOPPY_TY, 4.961, 10),
  makeCapsuleLoop(FLOPPY_TX - 233.15, FLOPPY_TX - 230.315, FLOPPY_TY, 4.961, 10),
];

// ---- Outfit Hangtag (时装吊牌) -----------------------------------------------
// 2102 x 2457 px @ 600 DPI, artboard 252.283 x 294.803 pt (85 x 100 mm + 2mm bleed), 2mm.
export const HANGTAG_ARTBOARD = { w: 252.283, h: 294.803 } as const;
const HANGTAG_OUTER: Loop = makeRoundedRectLoop(5.669, 5.669, 246.614, 289.134, 8.504, 10);
const HANGTAG_HOLES: Loop[] = [
  makeCircleLoop(21.90, 294.803 - 20.58, 4.62, 20),
];

export const TEMPLATES: Record<TemplateId, TemplateDef> = {
  ram: {
    id: 'ram',
    label: '内存条',
    width: 1205,
    height: 2929,
    artboardW: 144.567,
    artboardH: 351.496,
    thicknessMm: 4,
    outer: RAM_OUTER,
    holes: [RAM_HOLE],
    originX: 144.567 / 2,
    originY: 351.496 / 2,
  },
  card: {
    id: 'card',
    label: '亚克力名片',
    width: 1984,
    height: 1276,
    artboardW: CARD_ARTBOARD.w,
    artboardH: CARD_ARTBOARD.h,
    thicknessMm: 2,
    outer: CARD_OUTER,
    holes: [],
    originX: CARD_ARTBOARD.w / 2,
    originY: CARD_ARTBOARD.h / 2,
  },
  pass1: {
    id: 'pass1',
    label: '通行证·精一',
    width: 1275,
    height: 2457,
    artboardW: PASS1_ARTBOARD.w,
    artboardH: PASS1_ARTBOARD.h,
    thicknessMm: 4,
    outer: PASS1_OUTER,
    holes: PASS1_HOLES,
    originX: PASS1_ARTBOARD.w / 2,
    originY: PASS1_ARTBOARD.h / 2,
  },
  pass2: {
    id: 'pass2',
    label: '通行证·精二',
    width: 1275,
    height: 2457,
    artboardW: PASS1_ARTBOARD.w,
    artboardH: PASS1_ARTBOARD.h,
    thicknessMm: 4,
    outer: PASS1_OUTER,
    holes: PASS1_HOLES,
    originX: PASS1_ARTBOARD.w / 2,
    originY: PASS1_ARTBOARD.h / 2,
  },
  endfield: {
    id: 'endfield',
    label: '通行证·终末地',
    width: 1275,
    height: 2457,
    artboardW: PASS1_ARTBOARD.w,
    artboardH: PASS1_ARTBOARD.h,
    thicknessMm: 4,
    outer: PASS1_OUTER,
    holes: PASS1_HOLES,
    originX: PASS1_ARTBOARD.w / 2,
    originY: PASS1_ARTBOARD.h / 2,
  },
  elite: {
    id: 'elite',
    label: '通行证·精英干员',
    width: 1275,
    height: 2457,
    artboardW: PASS1_ARTBOARD.w,
    artboardH: PASS1_ARTBOARD.h,
    thicknessMm: 4,
    outer: PASS1_OUTER,
    holes: PASS1_HOLES,
    originX: PASS1_ARTBOARD.w / 2,
    originY: PASS1_ARTBOARD.h / 2,
  },
  as25: {
    id: 'as25',
    label: '通行证·25音律',
    width: 1275,
    height: 2457,
    artboardW: PASS1_ARTBOARD.w,
    artboardH: PASS1_ARTBOARD.h,
    thicknessMm: 4,
    outer: PASS1_OUTER,
    holes: PASS1_HOLES,
    originX: PASS1_ARTBOARD.w / 2,
    originY: PASS1_ARTBOARD.h / 2,
  },
  skinpass: {
    id: 'skinpass',
    label: '通行证·时装',
    width: 1275,
    height: 2457,
    artboardW: PASS1_ARTBOARD.w,
    artboardH: PASS1_ARTBOARD.h,
    thicknessMm: 4,
    outer: PASS1_OUTER,
    holes: PASS1_HOLES,
    originX: PASS1_ARTBOARD.w / 2,
    originY: PASS1_ARTBOARD.h / 2,
  },
  badge: {
    id: 'badge',
    label: '干员工牌',
    width: 1370,
    height: 2150,
    artboardW: BADGE_ARTBOARD.w,
    artboardH: BADGE_ARTBOARD.h,
    thicknessMm: 2,
    outer: BADGE_OUTER,
    holes: BADGE_HOLES,
    originX: BADGE_ARTBOARD.w / 2,
    originY: BADGE_ARTBOARD.h / 2,
  },
  nameplate: {
    id: 'nameplate',
    label: '干员名札',
    width: 2117,
    height: 1370,
    artboardW: NAMEPLATE_ARTBOARD.w,
    artboardH: NAMEPLATE_ARTBOARD.h,
    thicknessMm: 2,
    outer: NAMEPLATE_OUTER,
    holes: [NAMEPLATE_HOLE],
    originX: NAMEPLATE_ARTBOARD.w / 2,
    originY: NAMEPLATE_ARTBOARD.h / 2,
  },
  floppy: {
    id: 'floppy',
    label: '软盘挂件',
    width: 2220,
    height: 2315,
    artboardW: FLOPPY_ARTBOARD.w,
    artboardH: FLOPPY_ARTBOARD.h,
    thicknessMm: 2,
    outer: FLOPPY_OUTER,
    holes: FLOPPY_HOLES,
    originX: FLOPPY_ARTBOARD.w / 2,
    originY: FLOPPY_ARTBOARD.h / 2,
  },
  hangtag: {
    id: 'hangtag',
    label: '时装吊牌',
    width: 2102,
    height: 2457,
    artboardW: HANGTAG_ARTBOARD.w,
    artboardH: HANGTAG_ARTBOARD.h,
    thicknessMm: 2,
    outer: HANGTAG_OUTER,
    holes: HANGTAG_HOLES,
    originX: HANGTAG_ARTBOARD.w / 2,
    originY: HANGTAG_ARTBOARD.h / 2,
  },
};

const LITE_TEMPLATES: TemplateId[] = ['ram', 'pass1', 'pass2', 'elite'];

export const IS_LITE_EDITION = import.meta.env.VITE_EDITION === 'lite';

export const ENABLED_TEMPLATE_IDS: TemplateId[] = IS_LITE_EDITION
  ? LITE_TEMPLATES
  : (Object.keys(TEMPLATES) as TemplateId[]);

const EXTERNAL_TEMPLATES: Record<string, TemplateDef> = {};

export function registerExternalTemplateDef(def: TemplateDef): void {
  EXTERNAL_TEMPLATES[def.id] = def;
}

export function unregisterExternalTemplateDef(id: string): void {
  delete EXTERNAL_TEMPLATES[id];
  if (activeId === id) {
    activeId = 'ram';
  }
}

export function getExternalTemplateDefs(): TemplateDef[] {
  return Object.values(EXTERNAL_TEMPLATES);
}

let activeId: AnyTemplateId = 'ram';

export function getActiveTemplateId(): AnyTemplateId {
  return activeId;
}

export function setActiveTemplateId(id: AnyTemplateId): void {
  if (ENABLED_TEMPLATE_IDS.includes(id as TemplateId) || Boolean(EXTERNAL_TEMPLATES[id])) {
    activeId = id;
  } else {
    activeId = 'ram';
  }
}

export function getTemplate(id: AnyTemplateId = activeId): TemplateDef {
  return (TEMPLATES as Record<string, TemplateDef>)[id] || EXTERNAL_TEMPLATES[id] || TEMPLATES.ram;
}
