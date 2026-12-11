import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';
import { runFFmpeg, getFFmpeg } from '../utils/ffmpeg-runner.js';
import { getMimeType } from '../utils/mime-map.js';

export const AUDIO_CODEC_ARGS = {
  mp3: ['-vn', '-c:a', 'libmp3lame', '-q:a', '2'],
  wav: ['-vn', '-c:a', 'pcm_s16le'],
  ogg: ['-vn', '-c:a', 'libvorbis', '-q:a', '5'],
  flac: ['-vn', '-c:a', 'flac'],
  aac: ['-vn', '-c:a', 'aac', '-b:a', '192k'],
  m4a: ['-vn', '-c:a', 'aac', '-b:a', '192k'],
  aiff: ['-vn', '-c:a', 'pcm_s16be'],
  opus: ['-vn', '-c:a', 'libopus', '-b:a', '128k'],
  webm: ['-vn', '-c:a', 'libopus', '-b:a', '128k'],
};

const AUDIO_MIME = { webm: 'audio/webm', m4a: 'audio/mp4' };

class AudioConverter extends BaseConverter {
  get category() {
    return 'audio';
  }

  get inputFormats() {
    return [
      { extension: 'mp3', mimeTypes: ['audio/mpeg'] },
      { extension: 'wav', mimeTypes: ['audio/wav', 'audio/wave', 'audio/x-wav'] },
      { extension: 'ogg', mimeTypes: ['audio/ogg'] },
      { extension: 'flac', mimeTypes: ['audio/flac', 'audio/x-flac'] },
      { extension: 'aac', mimeTypes: ['audio/aac'] },
      { extension: 'm4a', mimeTypes: ['audio/mp4', 'audio/x-m4a'] },
      { extension: 'aiff', mimeTypes: ['audio/aiff', 'audio/x-aiff'] },
      { extension: 'opus', mimeTypes: ['audio/opus'] },
      { extension: 'wma', mimeTypes: ['audio/x-ms-wma'] },
      { extension: 'amr', mimeTypes: ['audio/amr'] },
    ];
  }

  get outputFormats() {
    return Object.keys(AUDIO_CODEC_ARGS);
  }

  async initialize() {
    await getFFmpeg();
  }

  async convert(file, targetFormat, onProgress = () => {}, options = {}) {
    const args = AUDIO_CODEC_ARGS[targetFormat];
    if (!args) throw new Error(`Unsupported audio output format: ${targetFormat}`);
    const inputExt = options.inputExtension || file.name.split('.').pop();

    onProgress(0.05);
    const output = await runFFmpeg({
      file,
      inputExt,
      outputExt: targetFormat,
      args,
      onProgress: (p) => onProgress(0.1 + p * 0.85),
    });

    const blob = new Blob([output], { type: AUDIO_MIME[targetFormat] || getMimeType(targetFormat) });
    onProgress(1);
    return { blob, filename: `converted.${targetFormat}` };
  }
}

registry.register(new AudioConverter());
