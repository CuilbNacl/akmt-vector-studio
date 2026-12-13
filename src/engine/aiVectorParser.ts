import * as pdfjsLib from 'pdfjs-dist';
import {
  parseAiPrivateTextDataBrowser,
  parsePdfShadingCatalogBrowser,
} from './pdfShadingAndAiData';

if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
}

export interface ParsedShadingGradient {
  type: 'linear' | 'radial';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  angleDeg: number;
  stops: Array<{ offset: number; color: string; alpha: number }>;
}

export interface VectorElement {
  id: string;
  kind: 'path' | 'shading' | 'text';
  label: string;
  groupName?: string;
  /** Bounding box in PSD document canvas coordinates (px) */
  bbox: { x: number; y: number; w: number; h: number };
  /** Crisp Path2D in PSD document canvas coordinates (px) */
  path2d: Path2D | null;
  /** Raw packed Bezier path commands (0=M, 1=L, 2=C, 3=Q, 4=Z) for lossless conversion to editable VectorObject */
  commands?: number[] | null;
  /** Real mathematical gradient stops & geometry parsed from PDF /Shading dictionary */
  shadingGradient?: ParsedShadingGradient;
  fillRule?: 'nonzero' | 'evenodd';
  isStrokeOnly?: boolean;
  strokeWidthPx?: number;
  fillColor?: string;
  strokeColor?: string;
  text?: string;
  unmappedText?: boolean;
  alterSuffixText?: string;
  alterSuffixScale?: number;
  fontSizePx?: number;
  fontFamily?: string;
  fontWeight?: number;
  fontStretch?: string;
  letterSpacingPx?: number;
  rotationDeg?: number;
  vertical?: boolean;
  hidden?: boolean;
  locked?: boolean;
}

type Mat6 = [number, number, number, number, number, number];

function mulMat(m1: Mat6, m2: Mat6): Mat6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat6, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function rgbToHex(r: number, g: number, b: number): string {
  const norm = (v: number) => {
    const n = v <= 1 ? Math.round(v * 255) : Math.round(v);
    return Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  };
  return `#${norm(r)}${norm(g)}${norm(b)}`;
}

function cmykToHex(c: number, m: number, y: number, k: number): string {
  const r = (1 - c) * (1 - k);
  const g = (1 - m) * (1 - k);
  const b = (1 - y) * (1 - k);
  return rgbToHex(r, g, b);
}

interface GState {
  ctm: Mat6;
  fillColor: string;
  strokeColor: string;
  lineWidth: number;
  clipPath: Path2D | null;
  clipBbox: { x: number; y: number; w: number; h: number } | null;
}

function decodePackedPath(
  buf: ArrayLike<number>,
  mat: Mat6
): { path2d: Path2D; commands: number[]; bbox: { x: number; y: number; w: number; h: number } } | null {
  if (!buf || buf.length === 0) return null;
  const p = new Path2D();
  const cmds: number[] = [];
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

  let i = 0;
  let hasOps = false;
  while (i < buf.length) {
    const op = buf[i++];
    if (op === 0) {
      // moveTo
      const [x, y] = applyMat(mat, buf[i++], buf[i++]);
      p.moveTo(x, y);
      cmds.push(0, x, y);
      track(x, y);
      hasOps = true;
    } else if (op === 1) {
      // lineTo
      const [x, y] = applyMat(mat, buf[i++], buf[i++]);
      p.lineTo(x, y);
      cmds.push(1, x, y);
      track(x, y);
      hasOps = true;
    } else if (op === 2) {
      // curveTo
      const [x1, y1] = applyMat(mat, buf[i++], buf[i++]);
      const [x2, y2] = applyMat(mat, buf[i++], buf[i++]);
      const [x3, y3] = applyMat(mat, buf[i++], buf[i++]);
      p.bezierCurveTo(x1, y1, x2, y2, x3, y3);
      cmds.push(2, x1, y1, x2, y2, x3, y3);
      track(x1, y1);
      track(x2, y2);
      track(x3, y3);
      hasOps = true;
    } else if (op === 3) {
      // quadraticCurveTo
      const [x1, y1] = applyMat(mat, buf[i++], buf[i++]);
      const [x2, y2] = applyMat(mat, buf[i++], buf[i++]);
      p.quadraticCurveTo(x1, y1, x2, y2);
      cmds.push(3, x1, y1, x2, y2);
      track(x1, y1);
      track(x2, y2);
      hasOps = true;
    } else if (op === 4) {
      // closePath
      p.closePath();
      cmds.push(4);
    } else {
      break;
    }
  }

  if (!hasOps || !Number.isFinite(minX)) return null;
  return {
    path2d: p,
    commands: cmds,
    bbox: {
      x: minX,
      y: minY,
      w: Math.max(1, maxX - minX),
      h: Math.max(1, maxY - minY),
    },
  };
}

