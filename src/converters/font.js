import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';

class FontConverter extends BaseConverter {
  get category() {
    return 'font';
  }

  get inputFormats() {
    return [
      { extension: 'ttf', mimeTypes: ['font/ttf', 'application/x-font-ttf'] },
      { extension: 'otf', mimeTypes: ['font/otf', 'application/x-font-otf'] },
      { extension: 'woff', mimeTypes: ['font/woff', 'application/font-woff'] },
      { extension: 'woff2', mimeTypes: ['font/woff2'] },
    ];
  }

  get outputFormats() {
    return ['ttf', 'otf', 'woff', 'woff2'];
  }

  async convert(file, targetFormat, onProgress) {
    onProgress(0.1);
    const buffer = await file.arrayBuffer();
    const inputExt = file.name.split('.').pop().toLowerCase();
    onProgress(0.3);

    let fontBuffer = buffer;

    // If WOFF/WOFF2 input, we need to decompress to get raw TTF/OTF
    if (inputExt === 'woff' || inputExt === 'woff2') {
      fontBuffer = await decompressWoff(buffer, inputExt);
    }

    onProgress(0.5);

    let outputBlob;

    if (targetFormat === 'ttf' || targetFormat === 'otf') {
      // opentype.js can parse and re-serialize to raw TTF/OTF
      const opentype = await import('opentype.js');
      const font = opentype.parse(fontBuffer);
      const outputBuffer = font.download ? fontBuffer : font.toArrayBuffer();
      outputBlob = new Blob([outputBuffer], { type: `font/${targetFormat}` });
    } else if (targetFormat === 'woff') {
      outputBlob = await compressToWoff(fontBuffer);
    } else if (targetFormat === 'woff2') {
      outputBlob = await compressToWoff2(fontBuffer);
    }

    onProgress(1);
    return { blob: outputBlob, filename: `converted.${targetFormat}` };
  }
}

async function decompressWoff(buffer, format) {
  if (format === 'woff2') {
    // wawoff2 decompression
    const { decompress } = await import('wawoff2');
    return await decompress(buffer);
  }
  // WOFF1 decompression — manually unwrap the WOFF envelope
  const view = new DataView(buffer);
  const numTables = view.getUint16(12);
  let offset = 44;
  const tables = [];

  for (let i = 0; i < numTables; i++) {
    const tag = String.fromCharCode(
      view.getUint8(offset), view.getUint8(offset + 1),
      view.getUint8(offset + 2), view.getUint8(offset + 3)
    );
    const tableOffset = view.getUint32(offset + 4);
    const compLength = view.getUint32(offset + 8);
    const origLength = view.getUint32(offset + 12);
    tables.push({ tag, tableOffset, compLength, origLength });
    offset += 20;
  }

  // Simple approach: if compressed, use fflate to decompress
  const { inflateSync } = await import('fflate');
  const sfntSize = 12 + numTables * 16 + tables.reduce((sum, t) => sum + ((t.origLength + 3) & ~3), 0);
  const output = new Uint8Array(sfntSize);
  const outView = new DataView(output.buffer);

  // Write sfnt header
  outView.setUint32(0, 0x00010000); // sfVersion
  outView.setUint16(4, numTables);
  const entrySelector = Math.floor(Math.log2(numTables));
  const searchRange = Math.pow(2, entrySelector) * 16;
  outView.setUint16(6, searchRange);
  outView.setUint16(8, entrySelector);
  outView.setUint16(10, numTables * 16 - searchRange);

  let tableRecordOffset = 12;
  let tableDataOffset = 12 + numTables * 16;

  for (const table of tables) {
    const src = new Uint8Array(buffer, table.tableOffset, table.compLength);
    let tableData;
    if (table.compLength < table.origLength) {
      tableData = inflateSync(src);
    } else {
      tableData = src;
    }

    // Write table record
    for (let j = 0; j < 4; j++) outView.setUint8(tableRecordOffset + j, table.tag.charCodeAt(j));
    outView.setUint32(tableRecordOffset + 4, 0); // checksum placeholder
    outView.setUint32(tableRecordOffset + 8, tableDataOffset);
    outView.setUint32(tableRecordOffset + 12, table.origLength);
    tableRecordOffset += 16;

    output.set(tableData, tableDataOffset);
    tableDataOffset += (table.origLength + 3) & ~3;
  }

  return output.buffer;
}

async function compressToWoff(fontBuffer) {
  // Simple WOFF1 wrapper using fflate for table compression
  const { deflateSync } = await import('fflate');
  const view = new DataView(fontBuffer);
  const sfntVersion = view.getUint32(0);
  const numTables = view.getUint16(4);

  const tables = [];
  let offset = 12;
  for (let i = 0; i < numTables; i++) {
    const tag = String.fromCharCode(
      view.getUint8(offset), view.getUint8(offset + 1),
      view.getUint8(offset + 2), view.getUint8(offset + 3)
    );
    const checksum = view.getUint32(offset + 4);
    const tableOffset = view.getUint32(offset + 8);
    const length = view.getUint32(offset + 12);
    tables.push({ tag, checksum, tableOffset, length });
    offset += 16;
  }

  const compressedTables = tables.map((t) => {
    const data = new Uint8Array(fontBuffer, t.tableOffset, t.length);
    const compressed = deflateSync(data);
    return { ...t, compressed, compLength: compressed.length < t.length ? compressed.length : t.length, useCompressed: compressed.length < t.length };
  });

  const woffHeaderSize = 44;
  const tableEntriesSize = numTables * 20;
  let dataOffset = woffHeaderSize + tableEntriesSize;
  const totalSize = dataOffset + compressedTables.reduce((sum, t) => sum + ((t.useCompressed ? t.compLength : t.length) + 3 & ~3), 0);

  const output = new Uint8Array(totalSize);
  const outView = new DataView(output.buffer);

  // WOFF header
  outView.setUint32(0, 0x774F4646); // 'wOFF'
  outView.setUint32(4, sfntVersion);
  outView.setUint32(8, totalSize);
  outView.setUint16(12, numTables);
  outView.setUint16(14, 0); // reserved
  outView.setUint32(16, fontBuffer.byteLength); // totalSfntSize
  outView.setUint16(20, 1); // majorVersion
  outView.setUint16(22, 0); // minorVersion

  let entryOffset = woffHeaderSize;
  for (const t of compressedTables) {
    for (let j = 0; j < 4; j++) outView.setUint8(entryOffset + j, t.tag.charCodeAt(j));
    outView.setUint32(entryOffset + 4, dataOffset);
    const cl = t.useCompressed ? t.compLength : t.length;
    outView.setUint32(entryOffset + 8, cl);
    outView.setUint32(entryOffset + 12, t.length);
    outView.setUint32(entryOffset + 16, t.checksum);
    entryOffset += 20;

    const src = t.useCompressed ? t.compressed : new Uint8Array(fontBuffer, t.tableOffset, t.length);
    output.set(src, dataOffset);
    dataOffset += (cl + 3) & ~3;
  }

  return new Blob([output], { type: 'font/woff' });
}

async function compressToWoff2(fontBuffer) {
  const { compress } = await import('wawoff2');
  const result = await compress(fontBuffer);
  return new Blob([result], { type: 'font/woff2' });
}

registry.register(new FontConverter());
