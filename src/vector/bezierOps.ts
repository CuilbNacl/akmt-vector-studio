import {
  AlignMode,
  SmartGuideLine,
  Vec2,
  VectorAnchor,
  VectorObject,
  VectorPathObject,
  VectorRect,
  VectorSubpath,
} from './vectorTypes';

const KAPPA = 0.5522847498;

function rotPt(pt: Vec2, cx: number, cy: number, rad: number): Vec2 {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

function rotateSubpaths(subpaths: VectorSubpath[], cx: number, cy: number, deg: number): VectorSubpath[] {
  if (!deg || Math.abs(deg % 360) < 1e-4) return subpaths;
  const rad = (deg * Math.PI) / 180;
  return subpaths.map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => ({
      ...a,
      ...rotPt(a, cx, cy, rad),
      inHandle: a.inHandle ? rotPt(a.inHandle, cx, cy, rad) : null,
      outHandle: a.outHandle ? rotPt(a.outHandle, cx, cy, rad) : null,
    })),
  }));
}

export function evalCubic(p0: Vec2, c1: Vec2, c2: Vec2, p3: Vec2, t: number): Vec2 {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const a = mt2 * mt;
  const b = 3 * mt2 * t;
  const c = 3 * mt * t2;
  const d = t2 * t;
  return {
    x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
    y: a * p0.y + b * c1.y + c * c2.y + d * p3.y,
  };
}

export function commandsToSubpaths(cmds: number[] | null | undefined): VectorSubpath[] {
  if (!cmds || cmds.length === 0) return [];
  const subpaths: VectorSubpath[] = [];
  let current: VectorSubpath | null = null;
  let curX = 0;
  let curY = 0;
  let i = 0;

  const pushCurrent = () => {
    if (current && current.anchors.length > 0) {
      subpaths.push(current);
    }
    current = null;
  };

  while (i < cmds.length) {
    const op = cmds[i++];
    if (op === 0) {
      if (i + 1 >= cmds.length) break;
      pushCurrent();
      curX = cmds[i++];
      curY = cmds[i++];
      current = {
        closed: false,
        anchors: [{ x: curX, y: curY, inHandle: null, outHandle: null, pointType: 'corner' }],
      };
    } else if (op === 1) {
      if (i + 1 >= cmds.length) break;
      const x = cmds[i++];
      const y = cmds[i++];
      if (!current) {
        current = {
          closed: false,
          anchors: [{ x, y, inHandle: null, outHandle: null, pointType: 'corner' }],
        };
      } else {
        const last = current.anchors[current.anchors.length - 1];
        if (Math.hypot(x - last.x, y - last.y) > 0.05) {
          current.anchors.push({ x, y, inHandle: null, outHandle: null, pointType: 'corner' });
        }
      }
      curX = x;
      curY = y;
    } else if (op === 2) {
      if (i + 5 >= cmds.length) break;
      const x1 = cmds[i++];
      const y1 = cmds[i++];
      const x2 = cmds[i++];
      const y2 = cmds[i++];
      const x3 = cmds[i++];
      const y3 = cmds[i++];
      if (!current) {
        current = {
          closed: false,
          anchors: [{ x: curX, y: curY, inHandle: null, outHandle: null, pointType: 'corner' }],
        };
      }
      const prev = current.anchors[current.anchors.length - 1];
      prev.outHandle = { x: x1, y: y1 };
      current.anchors.push({
        x: x3,
        y: y3,
        inHandle: { x: x2, y: y2 },
        outHandle: null,
        pointType: 'smooth',
      });
      curX = x3;
      curY = y3;
    } else if (op === 3) {
      if (i + 3 >= cmds.length) break;
      const qx = cmds[i++];
      const qy = cmds[i++];
      const x3 = cmds[i++];
      const y3 = cmds[i++];
      if (!current) {
        current = {
          closed: false,
          anchors: [{ x: curX, y: curY, inHandle: null, outHandle: null, pointType: 'corner' }],
        };
      }
      const c1x = curX + (2 / 3) * (qx - curX);
      const c1y = curY + (2 / 3) * (qy - curY);
      const c2x = x3 + (2 / 3) * (qx - x3);
      const c2y = y3 + (2 / 3) * (qy - y3);
      const prev = current.anchors[current.anchors.length - 1];
      prev.outHandle = { x: c1x, y: c1y };
      current.anchors.push({
        x: x3,
        y: y3,
        inHandle: { x: c2x, y: c2y },
        outHandle: null,
        pointType: 'smooth',
      });
      curX = x3;
      curY = y3;
    } else if (op === 4) {
      if (current && current.anchors.length >= 2) {
        const first = current.anchors[0];
        const last = current.anchors[current.anchors.length - 1];
        if (Math.hypot(last.x - first.x, last.y - first.y) <= 0.5) {
          if (last.inHandle) first.inHandle = last.inHandle;
          current.anchors.pop();
        }
        current.closed = true;
      }
      pushCurrent();
    } else {
      break;
    }
  }
  pushCurrent();
  return subpaths;
}