export function isPdfCompatibleBytes(bytes: Uint8Array): boolean {
  const len = Math.min(1024, bytes.byteLength);
  let header = '';
  for (let i = 0; i < len; i++) header += String.fromCharCode(bytes[i]);
  return header.includes('%PDF-');
}

interface RawIpcVectorElement {
  id: string;
  kind: 'path' | 'shading' | 'text';
  label: string;
  groupName?: string;
  bbox: { x: number; y: number; w: number; h: number };
  commands: number[] | null;
  shadingGradient?: ParsedShadingGradient;
  fillRule?: 'nonzero' | 'evenodd';
  isStrokeOnly?: boolean;
  strokeWidthPx?: number;
  fillColor?: string;
  strokeColor?: string;
  text?: string;
  unmappedText?: boolean;
  alterSuffixText?: string;
  alterSuffixScale?: number;
  fontSizePx?: number;
  fontFamily?: string;
  fontWeight?: number;
  fontStretch?: string;
  letterSpacingPx?: number;
  rotationDeg?: number;
  vertical?: boolean;
  locked?: boolean;
}

function buildPath2dFromCommands(cmds: number[] | null, bbox: { x: number; y: number; w: number; h: number }): Path2D {
  const p = new Path2D();
  if (!cmds || cmds.length === 0) {
    p.rect(bbox.x, bbox.y, bbox.w, bbox.h);
    return p;
  }
  let i = 0;
  while (i < cmds.length) {
    const op = cmds[i++];
    if (op === 0) p.moveTo(cmds[i++], cmds[i++]);
    else if (op === 1) p.lineTo(cmds[i++], cmds[i++]);
    else if (op === 2) p.bezierCurveTo(cmds[i++], cmds[i++], cmds[i++], cmds[i++], cmds[i++], cmds[i++]);
    else if (op === 3) p.quadraticCurveTo(cmds[i++], cmds[i++], cmds[i++], cmds[i++]);
    else if (op === 4) p.closePath();
    else break;
  }
  return p;
}

