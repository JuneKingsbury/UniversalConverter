import { registry } from './registry.js';

const MAGIC_BYTES = [
  { bytes: [0x89, 0x50, 0x4e, 0x47], extension: 'png' },
  { bytes: [0xff, 0xd8, 0xff], extension: 'jpg' },
  { bytes: [0x47, 0x49, 0x46, 0x38], extension: 'gif' },
  { bytes: [0x52, 0x49, 0x46, 0x46], check: (b) => b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50, extension: 'webp' },
  { bytes: [0x49, 0x44, 0x33], extension: 'mp3' },
  { bytes: [0xff, 0xfb], extension: 'mp3' },
  { bytes: [0xff, 0xf3], extension: 'mp3' },
  { bytes: [0xff, 0xf2], extension: 'mp3' },
  { bytes: [0x4f, 0x67, 0x67, 0x53], extension: 'ogg' },
  { bytes: [0x66, 0x4c, 0x61, 0x43], extension: 'flac' },
  { bytes: [0x50, 0x4b, 0x03, 0x04], extension: 'zip' },
  { bytes: [0x25, 0x50, 0x44, 0x46], extension: 'pdf' },
];

function matchMagicBytes(header) {
  for (const entry of MAGIC_BYTES) {
    const matches = entry.bytes.every((b, i) => header[i] === b);
    if (matches) {
      if (entry.check && !entry.check(header)) continue;
      return entry.extension;
    }
  }
  return null;
}

export async function detectFile(file) {
  const result = registry.detectCategory(file);
  if (result) return result;

  const slice = file.slice(0, 16);
  const buffer = await slice.arrayBuffer();
  const header = new Uint8Array(buffer);
  const magicExt = matchMagicBytes(header);

  if (magicExt) {
    return registry.detectCategory({ name: `file.${magicExt}`, type: '' });
  }

  return null;
}
