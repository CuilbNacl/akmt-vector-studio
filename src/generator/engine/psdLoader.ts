import { Layer, Psd, readPsd } from 'ag-psd';

export interface ParsedPass2Psd {
  width: number;
  height: number;
  bitsPerChannel: number;
  cutoutImage: HTMLImageElement;
  backgroundImage: HTMLImageElement | null;
  cutoutLayerName: string;
  backgroundLayerName: string | null;
}

interface RawLr16Channel {
  id: number;
  dataOffset: number;
  dataLength: number;
}

interface RawLr16Layer {
  top: number;
  left: number;
  bottom: number;
  right: number;
  channels: RawLr16Channel[];
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function canvasToImage(canvas: HTMLCanvasElement): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode canvas to PNG'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = (e) => {
        URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    }, 'image/png');
  });
}

async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持 DecompressionStream，无法解码 16-bit 压缩 PSD，请升级 Chrome / Edge');
  }
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  writer.write(new Uint8Array(bytes));
  writer.close();
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function decodePackBits(src: Uint8Array, expectedLen: number): Uint8Array {
  const out = new Uint8Array(expectedLen);
  let si = 0;
  let di = 0;
  while (si < src.length && di < expectedLen) {
    const n = src[si++];
    if (n <= 127) {
      const count = n + 1;
      for (let i = 0; i < count && si < src.length && di < expectedLen; i++) {
        out[di++] = src[si++];
      }
    } else if (n >= 129) {
      const count = 257 - n;
      const val = src[si++];
      for (let i = 0; i < count && di < expectedLen; i++) {
        out[di++] = val;
      }
    }
  }
  return out;
}

/**
 * Parses 16-bit `Lr16` layer records directly from a PSD ArrayBuffer.
 * Needed because `ag-psd` corrupts 16-bit ZIP-with-prediction layers.
 */
function parseLr16Layers(buffer: ArrayBuffer): RawLr16Layer[] | null {
  const dv = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const ascii = (pos: number, len: number) => {
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(bytes[pos + i]);
    return s;
  };

  if (buffer.byteLength < 26 || ascii(0, 4) !== '8BPS') return null;
  let off = 26;
  const colorModeLen = dv.getUint32(off);
  off += 4 + colorModeLen;
  const imgResLen = dv.getUint32(off);
  off += 4 + imgResLen;
  const layerMaskLen = dv.getUint32(off);
  const lmEnd = off + 4 + layerMaskLen;
  off += 4;

  const layerInfoLen = dv.getUint32(off);
  off += 4 + layerInfoLen;
  const globalMaskLen = dv.getUint32(off);
  off += 4 + globalMaskLen;

  while (off < lmEnd - 12) {
    const sig = ascii(off, 4);
    if (sig === '8BIM' || sig === '8B64') {
      const key = ascii(off + 4, 4);
      const len = dv.getUint32(off + 8);
      if (key === 'Lr16') {
        let p = off + 12;
        const count = Math.abs(dv.getInt16(p));
        p += 2;
        const headers: Array<{
          top: number;
          left: number;
          bottom: number;
          right: number;
          chs: Array<{ id: number; len: number }>;
        }> = [];
        for (let i = 0; i < count; i++) {
          const top = dv.getInt32(p);
          const left = dv.getInt32(p + 4);
          const bottom = dv.getInt32(p + 8);
          const right = dv.getInt32(p + 12);
          p += 16;
          const numCh = dv.getUint16(p);
          p += 2;
          const chs: Array<{ id: number; len: number }> = [];
          for (let c = 0; c < numCh; c++) {
            const id = dv.getInt16(p);
            const chLen = dv.getUint32(p + 2);
            chs.push({ id, len: chLen });
            p += 6;
          }
          p += 12; // blend signature (4) + key (4) + opacity/clipping/flags/filler (4)
          const extraLen = dv.getUint32(p);
          p += 4 + extraLen;
          headers.push({ top, left, bottom, right, chs });
        }

        const out: RawLr16Layer[] = [];
        for (const h of headers) {
          const channels: RawLr16Channel[] = [];
          for (const c of h.chs) {
            channels.push({ id: c.id, dataOffset: p, dataLength: c.len });
            p += c.len;
          }
          out.push({
            top: h.top,
            left: h.left,
            bottom: h.bottom,
            right: h.right,
            channels,
          });
        }
        return out;
      }
      off += 12 + ((len + 3) & ~3);
    } else {
      off++;
    }
  }
  return null;
}

