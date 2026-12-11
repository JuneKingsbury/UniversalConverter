import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, gzipSync, strToU8, strFromU8 } from 'fflate';
import { registry } from '../../src/core/registry.js';
import '../../src/converters/archive.js';
import { createTar, parseTar, isTar } from '../../src/converters/archive.js';

const convert = async (data, name, target) => {
  const ext = name.toLowerCase().split('.').pop();
  const { blob } = await registry.getConverter(ext, target).convert(new File([data], name), target, () => {}, { inputExtension: ext });
  return new Uint8Array(await blob.arrayBuffer());
};

const sample = () => [
  { path: 'readme.txt', data: strToU8('hello') },
  { path: 'nested/dir/data.bin', data: new Uint8Array(1300).map((_, i) => i % 256) },
  { path: `deep/${'very-long-directory-name/'.repeat(6)}file.txt`, data: strToU8('long path') },
  { path: 'ünïcødé/файл.txt', data: strToU8('utf8') },
  { path: 'empty.txt', data: new Uint8Array(0) },
];

describe('tar', () => {
  it('round-trips long and non-ASCII paths and empty files', () => {
    const files = sample();
    const tar = createTar(files);
    expect(tar.length % 512).toBe(0);
    expect(isTar(tar)).toBe(true);
    const back = parseTar(tar);
    expect(back.map((f) => f.path)).toEqual(files.map((f) => f.path));
    back.forEach((f, i) => expect([...f.data]).toEqual([...files[i].data]));
  });
});

describe('archive converter', () => {
  it('zip -> tar -> zip preserves contents (including empty files)', async () => {
    const zip = zipSync(Object.fromEntries(sample().map((f) => [f.path, f.data])));
    const tar = await convert(zip, 'bundle.zip', 'tar');
    const zip2 = await convert(tar, 'bundle.tar', 'zip');
    const entries = unzipSync(zip2);
    expect(Object.keys(entries).sort()).toEqual(sample().map((f) => f.path).sort());
    expect(strFromU8(entries['readme.txt'])).toBe('hello');
  });

  it('skips directory entries and __MACOSX metadata', async () => {
    const zip = zipSync({ 'dir/': new Uint8Array(0), 'dir/a.txt': strToU8('a'), '__MACOSX/._a.txt': strToU8('junk') });
    const tar = await convert(zip, 'mac.zip', 'tar');
    expect(parseTar(tar).map((f) => f.path)).toEqual(['dir/a.txt']);
  });

  it('extracts .tar.gz and .tgz', async () => {
    const tgz = gzipSync(createTar(sample()));
    for (const name of ['x.tar.gz', 'x.tgz']) {
      const zip = unzipSync(await convert(tgz, name, 'zip'));
      expect(Object.keys(zip)).toHaveLength(sample().length);
    }
  });

  it('names a single gzipped file after the archive', async () => {
    const zip = unzipSync(await convert(gzipSync(strToU8('x')), 'notes.txt.gz', 'zip'));
    expect(Object.keys(zip)).toEqual(['notes.txt']);
  });

  it('rejects empty archives with a clear error', async () => {
    await expect(convert(zipSync({}), 'empty.zip', 'tar')).rejects.toThrow(/no files/);
  });
});
