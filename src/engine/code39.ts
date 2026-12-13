// Code 39 reference implementation — ported directly from arknights-code39/code39.mjs
// Verified element-by-element against ZXing Code39Reader.CHARACTER_ENCODINGS
// and the Wikipedia Code 39 table.
//
// Element convention: each character is 9 alternating elements
//   B S B S B S B S B   (B = bar/black, S = space/white)
//   'w' = wide, 'n' = narrow
// Characters are separated by ONE extra narrow space.

export const PATTERN: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw',
  E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn',
  I: 'nnwnnwwnn', J: 'nnnnwwwnn', K: 'wnnnnnnww', L: 'nnwnnnnww',
  M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn',
  Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn', Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn',
  $: 'nwnwnwnnn', '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn',
  '*': 'nwnnwnwnn',
};

export const ALPHABET = Object.keys(PATTERN).filter((c) => c !== '*');
export const START_STOP = '*';

export const BAR_WEIGHTS = [1, 2, 4, 7, 0] as const;
export const SPACE_SLOT_GROUP: Record<number, number> = { 2: 0, 3: 10, 4: 20, 1: 30 };
export const SUM_TO_RANK: Record<number, number> = {
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 11: 10,
};

export interface Code39Run {
  bar: boolean;
  w: number;
}

export interface Code39Options {
  ratio?: number;
  gap?: number;
  startStop?: boolean;
  edgeStroke?: number;
}

export interface Code39PatternInfo {
  kind: 'two-of-five' | 'special-3-space';
  barSum: number;
  rank: number | null;
  spaceSlot: number | number[];
  group: number | null;
  char: string | null;
}

export interface Code39EncodeMeta {
  normalized: string;
  invalidChars: string[];
  runs: Code39Run[];
  totalModules: number;
  scannable: boolean;
}

/** Read one 9-element pattern using only the visual two-of-five rule. */
export function readPattern(pattern: string): Code39PatternInfo {
  if (typeof pattern !== 'string' || pattern.length !== 9) {
    throw new Error('pattern must be exactly 9 elements, got ' + JSON.stringify(pattern));
  }
  const els = [...pattern];
  const bars = els.filter((_, i) => i % 2 === 0);
  const spaces = els.filter((_, i) => i % 2 === 1);
  const wideBarIdx = bars.map((v, i) => (v === 'w' ? i : -1)).filter((i) => i >= 0);
  const wideSpaceIdx = spaces.map((v, i) => (v === 'w' ? i + 1 : 0)).filter((i) => i > 0);
  const sum = wideBarIdx.reduce((a, i) => a + BAR_WEIGHTS[i], 0);
  if (wideBarIdx.length === 2 && wideSpaceIdx.length === 1) {
    const slot = wideSpaceIdx[0];
    return {
      kind: 'two-of-five',
      barSum: sum,
      rank: SUM_TO_RANK[sum] ?? null,
      spaceSlot: slot,
      group: SPACE_SLOT_GROUP[slot],
      char: ALPHABET.find((k) => PATTERN[k] === pattern) ?? null,
    };
  }
  if (wideBarIdx.length === 0 && wideSpaceIdx.length === 3) {
    return {
      kind: 'special-3-space',
      barSum: 0,
      rank: null,
      spaceSlot: wideSpaceIdx,
      group: null,
      char: ALPHABET.find((k) => PATTERN[k] === pattern) ?? null,
    };
  }
  throw new Error('not a valid Code 39 character pattern: ' + pattern);
}

/** Strict encoder: rejects unencodable chars (including lowercase / CJK). Default ratio = 2.0, startStop = false. */
export function toRuns(
  text: string,
  { ratio = 2, gap = 1, startStop = false }: Code39Options = {}
): Code39Run[] {
  const payload = startStop ? START_STOP + text + START_STOP : text;
  const runs: Code39Run[] = [];
  [...payload].forEach((ch, idx) => {
    const p = PATTERN[ch];
    if (!p) throw new Error('character not encodable in Code 39: ' + JSON.stringify(ch));
    if (idx > 0) runs.push({ bar: false, w: gap });
    [...p].forEach((el, i) => runs.push({ bar: i % 2 === 0, w: el === 'w' ? ratio : 1 }));
  });
  return runs;
}

/** Encode text → module string ('1' = bar, '0' = space). Integer ratios only. */
export function toModules(text: string, opts: Code39Options = {}): string {
  return toRuns(text, opts)
    .map((r) => (r.bar ? '1' : '0').repeat(Math.round(r.w)))
    .join('');
}

/** Decode from run lengths using adaptive narrow/wide midpoint threshold. */
export function decodeRuns(runs: Code39Run[]): {
  text: string;
  chars: Array<Code39PatternInfo & { ch: string; pattern: string }>;
} {
  if (!runs.length) return { text: '', chars: [] };
  const widths = runs.map((r) => r.w).sort((a, b) => a - b);
  const narrow = widths[0];
  const wide = widths[widths.length - 1];
  const threshold = (narrow + wide) / 2;
  const els = runs.map((r) => (r.w > threshold ? 'w' : 'n'));
  const chars: Array<Code39PatternInfo & { ch: string; pattern: string }> = [];
  for (let i = 0; i + 9 <= els.length; i += 10) {
    const pattern = els.slice(i, i + 9).join('');
    const ch = Object.keys(PATTERN).find((k) => PATTERN[k] === pattern) ?? '?';
    chars.push({ ch, pattern, ...readPattern(pattern) });
  }
  return { text: chars.map((c) => c.ch).join(''), chars };
}

