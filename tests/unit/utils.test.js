import { describe, it, expect } from 'vitest';
import { unzipSync } from 'fflate';
import { changeExtension, uniqueFilenames } from '../../src/utils/download.js';
import { bundleAsZip } from '../../src/utils/zip-bundle.js';
import { runWithConcurrency } from '../../src/utils/concurrency.js';
import { encodeBmp, encodeIcoFromPng, fitWithin } from '../../src/utils/image-encoders.js';
import { generatePdf, toWinAnsi } from '../../src/utils/pdf-writer.js';

describe('changeExtension', () => {
  it.each([
    ['photo.png', 'jpg', 'photo.jpg'],
    ['archive.tar.gz', 'zip', 'archive.zip'],
    ['my.report.v2.docx', 'pdf', 'my.report.v2.pdf'],
    ['README', 'txt', 'README.txt'],
    ['.hidden', 'txt', '.hidden.txt'],
  ])('%s -> %s', (input, ext, expected) => {
    expect(changeExtension(input, ext)).toBe(expected);
  });
});

describe('uniqueFilenames', () => {
  it('disambiguates duplicates case-insensitively', () => {
    expect(uniqueFilenames(['a.webp', 'b.webp', 'a.webp', 'A.webp', 'noext', 'noext'])).toEqual([
      'a.webp', 'b.webp', 'a (2).webp', 'A (3).webp', 'noext', 'noext (2)',
    ]);
  });

  it('avoids colliding with a name that already has a suffix', () => {
    expect(uniqueFilenames(['a (2).png', 'a.png', 'a.png'])).toEqual(['a (2).png', 'a.png', 'a (3).png']);
  });
});

describe('bundleAsZip', () => {
  it('keeps every file when converted names collide', async () => {
    const zip = await bundleAsZip([
      { filename: 'photo.webp', blob: new Blob(['one']) },
      { filename: 'photo.webp', blob: new Blob(['two']) },
      { filename: 'notes.txt', blob: new Blob(['three']) },
    ]);
    const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(entries).sort()).toEqual(['notes.txt', 'photo (2).webp', 'photo.webp']);
    expect(new TextDecoder().decode(entries['photo (2).webp'])).toBe('two');
  });
});

describe('runWithConcurrency', () => {
  it('respects the limit and reports results in order', async () => {
    let running = 0;
    let max = 0;
    const tasks = Array.from({ length: 10 }, (_, i) => async () => {
      running++;
      max = Math.max(max, running);
      await new Promise((r) => setTimeout(r, 2));
      running--;
      if (i === 3) throw new Error('boom');
      return i;
    });
    const results = await runWithConcurrency(tasks, 3);
    expect(max).toBe(3);
    expect(results[3]).toMatchObject({ status: 'rejected' });
    expect(results.filter((r) => r.status === 'fulfilled').map((r) => r.value)).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9]);
  });

  it('handles an empty task list', async () => {
    expect(await runWithConcurrency([], 4)).toEqual([]);
  });
});

describe('image encoders', () => {
  it('writes a valid 32-bit top-down BMP', () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128]); // 2x1: red, half-transparent green
    const bmp = encodeBmp(rgba, 2, 1);
    const v = new DataView(bmp.buffer);
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe('BM');
    expect(v.getUint32(2, true)).toBe(bmp.length);
    expect(v.getInt32(18, true)).toBe(2);
    expect(v.getInt32(22, true)).toBe(-1);
    expect(v.getUint16(28, true)).toBe(32);
    const px = v.getUint32(10, true);
    expect([...bmp.subarray(px, px + 8)]).toEqual([0, 0, 255, 255, 0, 255, 0, 128]); // BGRA
  });

  it('wraps PNG data in an ICO directory', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const ico = encodeIcoFromPng(png, 256, 48);
    const v = new DataView(ico.buffer);
    expect(v.getUint16(2, true)).toBe(1);
    expect(v.getUint16(4, true)).toBe(1);
    expect(ico[6]).toBe(0); // 256 encoded as 0
    expect(ico[7]).toBe(48);
    expect(v.getUint32(14, true)).toBe(png.length);
    expect([...ico.subarray(22)]).toEqual([...png]);
    expect(() => encodeIcoFromPng(png, 512, 512)).toThrow();
  });

  it('fits dimensions within a box', () => {
    expect(fitWithin(1024, 512, 256)).toEqual({ width: 256, height: 128 });
    expect(fitWithin(100, 50, 256)).toEqual({ width: 100, height: 50 });
  });
});

describe('PDF writer', () => {
  const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
  const latin1 = (bytes) => String.fromCharCode(...bytes);

  it('produces an xref table whose offsets point at the objects', async () => {
    const bytes = await bytesOf(generatePdf('Héllo “world” — café\nSecond line\twith tab'));
    const text = latin1(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);

    const startxref = Number(text.match(/startxref\n(\d+)\n/)[1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');

    const entries = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    expect(entries.length).toBeGreaterThan(3);
    entries.forEach((offset, i) => {
      expect(text.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true);
    });
  });

  it('declares stream lengths that match the stream bytes', async () => {
    const text = latin1(await bytesOf(generatePdf('ünïcödé ' .repeat(50))));
    for (const m of text.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
      const start = m.index + m[0].length;
      expect(text.slice(start + Number(m[1]), start + Number(m[1]) + 10)).toBe('\nendstream');
    }
  });

  it('encodes text as WinAnsi single bytes', () => {
    expect(toWinAnsi('café €“”')).toBe('caf\xe9 \x80\x93\x94');
    expect(toWinAnsi('日本')).toBe('??');
  });

  it('paginates long text and hard-wraps very long words', async () => {
    const text = latin1(await bytesOf(generatePdf(`${'x'.repeat(500)}\n${'line\n'.repeat(200)}`)));
    expect(Number(text.match(/\/Count (\d+)/)[1])).toBeGreaterThan(1);
    const longest = Math.max(...[...text.matchAll(/\(([^)]*)\) Tj/g)].map((m) => m[1].length));
    expect(longest).toBeLessThanOrEqual(90);
  });
});