async function decode16BitChannelTo8Bit(
  buffer: ArrayBuffer,
  ch: RawLr16Channel,
  w: number,
  h: number
): Promise<Uint8Array> {
  const dv = new DataView(buffer, ch.dataOffset, ch.dataLength);
  const comp = dv.getUint16(0);
  const payload = new Uint8Array(buffer, ch.dataOffset + 2, ch.dataLength - 2);
  const out = new Uint8Array(w * h);

  if (comp === 0) {
    // Raw 16-bit big-endian
    for (let i = 0; i < w * h; i++) {
      out[i] = payload[i * 2];
    }
    return out;
  }

  if (comp === 1) {
    // RLE PackBits: 2-byte row lengths table followed by compressed rows
    let p = h * 2;
    for (let y = 0; y < h; y++) {
      const rowBytes = dv.getUint16(2 + y * 2);
      const rowData = decodePackBits(payload.subarray(p - 2, p - 2 + rowBytes), w * 2);
      p += rowBytes;
      const base = y * w;
      for (let x = 0; x < w; x++) {
        out[base + x] = rowData[x * 2];
      }
    }
    return out;
  }

  if (comp === 2 || comp === 3) {
    const raw = await inflateZlib(payload);
    const rowStride = w * 2;
    for (let y = 0; y < h; y++) {
      const rowOff = y * rowStride;
      const base = y * w;
      if (comp === 2) {
        for (let x = 0; x < w; x++) {
          out[base + x] = raw[rowOff + x * 2];
        }
      } else {
        // 16-bit big-endian horizontal delta prediction
        let acc = (raw[rowOff] << 8) | raw[rowOff + 1];
        out[base] = acc >>> 8;
        for (let x = 1; x < w; x++) {
          const delta = (raw[rowOff + x * 2] << 8) | raw[rowOff + x * 2 + 1];
          acc = (acc + delta) & 0xffff;
          out[base + x] = acc >>> 8;
        }
      }
    }
    return out;
  }

  throw new Error(`不支持的 16-bit PSD 压缩模式：${comp}`);
}

async function decodeLr16LayerCanvas(
  buffer: ArrayBuffer,
  rawLayer: RawLr16Layer,
  docW: number,
  docH: number
): Promise<HTMLCanvasElement> {
  const canvas = createCanvas(docW, docH);
  const w = rawLayer.right - rawLayer.left;
  const h = rawLayer.bottom - rawLayer.top;
  if (w <= 0 || h <= 0) return canvas;

  const chMap = new Map<number, Uint8Array>();
  for (const ch of rawLayer.channels) {
    if (ch.id === -1 || ch.id === 0 || ch.id === 1 || ch.id === 2) {
      chMap.set(ch.id, await decode16BitChannelTo8Bit(buffer, ch, w, h));
    }
  }

  const rCh = chMap.get(0);
  const gCh = chMap.get(1);
  const bCh = chMap.get(2);
  const aCh = chMap.get(-1);
  if (!rCh || !gCh || !bCh) return canvas;

  const tmp = createCanvas(w, h);
  const tCtx = tmp.getContext('2d')!;
  const imgData = tCtx.createImageData(w, h);
  const d = imgData.data;
  const total = w * h;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    d[o] = rCh[i];
    d[o + 1] = gCh[i];
    d[o + 2] = bCh[i];
    d[o + 3] = aCh ? aCh[i] : 255;
  }
  tCtx.putImageData(imgData, 0, 0);

  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(tmp, rawLayer.left, rawLayer.top);
  return canvas;
}

/**
 * Rasterizes a Photoshop `vectorMask` (Bezier paths) into an alpha mask canvas.
 */
