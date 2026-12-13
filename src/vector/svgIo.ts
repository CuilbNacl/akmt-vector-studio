import {
  createDefaultStroke,
  GradientStop,
  Vec2,
  VectorAnchor,
  VectorBlendMode,
  VectorObject,
  VectorPaint,
  VectorPathObject,
  VectorRect,
  VectorSubpath,
} from './vectorTypes';

type Mat = [number, number, number, number, number, number]; // [a, b, c, d, e, f]

const ID_MAT: Mat = [1, 0, 0, 1, 0, 0];

function mulMat(m1: Mat, m2: Mat): Mat {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat, x: number, y: number): Vec2 {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

function matScaleAvg(m: Mat): number {
  const sx = Math.hypot(m[0], m[1]);
  const sy = Math.hypot(m[2], m[3]);
  return (sx + sy) / 2 || 1;
}

function parseLength(val: string | null | undefined, fallback = 0): number {
  if (!val) return fallback;
  const trimmed = val.trim();
  const num = parseFloat(trimmed);
  if (!Number.isFinite(num)) return fallback;
  if (trimmed.endsWith('pt')) return num * 1.3333333;
  if (trimmed.endsWith('mm')) return num * 3.7795275;
  if (trimmed.endsWith('cm')) return num * 37.795275;
  if (trimmed.endsWith('in')) return num * 96;
  return num;
}

function parsePercentOrNum(val: string | null | undefined, fallback: number): number {
  if (!val) return fallback;
  const t = val.trim();
  if (t.endsWith('%')) {
    const p = parseFloat(t);
    return Number.isFinite(p) ? p / 100 : fallback;
  }
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : fallback;
}

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  aqua: '#00ffff',
  magenta: '#ff00ff',
  fuchsia: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  orange: '#ffa500',
  purple: '#800080',
  pink: '#ffc0cb',
  navy: '#000080',
  teal: '#008080',
  lime: '#00ff00',
  maroon: '#800000',
  olive: '#808000',
};

