// Shared ffmpeg.wasm runner used by the audio and video converters.
//
// ffmpeg.wasm runs a single ffmpeg instance inside one worker with one
// in-memory filesystem. It can only execute one command at a time, so every
// job is pushed through a serial queue. Each job gets unique filenames and its
// own progress listener, and always cleans up after itself.

let ffmpegPromise = null;
let queue = Promise.resolve();
let jobCounter = 0;

async function defaultFactory() {
  const [{ FFmpeg }, coreModule, wasmModule] = await Promise.all([
    import('@ffmpeg/ffmpeg'),
    // Self-host the core so the app doesn't depend on a third-party CDN at
    // runtime. Vite emits these files into the build and gives us their URLs.
    import('@ffmpeg/core?url'),
    import('@ffmpeg/core/wasm?url'),
  ]);
  const ffmpeg = new FFmpeg();
  await ffmpeg.load({
    coreURL: new URL(coreModule.default, import.meta.url).href,
    wasmURL: new URL(wasmModule.default, import.meta.url).href,
  });
  return ffmpeg;
}

let factory = defaultFactory;

/** Test hook: replace how the FFmpeg instance is created. */
export function __setFFmpegFactory(fn) {
  factory = fn || defaultFactory;
  ffmpegPromise = null;
  queue = Promise.resolve();
  jobCounter = 0;
}

export function getFFmpeg() {
  if (!ffmpegPromise) {
    ffmpegPromise = factory().catch((err) => {
      // Allow a retry on the next attempt instead of caching the failure.
      ffmpegPromise = null;
      throw new Error(`Failed to load the media engine (ffmpeg): ${err?.message || err}`);
    });
  }
  return ffmpegPromise;
}

function sanitizeExt(ext) {
  return String(ext || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
}

/**
 * Run a single ffmpeg conversion.
 * @param {object} opts
 * @param {Blob} opts.file          Input file.
 * @param {string} opts.inputExt    Input extension (used by ffmpeg to pick a demuxer).
 * @param {string} opts.outputExt   Output extension (used by ffmpeg to pick a muxer).
 * @param {string[]} opts.args      Codec arguments placed between input and output.
 * @param {(p:number)=>void} [opts.onProgress] Progress in [0,1] for the exec phase.
 * @returns {Promise<Uint8Array>}
 */
export function runFFmpeg({ file, inputExt, outputExt, args, onProgress = () => {} }) {
  const job = queue.then(() => execJob({ file, inputExt, outputExt, args, onProgress }));
  // Keep the queue alive even if this job fails.
  queue = job.catch(() => {});
  return job;
}

async function execJob({ file, inputExt, outputExt, args, onProgress }) {
  const ffmpeg = await getFFmpeg();
  const id = ++jobCounter;
  const inputName = `in_${id}.${sanitizeExt(inputExt)}`;
  const outputName = `out_${id}.${sanitizeExt(outputExt)}`;

  const logs = [];
  const onLog = ({ message }) => {
    logs.push(message);
    if (logs.length > 30) logs.shift();
  };
  const onProg = ({ progress }) => {
    if (Number.isFinite(progress)) onProgress(Math.min(1, Math.max(0, progress)));
  };

  ffmpeg.on('log', onLog);
  ffmpeg.on('progress', onProg);

  try {
    const data = new Uint8Array(await file.arrayBuffer());
    await ffmpeg.writeFile(inputName, data);

    const code = await ffmpeg.exec(['-hide_banner', '-y', '-i', inputName, ...args, outputName]);
    if (code !== 0) {
      const detail = logs.filter((l) => /error|invalid|not|unsupported|failed/i.test(l)).slice(-3).join(' | ');
      throw new Error(`ffmpeg failed (exit code ${code})${detail ? `: ${detail}` : ''}`);
    }

    const output = await ffmpeg.readFile(outputName);
    if (!output || output.length === 0) throw new Error('ffmpeg produced an empty file');
    return output;
  } finally {
    ffmpeg.off('log', onLog);
    ffmpeg.off('progress', onProg);
    await ffmpeg.deleteFile(inputName).catch(() => {});
    await ffmpeg.deleteFile(outputName).catch(() => {});
  }
}
