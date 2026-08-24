import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';
import { getMimeType } from '../utils/mime-map.js';

class ImageConverter extends BaseConverter {
  get category() {
    return 'image';
  }

  get inputFormats() {
    return [
      { extension: 'png', mimeTypes: ['image/png'] },
      { extension: 'jpg', mimeTypes: ['image/jpeg'] },
      { extension: 'jpeg', mimeTypes: ['image/jpeg'] },
      { extension: 'webp', mimeTypes: ['image/webp'] },
      { extension: 'gif', mimeTypes: ['image/gif'] },
      { extension: 'bmp', mimeTypes: ['image/bmp'] },
      { extension: 'svg', mimeTypes: ['image/svg+xml'] },
      { extension: 'avif', mimeTypes: ['image/avif'] },
      { extension: 'ico', mimeTypes: ['image/x-icon'] },
      { extension: 'tiff', mimeTypes: ['image/tiff'] },
      { extension: 'heic', mimeTypes: ['image/heic', 'image/heif'] },
    ];
  }

  get outputFormats() {
    return ['png', 'jpg', 'webp', 'gif', 'bmp', 'avif', 'ico'];
  }

  async convert(file, targetFormat, onProgress) {
    onProgress(0.1);

    const bitmap = await createImageBitmap(file);
    onProgress(0.4);

    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');

    if (targetFormat === 'jpg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.drawImage(bitmap, 0, 0);
    onProgress(0.6);

    let mimeType = getMimeType(targetFormat);
    if (targetFormat === 'jpg') mimeType = 'image/jpeg';

    const quality = targetFormat === 'png' ? undefined : 0.92;

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error(`Browser cannot encode to ${targetFormat}`));
        },
        mimeType,
        quality
      );
    });

    onProgress(1);
    return { blob, filename: `converted.${targetFormat}` };
  }
}

registry.register(new ImageConverter());
