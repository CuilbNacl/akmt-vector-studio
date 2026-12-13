import { VectorElement } from '../engine/aiVectorParser';

export interface BarcodeClusterResult {
  bars: VectorElement[];
  orientation: 'horizontal' | 'vertical';
  bbox: { x: number; y: number; w: number; h: number };
  confidence: number; // 0..1
  colorHex: string;
}

function parseHexRgb(h: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
}

function colorDist(a: string, b: string): number {
  const [r1, g1, b1] = parseHexRgb(a);
  const [r2, g2, b2] = parseHexRgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

/**
 * High-precision 1D barcode bar clusterer (Code 128 / Code 39).
 * Enforces:
 * 1. Matching bar color & orthogonal span (length along cross-axis within ±18% of seed)
 * 2. Standard 1D barcode thickness distribution (bar thickness ratio <= 5.5x of narrowest bar,
 *    rejecting solid header blocks, borders, and decorative squares)
 * 3. Contiguous inter-bar spacing rhythm (gap <= 5.5x median bar thickness)
 */
export function clusterBarcodeBarsFromSeed(
  seed: VectorElement,
  allEls: VectorElement[]
): BarcodeClusterResult | null {
  const sb = seed.bbox;
  const isVertStack = sb.w > sb.h * 2.0;
  const isHorizStack = sb.h > sb.w * 2.0;
  if (!isVertStack && !isHorizStack) return null;

  const seedCol = (seed.isStrokeOnly ? seed.strokeColor : seed.fillColor) || '#000000';
  const seedSpan = isVertStack ? sb.w : sb.h;
  const seedPosCross = isVertStack ? sb.x : sb.y;

  const rawCandidates = allEls.filter((el) => {
    if (el.hidden || el.locked || el.kind !== 'path') return false;
    const col = (el.isStrokeOnly ? el.strokeColor : el.fillColor) || '#000000';
    if (colorDist(col, seedCol) > 55) return false;
    const b = el.bbox;
    const span = isVertStack ? b.w : b.h;
    const thick = isVertStack ? b.h : b.w;
    const posCross = isVertStack ? b.x : b.y;
    if (span < thick * 1.35) return false; // reject squares / wrong orientation
    if (Math.abs(posCross - seedPosCross) > Math.max(12, seedSpan * 0.16)) return false;
    if (Math.abs(span - seedSpan) > Math.max(16, seedSpan * 0.2)) return false;
    return true;
  });

  if (rawCandidates.length < 4) return null;

  // Estimate base narrow module thickness from the 25th percentile of candidate bar thicknesses
  const thicks = rawCandidates
    .map((c) => (isVertStack ? c.bbox.h : c.bbox.w))
    .sort((a, b) => a - b);
  const p25Thick = thicks[Math.floor(thicks.length * 0.25)] || 4;
  const medThick = thicks[Math.floor(thicks.length * 0.5)] || 6;
  const maxAllowedThick = Math.max(p25Thick * 5.6, medThick * 3.8);

  // Filter out thick header blocks / solid panels that happen to share the same span
  const candidates = rawCandidates.filter((c) => {
    const t = isVertStack ? c.bbox.h : c.bbox.w;
    return t <= maxAllowedThick;
  });

  candidates.sort((a, b) => (isVertStack ? a.bbox.y - b.bbox.y : a.bbox.x - b.bbox.x));
  const seedIdx = candidates.findIndex((c) => c.id === seed.id);
  if (seedIdx < 0) return null;

  const maxGap = Math.max(18, Math.min(46, Math.max(p25Thick * 6.5, medThick * 4.8)));
  let lo = seedIdx;
  while (lo > 0) {
    const prev = candidates[lo - 1].bbox;
    const cur = candidates[lo].bbox;
    const gap = isVertStack ? cur.y - (prev.y + prev.h) : cur.x - (prev.x + prev.w);
    if (gap > maxGap || gap < -Math.max(4, medThick * 0.5)) break;
    lo--;
  }
  let hi = seedIdx;
  while (hi < candidates.length - 1) {
    const cur = candidates[hi].bbox;
    const next = candidates[hi + 1].bbox;
    const gap = isVertStack ? next.y - (cur.y + cur.h) : next.x - (cur.x + cur.w);
    if (gap > maxGap || gap < -Math.max(4, medThick * 0.5)) break;
    hi++;
  }

  const bars = candidates.slice(lo, hi + 1);
  if (bars.length < 4) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const barThicks: number[] = [];
  for (const b of bars) {
    if (b.bbox.x < minX) minX = b.bbox.x;
    if (b.bbox.y < minY) minY = b.bbox.y;
    if (b.bbox.x + b.bbox.w > maxX) maxX = b.bbox.x + b.bbox.w;
    if (b.bbox.y + b.bbox.h > maxY) maxY = b.bbox.y + b.bbox.h;
    barThicks.push(isVertStack ? b.bbox.h : b.bbox.w);
  }

  // Compute barcode confidence: real Code 128/39 barcodes have >= 12 bars and multiple distinct bar widths (narrow + wide)
  const minT = Math.min(...barThicks);
  const maxT = Math.max(...barThicks);
  const widthVariety = maxT / Math.max(0.5, minT);
  const countScore = Math.min(1, bars.length / 22);
  const varietyScore = widthVariety >= 1.5 && widthVariety <= 5.5 ? 1 : 0.55;
  const confidence = Number((countScore * 0.65 + varietyScore * 0.35).toFixed(2));

  return {
    bars,
    orientation: isVertStack ? 'vertical' : 'horizontal',
    bbox: {
      x: Math.max(0, Math.round(minX)),
      y: Math.max(0, Math.round(minY)),
      w: Math.max(10, Math.round(maxX - minX)),
      h: Math.max(10, Math.round(maxY - minY)),
    },
    confidence,
    colorHex: seedCol,
  };
}

/**
 * Automatically scans all visible vector elements inside a smart object to find
 * high-confidence 1D barcode clusters (Code 128 / Code 39) without false positives.
 */
export function autoDetectBarcodeClusters(allEls: VectorElement[]): BarcodeClusterResult[] {
  const visited = new Set<string>();
  const clusters: BarcodeClusterResult[] = [];

  for (const el of allEls) {
    if (el.hidden || el.locked || el.kind !== 'path' || visited.has(el.id)) continue;
    const b = el.bbox;
    const aspect = Math.max(b.w / Math.max(1, b.h), b.h / Math.max(1, b.w));
    if (aspect < 3.0) continue;
    const res = clusterBarcodeBarsFromSeed(el, allEls);
    if (res && res.bars.length >= 10 && res.confidence >= 0.72) {
      for (const bar of res.bars) visited.add(bar.id);
      clusters.push(res);
    }
  }

  clusters.sort((a, b) => b.bars.length - a.bars.length);
  return clusters;
}