function parseCssColor(raw: string): { hex: string; alpha: number } | null {
  const s = raw.trim().toLowerCase();
  if (!s || s === 'none' || s === 'transparent') return null;
  if (NAMED_COLORS[s]) return { hex: NAMED_COLORS[s], alpha: 1 };
  if (s.startsWith('#')) {
    const h = s.slice(1);
    if (h.length === 3) {
      return { hex: `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`, alpha: 1 };
    }
    if (h.length === 6) return { hex: `#${h}`, alpha: 1 };
    if (h.length === 8) {
      return { hex: `#${h.slice(0, 6)}`, alpha: parseInt(h.slice(6, 8), 16) / 255 };
    }
  }
  const m = s.match(/^rgba?\(\s*([\d.]+%?)\s*[,\s]\s*([\d.]+%?)\s*[,\s]\s*([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) {
    const ch = (v: string) => {
      const n = v.endsWith('%') ? (parseFloat(v) / 100) * 255 : parseFloat(v);
      return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    };
    const alpha = m[4] ? parsePercentOrNum(m[4], 1) : 1;
    return { hex: `#${ch(m[1])}${ch(m[2])}${ch(m[3])}`, alpha };
  }
  return null;
}

function parseTransformAttr(attr: string | null): Mat {
  if (!attr) return ID_MAT;
  let m: Mat = ID_MAT;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attr)) !== null) {
    const fn = match[1];
    const nums = match[2]
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter(Number.isFinite);
    let next: Mat = ID_MAT;
    if (fn === 'translate' && nums.length >= 1) {
      next = [1, 0, 0, 1, nums[0], nums[1] ?? 0];
    } else if (fn === 'scale' && nums.length >= 1) {
      next = [nums[0], 0, 0, nums[1] ?? nums[0], 0, 0];
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1];
        const cy = nums[2];
        next = mulMat(mulMat([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
      } else {
        next = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewX' && nums.length >= 1) {
      next = [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewY' && nums.length >= 1) {
      next = [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0];
    } else if (fn === 'matrix' && nums.length >= 6) {
      next = [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
    }
    m = mulMat(m, next);
  }
  return m;
}

function parseStyleMap(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  const style = el.getAttribute('style');
  if (!style) return out;
  for (const part of style.split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim().toLowerCase()] = part.slice(idx + 1).trim();
  }
  return out;
}

function getProp(el: Element, styleMap: Record<string, string>, name: string): string | null {
  if (styleMap[name] !== undefined) return styleMap[name];
  return el.getAttribute(name);
}

/** Convert SVG elliptical arc to 1..4 cubic Bezier segments */
function arcToCubics(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  phiDeg: number,
  largeArc: number,
  sweep: number,
  x2: number,
  y2: number
): Array<[Vec2, Vec2, Vec2]> {
  if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6) {
    return [[{ x: x1, y: y1 }, { x: x2, y: y2 }, { x: x2, y: y2 }]];
  }
  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s;
    ry *= s;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p);
  const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
  const sign = largeArc === sweep ? -1 : 1;
  const coef = sign * Math.sqrt(den > 1e-9 ? num / den : 0);
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const vecAng = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const clamped = Math.max(-1, Math.min(1, dot / Math.max(1e-9, len)));
    const a = Math.acos(clamped);
    return ux * vy - uy * vx < 0 ? -a : a;
  };

  const theta1 = vecAng(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAng(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry
  );
  if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
  else if (sweep && dTheta < 0) dTheta += Math.PI * 2;

  const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segs;
  const alpha = (4 / 3) * Math.tan(delta / 4);
  const out: Array<[Vec2, Vec2, Vec2]> = [];

  for (let i = 0; i < segs; i++) {
    const t1 = theta1 + i * delta;
    const t2 = t1 + delta;
    const cos1 = Math.cos(t1);
    const sin1 = Math.sin(t1);
    const cos2 = Math.cos(t2);
    const sin2 = Math.sin(t2);

    const mapPt = (px: number, py: number): Vec2 => ({
      x: cx + cosPhi * (rx * px) - sinPhi * (ry * py),
      y: cy + sinPhi * (rx * px) + cosPhi * (ry * py),
    });

    const c1 = mapPt(cos1 - alpha * sin1, sin1 + alpha * cos1);
    const c2 = mapPt(cos2 + alpha * sin2, sin2 - alpha * cos2);
    const p2 = mapPt(cos2, sin2);
    out.push([c1, c2, p2]);
  }
  return out;
}

export function parseSvgPathD(d: string): VectorSubpath[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];

  const subpaths: VectorSubpath[] = [];
  let cur: VectorSubpath | null = null;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCmd = '';
  let lastC2: Vec2 | null = null;
  let lastQ: Vec2 | null = null;
  let idx = 0;
  let cmd = '';

  const nextNum = (): number => parseFloat(tokens[idx++] || '0');
  const isCmdToken = (t: string | undefined) => Boolean(t && /^[a-zA-Z]$/.test(t));

  const pushCur = () => {
    if (cur && cur.anchors.length > 0) subpaths.push(cur);
    cur = null;
  };

  while (idx < tokens.length) {
    if (isCmdToken(tokens[idx])) {
      cmd = tokens[idx++];
    } else if (!cmd) {
      break;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      let x = nextNum();
      let y = nextNum();
      if (rel) {
        x += cx;
        y += cy;
      }
      pushCur();
      cur = {
        closed: false,
        anchors: [{ x, y, inHandle: null, outHandle: null, pointType: 'corner' }],
      };
      cx = sx = x;
      cy = sy = y;
      lastC2 = null;
      lastQ = null;
      cmd = rel ? 'l' : 'L';
    } else if (upper === 'L') {
      let x = nextNum();
      let y = nextNum();
      if (rel) {
        x += cx;
        y += cy;
      }
      if (!cur) cur = { closed: false, anchors: [{ x: cx, y: cy, inHandle: null, outHandle: null, pointType: 'corner' }] };
      cur.anchors.push({ x, y, inHandle: null, outHandle: null, pointType: 'corner' });
      cx = x;
      cy = y;
      lastC2 = null;
      lastQ = null;
    } else if (upper === 'H') {
      let x = nextNum();
      if (rel) x += cx;
      if (!cur) cur = { closed: false, anchors: [{ x: cx, y: cy, inHandle: null, outHandle: null, pointType: 'corner' }] };
      cur.anchors.push({ x, y: cy, inHandle: null, outHandle: null, pointType: 'corner' });
      cx = x;
      lastC2 = null;
      lastQ = null;
    } else if (upper === 'V') {
      let y = nextNum();
      if (rel) y += cy;
      if (!cur) cur = { closed: false, anchors: [{ x: cx, y: cy, inHandle: null, outHandle: null, pointType: 'corner' }] };
      cur.anchors.push({ x: cx, y, inHandle: null, outHandle: null, pointType: 'corner' });
      cy = y;
      lastC2 = null;
      lastQ = null;
    } else if (upper === 'C') {
      let x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), x = nextNum(), y = nextNum();
      if (rel) { x1 += cx; y1 += cy; x2 += cx; y2 += cy; x += cx; y += cy; }
      if (!cur) cur = { closed: false, anchors: [{ x: cx, y: cy, inHandle: null, outHandle: null, pointType: 'corner' }] };
      cur.anchors[cur.anchors.length - 1].outHandle = { x: x1, y: y1 };
      cur.anchors.push({ x, y, inHandle: { x: x2, y: y2 }, outHandle: null, pointType: 'smooth' });
      cx = x;
      cy = y;
      lastC2 = { x: x2, y: y2 };
      lastQ = null;
    } else if (upper === 'S') {
      const c1 = (lastCmd === 'C' || lastCmd === 'c' || lastCmd === 'S' || lastCmd === 's') && lastC2
        ? { x: 2 * cx - lastC2.x, y: 2 * cy - lastC2.y }
        : { x: cx, y: cy };
      let x2 = nextNum(), y2 = nextNum(), x = nextNum(), y = nextNum();
      if (rel) { x2 += cx; y2 += cy; x += cx; y += cy; }
      if (!cur) cur = { closed: false, anchors: [{ x: cx, y: cy, inHandle: null, outHandle: null, pointType: 'corner' }] };
      cur.anchors[cur.anchors.length - 1].outHandle = c1;
      cur.anchors.push({ x, y, inHandle: { x: x2, y: y2 }, outHandle: null, pointType: 'smooth' });
      cx = x;
      cy = y;
      lastC2 = { x: x2, y: y2 };
      lastQ = null;
    } else if (upper === 'Q') {
      let qx = nextNum(), qy = nextNum(), x = nextNum(), y = nextNum();
      if (rel) { qx += cx; qy += cy; x += cx; y += cy; }
      if (!cur) cur = { closed: false, anchors: [{ x: cx, y: cy, inHandle: null, outHandle: null, pointType: 'corner' }] };
      const c1 = { x: cx + (2 / 3) * (qx - cx), y: cy + (2 / 3) * (qy - cy) };
      const c2 = { x: x + (2 / 3) * (qx - x), y: y + (2 / 3) * (qy - y) };
      cur.anchors[cur.anchors.length - 1].outHandle = c1;
      cur.anchors.push({ x, y, inHandle: c2, outHandle: null, pointType: 'smooth' });
      cx = x;
      cy = y;
      lastQ = { x: qx, y: qy };
      lastC2 = null;
    } else if (upper === 'T') {
      const q: Vec2 = (lastCmd === 'Q' || lastCmd === 'q' || lastCmd === 'T' || lastCmd === 't') && lastQ
        ? { x: 2 * cx - lastQ.x, y: 2 * cy - lastQ.y }
        : { x: cx, y: cy };
      let x = nextNum(), y = nextNum();
      if (rel) { x += cx; y += cy; }
      if (!cur) cur = { closed: false, anchors: [{ x: cx, y: cy, inHandle: null, outHandle: null, pointType: 'corner' }] };
      const c1 = { x: cx + (2 / 3) * (q.x - cx), y: cy + (2 / 3) * (q.y - cy) };
      const c2 = { x: x + (2 / 3) * (q.x - x), y: y + (2 / 3) * (q.y - y) };
      cur.anchors[cur.anchors.length - 1].outHandle = c1;
      cur.anchors.push({ x, y, inHandle: c2, outHandle: null, pointType: 'smooth' });
      cx = x;
      cy = y;
      lastQ = q;
      lastC2 = null;
    } else if (upper === 'A') {
      const rx = nextNum(), ry = nextNum(), rot = nextNum(), largeArc = nextNum(), sweep = nextNum();
      let x = nextNum(), y = nextNum();
      if (rel) { x += cx; y += cy; }
      if (!cur) cur = { closed: false, anchors: [{ x: cx, y: cy, inHandle: null, outHandle: null, pointType: 'corner' }] };
      const cubics = arcToCubics(cx, cy, rx, ry, rot, largeArc, sweep, x, y);
      for (const [c1, c2, p2] of cubics) {
        cur.anchors[cur.anchors.length - 1].outHandle = c1;
        cur.anchors.push({ x: p2.x, y: p2.y, inHandle: c2, outHandle: null, pointType: 'smooth' });
      }
      cx = x;
      cy = y;
      lastC2 = null;
      lastQ = null;
    } else if (upper === 'Z') {
      if (cur && cur.anchors.length >= 2) {
        const first = cur.anchors[0];
        const last = cur.anchors[cur.anchors.length - 1];
        if (Math.hypot(last.x - first.x, last.y - first.y) <= 0.5) {
          if (last.inHandle) first.inHandle = last.inHandle;
          cur.anchors.pop();
        }
        cur.closed = true;
      }
      pushCur();
      cx = sx;
      cy = sy;
      lastC2 = null;
      lastQ = null;
    } else {
      break;
    }
    lastCmd = cmd;
  }

  pushCur();
  return subpaths;
}

