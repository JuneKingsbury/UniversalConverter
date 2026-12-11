import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';
import { runFFmpeg, getFFmpeg } from '../utils/ffmpeg-runner.js';
import { getMimeType } from '../utils/mime-map.js';

// H.264/VP9/Theora in yuv420p require even frame dimensions; odd-sized inputs
// (common with screen recordings) otherwise fail with "not divisible by 2".
const EVEN_DIMENSIONS = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

export const VIDEO_CODEC_ARGS = {
  mp4: ['-vf', EVEN_DIMENSIONS, '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart'],
  webm: ['-vf', EVEN_DIMENSIONS, '-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-row-mt', '1', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuv420p', '-c:a', 'libopus'],
  ogv: ['-vf', EVEN_DIMENSIONS, '-c:v', 'libtheora', '-q:v', '7', '-pix_fmt', 'yuv420p', '-c:a', 'libvorbis'],
  gif: ['-vf', 'fps=10,scale=480:-1:flags=lanczos', '-an', '-loop', '0'],
};

class VideoConverter extends BaseConverter {
  get category() {
    return 'video';
  }

  get inputFormats() {
    return [
      { extension: 'mp4', mimeTypes: ['video/mp4'] },
      { extension: 'webm', mimeTypes: ['video/webm'] },
      { extension: 'avi', mimeTypes: ['video/x-msvideo', 'video/avi'] },
      { extension: 'mov', mimeTypes: ['video/quicktime'] },
      { extension: 'mkv', mimeTypes: ['video/x-matroska'] },
      { extension: 'flv', mimeTypes: ['video/x-flv'] },
      { extension: 'ogv', mimeTypes: ['video/ogg'] },
    ];
  }

  get outputFormats() {
    return Object.keys(VIDEO_CODEC_ARGS);
  }

  async initialize() {
    await getFFmpeg();
  }

  async convert(file, targetFormat, onProgress = () => {}, options = {}) {
    const args = VIDEO_CODEC_ARGS[targetFormat];
    if (!args) throw new Error(`Unsupported video output format: ${targetFormat}`);
    const inputExt = options.inputExtension || file.name.split('.').pop();

    onProgress(0.05);
    const output = await runFFmpeg({
      file,
      inputExt,
      outputExt: targetFormat,
      args,
      onProgress: (p) => onProgress(0.1 + p * 0.85),
    });

    const blob = new Blob([output], { type: getMimeType(targetFormat) });
    onProgress(1);
    return { blob, filename: `converted.${targetFormat}` };
  }
}

registry.register(new VideoConverter());
