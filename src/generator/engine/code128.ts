// Standard ISO/IEC 15417 Code 128 patterns (107 entries: 0..105 + 106 Stop)
// Each entry is alternating bar/space module widths.
const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const CODE_C = 99;
const CODE_B = 100;
const START_B = 104;
const START_C = 105;
const STOP = 106;

/**
 * Encodes an ASCII string using ISO/IEC 15417 Code 128 (Auto B/C)
 * and returns alternating bar/space module widths.
 */
export function encodeCode128(input: string): number[] {
  const clean = input.replace(/[^\x20-\x7e]/g, '');
  if (!clean) return [];

  const codes: number[] = [];
  let i = 0;

  const countDigits = (pos: number) => {
    let n = 0;
    while (pos + n < clean.length && clean[pos + n] >= '0' && clean[pos + n] <= '9') n++;
    return n;
  };

  // Choose Start C if 4+ leading digits (or entire string is 2+ even digits), else Start B
  const leadDigits = countDigits(0);
  let mode: 'B' | 'C' =
    leadDigits >= 4 || (leadDigits === clean.length && leadDigits >= 2 && leadDigits % 2 === 0)
      ? 'C'
      : 'B';
  codes.push(mode === 'C' ? START_C : START_B);

  while (i < clean.length) {
    if (mode === 'C') {
      const d = countDigits(i);
      if (d >= 2) {
        codes.push(Number(clean.slice(i, i + 2)));
        i += 2;
      } else {
        codes.push(CODE_B);
        mode = 'B';
      }
    } else {
      const d = countDigits(i);
      if (d >= 4) {
        codes.push(CODE_C);
        mode = 'C';
      } else {
        codes.push(clean.charCodeAt(i) - 32);
        i++;
      }
    }
  }

  let checksum = codes[0];
  for (let idx = 1; idx < codes.length; idx++) {
    checksum += codes[idx] * idx;
  }
  codes.push(checksum % 103);
  codes.push(STOP);

  const modules: number[] = [];
  for (const c of codes) {
    const pat = CODE128_PATTERNS[c];
    for (let k = 0; k < pat.length; k++) {
      modules.push(Number(pat[k]));
    }
  }
  return modules;
}

/**
 * Draws a vertical Code 128 barcode (bars stacked vertically from yTopPx downwards)
 * using 0.254 mm module width @ 600 DPI (= 6 px) and 0% bar width reduction.
 */
export function drawVerticalCode128(
  ctx: CanvasRenderingContext2D,
  text: string,
  xPx: number,
  yTopPx: number,
  barWidthPx = 149.33,
  moduleHeightPx = 6,
  color = '#ffffff'
) {
  const modules = encodeCode128(text);
  if (modules.length === 0) return;

  ctx.save();
  ctx.fillStyle = color;
  let curY = yTopPx;
  for (let i = 0; i < modules.length; i++) {
    const h = modules[i] * moduleHeightPx;
    if (i % 2 === 0) {
      ctx.fillRect(xPx, curY, barWidthPx, h);
    }
    curY += h;
  }
  ctx.restore();
}

/**
 * Draws a vertical Code 128 barcode scaled to fit an exact vertical height (totalHeightPx).
 */
export function drawVerticalCode128Fitted(
  ctx: CanvasRenderingContext2D,
  text: string,
  xPx: number,
  yTopPx: number,
  barWidthPx: number,
  totalHeightPx: number,
  color = '#000000'
) {
  const modules = encodeCode128(text);
  if (modules.length === 0) return;
  const totalModules = modules.reduce((sum, m) => sum + m, 0);
  if (totalModules <= 0) return;
  const unitH = totalHeightPx / totalModules;

  ctx.save();
  ctx.fillStyle = color;
  let curY = yTopPx;
  for (let i = 0; i < modules.length; i++) {
    const h = modules[i] * unitH;
    if (i % 2 === 0) {
      ctx.fillRect(xPx, curY, barWidthPx, h);
    }
    curY += h;
  }
  ctx.restore();
}

/**
 * Draws a vertical Code 128 barcode anchored at its BOTTOM edge (yBottomPx),
 * extending upwards with a fixed moduleHeightPx (or fitting if it would exceed maxHeightPx).
 */
export function drawVerticalCode128FromBottom(
  ctx: CanvasRenderingContext2D,
  text: string,
  xPx: number,
  yBottomPx: number,
  barWidthPx: number,
  moduleHeightPx = 5.5,
  maxHeightPx = 920,
  color = '#000000'
) {
  const modules = encodeCode128(text);
  if (modules.length === 0) return;
  const totalModules = modules.reduce((sum, m) => sum + m, 0);
  if (totalModules <= 0) return;
  const rawH = totalModules * moduleHeightPx;
  const unitH = rawH > maxHeightPx ? maxHeightPx / totalModules : moduleHeightPx;
  const totalH = totalModules * unitH;

  ctx.save();
  ctx.fillStyle = color;
  let curY = yBottomPx - totalH;
  for (let i = 0; i < modules.length; i++) {
    const h = modules[i] * unitH;
    if (i % 2 === 0) {
      ctx.fillRect(xPx, curY, barWidthPx, h);
    }
    curY += h;
  }
  ctx.restore();
}

/**
 * Draws a horizontal Code 128 barcode scaled to fit (xPx, yPx, widthPx, heightPx).
 */
export function drawHorizontalCode128(
  ctx: CanvasRenderingContext2D,
  text: string,
  xPx: number,
  yPx: number,
  widthPx: number,
  heightPx: number,
  color = '#000000'
) {
  const modules = encodeCode128(text);
  if (modules.length === 0) return;
  const totalModules = modules.reduce((sum, w) => sum + w, 0);
  if (totalModules <= 0) return;
  const unitW = widthPx / totalModules;

  ctx.save();
  ctx.fillStyle = color;
  let curX = xPx;
  for (let i = 0; i < modules.length; i++) {
    const w = modules[i] * unitW;
    if (i % 2 === 0) {
      ctx.fillRect(curX, yPx, w, heightPx);
    }
    curX += w;
  }
  ctx.restore();
}
