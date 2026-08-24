import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';

const CODEC_ARGS = {
  mp4: ['-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-c:a', 'aac'],
  webm: ['-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-c:a', 'libopus'],
  ogv: ['-c:v', 'libtheora', '-q:v', '7', '-c:a', 'libvorbis'],
  gif: ['-vf', 'fps=10,scale=480:-1:flags=lanczos', '-loop', '0'],
};

class VideoConverter extends BaseConverter {
  #ffmpeg = null;
  #initialized = false;

  get category() {
    return 'video';
  }

  get inputFormats() {
    return [
      { extension: 'mp4', mimeTypes: ['video/mp4'] },
      { extension: 'webm', mimeTypes: ['video/webm'] },
      { extension: 'avi', mimeTypes: ['video/x-msvideo'] },
      { extension: 'mov', mimeTypes: ['video/quicktime'] },
      { extension: 'mkv', mimeTypes: ['video/x-matroska'] },
      { extension: 'flv', mimeTypes: ['video/x-flv'] },
      { extension: 'ogv', mimeTypes: ['video/ogg'] },
    ];
  }

  get outputFormats() {
    return ['mp4', 'webm', 'ogv', 'gif'];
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
    onProgress(0.2);

    this.#ffmpeg.on('progress', ({ progress }) => {
      onProgress(0.2 + progress * 0.7);
    });

    const args = ['-i', inputName, ...CODEC_ARGS[targetFormat], outputName];
    await this.#ffmpeg.exec(args);
    onProgress(0.9);

    const output = await this.#ffmpeg.readFile(outputName);
    await this.#ffmpeg.deleteFile(inputName);
    await this.#ffmpeg.deleteFile(outputName);

    const mimeType = targetFormat === 'gif' ? 'image/gif' : `video/${targetFormat}`;
    const blob = new Blob([output.buffer], { type: mimeType });
    onProgress(1);
    return { blob, filename: outputName };
  }
}

registry.register(new VideoConverter());