export async function getPdfPageSize(
  pdfBytes: Uint8Array
): Promise<{ widthPt: number; heightPt: number; numPages: number } | null> {
  if (!isPdfCompatibleBytes(pdfBytes)) return null;
  const desktop = (window as unknown as {
    akmtDesktop?: {
      getPdfPageInfo?: (bytes: Uint8Array) => Promise<{ widthPt: number; heightPt: number; numPages: number } | null>;
    };
  }).akmtDesktop;
  if (desktop?.getPdfPageInfo) {
    return desktop.getPdfPageInfo(pdfBytes);
  }
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(pdfBytes) });
  const pdf = await loadingTask.promise;
  try {
    const page = await pdf.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    return { widthPt: vp.width, heightPt: vp.height, numPages: pdf.numPages };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Extracts individual clickable vector elements (paths, native gradients, text blocks)
 * from a PDF-compatible `.ai` byte stream, mapped into PSD document pixel coordinates.
 */
export async function parsePdfVectorElements(
  pdfBytes: Uint8Array,
  layerRect: { left: number; top: number; width: number; height: number; transform?: number[] }
): Promise<VectorElement[]> {
  if (!isPdfCompatibleBytes(pdfBytes)) return [];

  // Primary path in Electron Desktop EXE: run pdfjs legacy in Node.js main process (zero file:// worker issues)
  const desktop = (window as unknown as {
    akmtDesktop?: {
      parsePdfVectors?: (
        bytes: Uint8Array,
        rect: { left: number; top: number; width: number; height: number; transform?: number[] }
      ) => Promise<RawIpcVectorElement[]>;
    };
  }).akmtDesktop;

  if (desktop?.parsePdfVectors) {
    const rawList = await desktop.parsePdfVectors(pdfBytes, layerRect);
    return rawList.map((r) => ({
      id: r.id,
      kind: r.kind,
      label: r.label,
      groupName: r.groupName,
      bbox: r.bbox,
      path2d: buildPath2dFromCommands(r.commands, r.bbox),
      commands: r.commands ?? null,
      shadingGradient: r.shadingGradient,
      fillRule: r.fillRule,
      isStrokeOnly: r.isStrokeOnly,
      strokeWidthPx: r.strokeWidthPx,
      fillColor: r.fillColor,
      strokeColor: r.strokeColor,
      text: r.text,
      unmappedText: r.unmappedText,
      alterSuffixText: r.alterSuffixText,
      alterSuffixScale: r.alterSuffixScale,
      fontSizePx: r.fontSizePx,
      fontFamily: r.fontFamily,
      fontWeight: r.fontWeight,
      fontStretch: r.fontStretch,
      letterSpacingPx: r.letterSpacingPx,
      rotationDeg: r.rotationDeg,
      vertical: r.vertical,
      locked: Boolean(r.locked),
    }));
  }

  // Parse AIPrivateData & PDF /Shading catalog BEFORE pdfjsLib.getDocument() detaches ArrayBuffer
  const aiPrivate = parseAiPrivateTextDataBrowser(pdfBytes);
  const shadingCatalog = parsePdfShadingCatalogBrowser(pdfBytes);
  const shadingEntries = Array.from(shadingCatalog.values());

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(pdfBytes) });
  const pdf = await loadingTask.promise;
  try {
    const page = await pdf.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const sx = layerRect.width / Math.max(1, vp.width);
    const sy = layerRect.height / Math.max(1, vp.height);

    // PDF space (origin bottom-left, y-up) -> PSD canvas space (origin top-left, y-down)
    const pdfToDoc: Mat6 = [
      sx,
      0,
      0,
      -sy,
      layerRect.left,
      layerRect.top + layerRect.height,
    ];

    const opList = await page.getOperatorList();
    const OPS = pdfjsLib.OPS;
    const elements: VectorElement[] = [];

    let state: GState = {
      ctm: [1, 0, 0, 1, 0, 0],
      fillColor: '#000000',
      strokeColor: '#000000',
      lineWidth: 1,
      clipPath: null,
      clipBbox: null,
    };
    const stack: GState[] = [];
    let pendingClip: { path2d: Path2D; bbox: { x: number; y: number; w: number; h: number } } | null = null;
    let pathSeq = 1;
    let shadingSeq = 1;
    let shadingOrderIdx = 0;

    // Track per-showText operator metadata for glyph-aligned fillColor & tracking
    let curCharSpacing = 0;
    let curHScale = 100;
    const textOpMeta: Array<{ fillColor: string; charSpacing: number; hScale: number; glyphCount: number }> = [];

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        stack.push({ ...state, ctm: [...state.ctm] as Mat6 });
      } else if (fn === OPS.restore) {
        const prev = stack.pop();
        if (prev) state = prev;
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        state.ctm = mulMat(state.ctm, [
          args[0],
          args[1],
          args[2],
          args[3],
          args[4],
          args[5],
        ]);
      } else if (fn === OPS.setLineWidth && Array.isArray(args)) {
        state.lineWidth = Number(args[0]) || 1;
      } else if (fn === OPS.setFillRGBColor && Array.isArray(args)) {
        if (typeof args[0] === 'string') state.fillColor = args[0];
        else state.fillColor = rgbToHex(args[0], args[1], args[2]);
      } else if (fn === OPS.setFillGray && Array.isArray(args)) {
        state.fillColor = rgbToHex(args[0], args[0], args[0]);
      } else if (fn === OPS.setFillCMYKColor && Array.isArray(args)) {
        state.fillColor = cmykToHex(args[0], args[1], args[2], args[3]);
      } else if (fn === OPS.setStrokeRGBColor && Array.isArray(args)) {
        if (typeof args[0] === 'string') state.strokeColor = args[0];
        else state.strokeColor = rgbToHex(args[0], args[1], args[2]);
      } else if (fn === OPS.setStrokeGray && Array.isArray(args)) {
        state.strokeColor = rgbToHex(args[0], args[0], args[0]);
      } else if (fn === OPS.setStrokeCMYKColor && Array.isArray(args)) {
        state.strokeColor = cmykToHex(args[0], args[1], args[2], args[3]);
      } else if (fn === OPS.setCharSpacing && Array.isArray(args)) {
        curCharSpacing = Number(args[0]) || 0;
      } else if (fn === OPS.setHScale && Array.isArray(args)) {
        curHScale = Number(args[0]) || 100;
      } else if (fn === OPS.showText || fn === OPS.showSpacedText) {
        let gCount = 0;
        const glyphs = Array.isArray(args) ? args[0] : null;
        if (Array.isArray(glyphs)) {
          for (const g of glyphs) {
            if (g && typeof g === 'object' && typeof (g as { unicode?: string }).unicode === 'string') {
              gCount += (g as { unicode: string }).unicode.length;
            }
          }
        }
        textOpMeta.push({
          fillColor: state.fillColor,
          charSpacing: curCharSpacing,
          hScale: curHScale,
          glyphCount: Math.max(1, gCount),
        });
      } else if (fn === OPS.clip || fn === OPS.eoClip) {
        if (pendingClip) {
          state.clipPath = pendingClip.path2d;
          state.clipBbox = pendingClip.bbox;
          pendingClip = null;
        }
      } else if (fn === OPS.constructPath && Array.isArray(args)) {
        const paintOp = args[0];
        const packed = args[1]?.[0];
        const mat = mulMat(pdfToDoc, state.ctm);
        const decoded = decodePackedPath(packed, mat);
        if (!decoded) continue;

        if (paintOp === OPS.endPath) {
          pendingClip = decoded;
          continue;
        }

        const isStrokeOnly =
          paintOp === OPS.stroke || paintOp === OPS.closeStroke;
        const fillRule: 'nonzero' | 'evenodd' =
          paintOp === OPS.eoFill || paintOp === OPS.eoFillStroke ? 'evenodd' : 'nonzero';
        const scaleMag = Math.hypot(mat[0], mat[1]);

        if (decoded.bbox.w < 1.5 && decoded.bbox.h < 1.5) continue;

        const colorTag = isStrokeOnly ? state.strokeColor : state.fillColor;
        elements.push({
          id: `vec-path-${pathSeq}`,
          kind: 'path',
          label: `矢量图形 #${pathSeq++} (${colorTag})`,
          bbox: decoded.bbox,
          path2d: decoded.path2d,
          commands: decoded.commands,
          fillRule,
          isStrokeOnly,
          strokeWidthPx: Math.max(1, state.lineWidth * scaleMag),
          fillColor: state.fillColor,
          strokeColor: state.strokeColor,
        });
      } else if (fn === OPS.shadingFill) {
        const bbox = state.clipBbox ?? {
          x: layerRect.left,
          y: layerRect.top,
          w: layerRect.width,
          h: layerRect.height,
        };
        const p = state.clipPath ?? (() => {
          const rectP = new Path2D();
          rectP.rect(bbox.x, bbox.y, bbox.w, bbox.h);
          return rectP;
        })();

        // Attach real mathematical PDF /Shading stops & angle
        let shadingGradient: ParsedShadingGradient | undefined;
        const shName = Array.isArray(args) && typeof args[0] === 'string' ? args[0] : '';
        const shEntry =
          (shName ? shadingCatalog.get(shName) : undefined) ||
          shadingEntries[shadingOrderIdx % Math.max(1, shadingEntries.length)];
        shadingOrderIdx++;
        if (shEntry && shEntry.stops.length >= 2) {
          const mat = mulMat(pdfToDoc, state.ctm);
          const [px1, py1] = applyMat(mat, shEntry.coords[0] || 0, shEntry.coords[1] || 0);
          const [px2, py2] = applyMat(
            mat,
            shEntry.type === 'radial' ? (shEntry.coords[3] || 0) : (shEntry.coords[2] || 0),
            shEntry.type === 'radial' ? (shEntry.coords[4] || 0) : (shEntry.coords[3] || 0)
          );
          const bw = Math.max(1, bbox.w);
          const bh = Math.max(1, bbox.h);
          const angleDeg = Math.round(((Math.atan2(py2 - py1, px2 - px1) * 180) / Math.PI) - 90);
          shadingGradient = {
            type: shEntry.type,
            x1: (px1 - bbox.x) / bw,
            y1: (py1 - bbox.y) / bh,
            x2: (px2 - bbox.x) / bw,
            y2: (py2 - bbox.y) / bh,
            angleDeg,
            stops: shEntry.stops,
          };
        }

        elements.push({
          id: `vec-shading-${shadingSeq}`,
          kind: 'shading',
          label: `原生渐变块 #${shadingSeq++}`,
          bbox,
          path2d: p,
          shadingGradient,
          fillColor: shadingGradient?.stops[0]?.color || state.fillColor,
        });
      }
    }

    // Extract text blocks with glyph-aligned fillColor + AIPrivateData font/Alter parity
    const textContent = await page.getTextContent();
    let textSeq = 1;
    let opCursor = 0;
    for (const rawItem of textContent.items) {
      if (!('str' in rawItem)) continue;
      const rawStr = rawItem.str || '';
      const str = rawStr.trim();
      if (!str) continue;

      const opMeta = textOpMeta[opCursor] || { fillColor: '#ffffff', charSpacing: 0, hScale: 100, glyphCount: rawStr.length };
      let consumed = 0;
      while (opCursor < textOpMeta.length && consumed < Math.max(1, rawStr.length)) {
        consumed += textOpMeta[opCursor].glyphCount;
        opCursor++;
      }

      const tx = rawItem.transform as number[];
      const fontSizePdf = Math.hypot(tx[0], tx[1]) || rawItem.height || 10;
      const angleRadPdf = Math.atan2(tx[1], tx[0]);
      const angleDegPdf = (angleRadPdf * 180) / Math.PI;
      const isVertical = Math.abs(Math.abs(angleDegPdf) - 90) < 18;

      const [ox, oy] = applyMat(pdfToDoc, tx[4], tx[5]);
      const scaleAvg = (sx + sy) / 2;
      const fontSizePx = Math.round(fontSizePdf * scaleAvg);
      const runLenPx = Math.max(fontSizePx, (rawItem.width || fontSizePdf * str.length * 0.6) * scaleAvg);

      let bx: number;
      let by: number;
      let bw: number;
      let bh: number;
      if (isVertical) {
        bw = Math.max(20, fontSizePx * 1.25);
        bh = runLenPx;
        bx = ox - bw * 0.25;
        by = angleDegPdf < 0 ? oy : oy - bh;
      } else {
        bw = runLenPx;
        bh = Math.max(20, fontSizePx * 1.25);
        bx = ox;
        by = oy - bh * 0.85;
      }

      // Match AIPrivateData story for exact font name, variable weight/stretch, and Alter dual-size suffix
      const isUnmapped = /[\uFFFD\x00-\x08\x0E-\x1F]/.test(str);
      let matchedStory = aiPrivate.stories.find(
        (st) => !st.used && (st.text === str || st.alterMainText === str || (st.text.replace(/\s+/g, '') === str.replace(/\s+/g, '')))
      );
      if (!matchedStory && isUnmapped) {
        matchedStory = aiPrivate.stories.find(
          (st) => !st.used && st.fontSizePt > 0 && Math.abs(st.fontSizePt - fontSizePdf) <= Math.max(3, fontSizePdf * 0.25)
        );
      }
      if (matchedStory) matchedStory.used = true;

      const styleInfo = textContent.styles && rawItem.fontName ? textContent.styles[rawItem.fontName] : null;
      const rawFont = `${matchedStory?.fontName || ''} ${styleInfo?.fontFamily || ''} ${rawItem.fontName || ''}`.toLowerCase();
      let matchedFont = 'MiSansVF';
      if (rawFont.includes('misans')) matchedFont = 'MiSansVF';
      else if (rawFont.includes('gilroy')) matchedFont = 'GilroyExtraBold';
      else if (rawFont.includes('novecento')) matchedFont = 'NovecentowideBold';
      else if (rawFont.includes('bebas')) matchedFont = 'BebasNeueBold';
      else if (rawFont.includes('acumin')) matchedFont = 'AcuminVariableConcept';
      else if (rawFont.includes('northwell')) matchedFont = 'Northwell';
      else if (rawFont.includes('serif') || rawFont.includes('song')) matchedFont = 'SourceHanSerifSCBold';
      else if (/^[A-Z0-9\s\-_./:]+$/.test(str) && str.length >= 2) matchedFont = 'GilroyExtraBold';

      const finalText = matchedStory?.alterMainText || matchedStory?.text || str;
      const rectP = new Path2D();
      rectP.rect(bx, by, bw, bh);
      elements.push({
        id: `vec-text-${textSeq++}`,
        kind: 'text',
        label: `文字：${finalText.slice(0, 18)}`,
        bbox: { x: bx, y: by, w: bw, h: bh },
        path2d: rectP,
        text: finalText,
        unmappedText: isUnmapped && !matchedStory,
        alterSuffixText: matchedStory?.alterSuffixText || undefined,
        alterSuffixScale: matchedStory?.alterSuffixScale || undefined,
        fontSizePx,
        fontFamily: matchedFont,
        fontWeight: matchedStory?.fontWeight || 700,
        fontStretch: matchedStory?.fontStretch || 'normal',
        letterSpacingPx: Math.round(((matchedStory?.trackingEm || 0) * fontSizePx) + opMeta.charSpacing * scaleAvg),
        vertical: isVertical,
        rotationDeg: isVertical ? 0 : Math.round(-angleDegPdf),
        fillColor: opMeta.fillColor || '#ffffff',
      });
    }

    return elements;
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Renders selected vector elements into a crisp full-document-size RGBA canvas.
 */
