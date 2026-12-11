import { describe, it, expect } from 'vitest';
import opentype from 'opentype.js';
import { registry } from '../../src/core/registry.js';
import '../../src/converters/font.js';

function makeTtf() {
  const notdef = new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: 650, path: new opentype.Path() });
  const path = new opentype.Path();
  path.moveTo(100, 0);
  path.lineTo(500, 0);
  path.lineTo(300, 700);
  path.close();
  const a = new opentype.Glyph({ name: 'A', unicode: 65, advanceWidth: 600, path });
  const font = new opentype.Font({
    familyName: 'TestSans', styleName: 'Regular', unitsPerEm: 1000, ascender: 800, descender: -200,
    glyphs: [notdef, a],
  });
  return font.toArrayBuffer();
}

const convert = async (buffer, name, target) => {
  const ext = name.split('.').pop();
  const { blob } = await registry.getConverter(ext, target).convert(new File([buffer], name), target, () => {}, { inputExtension: ext });
  return blob.arrayBuffer();
};

describe('font converter', () => {
  const source = makeTtf();
  const sfntVersion = new DataView(source).getUint32(0);

  it('ttf -> woff -> ttf round-trips and preserves the sfnt flavour', async () => {
    const woff = await convert(source, 'test.otf', 'woff');
    expect(new DataView(woff).getUint32(0)).toBe(0x774f4646); // 'wOFF'
    expect(new DataView(woff).getUint32(4)).toBe(sfntVersion);

    const back = await convert(woff, 'test.woff', 'otf');
    expect(new DataView(back).getUint32(0)).toBe(sfntVersion);
    const font = opentype.parse(back);
    expect(font.names.fontFamily.en).toBe('TestSans');
    expect(font.charToGlyph('A').advanceWidth).toBe(600);
  });

  it('ttf -> woff2 -> ttf round-trips', async () => {
    const woff2 = await convert(source, 'test.otf', 'woff2');
    expect(new TextDecoder().decode(woff2.slice(0, 4))).toBe('wOF2');
    const back = await convert(woff2, 'test.woff2', 'ttf');
    expect(opentype.parse(back).names.fontFamily.en).toBe('TestSans');
  });

  it('rejects files that are not fonts', async () => {
    await expect(convert(new Uint8Array(64).buffer, 'bad.ttf', 'otf')).rejects.toThrow(/Could not read font/);
  });
});
