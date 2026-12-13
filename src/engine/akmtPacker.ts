import { strToU8, zipSync } from 'fflate';
import { AkmtManifestV1 } from './akmtTypes';

export function packAkmtZip(
  manifest: AkmtManifestV1,
  assets: Map<string, Uint8Array>,
  previewPng?: Uint8Array
): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  entries['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  for (const [path, bytes] of assets.entries()) {
    const clean = path.replace(/^\/+/, '');
    entries[clean] = bytes;
  }
  if (previewPng && previewPng.byteLength > 0) {
    entries['preview.png'] = previewPng;
  }
  return zipSync(entries, { level: 6 });
}