function unrotatedSubpaths(obj: VectorObject): VectorSubpath[] {
  if (obj.kind === 'path') {
    return obj.subpaths.map((sp) => ({
      closed: sp.closed,
      anchors: sp.anchors.map((a) => ({
        ...a,
        inHandle: a.inHandle ? { ...a.inHandle } : null,
        outHandle: a.outHandle ? { ...a.outHandle } : null,
      })),
    }));
  }
  if (obj.kind === 'rect') {
    const { x, y, w, h } = obj;
    const r = Math.max(0, Math.min(obj.cornerRadius || 0, w / 2, h / 2));
    if (r <= 0.5) {
      return [
        {
          closed: true,
          anchors: [
            { x, y, inHandle: null, outHandle: null, pointType: 'corner' },
            { x: x + w, y, inHandle: null, outHandle: null, pointType: 'corner' },
            { x: x + w, y: y + h, inHandle: null, outHandle: null, pointType: 'corner' },
            { x, y: y + h, inHandle: null, outHandle: null, pointType: 'corner' },
          ],
        },
      ];
    }
    const k = r * KAPPA;
    return [
      {
        closed: true,
        anchors: [
          { x: x + r, y, inHandle: { x: x + r - k, y }, outHandle: null, pointType: 'smooth' },
          { x: x + w - r, y, inHandle: null, outHandle: { x: x + w - r + k, y }, pointType: 'smooth' },
          { x: x + w, y: y + r, inHandle: { x: x + w, y: y + r - k }, outHandle: null, pointType: 'smooth' },
          { x: x + w, y: y + h - r, inHandle: null, outHandle: { x: x + w, y: y + h - r + k }, pointType: 'smooth' },
          { x: x + w - r, y: y + h, inHandle: { x: x + w - r + k, y: y + h }, outHandle: null, pointType: 'smooth' },
          { x: x + r, y: y + h, inHandle: null, outHandle: { x: x + r - k, y: y + h }, pointType: 'smooth' },
          { x, y: y + h - r, inHandle: { x, y: y + h - r + k }, outHandle: null, pointType: 'smooth' },
          { x, y: y + r, inHandle: null, outHandle: { x, y: y + r - k }, pointType: 'smooth' },
        ],
      },
    ];
  }
  if (obj.kind === 'ellipse') {
    const rx = obj.w / 2;
    const ry = obj.h / 2;
    const cx = obj.x + rx;
    const cy = obj.y + ry;
    const kx = rx * KAPPA;
    const ky = ry * KAPPA;
    return [
      {
        closed: true,
        anchors: [
          { x: cx, y: cy - ry, inHandle: { x: cx - kx, y: cy - ry }, outHandle: { x: cx + kx, y: cy - ry }, pointType: 'symmetric' },
          { x: cx + rx, y: cy, inHandle: { x: cx + rx, y: cy - ky }, outHandle: { x: cx + rx, y: cy + ky }, pointType: 'symmetric' },
          { x: cx, y: cy + ry, inHandle: { x: cx + kx, y: cy + ry }, outHandle: { x: cx - kx, y: cy + ry }, pointType: 'symmetric' },
          { x: cx - rx, y: cy, inHandle: { x: cx - rx, y: cy + ky }, outHandle: { x: cx - rx, y: cy - ky }, pointType: 'symmetric' },
        ],
      },
    ];
  }
  if (obj.kind === 'polygon') {
    const sides = Math.max(3, Math.round(obj.sides));
    const total = obj.isStar ? sides * 2 : sides;
    const anchors: VectorAnchor[] = [];
    for (let i = 0; i < total; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / total;
      const rad = obj.isStar && i % 2 === 1 ? obj.radius * obj.innerRatio : obj.radius;
      anchors.push({
        x: obj.cx + Math.cos(ang) * rad,
        y: obj.cy + Math.sin(ang) * rad,
        inHandle: null,
        outHandle: null,
        pointType: 'corner',
      });
    }
    return [{ closed: true, anchors }];
  }
  if (obj.kind === 'line') {
    return [
      {
        closed: false,
        anchors: [
          { x: obj.x1, y: obj.y1, inHandle: null, outHandle: null, pointType: 'corner' },
          { x: obj.x2, y: obj.y2, inHandle: null, outHandle: null, pointType: 'corner' },
        ],
      },
    ];
  }
  // text bbox
  return [
    {
      closed: true,
      anchors: [
        { x: obj.x, y: obj.y, inHandle: null, outHandle: null, pointType: 'corner' },
        { x: obj.x + obj.w, y: obj.y, inHandle: null, outHandle: null, pointType: 'corner' },
        { x: obj.x + obj.w, y: obj.y + obj.h, inHandle: null, outHandle: null, pointType: 'corner' },
        { x: obj.x, y: obj.y + obj.h, inHandle: null, outHandle: null, pointType: 'corner' },
      ],
    },
  ];
}