function renderVectorMaskCanvas(
  vectorMask: NonNullable<Layer['vectorMask']>,
  docW: number,
  docH: number
): HTMLCanvasElement | null {
  if (vectorMask.disable || !vectorMask.paths || vectorMask.paths.length === 0) {
    return null;
  }

  const maskCanvas = createCanvas(docW, docH);
  const ctx = maskCanvas.getContext('2d')!;

  if (vectorMask.fillStartsWithAllPixels) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, docW, docH);
  }

  const tracePath = (target: Path2D, knots: NonNullable<Layer['vectorMask']>['paths'][number]['knots'], open: boolean) => {
    if (!knots || knots.length === 0) return;
    target.moveTo(knots[0].points[2], knots[0].points[3]);
    const count = open ? knots.length - 1 : knots.length;
    for (let i = 0; i < count; i++) {
      const cur = knots[i];
      const next = knots[(i + 1) % knots.length];
      target.bezierCurveTo(
        cur.points[4],
        cur.points[5],
        next.points[0],
        next.points[1],
        next.points[2],
        next.points[3]
      );
    }
    if (!open) target.closePath();
  };

  const allExclude = vectorMask.paths.every((p) => p.operation === 'exclude');
  const allCombine = vectorMask.paths.every((p) => p.operation === 'combine');

  if (!vectorMask.fillStartsWithAllPixels && (allExclude || allCombine)) {
    const combined = new Path2D();
    for (const p of vectorMask.paths) {
      tracePath(combined, p.knots, !!p.open);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fill(combined, allExclude ? 'evenodd' : 'nonzero');
  } else {
    const tmp = createCanvas(docW, docH);
    const tCtx = tmp.getContext('2d')!;
    for (const p of vectorMask.paths) {
      tCtx.clearRect(0, 0, docW, docH);
      const path2d = new Path2D();
      tracePath(path2d, p.knots, !!p.open);
      tCtx.fillStyle = '#ffffff';
      tCtx.fill(path2d, 'nonzero');

      switch (p.operation) {
        case 'subtract':
          ctx.globalCompositeOperation = 'destination-out';
          break;
        case 'intersect':
          ctx.globalCompositeOperation = 'destination-in';
          break;
        case 'exclude':
          ctx.globalCompositeOperation = 'xor';
          break;
        default:
          ctx.globalCompositeOperation = 'source-over';
          break;
      }
      ctx.drawImage(tmp, 0, 0);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  if (vectorMask.invert) {
    const inv = createCanvas(docW, docH);
    const iCtx = inv.getContext('2d')!;
    iCtx.fillStyle = '#ffffff';
    iCtx.fillRect(0, 0, docW, docH);
    iCtx.globalCompositeOperation = 'destination-out';
    iCtx.drawImage(maskCanvas, 0, 0);
    return inv;
  }

  return maskCanvas;
}

function measureTransparentRatio(canvas: HTMLCanvasElement): number {
  const sampleW = Math.min(256, canvas.width);
  const sampleH = Math.min(256, canvas.height);
  const tmp = createCanvas(sampleW, sampleH);
  const ctx = tmp.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
  let transparent = 0;
  const total = sampleW * sampleH;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 128) transparent++;
  }
  return total > 0 ? transparent / total : 0;
}

interface FlatLayerInfo {
  layer: Layer;
  flatIndex: number;
  visible: boolean;
}

function collectLeafLayers(children: Layer[] | undefined, parentHidden = false): FlatLayerInfo[] {
  const result: FlatLayerInfo[] = [];
  if (!children) return result;
  let idx = 0;
  const walk = (nodes: Layer[], hidden: boolean) => {
    for (const node of nodes) {
      const isHidden = hidden || !!node.hidden;
      if (node.children && node.children.length > 0) {
        walk(node.children, isHidden);
      } else {
        result.push({ layer: node, flatIndex: idx, visible: !isHidden });
        idx++;
      }
    }
  };
  walk(children, parentHidden);
  return result;
}

/**
 * Loads a user-uploaded PSD for Pass E2 (`通行证·精二`) and automatically separates:
 *   - `cutoutImage`: character cutout (with vectorMask / layerMask / alpha transparency) -> used for white ink & opaque character
 *   - `backgroundImage`: full illustration or background layers behind the cutout -> used in `人物层` and translucent 3D background
 */
