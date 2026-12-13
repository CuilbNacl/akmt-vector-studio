import {
  BooleanOp,
  Vec2,
  VectorObject,
  VectorSubpath,
} from './vectorTypes';

const EPS = 1e-5;

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function flattenCubic(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  tol: number,
  out: Vec2[],
  depth = 0
): void {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const d2 = Math.abs((p1.x - p3.x) * dy - (p1.y - p3.y) * dx);
  const d3 = Math.abs((p2.x - p3.x) * dy - (p2.y - p3.y) * dx);
  if (depth >= 8 || (d2 + d3) * (d2 + d3) <= tol * tol * (dx * dx + dy * dy + 1e-6)) {
    out.push(p3);
    return;
  }
  const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const p01 = mid(p0, p1);
  const p12 = mid(p1, p2);
  const p23 = mid(p2, p3);
  const p012 = mid(p01, p12);
  const p123 = mid(p12, p23);
  const p0123 = mid(p012, p123);
  flattenCubic(p0, p01, p012, p0123, tol, out, depth + 1);
  flattenCubic(p0123, p123, p23, p3, tol, out, depth + 1);
}

export function flattenSubpath(subpath: VectorSubpath, tolerance = 0.6): Vec2[] {
  const n = subpath.anchors.length;
  if (n < 2) return subpath.anchors.map((a) => ({ x: a.x, y: a.y }));
  const pts: Vec2[] = [{ x: subpath.anchors[0].x, y: subpath.anchors[0].y }];
  const segCount = subpath.closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const a = subpath.anchors[i];
    const b = subpath.anchors[(i + 1) % n];
    if (!a.outHandle && !b.inHandle) {
      pts.push({ x: b.x, y: b.y });
    } else {
      flattenCubic(a, a.outHandle ?? a, b.inHandle ?? b, b, tolerance, pts, 0);
    }
  }
  // Remove closing duplicate if closed
  if (subpath.closed && pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 1e-3) {
    pts.pop();
  }
  return cleanRing(pts);
}

function cleanRing(pts: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    if (out.length === 0 || dist(out[out.length - 1], p) > 1e-3) {
      out.push(p);
    }
  }
  while (out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-3) {
    out.pop();
  }
  return out;
}

function signedArea(ring: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  }
  return a * 0.5;
}

function pointInRing(pt: Vec2, ring: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    if (yi > pt.y !== yj > pt.y) {
      const xInt = ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
      if (pt.x < xInt) inside = !inside;
    }
  }
  return inside;
}

function pointInRings(pt: Vec2, rings: Vec2[][]): boolean {
  let count = 0;
  for (const r of rings) {
    if (r.length >= 3 && pointInRing(pt, r)) count++;
  }
  return count % 2 === 1;
}

function normalizeRingsOrientation(rings: Vec2[][]): Vec2[][] {
  const valid = rings.filter((r) => r.length >= 3 && Math.abs(signedArea(r)) > 1e-2);
  return valid.map((r, idx) => {
    // Determine nesting depth to assign CCW (+) for outer rings and CW (-) for holes
    const probe = r[0];
    let depth = 0;
    for (let j = 0; j < valid.length; j++) {
      if (j !== idx && pointInRing(probe, valid[j])) depth++;
    }
    const wantPositive = depth % 2 === 0;
    const area = signedArea(r);
    if ((wantPositive && area < 0) || (!wantPositive && area > 0)) {
      return [...r].reverse();
    }
    return r;
  });
}

interface Seg {
  a: Vec2;
  b: Vec2;
  owner: 'A' | 'B';
}

function segmentIntersectionParams(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): number[] {
  const r = { x: a2.x - a1.x, y: a2.y - a1.y };
  const s = { x: b2.x - b1.x, y: b2.y - b1.y };
  const rxs = r.x * s.y - r.y * s.x;
  const qp = { x: b1.x - a1.x, y: b1.y - a1.y };
  const qpxr = qp.x * r.y - qp.y * r.x;

  if (Math.abs(rxs) < 1e-8) {
    // Collinear check
    if (Math.abs(qpxr) < 1e-4 * (Math.hypot(r.x, r.y) + 1)) {
      const rDotR = r.x * r.x + r.y * r.y;
      if (rDotR < 1e-8) return [];
      const t0 = (qp.x * r.x + qp.y * r.y) / rDotR;
      const t1 = ((b2.x - a1.x) * r.x + (b2.y - a1.y) * r.y) / rDotR;
      const out: number[] = [];
      if (t0 > EPS && t0 < 1 - EPS) out.push(t0);
      if (t1 > EPS && t1 < 1 - EPS) out.push(t1);
      return out;
    }
    return [];
  }

  const t = (qp.x * s.y - qp.y * s.x) / rxs;
  const u = qpxr / rxs;
  if (t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS) {
    return [t];
  }
  return [];
}

