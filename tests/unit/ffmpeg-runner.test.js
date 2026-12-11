import { describe, it, expect, beforeEach } from 'vitest';
import { runFFmpeg, getFFmpeg, __setFFmpegFactory } from '../../src/utils/ffmpeg-runner.js';

/** Minimal stand-in for @ffmpeg/ffmpeg's FFmpeg class with an in-memory FS. */
class FakeFFmpeg {
  constructor({ execDelay = 5, exitCode = () => 0 } = {}) {
    this.fs = new Map();
    this.listeners = { log: new Set(), progress: new Set() };
    this.running = 0;
    this.maxConcurrent = 0;
    this.commands = [];
    this.execDelay = execDelay;
    this.exitCode = exitCode;
  }
  on(evt, cb) { this.listeners[evt].add(cb); }
  off(evt, cb) { this.listeners[evt].delete(cb); }
  async writeFile(name, data) { this.fs.set(name, data); }
  async readFile(name) {
    if (!this.fs.has(name)) throw new Error(`ENOENT ${name}`);
    return this.fs.get(name);
  }
  async deleteFile(name) {
    if (!this.fs.delete(name)) throw new Error(`ENOENT ${name}`);
  }
  async exec(args) {
    this.running++;
    this.maxConcurrent = Math.max(this.maxConcurrent, this.running);
    this.commands.push(args);
    const input = args[args.indexOf('-i') + 1];
    const output = args[args.length - 1];
    for (const cb of this.listeners.progress) cb({ progress: 0.5 });
    await new Promise((r) => setTimeout(r, this.execDelay));
    const code = this.exitCode(args);
    if (code === 0) {
      // "Convert" by uppercasing the bytes so we can verify which input produced which output.
      const src = this.fs.get(input);
      this.fs.set(output, src.map((b) => b + 1));
    } else {
      for (const cb of this.listeners.log) cb({ message: 'Error: Invalid data found when processing input' });
    }
    this.running--;
    return code;
  }
}

const blob = (bytes) => new Blob([new Uint8Array(bytes)]);

describe('ffmpeg runner', () => {
  let fake;
  let loads;

  beforeEach(() => {
    fake = new FakeFFmpeg();
    loads = 0;
    __setFFmpegFactory(async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 5));
      return fake;
    });
  });

  it('loads ffmpeg only once even when many jobs start concurrently', async () => {
    await Promise.all([getFFmpeg(), getFFmpeg(), getFFmpeg()]);
    await Promise.all([1, 2, 3].map((n) => runFFmpeg({ file: blob([n]), inputExt: 'wav', outputExt: 'mp3', args: [] })));
    expect(loads).toBe(1);
  });

  it('never runs two ffmpeg commands at once and keeps each output separate', async () => {
    const results = await Promise.all(
      [10, 20, 30, 40, 50].map((n) =>
        runFFmpeg({ file: blob([n, n]), inputExt: 'mp4', outputExt: 'webm', args: ['-c:v', 'x'] })
      )
    );
    expect(fake.maxConcurrent).toBe(1);
    expect(results.map((r) => [...r])).toEqual([[11, 11], [21, 21], [31, 31], [41, 41], [51, 51]]);
    // Every job used distinct file names.
    const inputs = fake.commands.map((c) => c[c.indexOf('-i') + 1]);
    expect(new Set(inputs).size).toBe(5);
  });

  it('cleans up files and listeners after success and failure', async () => {
    fake.exitCode = (args) => (args.includes('bad') ? 1 : 0);
    await runFFmpeg({ file: blob([1]), inputExt: 'wav', outputExt: 'mp3', args: [] });
    await expect(
      runFFmpeg({ file: blob([1]), inputExt: 'wav', outputExt: 'mp3', args: ['bad'] })
    ).rejects.toThrow(/exit code 1.*Invalid data/);
    expect(fake.fs.size).toBe(0);
    expect(fake.listeners.progress.size).toBe(0);
    expect(fake.listeners.log.size).toBe(0);
  });

  it('keeps processing the queue after a failed job', async () => {
    fake.exitCode = (args) => (args.includes('bad') ? 1 : 0);
    const results = await Promise.allSettled([
      runFFmpeg({ file: blob([1]), inputExt: 'a', outputExt: 'b', args: [] }),
      runFFmpeg({ file: blob([2]), inputExt: 'a', outputExt: 'b', args: ['bad'] }),
      runFFmpeg({ file: blob([3]), inputExt: 'a', outputExt: 'b', args: [] }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });

  it('routes progress only to the job that owns it', async () => {
    const seen = { a: [], b: [] };
    await Promise.all([
      runFFmpeg({ file: blob([1]), inputExt: 'x', outputExt: 'y', args: [], onProgress: (p) => seen.a.push(p) }),
      runFFmpeg({ file: blob([2]), inputExt: 'x', outputExt: 'y', args: [], onProgress: (p) => seen.b.push(p) }),
    ]);
    expect(seen.a).toEqual([0.5]);
    expect(seen.b).toEqual([0.5]);
  });

  it('sanitizes extensions used for virtual file names', async () => {
    await runFFmpeg({ file: blob([1]), inputExt: '../../evil name', outputExt: 'MP3', args: [] });
    const args = fake.commands[0];
    expect(args[args.indexOf('-i') + 1]).toMatch(/^in_\d+\.evilname$/);
    expect(args[args.length - 1]).toMatch(/^out_\d+\.mp3$/);
  });

  it('retries loading after a failed load instead of caching the failure', async () => {
    let attempts = 0;
    __setFFmpegFactory(async () => {
      attempts++;
      if (attempts === 1) throw new Error('network down');
      return fake;
    });
    await expect(getFFmpeg()).rejects.toThrow(/media engine.*network down/);
    await expect(getFFmpeg()).resolves.toBe(fake);
  });
});
