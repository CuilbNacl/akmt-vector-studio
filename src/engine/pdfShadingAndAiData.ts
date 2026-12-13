import { unzlibSync } from 'fflate';
import { decompress as zstdDecompress } from 'fzstd';

export interface AiFontInfo {
  name: string;
  axes: number[];
  weight: number | null;
  stretch: string | null;
}

export interface AiTextStory {
  text: string;
  fontName: string;
  fontWeight: number | null;
  fontStretch: string | null;
  fontSizePt: number;
  hScale: number;
  trackingEm: number;
  alterMainText: string | null;
  alterSuffixText: string | null;
  alterSuffixScale: number | null;
  used: boolean;
}

export interface ParsedShadingCatalogEntry {
  type: 'linear' | 'radial';
  coords: number[];
  stops: Array<{ offset: number; color: string; alpha: number }>;
}

function bytesToLatin1(bytes: Uint8Array): string {
  const CHUNK = 32768;
  let out = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const sub = bytes.subarray(i, Math.min(bytes.length, i + CHUNK));
    out += String.fromCharCode.apply(null, sub as unknown as number[]);
  }
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

function findMagic(buf: Uint8Array, magic: number[], maxScan = 256): number {
  const limit = Math.min(buf.length - magic.length, maxScan);
  for (let i = 0; i <= limit; i++) {
    let ok = true;
    for (let j = 0; j < magic.length; j++) {
      if (buf[i + j] !== magic[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

function decodePdfUtf16Be(rawLatin1: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < rawLatin1.length; i++) {
    if (rawLatin1[i] === '\\' && i + 1 < rawLatin1.length) {
      const next = rawLatin1[++i];
      if (next === 'r') bytes.push(0x0d);
      else if (next === 'n') bytes.push(0x0a);
      else if (next === 't') bytes.push(0x09);
      else if (next >= '0' && next <= '7') {
        let oct = next;
        if (i + 1 < rawLatin1.length && rawLatin1[i + 1] >= '0' && rawLatin1[i + 1] <= '7') oct += rawLatin1[++i];
        if (i + 1 < rawLatin1.length && rawLatin1[i + 1] >= '0' && rawLatin1[i + 1] <= '7') oct += rawLatin1[++i];
        bytes.push(parseInt(oct, 8) & 255);
      } else {
        bytes.push(next.charCodeAt(0) & 255);
      }
    } else {
      bytes.push(rawLatin1.charCodeAt(i) & 255);
    }
  }
  const start = bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff ? 2 : 0;
  let out = '';
  for (let i = start; i + 1 < bytes.length; i += 2) {
    out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
  }
  return out;
}

function readBalancedParenString(str: string, openParenIdx: number): { raw: string; endIdx: number } {
  let i = openParenIdx + 1;
  let depth = 1;
  let raw = '';
  while (i < str.length && depth > 0) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      raw += ch + str[i + 1];
      i += 2;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) break;
    }
    raw += ch;
    i++;
  }
  return { raw, endIdx: i };
}

function decodeAscii85(str: string): Uint8Array {
  const out: number[] = [];
  let tuple = 0;
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c === 122 && count === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    if (c < 33 || c > 117) continue;
    tuple = tuple * 85 + (c - 33);
    count++;
    if (count === 5) {
      out.push((tuple >>> 24) & 255, (tuple >>> 16) & 255, (tuple >>> 8) & 255, tuple & 255);
      tuple = 0;
      count = 0;
    }
  }
  if (count > 0) {
    for (let i = count; i < 5; i++) tuple = tuple * 85 + 84;
    for (let i = 0; i < count - 1; i++) out.push((tuple >>> (24 - i * 8)) & 255);
  }
  return new Uint8Array(out);
}

