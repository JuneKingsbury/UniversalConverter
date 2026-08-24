import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';

const CODEC_ARGS = {
  mp3: ['-c:a', 'libmp3lame', '-q:a', '2'],
  wav: ['-c:a', 'pcm_s16le'],
  ogg: ['-c:a', 'libvorbis', '-q:a', '5'],
  flac: ['-c:a', 'flac'],
  aac: ['-c:a', 'aac', '-b:a', '192k'],
  m4a: ['-c:a', 'aac', '-b:a', '192k'],
  aiff: ['-c:a', 'pcm_s16be'],
  opus: ['-c:a', 'libopus', '-b:a', '128k'],
  webm: ['-c:a', 'libopus', '-b:a', '128k'],
};

class AudioConverter extends BaseConverter {
  #ffmpeg = null;
  #initialized = false;

  get category() {
    return 'audio';
  }

  get inputFormats() {
    return [
      { extension: 'mp3', mimeTypes: ['audio/mpeg'] },
      { extension: 'wav', mimeTypes: ['audio/wav', 'audio/wave'] },
      { extension: 'ogg', mimeTypes: ['audio/ogg'] },
      { extension: 'flac', mimeTypes: ['audio/flac'] },
      { extension: 'aac', mimeTypes: ['audio/aac'] },
      { extension: 'm4a', mimeTypes: ['audio/mp4', 'audio/x-m4a'] },
      { extension: 'aiff', mimeTypes: ['audio/aiff'] },
      { extension: 'opus', mimeTypes: ['audio/opus'] },
      { extension: 'wma', mimeTypes: ['audio/x-ms-wma'] },
      { extension: 'amr', mimeTypes: ['audio/amr'] },
    ];
  }

  get outputFormats() {
    return ['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'aiff', 'opus', 'webm'];
  }

  async initialize() {
    if (this.#initialized) return;

    const { FFmpeg } = await import('@ffmpeg/ffmpeg');
    const { fetchFile } = await import('@ffmpeg/util');
    this._fetchFile = fetchFile;

    this.#ffmpeg = new FFmpeg();
    await this.#ffmpeg.load();
    this.#initialized = true;
  }

  async convert(file, targetFormat, onProgress) {
    await this.initialize();
    onProgress(0.1);

    const inputName = `input.${file.name.split('.').pop()}`;
    const outputName = `output.${targetFormat}`;

    const data = await this._fetchFile(file);
    await this.#ffmpeg.writeFile(inputName, data);
    onProgress(0.3);

    this.#ffmpeg.on('progress', ({ progress }) => {
      onProgress(0.3 + progress * 0.6);
    });

    const args = ['-i', inputName, ...CODEC_ARGS[targetFormat], outputName];
    await this.#ffmpeg.exec(args);
    onProgress(0.9);

    const output = await this.#ffmpeg.readFile(outputName);
    await this.#ffmpeg.deleteFile(inputName);
    await this.#ffmpeg.deleteFile(outputName);

    const blob = new Blob([output.buffer], { type: `audio/${targetFormat}` });
    onProgress(1);
    return { blob, filename: outputName };
  }
}

registry.register(new AudioConverter());
