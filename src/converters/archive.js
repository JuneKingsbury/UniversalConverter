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
      { extension: 'gz', mimeTypes: ['application/gzip'] },
    ];
  }

  get outputFormats() {
    return ['zip', 'tar', 'gz'];
  }

  async convert(file, targetFormat, onProgress) {
    onProgress(0.1);
    const inputExt = file.name.split('.').pop().toLowerCase();
    const buffer = await file.arrayBuffer();
    onProgress(0.3);

    // Extract files from input archive
    const files = await extractArchive(buffer, inputExt, file.name);
    onProgress(0.6);

    // Re-package into target format
    const outputBlob = await createArchive(files, targetFormat);
    onProgress(1);
    return { blob: outputBlob, filename: `converted.${targetFormat}` };
  }
}

async function extractArchive(buffer, format, filename) {
  if (format === 'zip') {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(buffer);
    const files = [];
    for (const [path, entry] of Object.entries(zip.files)) {
      if (!entry.dir) {
        const data = await entry.async('uint8array');
        files.push({ path, data });
      }
    }
    return files;
  }

  if (format === 'gz') {
    const { decompressSync } = await import('fflate');
    const decompressed = decompressSync(new Uint8Array(buffer));
    // Check if it's a tar inside
    if (isTar(decompressed)) {
      return parseTar(decompressed);
    }
    // Single file compressed
    const name = filename.replace(/\.gz$/, '') || 'file';
    return [{ path: name, data: decompressed }];
  }

  if (format === 'tar') {
    return parseTar(new Uint8Array(buffer));
  }

  return [{ path: 'file', data: new Uint8Array(buffer) }];
}

async function createArchive(files, format) {
  if (format === 'zip') {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    for (const f of files) {
      zip.file(f.path, f.data);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    return blob;
  }

  if (format === 'tar') {
    const tarData = createTar(files);
    return new Blob([tarData], { type: 'application/x-tar' });
  }

  if (format === 'gz') {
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

function isTar(data) {
  if (data.length < 512) return false;
  // Check for 'ustar' magic at offset 257
  const magic = String.fromCharCode(data[257], data[258], data[259], data[260], data[261]);
  return magic === 'ustar';
}

function parseTar(data) {
  const files = [];
  let offset = 0;

  while (offset < data.length - 512) {
    const header = data.slice(offset, offset + 512);

    // Check for empty block (end of archive)
    if (header.every((b) => b === 0)) break;

    const name = readString(header, 0, 100);
    const size = parseInt(readString(header, 124, 12), 8) || 0;
    const typeFlag = header[156];

    offset += 512;

    if (typeFlag === 0 || typeFlag === 48) {
      // Regular file
      const fileData = data.slice(offset, offset + size);
      files.push({ path: name, data: new Uint8Array(fileData) });
    }

    offset += Math.ceil(size / 512) * 512;
  }

  return files;
}

function createTar(files) {
  const blocks = [];

  for (const f of files) {
    const header = new Uint8Array(512);
    const name = f.path.substring(0, 100);

    // Write name
    for (let i = 0; i < name.length; i++) header[i] = name.charCodeAt(i);

    // File mode
    writeOctal(header, 100, 8, 0o644);
    // UID/GID
    writeOctal(header, 108, 8, 0);
    writeOctal(header, 116, 8, 0);
    // Size
    writeOctal(header, 124, 12, f.data.length);
    // Mtime
    writeOctal(header, 136, 12, Math.floor(Date.now() / 1000));
    // Type flag (regular file)
    header[156] = 48;
    // Magic
    const magic = 'ustar\x0000';
    for (let i = 0; i < magic.length; i++) header[257 + i] = magic.charCodeAt(i);

    // Checksum
    for (let i = 148; i < 156; i++) header[i] = 32;
    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    writeOctal(header, 148, 7, checksum);
    header[155] = 32;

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

function readString(data, offset, length) {
  let str = '';
  for (let i = 0; i < length; i++) {
    if (data[offset + i] === 0) break;
    str += String.fromCharCode(data[offset + i]);
  }
  return str.trim();
}

function writeOctal(data, offset, length, value) {
  const str = value.toString(8).padStart(length - 1, '0');
  for (let i = 0; i < str.length; i++) {
    data[offset + i] = str.charCodeAt(i);
  }
  data[offset + length - 1] = 0;
}

registry.register(new ArchiveConverter());