export function renderVectorElementsToCanvas(
  elements: VectorElement[],
  parentSourceCanvas: HTMLCanvasElement | null,
  docW: number,
  docH: number
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = docW;
  out.height = docH;
  const ctx = out.getContext('2d')!;

  for (const el of elements) {
    if (el.kind === 'path' && el.path2d) {
      ctx.save();
      if (el.isStrokeOnly) {
        ctx.strokeStyle = el.strokeColor || '#ffffff';
        ctx.lineWidth = el.strokeWidthPx || 2;
        ctx.stroke(el.path2d);
      } else {
        ctx.fillStyle = el.fillColor || '#ffffff';
        ctx.fill(el.path2d, el.fillRule || 'nonzero');
      }
      ctx.restore();
    } else if (el.kind === 'shading' && el.path2d) {
      // Pure crisp vector alpha mask of the shading clip shape (zero ghosting of overlying text)
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.fill(el.path2d, 'nonzero');
      ctx.restore();
    } else if (parentSourceCanvas) {
      ctx.save();
      if (el.path2d) {
        ctx.clip(el.path2d);
      } else {
        ctx.beginPath();
        ctx.rect(el.bbox.x, el.bbox.y, el.bbox.w, el.bbox.h);
        ctx.clip();
      }
      ctx.drawImage(parentSourceCanvas, 0, 0, docW, docH);
      ctx.restore();
    }
  }

  return out;
}