function transformSubpaths(subpaths: VectorSubpath[], m: Mat): VectorSubpath[] {
  return subpaths.map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => ({
      ...a,
      ...applyMat(m, a.x, a.y),
      inHandle: a.inHandle ? applyMat(m, a.inHandle.x, a.inHandle.y) : null,
      outHandle: a.outHandle ? applyMat(m, a.outHandle.x, a.outHandle.y) : null,
    })),
  }));
}

function subpathsBBox(subpaths: VectorSubpath[]): VectorRect {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const track = (p: Vec2) => {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  };
  for (const sp of subpaths) {
    for (const a of sp.anchors) {
      track(a);
      if (a.inHandle) track(a.inHandle);
      if (a.outHandle) track(a.outHandle);
    }
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

interface SvgGradDef {
  kind: 'linear' | 'radial';
  units: 'objectBoundingBox' | 'userSpaceOnUse';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  r: number;
  stops: GradientStop[];
}

interface InheritedSvgStyle {
  fill: string;
  fillOpacity: number;
  fillRule: 'nonzero' | 'evenodd';
  stroke: string;
  strokeOpacity: number;
  strokeWidth: number;
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'miter' | 'round' | 'bevel';
  dashArray: number[];
  opacity: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
}

export function parseSvgToVectorScene(
  svgText: string,
  side: 'front' | 'back' = 'front'
): { width: number; height: number; objects: VectorObject[] } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.localName === 'parsererror') {
    return { width: 1000, height: 1000, objects: [] };
  }

  const vbAttr = root.getAttribute('viewBox');
  let vb = { x: 0, y: 0, w: 0, h: 0 };
  if (vbAttr) {
    const nums = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (nums.length >= 4 && nums.every(Number.isFinite)) {
      vb = { x: nums[0], y: nums[1], w: nums[2], h: nums[3] };
    }
  }
  const attrW = parseLength(root.getAttribute('width'), 0);
  const attrH = parseLength(root.getAttribute('height'), 0);
  const width = Math.max(1, Math.round(attrW || vb.w || 1000));
  const height = Math.max(1, Math.round(attrH || vb.h || 1000));

  let rootMat: Mat = ID_MAT;
  if (vb.w > 0 && vb.h > 0) {
    const sx = width / vb.w;
    const sy = height / vb.h;
    rootMat = [sx, 0, 0, sy, -vb.x * sx, -vb.y * sy];
  }

  // Collect <linearGradient> & <radialGradient>
  const gradMap = new Map<string, SvgGradDef>();
  const allEls = Array.from(root.getElementsByTagName('*'));
  for (const el of allEls) {
    const tag = el.localName.toLowerCase();
    if (tag !== 'lineargradient' && tag !== 'radialgradient') continue;
    const id = el.getAttribute('id');
    if (!id) continue;
    const stops: GradientStop[] = [];
    for (const child of Array.from(el.children)) {
      if (child.localName.toLowerCase() !== 'stop') continue;
      const sm = parseStyleMap(child);
      const offset = parsePercentOrNum(getProp(child, sm, 'offset'), 0);
      const colRaw = getProp(child, sm, 'stop-color') || '#000000';
      const parsed = parseCssColor(colRaw) || { hex: '#000000', alpha: 1 };
      const op = parsePercentOrNum(getProp(child, sm, 'stop-opacity'), 1);
      stops.push({ offset: Math.max(0, Math.min(1, offset)), color: parsed.hex, alpha: parsed.alpha * op });
    }
    const href = (el.getAttribute('href') || el.getAttribute('xlink:href') || '').replace(/^#/, '');
    const parentDef = href ? gradMap.get(href) : undefined;
    const units = (el.getAttribute('gradientUnits') || parentDef?.units || 'objectBoundingBox') as
      | 'objectBoundingBox'
      | 'userSpaceOnUse';
    gradMap.set(id, {
      kind: tag === 'lineargradient' ? 'linear' : 'radial',
      units,
      x1: parsePercentOrNum(el.getAttribute('x1'), parentDef?.x1 ?? 0),
      y1: parsePercentOrNum(el.getAttribute('y1'), parentDef?.y1 ?? 0),
      x2: parsePercentOrNum(el.getAttribute('x2'), parentDef?.x2 ?? 1),
      y2: parsePercentOrNum(el.getAttribute('y2'), parentDef?.y2 ?? 0),
      cx: parsePercentOrNum(el.getAttribute('cx'), parentDef?.cx ?? 0.5),
      cy: parsePercentOrNum(el.getAttribute('cy'), parentDef?.cy ?? 0.5),
      r: parsePercentOrNum(el.getAttribute('r'), parentDef?.r ?? 0.5),
      stops: stops.length > 0 ? stops : (parentDef?.stops ?? [
        { offset: 0, color: '#0eb1f4', alpha: 1 },
        { offset: 1, color: '#1e3a8a', alpha: 1 },
      ]),
    });
  }

  const resolvePaint = (spec: string, alphaMul: number, bbox: VectorRect, ctm: Mat): VectorPaint => {
    const trimmed = spec.trim();
    if (!trimmed || trimmed === 'none' || trimmed === 'transparent') return { type: 'none' };
    const urlM = trimmed.match(/^url\(\s*#([^)]+)\s*\)/i);
    if (urlM) {
      const def = gradMap.get(urlM[1].trim());
      if (!def) return { type: 'solid', color: '#0eb1f4', alpha: alphaMul };
      if (def.kind === 'linear') {
        if (def.units === 'userSpaceOnUse') {
          const p1 = applyMat(ctm, def.x1, def.y1);
          const p2 = applyMat(ctm, def.x2, def.y2);
          return {
            type: 'linearGradient',
            x1: (p1.x - bbox.x) / Math.max(1, bbox.w),
            y1: (p1.y - bbox.y) / Math.max(1, bbox.h),
            x2: (p2.x - bbox.x) / Math.max(1, bbox.w),
            y2: (p2.y - bbox.y) / Math.max(1, bbox.h),
            stops: def.stops.map((s) => ({ ...s, alpha: s.alpha * alphaMul })),
          };
        }
        return {
          type: 'linearGradient',
          x1: def.x1,
          y1: def.y1,
          x2: def.x2,
          y2: def.y2,
          stops: def.stops.map((s) => ({ ...s, alpha: s.alpha * alphaMul })),
        };
      }
      if (def.units === 'userSpaceOnUse') {
        const c = applyMat(ctm, def.cx, def.cy);
        const rPx = def.r * matScaleAvg(ctm);
        return {
          type: 'radialGradient',
          cx: (c.x - bbox.x) / Math.max(1, bbox.w),
          cy: (c.y - bbox.y) / Math.max(1, bbox.h),
          r: rPx / Math.max(1, bbox.w, bbox.h),
          stops: def.stops.map((s) => ({ ...s, alpha: s.alpha * alphaMul })),
        };
      }
      return {
        type: 'radialGradient',
        cx: def.cx,
        cy: def.cy,
        r: def.r,
        stops: def.stops.map((s) => ({ ...s, alpha: s.alpha * alphaMul })),
      };
    }
    const col = parseCssColor(trimmed);
    if (!col) return { type: 'none' };
    return { type: 'solid', color: col.hex, alpha: col.alpha * alphaMul };
  };

  const objects: VectorObject[] = [];
  let seq = 1;

  const baseStyle: InheritedSvgStyle = {
    fill: '#000000',
    fillOpacity: 1,
    fillRule: 'nonzero',
    stroke: 'none',
    strokeOpacity: 1,
    strokeWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    dashArray: [],
    opacity: 1,
    fontFamily: 'MiSansVF',
    fontSize: 32,
    fontWeight: 700,
  };

  const walk = (el: Element, ctm: Mat, inherited: InheritedSvgStyle, groupId: string | null) => {
    const tag = el.localName.toLowerCase();
    if (tag === 'defs' || tag === 'style' || tag === 'title' || tag === 'desc' || tag === 'metadata') return;
    const sm = parseStyleMap(el);
    if (getProp(el, sm, 'display') === 'none' || getProp(el, sm, 'visibility') === 'hidden') return;

    const localMat = parseTransformAttr(el.getAttribute('transform'));
    const nextCtm = mulMat(ctm, localMat);

    const dashStr = getProp(el, sm, 'stroke-dasharray');
    const dashArray = dashStr
      ? dashStr === 'none'
        ? []
        : dashStr.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0)
      : inherited.dashArray;

    const style: InheritedSvgStyle = {
      fill: getProp(el, sm, 'fill') ?? inherited.fill,
      fillOpacity: parsePercentOrNum(getProp(el, sm, 'fill-opacity'), inherited.fillOpacity),
      fillRule: (getProp(el, sm, 'fill-rule') === 'evenodd' ? 'evenodd' : inherited.fillRule),
      stroke: getProp(el, sm, 'stroke') ?? inherited.stroke,
      strokeOpacity: parsePercentOrNum(getProp(el, sm, 'stroke-opacity'), inherited.strokeOpacity),
      strokeWidth: parseLength(getProp(el, sm, 'stroke-width'), inherited.strokeWidth),
      lineCap: (getProp(el, sm, 'stroke-linecap') as 'butt' | 'round' | 'square') || inherited.lineCap,
      lineJoin: (getProp(el, sm, 'stroke-linejoin') as 'miter' | 'round' | 'bevel') || inherited.lineJoin,
      dashArray,
      opacity: inherited.opacity * parsePercentOrNum(getProp(el, sm, 'opacity'), 1),
      fontFamily: getProp(el, sm, 'font-family')?.replace(/['"]/g, '').split(',')[0].trim() || inherited.fontFamily,
      fontSize: parseLength(getProp(el, sm, 'font-size'), inherited.fontSize),
      fontWeight: parseInt(getProp(el, sm, 'font-weight') || String(inherited.fontWeight), 10) || inherited.fontWeight,
    };

    if (tag === 'svg' || tag === 'g' || tag === 'a') {
      const nextG = tag === 'g' ? (el.getAttribute('id') || `svg-grp-${seq++}`) : groupId;
      for (const child of Array.from(el.children)) {
        walk(child, nextCtm, style, nextG);
      }
      return;
    }

    const scale = matScaleAvg(nextCtm);
    const idAttr = el.getAttribute('id') || '';
    const strokeWidthScaled = style.stroke !== 'none' ? Math.max(0.5, style.strokeWidth * scale) : 0;

    const pushPathObj = (subpaths: VectorSubpath[], labelPrefix: string) => {
      if (subpaths.length === 0) return;
      const tSubs = transformSubpaths(subpaths, nextCtm);
      const bbox = subpathsBBox(tSubs);
      const fillPaint = resolvePaint(style.fill, style.fillOpacity, bbox, nextCtm);
      const strokePaint = resolvePaint(style.stroke, style.strokeOpacity, bbox, nextCtm);
      const obj: VectorPathObject = {
        id: `svg-${seq++}-${Date.now().toString(36).slice(-3)}`,
        name: idAttr || `${labelPrefix} #${seq}`,
        side,
        visible: true,
        locked: false,
        opacity: style.opacity,
        blendMode: 'source-over',
        rotationDeg: 0,
        fill: fillPaint,
        stroke: {
          paint: strokePaint,
          width: strokePaint.type === 'none' ? 0 : strokeWidthScaled,
          lineCap: style.lineCap,
          lineJoin: style.lineJoin,
          dashArray: style.dashArray.map((n) => n * scale),
        },
        fillRule: style.fillRule,
        groupId,
        kind: 'path',
        subpaths: tSubs,
      };
      objects.push(obj);
    };

    if (tag === 'path') {
      const d = el.getAttribute('d') || '';
      pushPathObj(parseSvgPathD(d), '路径');
    } else if (tag === 'rect') {
      const x = parseLength(el.getAttribute('x'), 0);
      const y = parseLength(el.getAttribute('y'), 0);
      const w = parseLength(el.getAttribute('width'), 0);
      const h = parseLength(el.getAttribute('height'), 0);
      if (w <= 0 || h <= 0) return;
      const rx = Math.min(w / 2, parseLength(el.getAttribute('rx') || el.getAttribute('ry'), 0));
      const isAxisAligned = Math.abs(nextCtm[1]) < 1e-4 && Math.abs(nextCtm[2]) < 1e-4 && nextCtm[0] > 0 && nextCtm[3] > 0;
      if (isAxisAligned) {
        const p1 = applyMat(nextCtm, x, y);
        const p2 = applyMat(nextCtm, x + w, y + h);
        const bbox: VectorRect = { x: p1.x, y: p1.y, w: p2.x - p1.x, h: p2.y - p1.y };
        const strokePaint = resolvePaint(style.stroke, style.strokeOpacity, bbox, nextCtm);
        objects.push({
          id: `svg-${seq++}`,
          name: idAttr || `矩形 #${seq}`,
          side,
          visible: true,
          locked: false,
          opacity: style.opacity,
          blendMode: 'source-over',
          rotationDeg: 0,
          fill: resolvePaint(style.fill, style.fillOpacity, bbox, nextCtm),
          stroke: {
            paint: strokePaint,
            width: strokePaint.type === 'none' ? 0 : strokeWidthScaled,
            lineCap: style.lineCap,
            lineJoin: style.lineJoin,
            dashArray: style.dashArray.map((n) => n * scale),
          },
          groupId,
          kind: 'rect',
          x: bbox.x,
          y: bbox.y,
          w: bbox.w,
          h: bbox.h,
          cornerRadius: rx * scale,
        });
      } else {
        const d = `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
        pushPathObj(parseSvgPathD(d), '矩形');
      }
    } else if (tag === 'circle' || tag === 'ellipse') {
      const cx = parseLength(el.getAttribute('cx'), 0);
      const cy = parseLength(el.getAttribute('cy'), 0);
      const rx = parseLength(el.getAttribute(tag === 'circle' ? 'r' : 'rx'), 0);
      const ry = parseLength(el.getAttribute(tag === 'circle' ? 'r' : 'ry'), rx);
      if (rx <= 0 || ry <= 0) return;
      const isAxisAligned = Math.abs(nextCtm[1]) < 1e-4 && Math.abs(nextCtm[2]) < 1e-4 && nextCtm[0] > 0 && nextCtm[3] > 0;
      if (isAxisAligned) {
        const p1 = applyMat(nextCtm, cx - rx, cy - ry);
        const p2 = applyMat(nextCtm, cx + rx, cy + ry);
        const bbox: VectorRect = { x: p1.x, y: p1.y, w: p2.x - p1.x, h: p2.y - p1.y };
        const strokePaint = resolvePaint(style.stroke, style.strokeOpacity, bbox, nextCtm);
        objects.push({
          id: `svg-${seq++}`,
          name: idAttr || `椭圆 #${seq}`,
          side,
          visible: true,
          locked: false,
          opacity: style.opacity,
          blendMode: 'source-over',
          rotationDeg: 0,
          fill: resolvePaint(style.fill, style.fillOpacity, bbox, nextCtm),
          stroke: {
            paint: strokePaint,
            width: strokePaint.type === 'none' ? 0 : strokeWidthScaled,
            lineCap: style.lineCap,
            lineJoin: style.lineJoin,
            dashArray: style.dashArray.map((n) => n * scale),
          },
          groupId,
          kind: 'ellipse',
          x: bbox.x,
          y: bbox.y,
          w: bbox.w,
          h: bbox.h,
        });
      } else {
        const k = 0.55228475;
        const d = `M ${cx} ${cy - ry} C ${cx + rx * k} ${cy - ry} ${cx + rx} ${cy - ry * k} ${cx + rx} ${cy} C ${cx + rx} ${cy + ry * k} ${cx + rx * k} ${cy + ry} ${cx} ${cy + ry} C ${cx - rx * k} ${cy + ry} ${cx - rx} ${cy + ry * k} ${cx - rx} ${cy} C ${cx - rx} ${cy - ry * k} ${cx - rx * k} ${cy - ry} ${cx} ${cy - ry} Z`;
        pushPathObj(parseSvgPathD(d), '椭圆');
      }
    } else if (tag === 'polygon' || tag === 'polyline') {
      const nums = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
      const anchors: VectorAnchor[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        anchors.push({ x: nums[i], y: nums[i + 1], inHandle: null, outHandle: null, pointType: 'corner' });
      }
      if (anchors.length >= 2) {
        pushPathObj([{ closed: tag === 'polygon', anchors }], tag === 'polygon' ? '多边形' : '折线');
      }
    } else if (tag === 'line') {
      const p1 = applyMat(nextCtm, parseLength(el.getAttribute('x1'), 0), parseLength(el.getAttribute('y1'), 0));
      const p2 = applyMat(nextCtm, parseLength(el.getAttribute('x2'), 0), parseLength(el.getAttribute('y2'), 0));
      const bbox: VectorRect = {
        x: Math.min(p1.x, p2.x),
        y: Math.min(p1.y, p2.y),
        w: Math.max(1, Math.abs(p2.x - p1.x)),
        h: Math.max(1, Math.abs(p2.y - p1.y)),
      };
      const strokePaint = resolvePaint(style.stroke === 'none' ? '#000000' : style.stroke, style.strokeOpacity, bbox, nextCtm);
      objects.push({
        id: `svg-${seq++}`,
        name: idAttr || `直线 #${seq}`,
        side,
        visible: true,
        locked: false,
        opacity: style.opacity,
        blendMode: 'source-over',
        rotationDeg: 0,
        fill: { type: 'none' },
        stroke: {
          paint: strokePaint,
          width: Math.max(1, style.strokeWidth * scale),
          lineCap: style.lineCap,
          lineJoin: style.lineJoin,
          dashArray: style.dashArray.map((n) => n * scale),
        },
        groupId,
        kind: 'line',
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
      });
    } else if (tag === 'text') {
      const txt = (el.textContent || '').trim();
      if (!txt) return;
      const x = parseLength(el.getAttribute('x'), 0);
      const y = parseLength(el.getAttribute('y'), 0);
      const fs = Math.max(8, Math.round(style.fontSize * scale));
      const p = applyMat(nextCtm, x, y - style.fontSize * 0.85);
      const estW = Math.max(fs, Math.round(txt.length * fs * 0.62));
      const estH = Math.round(fs * 1.2);
      const bbox: VectorRect = { x: p.x, y: p.y, w: estW, h: estH };
      objects.push({
        id: `svg-${seq++}`,
        name: idAttr || `文字：${txt.slice(0, 14)}`,
        side,
        visible: true,
        locked: false,
        opacity: style.opacity,
        blendMode: 'source-over',
        rotationDeg: 0,
        fill: resolvePaint(style.fill, style.fillOpacity, bbox, nextCtm),
        stroke: createDefaultStroke(0),
        groupId,
        kind: 'text',
        x: p.x,
        y: p.y,
        w: estW,
        h: estH,
        text: txt,
        fontFamily: style.fontFamily || 'MiSansVF',
        fontSizePx: fs,
        fontWeight: style.fontWeight || 700,
        fontStretch: 'normal',
        letterSpacingPx: 0,
        lineHeight: 1.15,
        textAlign: 'left',
        vertical: false,
      });
    }
  };

  walk(root, rootMat, baseStyle, null);
  return { width, height, objects };
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

export function subpathsToSvgD(subpaths: VectorSubpath[]): string {
  const parts: string[] = [];
  for (const sp of subpaths) {
    const n = sp.anchors.length;
    if (n === 0) continue;
    parts.push(`M ${fmt(sp.anchors[0].x)} ${fmt(sp.anchors[0].y)}`);
    const segCount = sp.closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const a = sp.anchors[i];
      const b = sp.anchors[(i + 1) % n];
      if (!a.outHandle && !b.inHandle) {
        parts.push(`L ${fmt(b.x)} ${fmt(b.y)}`);
      } else {
        const c1 = a.outHandle ?? a;
        const c2 = b.inHandle ?? b;
        parts.push(`C ${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(b.x)} ${fmt(b.y)}`);
      }
    }
    if (sp.closed) parts.push('Z');
  }
  return parts.join(' ');
}

function polygonToSvgD(cx: number, cy: number, radius: number, sides: number, isStar: boolean, innerRatio: number): string {
  const total = isStar ? sides * 2 : sides;
  const pts: string[] = [];
  for (let i = 0; i < total; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI * 2) / total;
    const rad = isStar && i % 2 === 1 ? radius * innerRatio : radius;
    pts.push(`${i === 0 ? 'M' : 'L'} ${fmt(cx + Math.cos(ang) * rad)} ${fmt(cy + Math.sin(ang) * rad)}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

export function serializeVectorSceneToSvg(
  objects: VectorObject[],
  width: number,
  height: number,
  options?: { side?: 'front' | 'back' | 'all'; backgroundColor?: string }
): string {
  const defs: string[] = [];
  const body: string[] = [];
  let gradSeq = 1;

  const paintToAttr = (paint: VectorPaint): string => {
    if (paint.type === 'none') return 'none';
    if (paint.type === 'solid') return paint.color;
    const gid = `grad_${gradSeq++}`;
    const stopsXml = [...paint.stops]
      .sort((a, b) => a.offset - b.offset)
      .map(
        (s) =>
          `      <stop offset="${Math.round(s.offset * 100)}%" stop-color="${s.color}" stop-opacity="${fmt(s.alpha)}" />`
      )
      .join('\n');
    if (paint.type === 'linearGradient') {
      defs.push(
        `    <linearGradient id="${gid}" x1="${fmt(paint.x1 * 100)}%" y1="${fmt(paint.y1 * 100)}%" x2="${fmt(paint.x2 * 100)}%" y2="${fmt(paint.y2 * 100)}%">\n${stopsXml}\n    </linearGradient>`
      );
    } else {
      defs.push(
        `    <radialGradient id="${gid}" cx="${fmt(paint.cx * 100)}%" cy="${fmt(paint.cy * 100)}%" r="${fmt(paint.r * 100)}%">\n${stopsXml}\n    </radialGradient>`
      );
    }
    return `url(#${gid})`;
  };

  if (options?.backgroundColor) {
    body.push(`  <rect x="0" y="0" width="${fmt(width)}" height="${fmt(height)}" fill="${xmlEsc(options.backgroundColor)}" />`);
  }

  const sideFilter = options?.side ?? 'all';
  for (const obj of objects) {
    if (!obj.visible) continue;
    if (sideFilter !== 'all' && obj.side !== sideFilter) continue;

    const fillAttr = obj.kind === 'line' ? 'none' : paintToAttr(obj.fill);
    const strokeAttr = obj.stroke.width > 0 ? paintToAttr(obj.stroke.paint) : 'none';
    const commonAttrs: string[] = [
      `id="${xmlEsc(obj.id)}"`,
      `fill="${fillAttr}"`,
      `stroke="${strokeAttr}"`,
    ];
    if (strokeAttr !== 'none') {
      commonAttrs.push(`stroke-width="${fmt(obj.stroke.width)}"`);
      if (obj.stroke.lineCap !== 'butt') commonAttrs.push(`stroke-linecap="${obj.stroke.lineCap}"`);
      if (obj.stroke.lineJoin !== 'miter') commonAttrs.push(`stroke-linejoin="${obj.stroke.lineJoin}"`);
      if (obj.stroke.dashArray.length > 0) commonAttrs.push(`stroke-dasharray="${obj.stroke.dashArray.map(fmt).join(' ')}"`);
    }
    if (obj.opacity < 0.999) commonAttrs.push(`opacity="${fmt(obj.opacity)}"`);
    if (obj.fillRule === 'evenodd') commonAttrs.push('fill-rule="evenodd"');
    if (obj.blendMode && obj.blendMode !== 'source-over') {
      const cssBlend: Partial<Record<VectorBlendMode, string>> = {
        multiply: 'multiply',
        screen: 'screen',
        overlay: 'overlay',
        darken: 'darken',
        lighten: 'lighten',
        'color-dodge': 'color-dodge',
        'color-burn': 'color-burn',
        'hard-light': 'hard-light',
        'soft-light': 'soft-light',
        difference: 'difference',
        exclusion: 'exclusion',
        hue: 'hue',
        saturation: 'saturation',
        color: 'color',
        luminosity: 'luminosity',
      };
      if (cssBlend[obj.blendMode]) commonAttrs.push(`style="mix-blend-mode:${cssBlend[obj.blendMode]}"`);
    }

    const rotAttr = (cx: number, cy: number) =>
      obj.rotationDeg ? ` transform="rotate(${fmt(obj.rotationDeg)} ${fmt(cx)} ${fmt(cy)})"` : '';

    if (obj.kind === 'rect') {
      const rAttr = obj.cornerRadius > 0 ? ` rx="${fmt(obj.cornerRadius)}" ry="${fmt(obj.cornerRadius)}"` : '';
      body.push(
        `  <rect ${commonAttrs.join(' ')} x="${fmt(obj.x)}" y="${fmt(obj.y)}" width="${fmt(obj.w)}" height="${fmt(obj.h)}"${rAttr}${rotAttr(obj.x + obj.w / 2, obj.y + obj.h / 2)} />`
      );
    } else if (obj.kind === 'ellipse') {
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      body.push(
        `  <ellipse ${commonAttrs.join(' ')} cx="${fmt(cx)}" cy="${fmt(cy)}" rx="${fmt(obj.w / 2)}" ry="${fmt(obj.h / 2)}"${rotAttr(cx, cy)} />`
      );
    } else if (obj.kind === 'polygon') {
      const d = polygonToSvgD(obj.cx, obj.cy, obj.radius, obj.sides, obj.isStar, obj.innerRatio);
      body.push(`  <path ${commonAttrs.join(' ')} d="${d}"${rotAttr(obj.cx, obj.cy)} />`);
    } else if (obj.kind === 'line') {
      body.push(
        `  <line ${commonAttrs.join(' ')} x1="${fmt(obj.x1)}" y1="${fmt(obj.y1)}" x2="${fmt(obj.x2)}" y2="${fmt(obj.y2)}" />`
      );
    } else if (obj.kind === 'path') {
      const d = subpathsToSvgD(obj.subpaths);
      const b = subpathsBBox(obj.subpaths);
      body.push(`  <path ${commonAttrs.join(' ')} d="${d}"${rotAttr(b.x + b.w / 2, b.y + b.h / 2)} />`);
    } else if (obj.kind === 'text') {
      const anchor = obj.textAlign === 'center' ? 'middle' : obj.textAlign === 'right' ? 'end' : 'start';
      const xPos = obj.textAlign === 'center' ? obj.x + obj.w / 2 : obj.textAlign === 'right' ? obj.x + obj.w : obj.x;
      const lines = obj.text.split('\n');
      const tspans = lines
        .map(
          (line, idx) =>
            `<tspan x="${fmt(xPos)}" dy="${idx === 0 ? 0 : fmt(obj.fontSizePx * obj.lineHeight)}">${xmlEsc(line)}</tspan>`
        )
        .join('');
      body.push(
        `  <text ${commonAttrs.join(' ')} x="${fmt(xPos)}" y="${fmt(obj.y + obj.fontSizePx * 0.85)}" font-family="${xmlEsc(obj.fontFamily)}" font-size="${fmt(obj.fontSizePx)}" font-weight="${obj.fontWeight}" text-anchor="${anchor}"${rotAttr(obj.x + obj.w / 2, obj.y + obj.h / 2)}>${tspans}</text>`
      );
    }
  }

  const defsBlock = defs.length > 0 ? `  <defs>\n${defs.join('\n')}\n  </defs>\n` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width)}" height="${fmt(height)}" viewBox="0 0 ${fmt(width)} ${fmt(height)}">\n${defsBlock}${body.join('\n')}\n</svg>\n`;
}