function extractAiPrivateDataDecompressed(pdfBytes: Uint8Array): string | null {
  if (pdfBytes.byteLength > 24 * 1024 * 1024) return null;
  const s = bytesToLatin1(pdfBytes);

  const refs: Array<{ idx: number; objNum: string }> = [];
  const refRe = /\/AIPrivateData(\d+)\s+(\d+)\s+0\s+R/g;
  let rm: RegExpExecArray | null;
  while ((rm = refRe.exec(s)) !== null) {
    refs.push({ idx: parseInt(rm[1], 10), objNum: rm[2] });
  }
  if (refs.length === 0) return null;
  refs.sort((a, b) => a.idx - b.idx);

  const chunks: Uint8Array[] = [];
  for (const r of refs) {
    const objRe = new RegExp(`(?:^|[\\r\\n])${r.objNum}\\s+0\\s+obj\\b`);
    const om = objRe.exec(s);
    if (!om) continue;
    const sp = s.indexOf('stream', om.index);
    if (sp < 0) continue;
    const dictSlice = s.slice(om.index, sp);
    let st = sp + 6;
    if (s[st] === '\r' && s[st + 1] === '\n') st += 2;
    else if (s[st] === '\r' || s[st] === '\n') st += 1;
    const lenM = dictSlice.match(/\/Length\s+(\d+)/);
    let en: number;
    if (lenM) {
      en = Math.min(pdfBytes.length, st + parseInt(lenM[1], 10));
    } else {
      en = s.indexOf('endstream', st);
      if (en < 0) continue;
      while (en > st && (pdfBytes[en - 1] === 0x0a || pdfBytes[en - 1] === 0x0d)) en--;
    }
    let chunk = pdfBytes.subarray(st, en);
    if (dictSlice.includes('/FlateDecode')) {
      try {
        chunk = unzlibSync(chunk);
      } catch {
        // keep raw chunk
      }
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return null;

  const combined = concatBytes(chunks);
  if (combined.length > 4 * 1024 * 1024) return null;

  const zstdMagic = findMagic(combined, [0x28, 0xb5, 0x2f, 0xfd]);
  if (zstdMagic >= 0) {
    try {
      const dec = zstdDecompress(combined.subarray(zstdMagic));
      if (dec.length > 32 * 1024 * 1024) return null;
      return bytesToLatin1(dec);
    } catch {
      return null;
    }
  }

  for (const magic of [
    [0x78, 0x9c],
    [0x78, 0xda],
    [0x78, 0x01],
  ]) {
    const zh = findMagic(combined, magic);
    if (zh >= 0) {
      try {
        const dec = unzlibSync(combined.subarray(zh));
        if (dec.length > 32 * 1024 * 1024) return null;
        return bytesToLatin1(dec);
      } catch {
        // try next
      }
    }
  }

  if (combined.length > 32 * 1024 * 1024) return null;
  return bytesToLatin1(combined);
}

function mapAxisWidthToStretch(wdth: number): string | null {
  if (!Number.isFinite(wdth) || wdth <= 0) return null;
  if (wdth <= 56) return 'ultra-condensed';
  if (wdth <= 69) return 'extra-condensed';
  if (wdth <= 81) return 'condensed';
  if (wdth <= 92) return 'semi-condensed';
  if (wdth >= 115) return 'expanded';
  return 'normal';
}

export function parseAiPrivateTextDataBrowser(pdfBytes: Uint8Array): {
  fonts: AiFontInfo[];
  stories: AiTextStory[];
} {
  try {
    const aiText = extractAiPrivateDataDecompressed(pdfBytes);
    if (!aiText) return { fonts: [], stories: [] };

    const a1 = aiText.indexOf('/AI11TextDocument');
    if (a1 < 0) return { fonts: [], stories: [] };
    const a2 = aiText.indexOf('~>', a1);
    if (a2 < 0) return { fonts: [], stories: [] };

    let lineEnd = aiText.indexOf('\r', a1);
    const lf = aiText.indexOf('\n', a1);
    if (lf >= 0 && (lineEnd < 0 || lf < lineEnd)) lineEnd = lf;
    if (lineEnd < 0 || lineEnd >= a2) return { fonts: [], stories: [] };

    const body = aiText
      .slice(lineEnd + 1, a2)
      .replace(/[\r\n]%/g, '')
      .replace(/^%/, '')
      .replace(/\s+/g, '');

    const ateStr = bytesToLatin1(decodeAscii85(body));

    const fonts: AiFontInfo[] = [];
    let fPos = 0;
    while ((fPos = ateStr.indexOf('/CoolTypeFont', fPos)) >= 0) {
      const nextF = ateStr.indexOf('/CoolTypeFont', fPos + 13);
      const slice = ateStr.slice(fPos, nextF > 0 ? Math.min(nextF, fPos + 600) : fPos + 600);
      const nameOpen = slice.indexOf('(\xfe\xff');
      if (nameOpen >= 0) {
        const { raw } = readBalancedParenString(slice, nameOpen);
        const name = decodePdfUtf16Be(raw).trim();
        let axes: number[] = [];
        const axisMatch = slice.match(/\/4\s*\[\s*([^\]]+)\]/);
        if (axisMatch) {
          axes = axisMatch[1]
            .trim()
            .split(/\s+/)
            .map((v) => Number(v) / 65536)
            .filter((v) => Number.isFinite(v));
        }
        let weight: number | null = null;
        let stretch: string | null = null;
        if (axes.length >= 1 && axes[0] >= 100 && axes[0] <= 1000) {
          weight = Math.max(100, Math.min(900, Math.round(axes[0] / 100) * 100));
        }
        if (axes.length >= 2 && axes[1] >= 25 && axes[1] <= 200) {
          stretch = mapAxisWidthToStretch(axes[1]);
        }
        fonts.push({ name, axes, weight, stretch });
      }
      fPos += 13;
    }

    const stories: AiTextStory[] = [];
    const storyMarker = '<< /0 << /0 (\xfe\xff';
    let sPos = 0;
    while ((sPos = ateStr.indexOf(storyMarker, sPos)) >= 0) {
      const openIdx = sPos + storyMarker.length - 3;
      const { raw, endIdx } = readBalancedParenString(ateStr, openIdx);
      const fullText = decodePdfUtf16Be(raw).replace(/\r/g, '\n');
      const trimmed = fullText.trim();
      if (!trimmed) {
        sPos = endIdx + 1;
        continue;
      }

      const nextStory = ateStr.indexOf(storyMarker, endIdx + 1);
      const blockEnd = nextStory > 0 ? Math.min(nextStory, endIdx + 4000) : Math.min(ateStr.length, endIdx + 4000);
      const block = ateStr.slice(endIdx, blockEnd);

      const runs: Array<{
        len: number;
        fontName: string;
        fontWeight: number | null;
        fontStretch: string | null;
        fontSizePt: number;
        hScale: number;
        trackingEm: number;
      }> = [];
      const styleSectionIdx = block.indexOf('/6 << /0 [');
      if (styleSectionIdx >= 0) {
        const styleBlock = block.slice(styleSectionIdx);
        const runRe = /\/6\s*<<([\s\S]*?)>>\s*>>\s*>>\s*\/1\s+(\d+)/g;
        let runM: RegExpExecArray | null;
        while ((runM = runRe.exec(styleBlock)) !== null) {
          const props = runM[1];
          const runLen = parseInt(runM[2], 10) || 0;
          const fontIdxM = props.match(/(?:^|\s)\/0\s+(\d+)/);
          const sizeM = props.match(/(?:^|\s)\/1\s+([\d.]+)/);
          const hScaleM = props.match(/(?:^|\s)\/6\s+([\d.]+)/);
          const trackM = props.match(/(?:^|\s)\/9\s+(-?[\d.]+)/);
          const fontIdx = fontIdxM ? parseInt(fontIdxM[1], 10) : 0;
          const fontSizePt = sizeM ? parseFloat(sizeM[1]) : 0;
          const hScale = hScaleM ? parseFloat(hScaleM[1]) : 1;
          const tracking = trackM ? parseFloat(trackM[1]) : 0;
          const fontInfo = fonts[fontIdx] || null;
          if (runLen > 0) {
            runs.push({
              len: runLen,
              fontName: fontInfo ? fontInfo.name : '',
              fontWeight: fontInfo ? fontInfo.weight : null,
              fontStretch: fontInfo ? fontInfo.stretch : null,
              fontSizePt,
              hScale,
              trackingEm: tracking / 1000,
            });
          }
          const totalLen = runs.reduce((a, b) => a + b.len, 0);
          if (totalLen >= fullText.length) break;
        }
      }

      const primaryRun = runs[0] || null;
      let alterMainText: string | null = null;
      let alterSuffixText: string | null = null;
      let alterSuffixScale: number | null = null;
      if (runs.length >= 2 && !trimmed.includes('\n')) {
        const r0 = runs[0];
        const r1 = runs[1];
        if (r0.fontSizePt > 0 && r1.fontSizePt > 0 && r1.fontSizePt < r0.fontSizePt * 0.85) {
          const part0 = fullText.slice(0, r0.len).trim();
          const part1 = fullText.slice(r0.len).trim();
          if (part0 && part1) {
            alterMainText = part0;
            alterSuffixText = part1;
            alterSuffixScale = +(r1.fontSizePt / r0.fontSizePt).toFixed(2);
          }
        }
      }

      stories.push({
        text: trimmed,
        fontName: primaryRun ? primaryRun.fontName : '',
        fontWeight: primaryRun ? primaryRun.fontWeight : null,
        fontStretch: primaryRun ? primaryRun.fontStretch : null,
        fontSizePt: primaryRun ? primaryRun.fontSizePt : 0,
        hScale: primaryRun ? primaryRun.hScale : 1,
        trackingEm: primaryRun ? primaryRun.trackingEm : 0,
        alterMainText,
        alterSuffixText,
        alterSuffixScale,
        used: false,
      });

      sPos = endIdx + 1;
    }

    return { fonts, stories };
  } catch {
    return { fonts: [], stories: [] };
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  const norm = (v: number) => {
    const n = v <= 1 ? Math.round(v * 255) : Math.round(v);
    return Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  };
  return `#${norm(r)}${norm(g)}${norm(b)}`;
}

function cmykToHex(c: number, m: number, y: number, k: number): string {
  return rgbToHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
}

function colorArrayToHex(vals: number[], colorSpaceHint: string): string {
  if (!vals || vals.length === 0) return '#0eb1f4';
  if (vals.length >= 4 || colorSpaceHint.includes('CMYK')) {
    return cmykToHex(vals[0] || 0, vals[1] || 0, vals[2] || 0, vals[3] || 0);
  }
  if (vals.length === 1 || colorSpaceHint.includes('Gray')) {
    const g = vals[0] || 0;
    return rgbToHex(g, g, g);
  }
  return rgbToHex(vals[0] || 0, vals[1] || 0, vals[2] || 0);
}

export function parsePdfShadingCatalogBrowser(pdfBytes: Uint8Array): Map<string, ParsedShadingCatalogEntry> {
  const catalog = new Map<string, ParsedShadingCatalogEntry>();
  try {
    if (pdfBytes.byteLength > 20 * 1024 * 1024) return catalog;
    const text = bytesToLatin1(pdfBytes);

    const objMap = new Map<string, string>();
    const objRe = /(?:^|[\r\n])(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g;
    let m: RegExpExecArray | null;
    while ((m = objRe.exec(text)) !== null) {
      objMap.set(m[1], m[2]);
    }

    const resolveRef = (raw: string): string => {
      if (!raw) return '';
      const rm = raw.trim().match(/^(\d+)\s+0\s+R$/);
      if (rm && objMap.has(rm[1])) return objMap.get(rm[1])!;
      return raw;
    };

    const extractBalancedDict = (str: string, startIdx: number): string => {
      const idx = str.indexOf('<<', startIdx);
      if (idx < 0) return '';
      let depth = 0;
      for (let i = idx; i < str.length - 1; i++) {
        if (str[i] === '<' && str[i + 1] === '<') {
          depth++;
          i++;
        } else if (str[i] === '>' && str[i + 1] === '>') {
          depth--;
          i++;
          if (depth === 0) return str.slice(idx, i + 1);
        }
      }
      return str.slice(idx);
    };

    const parseNumArray = (dictStr: string, key: string): number[] | null => {
      const re = new RegExp(`\\/${key}\\s*\\[([^\\]]+)\\]`);
      const hit = dictStr.match(re);
      if (!hit) return null;
      return hit[1].trim().split(/\s+/).map(Number).filter(Number.isFinite);
    };

    const extractFnStops = (
      fnDictRaw: string,
      colorSpaceHint: string,
      tStart = 0,
      tEnd = 1,
      depth = 0
    ): Array<{ offset: number; color: string; alpha: number }> => {
      if (depth > 4 || !fnDictRaw) return [];
      const dict = resolveRef(fnDictRaw);
      const ftMatch = dict.match(/\/FunctionType\s+(\d+)/);
      const ft = ftMatch ? parseInt(ftMatch[1], 10) : 0;

      if (ft === 2) {
        const c0 = parseNumArray(dict, 'C0') || [0, 0, 0];
        const c1 = parseNumArray(dict, 'C1') || [1, 1, 1];
        return [
          { offset: tStart, color: colorArrayToHex(c0, colorSpaceHint), alpha: 1 },
          { offset: tEnd, color: colorArrayToHex(c1, colorSpaceHint), alpha: 1 },
        ];
      }

      if (ft === 3) {
        const bounds = parseNumArray(dict, 'Bounds') || [];
        const encode = parseNumArray(dict, 'Encode') || [];
        const fnsIdx = dict.indexOf('/Functions');
        if (fnsIdx < 0) return [];
        const arrStart = dict.indexOf('[', fnsIdx);
        if (arrStart < 0) return [];
        let bDepth = 0;
        let arrEnd = arrStart;
        for (let i = arrStart; i < dict.length; i++) {
          if (dict[i] === '[') bDepth++;
          else if (dict[i] === ']') {
            bDepth--;
            if (bDepth === 0) {
              arrEnd = i;
              break;
            }
          }
        }
        const fnsBody = dict.slice(arrStart + 1, arrEnd);
        const subItems: string[] = [];
        let pos = 0;
        while (pos < fnsBody.length) {
          const rest = fnsBody.slice(pos);
          const refM = rest.match(/^\s*(\d+\s+0\s+R)/);
          if (refM) {
            subItems.push(refM[1]);
            pos += refM[0].length;
            continue;
          }
          const dictStart = rest.search(/<</);
          if (dictStart >= 0 && /^\s*$/.test(rest.slice(0, dictStart))) {
            const subD = extractBalancedDict(fnsBody, pos + dictStart);
            if (!subD) break;
            subItems.push(subD);
            pos += dictStart + subD.length;
            continue;
          }
          pos++;
        }

        const stops: Array<{ offset: number; color: string; alpha: number }> = [];
        const knots = [0, ...bounds, 1];
        for (let i = 0; i < subItems.length; i++) {
          const segA = tStart + (tEnd - tStart) * (knots[i] ?? 0);
          const segB = tStart + (tEnd - tStart) * (knots[i + 1] ?? 1);
          const reversed = encode.length >= i * 2 + 2 && encode[i * 2] > encode[i * 2 + 1];
          const subStops = extractFnStops(subItems[i], colorSpaceHint, segA, segB, depth + 1);
          if (reversed && subStops.length >= 2) {
            const cFirst = subStops[0].color;
            subStops[0].color = subStops[subStops.length - 1].color;
            subStops[subStops.length - 1].color = cFirst;
          }
          for (const st of subStops) {
            const prev = stops[stops.length - 1];
            if (prev && Math.abs(prev.offset - st.offset) < 0.005 && prev.color === st.color) continue;
            stops.push(st);
          }
        }
        return stops;
      }

      return [];
    };

    const parseShadingDict = (dictStr: string): ParsedShadingCatalogEntry | null => {
      const stM = dictStr.match(/\/ShadingType\s+(\d+)/);
      if (!stM) return null;
      const shadingType = parseInt(stM[1], 10);
      if (shadingType !== 2 && shadingType !== 3) return null;
      const coords = parseNumArray(dictStr, 'Coords');
      if (!coords || coords.length < 4) return null;

      let csHint = 'RGB';
      const csM = dictStr.match(/\/ColorSpace\s+(\/\w+|\d+\s+0\s+R|\[[^\]]+\])/);
      if (csM) {
        const resolvedCs = resolveRef(csM[1]);
        if (resolvedCs.includes('CMYK') || resolvedCs.includes('DeviceCMYK')) csHint = 'CMYK';
        else if (resolvedCs.includes('Gray') || resolvedCs.includes('DeviceGray')) csHint = 'Gray';
      }

      let fnRaw = '';
      const fnRefM = dictStr.match(/\/Function\s+(\d+\s+0\s+R)/);
      if (fnRefM) {
        fnRaw = fnRefM[1];
      } else {
        const fnIdx = dictStr.indexOf('/Function');
        if (fnIdx >= 0) fnRaw = extractBalancedDict(dictStr, fnIdx);
      }

      const stops = extractFnStops(fnRaw, csHint, 0, 1, 0);
      if (stops.length < 2) return null;

      return {
        type: shadingType === 3 ? 'radial' : 'linear',
        coords,
        stops,
      };
    };

    const shBlockRe = /\/Shading\s*(?:(\d+\s+0\s+R)|<<([\s\S]*?)>>)/g;
    let sm: RegExpExecArray | null;
    while ((sm = shBlockRe.exec(text)) !== null) {
      const body = sm[1] ? resolveRef(sm[1]) : sm[2];
      if (!body) continue;
      const entryRe = /\/([A-Za-z0-9_.-]+)\s+(\d+)\s+0\s+R/g;
      let em: RegExpExecArray | null;
      while ((em = entryRe.exec(body)) !== null) {
        const name = em[1];
        const targetDict = objMap.get(em[2]);
        if (!targetDict) continue;
        const parsed = parseShadingDict(targetDict);
        if (parsed) catalog.set(name, parsed);
      }
    }

    for (const [objNum, body] of objMap.entries()) {
      if (body.includes('/ShadingType')) {
        const parsed = parseShadingDict(body);
        if (parsed) catalog.set(`obj_${objNum}`, parsed);
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return catalog;
}