function ringsToSegs(rings: Vec2[][], owner: 'A' | 'B'): Seg[] {
  const segs: Seg[] = [];
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      if (dist(a, b) > 1e-3) segs.push({ a, b, owner });
    }
  }
  return segs;
}

function splitSegmentsAgainst(segs: Seg[], against: Seg[]): Seg[] {
  const out: Seg[] = [];
  for (const seg of segs) {
    const ts: number[] = [0, 1];
    for (const other of against) {
      const hits = segmentIntersectionParams(seg.a, seg.b, other.a, other.b);
      for (const t of hits) ts.push(t);
    }
    ts.sort((x, y) => x - y);
    const unique: number[] = [0];
    for (const t of ts) {
      if (t - unique[unique.length - 1] > 1e-5) unique.push(t);
    }
    if (unique[unique.length - 1] < 1 - 1e-5) unique.push(1);
    else unique[unique.length - 1] = 1;

    for (let i = 0; i + 1 < unique.length; i++) {
      const t0 = unique[i];
      const t1 = unique[i + 1];
      const p0 = {
        x: seg.a.x + (seg.b.x - seg.a.x) * t0,
        y: seg.a.y + (seg.b.y - seg.a.y) * t0,
      };
      const p1 = {
        x: seg.a.x + (seg.b.x - seg.a.x) * t1,
        y: seg.a.y + (seg.b.y - seg.a.y) * t1,
      };
      if (dist(p0, p1) > 1e-3) {
        out.push({ a: p0, b: p1, owner: seg.owner });
      }
    }
  }
  return out;
}

function findSharedEdgeRelation(seg: Seg, otherSegs: Seg[]): 'none' | 'same' | 'opposite' {
  for (const o of otherSegs) {
    if (dist(seg.a, o.a) < 1e-2 && dist(seg.b, o.b) < 1e-2) return 'same';
    if (dist(seg.a, o.b) < 1e-2 && dist(seg.b, o.a) < 1e-2) return 'opposite';
  }
  return 'none';
}

