import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';

class ArchiveConverter extends BaseConverter {
  get category() {
    return 'archive';
  }

  get inputFormats() {
    return [
      { extension: 'zip', mimeTypes: ['application/zip'] },
      { extension: 'tar', mimeTypes: ['application/x-tar'] },
      { extension: 'gz', mimeTypes: ['application/gzip', 'application/x-gzip'] },
      { extension: 'tgz', mimeTypes: [] },
    ];
  }

  get outputFormats() {
    return ['zip', 'tar', 'gz'];
  }

  async convert(file, targetFormat, onProgress = () => {}, options = {}) {
    onProgress(0.1);
    const inputExt = (options.inputExtension || file.name.split('.').pop()).toLowerCase();
    const buffer = await file.arrayBuffer();
    onProgress(0.3);

    // Extract files from input archive
    const files = await extractArchive(buffer, inputExt, file.name);
    if (files.length === 0) throw new Error('The archive contains no files');
    onProgress(0.6);

    // Re-package into target format
    const outputBlob = await createArchive(files, targetFormat);
    onProgress(1);
    return { blob: outputBlob, filename: `converted.${targetFormat}` };
  }
}

export async function extractArchive(buffer, format, filename) {
  if (format === 'zip') {
    const { unzipSync } = await import('fflate');
    const unzipped = unzipSync(new Uint8Array(buffer));
    const files = [];
    for (const [path, data] of Object.entries(unzipped)) {
      // Skip directory entries and macOS resource-fork metadata.
      if (!path.endsWith('/') && !path.startsWith('__MACOSX/')) {
        files.push({ path, data });
      }
    }
    return files;
  }

  if (format === 'gz' || format === 'tgz') {
    const { decompressSync } = await import('fflate');
    const decompressed = decompressSync(new Uint8Array(buffer));
    // Check if it's a tar inside
    if (isTar(decompressed)) {
      return parseTar(decompressed);
    }
    // Single file compressed
    const name = filename.replace(/\.(gz|tgz)$/i, '').split(/[\\/]/).pop() || 'file';
    return [{ path: name, data: decompressed }];
  }

  if (format === 'tar') {
    return parseTar(new Uint8Array(buffer));
  }

  return [{ path: 'file', data: new Uint8Array(buffer) }];
}

export async function createArchive(files, format) {
  if (format === 'zip') {
    const { zipSync } = await import('fflate');
    const zipData = {};
    for (const f of files) {
      zipData[f.path.replace(/^\/+/, '')] = [f.data, { level: 6 }];
    }
    const zipped = zipSync(zipData);
    return new Blob([zipped], { type: 'application/zip' });
  }

  if (format === 'tar') {
    const tarData = createTar(files);
    return new Blob([tarData], { type: 'application/x-tar' });
  }

  if (format === 'gz' || format === 'tgz') {
    const { compressSync } = await import('fflate');
    // If multiple files, tar them first then gzip
    let data;
    if (files.length > 1) {
      data = createTar(files);
    } else {
      data = files[0].data;
    }
    const compressed = compressSync(data);
    return new Blob([compressed], { type: 'application/gzip' });
  }
}

export function isTar(data) {
  if (data.length < 512) return false;
  // Check for 'ustar' magic at offset 257
  const magic = String.fromCharCode(data[257], data[258], data[259], data[260], data[261]);
  if (magic === 'ustar') return true;
  // Old V7 tars have no magic; fall back to validating the header checksum.
  const stored = parseInt(readString(data, 148, 8), 8);
  if (!Number.isFinite(stored)) return false;
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : data[i];
  return sum === stored;
}

export function parseTar(data) {
  const files = [];
  let offset = 0;
  let longName = null;
  let paxPath = null;

  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512);

    // Check for empty block (end of archive)
    if (header.every((b) => b === 0)) break;

    let name = readString(header, 0, 100);
    const prefix = readString(header, 345, 155);
    if (prefix && readString(header, 257, 5) === 'ustar') name = `${prefix}/${name}`;
    const sizeField = readString(header, 124, 12);
    const size = parseInt(sizeField, 8) || 0;
    const typeFlag = header[156];

    offset += 512;
    const body = data.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;

    if (typeFlag === 76 /* 'L' GNU long name */) {
      longName = readString(body, 0, body.length);
      continue;
    }
    if (typeFlag === 120 /* 'x' pax header */) {
      const m = /\d+ path=([^\n]*)\n/.exec(new TextDecoder().decode(body));
      if (m) paxPath = m[1];
      continue;
    }
    if (typeFlag === 103 /* 'g' global pax */) continue;

    if (typeFlag === 0 || typeFlag === 48 || typeFlag === 55) {
      files.push({ path: paxPath || longName || name, data: new Uint8Array(body) });
    }
    longName = null;
    paxPath = null;
  }

  return files;
}

export function createTar(files) {
  const blocks = [];
  const encoder = new TextEncoder();

  for (const f of files) {
    const header = new Uint8Array(512);
    const nameBytes = encoder.encode(f.path);

    if (nameBytes.length > 100) {
      // GNU long-name extension: a preceding 'L' entry carries the full path.
      const longHeader = new Uint8Array(512);
      longHeader.set(encoder.encode('././@LongLink'));
      writeOctal(longHeader, 100, 8, 0o644);
      writeOctal(longHeader, 108, 8, 0);
      writeOctal(longHeader, 116, 8, 0);
      writeOctal(longHeader, 124, 12, nameBytes.length + 1);
      writeOctal(longHeader, 136, 12, 0);
      longHeader[156] = 76; // 'L'
      writeMagicAndChecksum(longHeader);
      blocks.push(longHeader);
      const body = new Uint8Array(Math.ceil((nameBytes.length + 1) / 512) * 512);
      body.set(nameBytes);
      blocks.push(body);
    }

    header.set(nameBytes.subarray(0, 100));
    writeOctal(header, 100, 8, 0o644); // mode
    writeOctal(header, 108, 8, 0); // uid
    writeOctal(header, 116, 8, 0); // gid
    writeOctal(header, 124, 12, f.data.length);
    writeOctal(header, 136, 12, Math.floor(Date.now() / 1000));
    header[156] = 48; // regular file
    writeMagicAndChecksum(header);
    blocks.push(header);

    // File data padded to 512-byte blocks
    const padded = new Uint8Array(Math.ceil(f.data.length / 512) * 512);
    padded.set(f.data);
    blocks.push(padded);
  }

  // End-of-archive (two zero blocks)
  blocks.push(new Uint8Array(1024));

  const total = blocks.reduce((s, b) => s + b.length, 0);
  const result = new Uint8Array(total);
  let pos = 0;
  for (const b of blocks) {
    result.set(b, pos);
    pos += b.length;
  }
  return result;
}

function writeMagicAndChecksum(header) {
  const magic = 'ustar\x0000';
  for (let i = 0; i < magic.length; i++) header[257 + i] = magic.charCodeAt(i);
  for (let i = 148; i < 156; i++) header[i] = 32;
  let checksum = 0;
  for (let i = 0; i < 512; i++) checksum += header[i];
  writeOctal(header, 148, 7, checksum);
  header[155] = 32;
}

function readString(data, offset, length) {
  let end = offset;
  while (end < offset + length && end < data.length && data[end] !== 0) end++;
  return new TextDecoder().decode(data.subarray(offset, end)).trim();
}

function writeOctal(data, offset, length, value) {
  const str = value.toString(8).padStart(length - 1, '0');
  for (let i = 0; i < str.length; i++) {
    data[offset + i] = str.charCodeAt(i);
  }
  data[offset + length - 1] = 0;
}

registry.register(new ArchiveConverter());