/** Decode a horizontal module string ('1'/'0'). */
export function decodeModules(modules: string) {
  const runs: Code39Run[] = [];
  for (const m of modules) {
    const bar = m === '1';
    const last = runs[runs.length - 1];
    if (last && last.bar === bar) last.w++;
    else runs.push({ bar, w: 1 });
  }
  return decodeRuns(runs);
}

/**
 * UI-safe Code 39 preparation:
 * - Uppercases ASCII letters automatically
 * - Reports any unencodable characters (e.g. CJK) without silently emitting wrong bars
 * - Sets `scannable: false` whenever `startStop === false` or `edgeStroke > 0` or invalid chars exist
 */
export function prepareCode39(
  rawText: string,
  { ratio = 2, gap = 1, startStop = false, edgeStroke = 0 }: Code39Options = {}
): Code39EncodeMeta {
  const upper = (rawText || '').toUpperCase();
  const invalidChars: string[] = [];
  const validChars: string[] = [];
  for (const ch of [...upper]) {
    if (ch !== '*' && PATTERN[ch]) {
      validChars.push(ch);
    } else if (!invalidChars.includes(ch)) {
      invalidChars.push(ch);
    }
  }
  const normalized = validChars.join('');
  const safeRatio = Math.max(1.8, Math.min(4.5, Number.isFinite(ratio) ? ratio : 3.0));
  const runs = normalized.length > 0 ? toRuns(normalized, { ratio: safeRatio, gap, startStop }) : [];
  const totalModules = runs.reduce((acc, r) => acc + r.w, 0);
  const scannable =
    normalized.length > 0 && invalidChars.length === 0 && Boolean(startStop) && Math.abs(edgeStroke) < 0.01;
  return { normalized, invalidChars, runs, totalModules, scannable };
}

/**
 * Draws a vertical Code 39 barcode anchored at its BOTTOM edge (`yBottomPx`),
 * extending upwards with a fixed narrow module height (or fitting cleanly into `maxHeightPx`).
 * Supports `ratio` (default 3.0), `startStop` (default false), and `edgeStroke` (in module units:
 * negative = thinner bars & airier gaps matching official physical cards, 0 = crisp scannable, positive = thicker).
 */
export function drawVerticalCode39FromBottom(
  ctx: CanvasRenderingContext2D,
  text: string,
  xPx: number,
  yBottomPx: number,
  barWidthPx: number,
  moduleHeightPx = 6.8,
  maxHeightPx = 920,
  color = '#000000',
  opts: Code39Options = {}
): Code39EncodeMeta {
  const meta = prepareCode39(text, opts);
  if (meta.runs.length === 0 || meta.totalModules <= 0) return meta;

  const naturalH = meta.totalModules * moduleHeightPx;
  const unitH = naturalH > maxHeightPx ? maxHeightPx / meta.totalModules : moduleHeightPx;
  const totalH = meta.totalModules * unitH;
  const yTopPx = yBottomPx - totalH;
  const strokeMod = Math.max(-0.55, Math.min(0.55, opts.edgeStroke ?? 0));

  ctx.save();
  ctx.fillStyle = color;
  let curY = yTopPx;
  for (const run of meta.runs) {
    const h = run.w * unitH;
    if (run.bar) {
      const deltaPx = strokeMod * unitH;
      const drawH = Math.max(unitH * 0.25, h + deltaPx);
      const offsetY = (h - drawH) / 2;
      ctx.fillRect(xPx, curY + offsetY, barWidthPx, drawH);
    }
    curY += h;
  }
  ctx.restore();
  return meta;
}

/**
 * Draws a horizontal Code 39 barcode anchored at its LEFT edge (`xLeftPx`),
 * extending rightwards with a fixed narrow module width (or fitting cleanly into `maxWidthPx`).
 */
export function drawHorizontalCode39(
  ctx: CanvasRenderingContext2D,
  text: string,
  xLeftPx: number,
  yTopPx: number,
  barHeightPx: number,
  moduleWidthPx = 3.8,
  maxWidthPx = 590,
  color = '#ffffff',
  opts: Code39Options = {}
): Code39EncodeMeta {
  const meta = prepareCode39(text, opts);
  if (meta.runs.length === 0 || meta.totalModules <= 0) return meta;

  const naturalW = meta.totalModules * moduleWidthPx;
  const unitW = naturalW > maxWidthPx ? maxWidthPx / meta.totalModules : moduleWidthPx;
  const strokeMod = Math.max(-0.55, Math.min(0.55, opts.edgeStroke ?? 0));

  ctx.save();
  ctx.fillStyle = color;
  let curX = xLeftPx;
  for (const run of meta.runs) {
    const w = run.w * unitW;
    if (run.bar) {
      const deltaPx = strokeMod * unitW;
      const drawW = Math.max(unitW * 0.25, w + deltaPx);
      const offsetX = (w - drawW) / 2;
      ctx.fillRect(curX + offsetX, yTopPx, drawW, barHeightPx);
    }
    curX += w;
  }
  ctx.restore();
  return meta;
}
