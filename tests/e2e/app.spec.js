import { test, expect } from '@playwright/test';
import { unzipSync, strFromU8 } from 'fflate';
import fs from 'node:fs';
import { png, wav, ttf, docx } from './fixtures.js';

const card = (page, name) => page.locator(`.file-card[data-filename="${name}"]`);

async function addFiles(page, files) {
  await page.locator('.dropzone__input').setInputFiles(files);
  for (const f of files) await expect(card(page, f.name)).toHaveAttribute('data-state', /pending|unsupported/);
}

async function readDownload(download) {
  return fs.readFileSync(await download.path());
}

test.beforeEach(async ({ page }) => {
  const failures = [];
  page.on('response', (r) => {
    if (r.status() >= 400) failures.push(`${r.status()} ${r.url()}`);
  });
  page.on('pageerror', (e) => failures.push(`pageerror: ${e.message}`));
  page.failures = failures;
  await page.goto('./');
  await expect(page.locator('.header__title')).toHaveText('Universal Converter');
});

test.afterEach(async ({ page }) => {
  expect(page.failures, 'no failed requests or uncaught errors').toEqual([]);
});

test('build ships .nojekyll and no underscore-prefixed assets', async () => {
  expect(fs.existsSync('docs/.nojekyll')).toBe(true);
  expect(fs.readdirSync('docs/assets').filter((f) => f.startsWith('_'))).toEqual([]);
});

test('batch-converts several images (same base name) to one ZIP', async ({ page }) => {
  const files = [
    { name: 'photo.png', mimeType: 'image/png', buffer: png(64, 48, [255, 0, 0]) },
    { name: 'photo.jpg', mimeType: 'image/png', buffer: png(32, 32, [0, 255, 0]) }, // mislabelled on purpose
    { name: 'big.png', mimeType: 'image/png', buffer: png(600, 300, [0, 0, 255, 128]) },
    { name: 'notes.unknown', mimeType: '', buffer: Buffer.from('???') },
  ];
  await addFiles(page, files);
  await expect(card(page, 'notes.unknown')).toHaveAttribute('data-state', 'unsupported');

  for (const fmt of ['bmp', 'ico', 'webp']) {
    await page.locator(`.batch-format-picker__formats [data-format="${fmt}"]`).click();
    await page.getByRole('button', { name: 'Convert All' }).click();
    for (const f of files.slice(0, 3)) await expect(card(page, f.name)).toHaveAttribute('data-state', 'complete');

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /as ZIP/ }).click()]);
    const entries = unzipSync(new Uint8Array(await readDownload(download)));
    expect(Object.keys(entries).sort()).toEqual([`big.${fmt}`, `photo (2).${fmt}`, `photo.${fmt}`]);

    for (const data of Object.values(entries)) {
      if (fmt === 'bmp') expect(strFromU8(data.subarray(0, 2))).toBe('BM');
      if (fmt === 'ico') expect([...data.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
      if (fmt === 'webp') expect(strFromU8(data.subarray(8, 12))).toBe('WEBP');
    }
    // ICO output is scaled to fit 256x256.
    if (fmt === 'ico') expect(entries['big.ico'][6]).toBe(0); // width byte 0 == 256
  }
});

test('removed cards are excluded from Convert All and the ZIP', async ({ page }) => {
  await addFiles(page, [
    { name: 'a.png', mimeType: 'image/png', buffer: png(8, 8, [1, 2, 3]) },
    { name: 'b.png', mimeType: 'image/png', buffer: png(8, 8, [4, 5, 6]) },
    { name: 'c.png', mimeType: 'image/png', buffer: png(8, 8, [7, 8, 9]) },
  ]);
  await card(page, 'b.png').getByRole('button', { name: 'Remove b.png' }).click();
  await page.getByRole('button', { name: 'Convert All' }).click();
  await expect(card(page, 'a.png')).toHaveAttribute('data-state', 'complete');
  await expect(card(page, 'c.png')).toHaveAttribute('data-state', 'complete');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /as ZIP/ }).click()]);
  expect(Object.keys(unzipSync(new Uint8Array(await readDownload(download)))).sort()).toEqual(['a.jpg', 'c.jpg']);
});

test('converts several audio files at once through ffmpeg.wasm', async ({ page }) => {
  test.setTimeout(300_000);
  const files = [440, 660, 880].map((freq, i) => ({ name: `tone${i}.wav`, mimeType: 'audio/wav', buffer: wav(0.5 + i * 0.5, freq) }));
  await addFiles(page, files);
  await page.locator('.batch-format-picker__formats [data-format="mp3"]').click();
  await page.getByRole('button', { name: 'Convert All' }).click();
  for (const f of files) await expect(card(page, f.name)).toHaveAttribute('data-state', 'complete', { timeout: 240_000 });

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /as ZIP/ }).click()]);
  const entries = unzipSync(new Uint8Array(await readDownload(download)));
  expect(Object.keys(entries).sort()).toEqual(['tone0.mp3', 'tone1.mp3', 'tone2.mp3']);
  const sizes = ['tone0.mp3', 'tone1.mp3', 'tone2.mp3'].map((n) => entries[n].length);
  // Longer inputs must give longer outputs: proves files weren't swapped/overwritten.
  expect(sizes[0]).toBeLessThan(sizes[1]);
  expect(sizes[1]).toBeLessThan(sizes[2]);
  for (const data of Object.values(entries)) {
    const isMp3 = strFromU8(data.subarray(0, 3)) === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0);
    expect(isMp3).toBe(true);
  }
});

test('documents, data and fonts convert (lazy chunks load on a Pages-like host)', async ({ page }) => {
  await addFiles(page, [
    { name: 'letter.docx', mimeType: '', buffer: docx('Hello from DOCX') },
    { name: 'font.ttf', mimeType: '', buffer: ttf() },
    { name: 'table.csv', mimeType: 'text/csv', buffer: Buffer.from('name,qty\napple,3\n') },
  ]);

  const convertOne = async (name, fmt) => {
    const c = card(page, name);
    await c.locator(`[data-format="${fmt}"]`).click();
    await c.getByRole('button', { name: 'Convert' }).click();
    await expect(c).toHaveAttribute('data-state', 'complete');
    const [download] = await Promise.all([page.waitForEvent('download'), c.getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toBe(name.replace(/\.[^.]+$/, `.${fmt}`));
    return readDownload(download);
  };

  expect((await convertOne('letter.docx', 'txt')).toString()).toContain('Hello from DOCX');
  expect((await convertOne('letter.docx', 'pdf')).subarray(0, 5).toString()).toBe('%PDF-');
  expect((await convertOne('font.ttf', 'woff2')).subarray(0, 4).toString()).toBe('wOF2');
  expect((await convertOne('font.ttf', 'woff')).subarray(0, 4).toString()).toBe('wOFF');
  expect(JSON.parse((await convertOne('table.csv', 'json')).toString())).toEqual([{ name: 'apple', qty: '3' }]);
  const xlsx = unzipSync(new Uint8Array(await convertOne('table.csv', 'xlsx')));
  expect(Object.keys(xlsx)).toContain('xl/worksheets/sheet1.xml');
});