/**
 * Samples the real start & end colors and orientation from `sourceCanvas` inside `bbox`,
 * skipping transparent and pure-white foreground text pixels so extracted gradients
 * preserve the user's exact original colors.
 */
export function sampleGradientFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  bbox: { x: number; y: number; w: number; h: number }
): { angleDeg: number; startColor: string; endColor: string } {
  const isHorizontal = bbox.w > bbox.h * 1.2;
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return { angleDeg: isHorizontal ? 90 : 0, startColor: '#0eb1f4', endColor: '#1e3a8a' };

  const toHex = (r: number, g: number, b: number) =>
    `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;

  const pickAt = (frac: number): string | null => {
    // Try several lateral positions to avoid hitting white text/stripes
    const laterals = [0.2, 0.5, 0.8, 0.35, 0.65, 0.12, 0.88];
    let fallback: string | null = null;
    for (const lat of laterals) {
      const px = Math.max(
        0,
        Math.min(
          sourceCanvas.width - 1,
          Math.round(bbox.x + (isHorizontal ? bbox.w * frac : bbox.w * lat))
        )
      );
      const py = Math.max(
        0,
        Math.min(
          sourceCanvas.height - 1,
          Math.round(bbox.y + (isHorizontal ? bbox.h * lat : bbox.h * frac))
        )
      );
      const d = ctx.getImageData(px, py, 1, 1).data;
      if (d[3] < 40) continue;
      const hex = toHex(d[0], d[1], d[2]);
      if (!fallback) fallback = hex;
      const lum = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
      const sat = Math.max(d[0], d[1], d[2]) - Math.min(d[0], d[1], d[2]);
      // Prefer non-white colored pixels over white overlay text
      if (!(sat < 25 && lum > 220)) {
        return hex;
      }
    }
    return fallback;
  };

  const startColor = pickAt(0.04) || pickAt(0.1) || '#0eb1f4';
  const endColor = pickAt(0.96) || pickAt(0.9) || startColor;
  return {
    angleDeg: isHorizontal ? 90 : 0,
    startColor,
    endColor,
  };
}

/**
 * Erases extracted/hidden vector elements cleanly from the parent smart object canvas.
 * When erasing a background shading, preserves overlying visible vector paths & text pixels.
 */
export function eraseVectorElementsFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  elements: VectorElement[],
  preserveOverlyingElements?: VectorElement[]
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(sourceCanvas, 0, 0);

  const erasedSet = new Set(elements.map((e) => e.id));
  const hasShading = elements.some((e) => e.kind === 'shading');
  const textErased = elements.filter((e) => e.kind === 'text');

  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  for (const el of elements) {
    if ((el.kind === 'path' || el.kind === 'shading') && el.path2d) {
      if (el.isStrokeOnly) {
        ctx.lineWidth = (el.strokeWidthPx || 2) + 2;
        ctx.stroke(el.path2d);
      } else {
        ctx.fill(el.path2d, el.fillRule || 'nonzero');
        ctx.lineWidth = 1.5;
        ctx.stroke(el.path2d);
      }
    } else {
      const pad = 2;
      let ex1 = el.bbox.x - pad;
      let ey1 = el.bbox.y - pad;
      let ex2 = el.bbox.x + el.bbox.w + pad;
      let ey2 = el.bbox.y + el.bbox.h + pad;
      // Never erase into neighboring non-erased text elements (e.g. subtitle directly below a large uppercase title)
      if (el.kind === 'text' && preserveOverlyingElements) {
        for (const other of preserveOverlyingElements) {
          if (other.hidden || erasedSet.has(other.id) || other.kind !== 'text') continue;
          const horizOverlap = other.bbox.x < ex2 && other.bbox.x + other.bbox.w > ex1;
          const vertOverlap = other.bbox.y < ey2 && other.bbox.y + other.bbox.h > ey1;
          if (!horizOverlap || !vertOverlap) continue;
          const elMidY = el.bbox.y + el.bbox.h / 2;
          const otherMidY = other.bbox.y + other.bbox.h / 2;
          if (otherMidY > elMidY && other.bbox.y > el.bbox.y) {
            ey2 = Math.min(ey2, other.bbox.y - 1);
          } else if (otherMidY < elMidY && other.bbox.y + other.bbox.h < el.bbox.y + el.bbox.h) {
            ey1 = Math.max(ey1, other.bbox.y + other.bbox.h + 1);
          }
        }
      }
      if (ex2 > ex1 && ey2 > ey1) {
        ctx.fillRect(ex1, ey1, ex2 - ex1, ey2 - ey1);
      }
    }
  }
  ctx.restore();

  // Restore non-erased visible vector paths that overlapped erased text (e.g. thin underlines right below text),
  // strictly clipped inside the erased text area so neighboring graphics (like barcodes) are NEVER painted over!
  if (textErased.length > 0 && preserveOverlyingElements && preserveOverlyingElements.length > 0) {
    for (const t of textErased) {
      const pad = 2;
      const tx = t.bbox.x - pad;
      const ty = t.bbox.y - pad;
      const tw = t.bbox.w + pad * 2;
      const th = t.bbox.h + pad;
      for (const ov of preserveOverlyingElements) {
        if (ov.hidden || ov.locked || erasedSet.has(ov.id) || ov.kind !== 'path' || !ov.path2d) continue;
        // Skip large background rectangles/strips that enclose the text (prevents painting white bg over text/barcodes)
        const isLargeBg = ov.bbox.w > t.bbox.w * 1.4 && ov.bbox.h > t.bbox.h * 1.4;
        if (isLargeBg) continue;
        const overlaps =
          ov.bbox.x <= tx + tw + 2 &&
          ov.bbox.x + ov.bbox.w >= tx - 2 &&
          ov.bbox.y <= ty + th + 2 &&
          ov.bbox.y + ov.bbox.h >= ty - 2;
        if (!overlaps) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(tx, ty, tw, th);
        ctx.clip();
        if (ov.isStrokeOnly) {
          ctx.strokeStyle = ov.strokeColor || '#ffffff';
          ctx.lineWidth = ov.strokeWidthPx || 2;
          ctx.stroke(ov.path2d);
        } else {
          ctx.fillStyle = ov.fillColor || '#ffffff';
          ctx.fill(ov.path2d, ov.fillRule || 'nonzero');
        }
        ctx.restore();
      }
    }
  }

  // If a background shading was erased, restore overlying visible vector paths & text from original raster
  if (hasShading && preserveOverlyingElements && preserveOverlyingElements.length > 0) {
    for (const ov of preserveOverlyingElements) {
      if (ov.hidden || ov.locked || erasedSet.has(ov.id)) continue;
      if (ov.kind === 'path' && ov.path2d) {
        ctx.save();
        if (ov.isStrokeOnly) {
          ctx.strokeStyle = ov.strokeColor || '#ffffff';
          ctx.lineWidth = ov.strokeWidthPx || 2;
          ctx.stroke(ov.path2d);
        } else {
          ctx.fillStyle = ov.fillColor || '#ffffff';
          ctx.fill(ov.path2d, ov.fillRule || 'nonzero');
        }
        ctx.restore();
      } else if (ov.kind === 'text') {
        // Restore high-brightness / white foreground text pixels from sourceCanvas inside text bbox
        const pad = 4;
        const rx = Math.max(0, Math.floor(ov.bbox.x - pad));
        const ry = Math.max(0, Math.floor(ov.bbox.y - pad));
        const rw = Math.min(sourceCanvas.width - rx, Math.ceil(ov.bbox.w + pad * 2));
        const rh = Math.min(sourceCanvas.height - ry, Math.ceil(ov.bbox.h + pad * 2));
        if (rw > 0 && rh > 0) {
          const sctx = sourceCanvas.getContext('2d')!;
          const srcData = sctx.getImageData(rx, ry, rw, rh);
          const dstData = ctx.getImageData(rx, ry, rw, rh);
          const sd = srcData.data;
          const dd = dstData.data;
          for (let i = 0; i < sd.length; i += 4) {
            if (sd[i + 3] > 20) {
              // Keep high-contrast foreground text (white/very light or very dark text over colored bar)
              const lum = 0.299 * sd[i] + 0.587 * sd[i + 1] + 0.114 * sd[i + 2];
              const sat = Math.max(sd[i], sd[i + 1], sd[i + 2]) - Math.min(sd[i], sd[i + 1], sd[i + 2]);
              if (sat < 45 && (lum > 185 || lum < 45)) {
                dd[i] = sd[i];
                dd[i + 1] = sd[i + 1];
                dd[i + 2] = sd[i + 2];
                dd[i + 3] = sd[i + 3];
              }
            }
          }
          ctx.putImageData(dstData, rx, ry);
        }
      }
    }
  }

  return out;
}

/**
 * Samples the actual ink color of a text run inside `bbox` on `sourceCanvas`,
 * distinguishing dark text on white strips (#000000) from white text on dark/transparent areas (#ffffff).
 */
export function sampleTextInkColor(
  sourceCanvas: HTMLCanvasElement,
  bbox: { x: number; y: number; w: number; h: number }
): string {
  const rx = Math.max(0, Math.floor(bbox.x));
  const ry = Math.max(0, Math.floor(bbox.y));
  const rw = Math.min(sourceCanvas.width - rx, Math.max(1, Math.ceil(bbox.w)));
  const rh = Math.min(sourceCanvas.height - ry, Math.max(1, Math.ceil(bbox.h)));
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx || rw <= 0 || rh <= 0) return '#ffffff';

  const img = ctx.getImageData(rx, ry, rw, rh).data;
  // Estimate background luminance from the 4 corners of bbox
  const cornerLums: number[] = [];
  let opaqueCornerCount = 0;
  const corners = [
    [0, 0],
    [rw - 1, 0],
    [0, rh - 1],
    [rw - 1, rh - 1],
  ];
  for (const [cx, cy] of corners) {
    const idx = (cy * rw + cx) * 4;
    if (img[idx + 3] > 180) {
      opaqueCornerCount++;
      cornerLums.push(0.299 * img[idx] + 0.587 * img[idx + 1] + 0.114 * img[idx + 2]);
    }
  }
  const hasOpaqueBg = opaqueCornerCount >= 3;
  const bgLum = hasOpaqueBg
    ? cornerLums.reduce((a, b) => a + b, 0) / cornerLums.length
    : -1;

  // Pick the pixels inside bbox with highest contrast against background (or most opaque if transparent bg)
  let rSum = 0, gSum = 0, bSum = 0, count = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((rw * rh) / 900)));
  for (let y = 0; y < rh; y += step) {
    for (let x = 0; x < rw; x += step) {
      const idx = (y * rw + x) * 4;
      const a = img[idx + 3];
      if (a < 160) continue;
      const r = img[idx], g = img[idx + 1], b = img[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (hasOpaqueBg) {
        if (Math.abs(lum - bgLum) > 70) {
          rSum += r; gSum += g; bSum += b; count++;
        }
      } else {
        rSum += r; gSum += g; bSum += b; count++;
      }
    }
  }
  if (count === 0) return hasOpaqueBg && bgLum > 140 ? '#000000' : '#ffffff';
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(rSum / count)}${toHex(gSum / count)}${toHex(bSum / count)}`;
}