function ptKey(p: Vec2): string {
  return `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
}

function traceLoops(edges: Array<{ a: Vec2; b: Vec2 }>): Vec2[][] {
  if (edges.length === 0) return [];
  const adj = new Map<string, number[]>();
  edges.forEach((e, idx) => {
    const k = ptKey(e.a);
    const list = adj.get(k);
    if (list) list.push(idx);
    else adj.set(k, [idx]);
  });

  const used = new Uint8Array(edges.length);
  const loops: Vec2[][] = [];

  for (let startIdx = 0; startIdx < edges.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = 1;
    const loop: Vec2[] = [edges[startIdx].a, edges[startIdx].b];
    const startKey = ptKey(edges[startIdx].a);
    let curPt = edges[startIdx].b;
    let prevPt = edges[startIdx].a;
    let guard = 0;

    while (ptKey(curPt) !== startKey && guard < edges.length + 5) {
      guard++;
      const cands = (adj.get(ptKey(curPt)) ?? []).filter((i) => !used[i]);
      if (cands.length === 0) break;
      let chosen = cands[0];
      if (cands.length > 1) {
        // Pick sharpest right turn (largest turning angle) so touching shapes form clean loops
        const inAng = Math.atan2(curPt.y - prevPt.y, curPt.x - prevPt.x);
        let bestTurn = Infinity;
        for (const ci of cands) {
          const nxt = edges[ci].b;
          const outAng = Math.atan2(nxt.y - curPt.y, nxt.x - curPt.x);
          let turn = outAng - inAng;
          while (turn <= -Math.PI) turn += Math.PI * 2;
          while (turn > Math.PI) turn -= Math.PI * 2;
          if (turn < bestTurn) {
            bestTurn = turn;
            chosen = ci;
          }
        }
      }
      used[chosen] = 1;
      prevPt = curPt;
      curPt = edges[chosen].b;
      if (ptKey(curPt) !== startKey) {
        loop.push(curPt);
      }
    }

    if (ptKey(curPt) === startKey && loop.length >= 3 && Math.abs(signedArea(loop)) > 0.5) {
      loops.push(simplifyCollinear(loop, 0.05));
    }
  }

  return loops;
}

function simplifyCollinear(pts: Vec2[], tol = 0.05): Vec2[] {
  if (pts.length <= 3) return pts;
  const out: Vec2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = out.length > 0 ? out[out.length - 1] : pts[n - 1];
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const vx = next.x - prev.x;
    const vy = next.y - prev.y;
    const len = Math.hypot(vx, vy);
    if (len < 1e-6) continue;
    const perp = Math.abs((cur.x - prev.x) * vy - (cur.y - prev.y) * vx) / len;
    if (perp > tol) out.push(cur);
  }
  return out.length >= 3 ? out : pts;
}

function booleanPairRings(ringsA: Vec2[][], ringsB: Vec2[][], op: BooleanOp): Vec2[][] {
  const normA = normalizeRingsOrientation(ringsA);
  const normB = normalizeRingsOrientation(ringsB);
  if (normA.length === 0) return op === 'unite' || op === 'exclude' ? normB : [];
  if (normB.length === 0) return op === 'intersect' ? [] : normA;

  const rawA = ringsToSegs(normA, 'A');
  const rawB = ringsToSegs(normB, 'B');
  const segsA = splitSegmentsAgainst(rawA, rawB);
  const segsB = splitSegmentsAgainst(rawB, rawA);

  const kept: Array<{ a: Vec2; b: Vec2 }> = [];

  for (const s of segsA) {
    const rel = findSharedEdgeRelation(s, segsB);
    if (rel === 'same') {
      if (op === 'unite' || op === 'intersect') kept.push({ a: s.a, b: s.b });
      continue;
    }
    if (rel === 'opposite') {
      if (op === 'subtract') kept.push({ a: s.a, b: s.b });
      continue;
    }
    const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    const inB = pointInRings(mid, normB);
    if (op === 'unite' && !inB) kept.push({ a: s.a, b: s.b });
    else if (op === 'intersect' && inB) kept.push({ a: s.a, b: s.b });
    else if (op === 'subtract' && !inB) kept.push({ a: s.a, b: s.b });
    else if (op === 'exclude') {
      if (!inB) kept.push({ a: s.a, b: s.b });
      else kept.push({ a: s.b, b: s.a });
    }
  }

  for (const s of segsB) {
    const rel = findSharedEdgeRelation(s, segsA);
    if (rel !== 'none') continue; // already handled above
    const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    const inA = pointInRings(mid, normA);
    if (op === 'unite' && !inA) kept.push({ a: s.a, b: s.b });
    else if (op === 'intersect' && inA) kept.push({ a: s.a, b: s.b });
    else if (op === 'subtract' && inA) kept.push({ a: s.b, b: s.a });
    else if (op === 'exclude') {
      if (!inA) kept.push({ a: s.a, b: s.b });
      else kept.push({ a: s.b, b: s.a });
    }
  }

  return normalizeRingsOrientation(traceLoops(kept));
}

export function booleanOperateObjects(
  objects: VectorObject[],
  op: BooleanOp,
  convertToSubpaths: (obj: VectorObject) => VectorSubpath[]
): VectorSubpath[] | null {
  if (objects.length < 2) return null;

  let accRings: Vec2[][] = convertToSubpaths(objects[0])
    .map((sp) => flattenSubpath(sp, 0.2))
    .filter((r) => r.length >= 3);

  for (let i = 1; i < objects.length; i++) {
    const nextRings = convertToSubpaths(objects[i])
      .map((sp) => flattenSubpath(sp, 0.2))
      .filter((r) => r.length >= 3);
    accRings = booleanPairRings(accRings, nextRings, op);
  }

  return accRings.map((ring) => ({
    closed: true,
    anchors: ring.map((p) => ({
      x: p.x,
      y: p.y,
      inHandle: null,
      outHandle: null,
      pointType: 'corner',
    })),
  }));
}