function rawSubpathsBBox(subpaths: VectorSubpath[]): VectorRect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const track = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const sp of subpaths) {
    const n = sp.anchors.length;
    if (n === 0) continue;
    for (let i = 0; i < n; i++) {
      track(sp.anchors[i].x, sp.anchors[i].y);
    }
    const segCount = sp.closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const a = sp.anchors[i];
      const b = sp.anchors[(i + 1) % n];
      if (!a.outHandle && !b.inHandle) continue;
      const c1 = a.outHandle ?? a;
      const c2 = b.inHandle ?? b;
      for (let s = 1; s < 20; s++) {
        const pt = evalCubic(a, c1, c2, b, s / 20);
        track(pt.x, pt.y);
      }
    }
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 1, h: 1 };
  return {
    x: minX,
    y: minY,
    w: Math.max(1, maxX - minX),
    h: Math.max(1, maxY - minY),
  };
}

export function shapeToSubpaths(obj: VectorObject): VectorSubpath[] {
  const base = unrotatedSubpaths(obj);
  if (!obj.rotationDeg || Math.abs(obj.rotationDeg % 360) < 1e-4) return base;
  const box = rawSubpathsBBox(base);
  return rotateSubpaths(base, box.x + box.w / 2, box.y + box.h / 2, obj.rotationDeg);
}