export async function loadPass2PsdFile(file: File): Promise<ParsedPass2Psd> {
  const buffer = await file.arrayBuffer();

  // First read lightweight metadata (safe for both 8-bit and 16-bit PSDs)
  const metaPsd: Psd = readPsd(buffer, {
    skipLayerImageData: true,
    skipCompositeImageData: true,
    skipThumbnail: true,
  });

  const docW = metaPsd.width;
  const docH = metaPsd.height;
  const bits = metaPsd.bitsPerChannel ?? 8;

  interface DecodedLayer {
    name: string;
    canvas: HTMLCanvasElement;
    hasMask: boolean;
    transparentRatio: number;
  }

  const decodedVisible: DecodedLayer[] = [];

  if (bits === 16) {
    const lr16 = parseLr16Layers(buffer);
    if (!lr16) {
      throw new Error('无法解析 16-bit PSD 图层数据（未找到 Lr16 块）');
    }
    const flatMeta = collectLeafLayers(metaPsd.children);
    // Match visible leaf layers to Lr16 records (Lr16 stores layers in bottom-to-top order, same as ag-psd)
    for (let i = 0; i < flatMeta.length; i++) {
      const info = flatMeta[i];
      if (!info.visible) continue;
      const raw = lr16[info.flatIndex];
      if (!raw) continue;
      const layerCanvas = await decodeLr16LayerCanvas(buffer, raw, docW, docH);
      let hasMask = false;
      if (info.layer.vectorMask && !info.layer.vectorMask.disable && info.layer.vectorMask.paths?.length) {
        const vmCanvas = renderVectorMaskCanvas(info.layer.vectorMask, docW, docH);
        if (vmCanvas) {
          const lCtx = layerCanvas.getContext('2d')!;
          lCtx.globalCompositeOperation = 'destination-in';
          lCtx.drawImage(vmCanvas, 0, 0);
          lCtx.globalCompositeOperation = 'source-over';
          hasMask = true;
        }
      }
      decodedVisible.push({
        name: info.layer.name || `图层 ${i + 1}`,
        canvas: layerCanvas,
        hasMask,
        transparentRatio: measureTransparentRatio(layerCanvas),
      });
    }
  } else {
    // 8-bit PSD: ag-psd decodes canvases + pixel masks directly
    const fullPsd = readPsd(buffer, {
      skipCompositeImageData: true,
      skipThumbnail: true,
    });
    const flatFull = collectLeafLayers(fullPsd.children);
    for (let i = 0; i < flatFull.length; i++) {
      const info = flatFull[i];
      if (!info.visible || !info.layer.canvas) continue;
      const layerCanvas = createCanvas(docW, docH);
      const lCtx = layerCanvas.getContext('2d')!;
      lCtx.drawImage(info.layer.canvas, info.layer.left ?? 0, info.layer.top ?? 0);

      let hasMask = !!(info.layer.mask && !info.layer.mask.disabled);
      if (info.layer.vectorMask && !info.layer.vectorMask.disable && info.layer.vectorMask.paths?.length) {
        const vmCanvas = renderVectorMaskCanvas(info.layer.vectorMask, docW, docH);
        if (vmCanvas) {
          lCtx.globalCompositeOperation = 'destination-in';
          lCtx.drawImage(vmCanvas, 0, 0);
          lCtx.globalCompositeOperation = 'source-over';
          hasMask = true;
        }
      }

      decodedVisible.push({
        name: info.layer.name || `图层 ${i + 1}`,
        canvas: layerCanvas,
        hasMask,
        transparentRatio: measureTransparentRatio(layerCanvas),
      });
    }
  }

  if (decodedVisible.length === 0) {
    throw new Error('PSD 中没有找到可见图层');
  }

  // Single layer PSD -> treat as cutout only
  if (decodedVisible.length === 1) {
    const only = decodedVisible[0];
    return {
      width: docW,
      height: docH,
      bitsPerChannel: bits,
      cutoutImage: await canvasToImage(only.canvas),
      backgroundImage: null,
      cutoutLayerName: only.name,
      backgroundLayerName: null,
    };
  }

  // Multi-layer PSD: find the cutout layer (prefer masked layer from top-down, else layer with highest transparentRatio)
  let cutoutIdx = -1;
  for (let i = decodedVisible.length - 1; i >= 0; i--) {
    if (decodedVisible[i].hasMask) {
      cutoutIdx = i;
      break;
    }
  }
  if (cutoutIdx < 0) {
    let bestRatio = -1;
    for (let i = decodedVisible.length - 1; i >= 0; i--) {
      if (decodedVisible[i].transparentRatio > bestRatio) {
        bestRatio = decodedVisible[i].transparentRatio;
        cutoutIdx = i;
      }
    }
  }

  const cutoutLayer = decodedVisible[cutoutIdx];

  // Composite all other layers (background / full art) into backgroundCanvas
  const bgCanvas = createCanvas(docW, docH);
  const bgCtx = bgCanvas.getContext('2d')!;
  const bgNames: string[] = [];
  for (let i = 0; i < decodedVisible.length; i++) {
    if (i === cutoutIdx) continue;
    bgCtx.drawImage(decodedVisible[i].canvas, 0, 0);
    bgNames.push(decodedVisible[i].name);
  }

  return {
    width: docW,
    height: docH,
    bitsPerChannel: bits,
    cutoutImage: await canvasToImage(cutoutLayer.canvas),
    backgroundImage: await canvasToImage(bgCanvas),
    cutoutLayerName: cutoutLayer.name,
    backgroundLayerName: bgNames.join(' + ') || null,
  };
}

