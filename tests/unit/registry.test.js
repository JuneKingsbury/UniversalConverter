import { describe, it, expect } from 'vitest';
import '../../src/converters/image.js';
import '../../src/converters/audio.js';
import '../../src/converters/video.js';
import '../../src/converters/document.js';
import '../../src/converters/data.js';
import '../../src/converters/font.js';
import '../../src/converters/archive.js';
import { registry } from '../../src/core/registry.js';
import { detectFile } from '../../src/core/file-detector.js';

const file = (bytes, name, type = '') => new File([new Uint8Array(bytes)], name, { type });

describe('registry', () => {
  it('registers every category', () => {
    expect(registry.getCategories().sort()).toEqual(['archive', 'audio', 'data', 'document', 'font', 'image', 'video']);
  });

  it('never offers converting a file to its own format', () => {
    for (const category of registry.getCategories()) {
      for (const { extension } of registry.getConverterByCategory(category).inputFormats) {
        expect(registry.getOutputFormats(extension)).not.toContain(extension);
      }
    }
  });

  it('has a converter for every advertised output format', () => {
    for (const category of registry.getCategories()) {
      for (const { extension } of registry.getConverterByCategory(category).inputFormats) {
        for (const out of registry.getOutputFormats(extension)) {
          expect(registry.getConverter(extension, out), `${extension}->${out}`).not.toBeNull();
        }
      }
    }
  });

  it('does not advertise image formats browsers cannot encode', () => {
    expect(registry.getOutputFormats('png')).not.toContain('gif');
    expect(registry.getOutputFormats('png')).not.toContain('avif');
    expect(registry.getOutputFormats('png')).toEqual(expect.arrayContaining(['jpg', 'webp', 'bmp', 'ico']));
  });

  it('routes mp4 -> gif to the video converter', () => {
    expect(registry.getConverter('mp4', 'gif').category).toBe('video');
  });
});

describe('detectFile', () => {
  it('uses the extension first', async () => {
    expect(await detectFile(file([0], 'song.MP3'))).toEqual({ category: 'audio', extension: 'mp3' });
  });

  it('falls back to MIME type', async () => {
    expect(await detectFile(file([0], 'download', 'image/png'))).toEqual({ category: 'image', extension: 'png' });
  });

  it('falls back to magic bytes', async () => {
    expect(await detectFile(file([0x89, 0x50, 0x4e, 0x47, 0, 0], 'blob'))).toMatchObject({ category: 'image', extension: 'png' });
    expect(await detectFile(file([0x25, 0x50, 0x44, 0x46], 'noext'))).toBeNull(); // pdf input isn't supported
  });

  it('returns null for unknown files', async () => {
    expect(await detectFile(file([1, 2, 3], 'mystery.xyz'))).toBeNull();
  });
});