export function subpathsToPath2D(subpaths: VectorSubpath[]): Path2D {
  const p = new Path2D();
  for (const sp of subpaths) {
    const n = sp.anchors.length;
    if (n === 0) continue;
    p.moveTo(sp.anchors[0].x, sp.anchors[0].y);
    const segCount = sp.closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const a = sp.anchors[i];
      const b = sp.anchors[(i + 1) % n];
      if (!a.outHandle && !b.inHandle) {
        p.lineTo(b.x, b.y);
      } else {
        const c1 = a.outHandle ?? a;
        const c2 = b.inHandle ?? b;
        p.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, b.x, b.y);
      }
    }
    if (sp.closed) p.closePath();
  }
  return p;
}

export function getObjectBBox(obj: VectorObject): VectorRect {
  if (!obj.rotationDeg || Math.abs(obj.rotationDeg % 360) < 1e-4) {
    if (obj.kind === 'rect' || obj.kind === 'ellipse' || obj.kind === 'text') {
      return { x: obj.x, y: obj.y, w: Math.max(1, obj.w), h: Math.max(1, obj.h) };
    }
    if (obj.kind === 'line') {
      const x = Math.min(obj.x1, obj.x2);
      const y = Math.min(obj.y1, obj.y2);
      return {
        x,
        y,
        w: Math.max(1, Math.abs(obj.x2 - obj.x1)),
        h: Math.max(1, Math.abs(obj.y2 - obj.y1)),
      };
    }
  }
  return rawSubpathsBBox(shapeToSubpaths(obj));
}