/**
 * Loads any 8-bit or 16-bit PSD and flattens all visible layers into a single HTMLImageElement
 * (used for uploading a PSD directly as a 3D custom background).
 */
export async function loadFlattenedPsdAsImage(file: File): Promise<HTMLImageElement> {
  const buffer = await file.arrayBuffer();
  const metaPsd: Psd = readPsd(buffer, {
    skipLayerImageData: true,
    skipCompositeImageData: true,
    skipThumbnail: true,
  });
  const docW = metaPsd.width;
  const docH = metaPsd.height;
  const bits = metaPsd.bitsPerChannel ?? 8;

  const out = createCanvas(docW, docH);
  const ctx = out.getContext('2d')!;

  if (bits === 16) {
    const lr16 = parseLr16Layers(buffer);
    if (!lr16) throw new Error('无法解析 16-bit PSD 图层数据');
    const flatMeta = collectLeafLayers(metaPsd.children);
    for (let i = 0; i < flatMeta.length; i++) {
      const info = flatMeta[i];
      if (!info.visible) continue;
      const raw = lr16[info.flatIndex];
      if (!raw) continue;
      const layerCanvas = await decodeLr16LayerCanvas(buffer, raw, docW, docH);
      if (info.layer.vectorMask && !info.layer.vectorMask.disable && info.layer.vectorMask.paths?.length) {
        const vmCanvas = renderVectorMaskCanvas(info.layer.vectorMask, docW, docH);
        if (vmCanvas) {
          const lCtx = layerCanvas.getContext('2d')!;
          lCtx.globalCompositeOperation = 'destination-in';
          lCtx.drawImage(vmCanvas, 0, 0);
          lCtx.globalCompositeOperation = 'source-over';
        }
      }
      ctx.save();
      ctx.globalAlpha = typeof info.layer.opacity === 'number' ? info.layer.opacity : 1;
      ctx.drawImage(layerCanvas, 0, 0);
      ctx.restore();
    }
  } else {
    const fullPsd = readPsd(buffer, { skipThumbnail: true });
    if (fullPsd.canvas) {
      ctx.drawImage(fullPsd.canvas, 0, 0, docW, docH);
    } else {
      const flatFull = collectLeafLayers(fullPsd.children);
      for (const info of flatFull) {
        if (!info.visible || !info.layer.canvas) continue;
        ctx.save();
        ctx.globalAlpha = typeof info.layer.opacity === 'number' ? info.layer.opacity : 1;
        ctx.drawImage(info.layer.canvas, info.layer.left ?? 0, info.layer.top ?? 0);
        ctx.restore();
      }
    }
  }

  return canvasToImage(out);
}