export function getSelectionBBox(objs: VectorObject[]): VectorRect | null {
  if (objs.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const o of objs) {
    const b = getObjectBBox(o);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

export function convertObjectToPath(obj: VectorObject): VectorPathObject {
  const subpaths = shapeToSubpaths(obj);
  return {
    id: obj.id,
    name: obj.name,
    side: obj.side,
    visible: obj.visible,
    locked: obj.locked,
    opacity: obj.opacity,
    blendMode: obj.blendMode,
    rotationDeg: 0,
    fill: obj.fill,
    stroke: obj.stroke,
    fillRule: obj.fillRule,
    groupId: obj.groupId,
    akmt: obj.akmt,
    kind: 'path',
    subpaths,
  };
}

export function translateObject(obj: VectorObject, dx: number, dy: number): VectorObject {
  if (obj.kind === 'rect' || obj.kind === 'ellipse' || obj.kind === 'text') {
    return { ...obj, x: obj.x + dx, y: obj.y + dy };
  }
  if (obj.kind === 'polygon') {
    return { ...obj, cx: obj.cx + dx, cy: obj.cy + dy };
  }
  if (obj.kind === 'line') {
    return { ...obj, x1: obj.x1 + dx, y1: obj.y1 + dy, x2: obj.x2 + dx, y2: obj.y2 + dy };
  }
  return {
    ...obj,
    subpaths: obj.subpaths.map((sp) => ({
      ...sp,
      anchors: sp.anchors.map((a) => ({
        ...a,
        x: a.x + dx,
        y: a.y + dy,
        inHandle: a.inHandle ? { x: a.inHandle.x + dx, y: a.inHandle.y + dy } : null,
        outHandle: a.outHandle ? { x: a.outHandle.x + dx, y: a.outHandle.y + dy } : null,
      })),
    })),
  };
}

export function scaleObjectInBox(obj: VectorObject, oldBox: VectorRect, newBox: VectorRect): VectorObject {
  const sx = newBox.w / Math.max(1, oldBox.w);
  const sy = newBox.h / Math.max(1, oldBox.h);
  const mapX = (x: number) => newBox.x + (x - oldBox.x) * sx;
  const mapY = (y: number) => newBox.y + (y - oldBox.y) * sy;

  if (obj.kind === 'rect') {
    return {
      ...obj,
      x: mapX(obj.x),
      y: mapY(obj.y),
      w: Math.max(1, obj.w * sx),
      h: Math.max(1, obj.h * sy),
      cornerRadius: obj.cornerRadius * Math.min(sx, sy),
    };
  }
  if (obj.kind === 'ellipse') {
    return {
      ...obj,
      x: mapX(obj.x),
      y: mapY(obj.y),
      w: Math.max(1, obj.w * sx),
      h: Math.max(1, obj.h * sy),
    };
  }
  if (obj.kind === 'text') {
    return {
      ...obj,
      x: mapX(obj.x),
      y: mapY(obj.y),
      w: Math.max(1, obj.w * sx),
      h: Math.max(1, obj.h * sy),
      fontSizePx: Math.max(6, Math.round(obj.fontSizePx * sy)),
    };
  }
  if (obj.kind === 'polygon') {
    return {
      ...obj,
      cx: mapX(obj.cx),
      cy: mapY(obj.cy),
      radius: Math.max(2, obj.radius * ((sx + sy) / 2)),
    };
  }
  if (obj.kind === 'line') {
    return {
      ...obj,
      x1: mapX(obj.x1),
      y1: mapY(obj.y1),
      x2: mapX(obj.x2),
      y2: mapY(obj.y2),
    };
  }
  return {
    ...obj,
    subpaths: obj.subpaths.map((sp) => ({
      ...sp,
      anchors: sp.anchors.map((a) => ({
        ...a,
        x: mapX(a.x),
        y: mapY(a.y),
        inHandle: a.inHandle ? { x: mapX(a.inHandle.x), y: mapY(a.inHandle.y) } : null,
        outHandle: a.outHandle ? { x: mapX(a.outHandle.x), y: mapY(a.outHandle.y) } : null,
      })),
    })),
  };
}

export function flipObject(obj: VectorObject, axis: 'h' | 'v', pivot: Vec2): VectorObject {
  const fx = (x: number) => (axis === 'h' ? 2 * pivot.x - x : x);
  const fy = (y: number) => (axis === 'v' ? 2 * pivot.y - y : y);
  const rot = obj.rotationDeg ? -obj.rotationDeg : 0;

  if (obj.kind === 'rect' || obj.kind === 'ellipse' || obj.kind === 'text') {
    return {
      ...obj,
      x: axis === 'h' ? 2 * pivot.x - obj.x - obj.w : obj.x,
      y: axis === 'v' ? 2 * pivot.y - obj.y - obj.h : obj.y,
      rotationDeg: rot,
    };
  }
  if (obj.kind === 'polygon') {
    return { ...obj, cx: fx(obj.cx), cy: fy(obj.cy), rotationDeg: rot };
  }
  if (obj.kind === 'line') {
    return { ...obj, x1: fx(obj.x1), y1: fy(obj.y1), x2: fx(obj.x2), y2: fy(obj.y2), rotationDeg: rot };
  }
  return {
    ...obj,
    rotationDeg: rot,
    subpaths: obj.subpaths.map((sp) => ({
      ...sp,
      anchors: sp.anchors.map((a) => ({
        ...a,
        x: fx(a.x),
        y: fy(a.y),
        inHandle: a.inHandle ? { x: fx(a.inHandle.x), y: fy(a.inHandle.y) } : null,
        outHandle: a.outHandle ? { x: fx(a.outHandle.x), y: fy(a.outHandle.y) } : null,
      })),
    })),
  };
}

export function toggleAnchorPointType(
  anchor: VectorAnchor,
  prev: VectorAnchor | null,
  next: VectorAnchor | null
): VectorAnchor {
  if (anchor.inHandle || anchor.outHandle) {
    return { ...anchor, inHandle: null, outHandle: null, pointType: 'corner' };
  }
  const pPrev = prev ?? anchor;
  const pNext = next ?? anchor;
  let tx = pNext.x - pPrev.x;
  let ty = pNext.y - pPrev.y;
  const len = Math.hypot(tx, ty);
  if (len < 1e-3) {
    tx = 1;
    ty = 0;
  } else {
    tx /= len;
    ty /= len;
  }
  const dPrev = prev ? Math.hypot(anchor.x - prev.x, anchor.y - prev.y) / 3 : 24;
  const dNext = next ? Math.hypot(next.x - anchor.x, next.y - anchor.y) / 3 : 24;
  return {
    ...anchor,
    inHandle: prev ? { x: anchor.x - tx * dPrev, y: anchor.y - ty * dPrev } : null,
    outHandle: next ? { x: anchor.x + tx * dNext, y: anchor.y + ty * dNext } : null,
    pointType: 'smooth',
  };
}

export function insertAnchorOnSubpath(
  subpath: VectorSubpath,
  segIndex: number,
  t: number
): VectorSubpath {
  const n = subpath.anchors.length;
  const segCount = subpath.closed ? n : n - 1;
  if (segIndex < 0 || segIndex >= segCount) return subpath;
  const tc = Math.max(0.01, Math.min(0.99, t));
  const a = subpath.anchors[segIndex];
  const nextIdx = (segIndex + 1) % n;
  const b = subpath.anchors[nextIdx];

  const anchors = subpath.anchors.map((pt) => ({
    ...pt,
    inHandle: pt.inHandle ? { ...pt.inHandle } : null,
    outHandle: pt.outHandle ? { ...pt.outHandle } : null,
  }));

  if (!a.outHandle && !b.inHandle) {
    const nx = a.x + (b.x - a.x) * tc;
    const ny = a.y + (b.y - a.y) * tc;
    anchors.splice(segIndex + 1, 0, {
      x: nx,
      y: ny,
      inHandle: null,
      outHandle: null,
      pointType: 'corner',
    });
    return { ...subpath, anchors };
  }

  const p0 = a;
  const p1 = a.outHandle ?? a;
  const p2 = b.inHandle ?? b;
  const p3 = b;
  const lerp = (u: Vec2, v: Vec2): Vec2 => ({
    x: u.x + (v.x - u.x) * tc,
    y: u.y + (v.y - u.y) * tc,
  });
  const q0 = lerp(p0, p1);
  const q1 = lerp(p1, p2);
  const q2 = lerp(p2, p3);
  const r0 = lerp(q0, q1);
  const r1 = lerp(q1, q2);
  const s = lerp(r0, r1);

  anchors[segIndex].outHandle = q0;
  anchors[nextIdx].inHandle = q2;
  anchors.splice(segIndex + 1, 0, {
    x: s.x,
    y: s.y,
    inHandle: r0,
    outHandle: r1,
    pointType: 'smooth',
  });
  return { ...subpath, anchors };
}

function pointToSegDist(pt: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

function sampleSubpathPoints(sp: VectorSubpath, stepsPerCurve = 16): Vec2[] {
  const pts: Vec2[] = [];
  const n = sp.anchors.length;
  if (n === 0) return pts;
  const segCount = sp.closed ? n : n - 1;
  pts.push({ x: sp.anchors[0].x, y: sp.anchors[0].y });
  for (let i = 0; i < segCount; i++) {
    const a = sp.anchors[i];
    const b = sp.anchors[(i + 1) % n];
    if (!a.outHandle && !b.inHandle) {
      pts.push({ x: b.x, y: b.y });
    } else {
      const c1 = a.outHandle ?? a;
      const c2 = b.inHandle ?? b;
      for (let s = 1; s <= stepsPerCurve; s++) {
        pts.push(evalCubic(a, c1, c2, b, s / stepsPerCurve));
      }
    }
  }
  return pts;
}

function pointInPolygonRay(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function hitTestVectorObject(obj: VectorObject, pt: Vec2, tolerance = 8): boolean {
  if (!obj.visible || obj.locked) return false;
  const bbox = getObjectBBox(obj);
  const strokeTol = Math.max(tolerance, (obj.stroke.width || 0) / 2 + 4);
  if (
    pt.x < bbox.x - strokeTol ||
    pt.x > bbox.x + bbox.w + strokeTol ||
    pt.y < bbox.y - strokeTol ||
    pt.y > bbox.y + bbox.h + strokeTol
  ) {
    return false;
  }
  if (obj.kind === 'text') return true;

  const subpaths = shapeToSubpaths(obj);
  const hasFill = obj.kind !== 'line' && obj.fill.type !== 'none';
  const hasStroke = obj.stroke.width > 0 && obj.stroke.paint.type !== 'none';

  // Stroke / edge proximity hit
  if (hasStroke || !hasFill) {
    for (const sp of subpaths) {
      const pts = sampleSubpathPoints(sp, 18);
      for (let i = 0; i + 1 < pts.length; i++) {
        if (pointToSegDist(pt, pts[i], pts[i + 1]) <= strokeTol) return true;
      }
    }
  }

  // Fill hit (even-odd across subpaths so compound holes aren't solid-hit)
  if (hasFill) {
    let insideCount = 0;
    for (const sp of subpaths) {
      if (!sp.closed && sp.anchors.length < 3) continue;
      const pts = sampleSubpathPoints(sp, 18);
      if (pts.length >= 3 && pointInPolygonRay(pt, pts)) insideCount++;
    }
    if (obj.fillRule === 'evenodd') return insideCount % 2 === 1;
    return insideCount > 0;
  }
  return false;
}

export function findNearestPathSegment(
  subpaths: VectorSubpath[],
  pt: Vec2,
  maxDist = 10
): { subpathIndex: number; segIndex: number; t: number; point: Vec2; dist: number } | null {
  let best: { subpathIndex: number; segIndex: number; t: number; point: Vec2; dist: number } | null = null;
  for (let si = 0; si < subpaths.length; si++) {
    const sp = subpaths[si];
    const n = sp.anchors.length;
    const segCount = sp.closed ? n : n - 1;
    for (let segIndex = 0; segIndex < segCount; segIndex++) {
      const a = sp.anchors[segIndex];
      const b = sp.anchors[(segIndex + 1) % n];
      const c1 = a.outHandle ?? a;
      const c2 = b.inHandle ?? b;
      const steps = !a.outHandle && !b.inHandle ? 10 : 24;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const p = !a.outHandle && !b.inHandle
          ? { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
          : evalCubic(a, c1, c2, b, t);
        const dist = Math.hypot(pt.x - p.x, pt.y - p.y);
        if (dist <= maxDist && (!best || dist < best.dist)) {
          best = { subpathIndex: si, segIndex, t, point: p, dist };
        }
      }
    }
  }
  return best;
}

export function computeSmartGuides(
  movingBox: VectorRect,
  otherBoxes: VectorRect[],
  artboard: { w: number; h: number },
  threshold = 6
): { dx: number; dy: number; guides: SmartGuideLine[] } {
  const mXs = [movingBox.x, movingBox.x + movingBox.w / 2, movingBox.x + movingBox.w];
  const mYs = [movingBox.y, movingBox.y + movingBox.h / 2, movingBox.y + movingBox.h];

  const refBoxes: VectorRect[] = [{ x: 0, y: 0, w: artboard.w, h: artboard.h }, ...otherBoxes];

  let bestDx = 0;
  let bestDistX = threshold + 1;
  let bestGuideX: SmartGuideLine | null = null;

  let bestDy = 0;
  let bestDistY = threshold + 1;
  let bestGuideY: SmartGuideLine | null = null;

  for (const rb of refBoxes) {
    const rXs = [rb.x, rb.x + rb.w / 2, rb.x + rb.w];
    for (const mx of mXs) {
      for (const rx of rXs) {
        const d = Math.abs(rx - mx);
        if (d < bestDistX) {
          bestDistX = d;
          bestDx = rx - mx;
          bestGuideX = {
            orientation: 'v',
            pos: rx,
            from: Math.min(movingBox.y, rb.y),
            to: Math.max(movingBox.y + movingBox.h, rb.y + rb.h),
          };
        }
      }
    }

    const rYs = [rb.y, rb.y + rb.h / 2, rb.y + rb.h];
    for (const my of mYs) {
      for (const ry of rYs) {
        const d = Math.abs(ry - my);
        if (d < bestDistY) {
          bestDistY = d;
          bestDy = ry - my;
          bestGuideY = {
            orientation: 'h',
            pos: ry,
            from: Math.min(movingBox.x, rb.x),
            to: Math.max(movingBox.x + movingBox.w, rb.x + rb.w),
          };
        }
      }
    }
  }

  const guides: SmartGuideLine[] = [];
  if (bestGuideX && bestDistX <= threshold) guides.push(bestGuideX);
  else bestDx = 0;
  if (bestGuideY && bestDistY <= threshold) guides.push(bestGuideY);
  else bestDy = 0;
  return { dx: bestDx, dy: bestDy, guides };
}

export function alignObjects(
  objs: VectorObject[],
  selectedIds: Set<string>,
  mode: AlignMode,
  artboard: { w: number; h: number },
  relativeToArtboard = false
): VectorObject[] {
  const selected = objs.filter((o) => selectedIds.has(o.id));
  if (selected.length === 0) return objs;
  const boxes = new Map<string, VectorRect>();
  for (const o of selected) boxes.set(o.id, getObjectBBox(o));

  if ((mode === 'distributeH' || mode === 'distributeV') && selected.length >= 3) {
    const sorted = [...selected].sort((a, b) => {
      const ba = boxes.get(a.id)!;
      const bb = boxes.get(b.id)!;
      return mode === 'distributeH' ? ba.x - bb.x : ba.y - bb.y;
    });
    const first = boxes.get(sorted[0].id)!;
    const last = boxes.get(sorted[sorted.length - 1].id)!;
    const deltas = new Map<string, Vec2>();
    if (mode === 'distributeH') {
      const totalSpan = last.x + last.w - first.x;
      const sumW = sorted.reduce((acc, o) => acc + boxes.get(o.id)!.w, 0);
      const gap = (totalSpan - sumW) / (sorted.length - 1);
      let cursor = first.x;
      for (const o of sorted) {
        const b = boxes.get(o.id)!;
        deltas.set(o.id, { x: cursor - b.x, y: 0 });
        cursor += b.w + gap;
      }
    } else {
      const totalSpan = last.y + last.h - first.y;
      const sumH = sorted.reduce((acc, o) => acc + boxes.get(o.id)!.h, 0);
      const gap = (totalSpan - sumH) / (sorted.length - 1);
      let cursor = first.y;
      for (const o of sorted) {
        const b = boxes.get(o.id)!;
        deltas.set(o.id, { x: 0, y: cursor - b.y });
        cursor += b.h + gap;
      }
    }
    return objs.map((o) => {
      const d = deltas.get(o.id);
      return d ? translateObject(o, d.x, d.y) : o;
    });
  }

  const refBox: VectorRect =
    relativeToArtboard || selected.length === 1
      ? { x: 0, y: 0, w: artboard.w, h: artboard.h }
      : getSelectionBBox(selected)!;

  return objs.map((o) => {
    if (!selectedIds.has(o.id)) return o;
    const b = boxes.get(o.id)!;
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = refBox.x - b.x;
    else if (mode === 'centerH') dx = refBox.x + refBox.w / 2 - (b.x + b.w / 2);
    else if (mode === 'right') dx = refBox.x + refBox.w - (b.x + b.w);
    else if (mode === 'top') dy = refBox.y - b.y;
    else if (mode === 'centerV') dy = refBox.y + refBox.h / 2 - (b.y + b.h / 2);
    else if (mode === 'bottom') dy = refBox.y + refBox.h - (b.y + b.h);
    return dx || dy ? translateObject(o, dx, dy) : o;
  });
}
