import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';
import { encodeBmp, encodeIcoFromPng, fitWithin } from '../utils/image-encoders.js';

// Formats the browser canvas can encode natively.
const NATIVE_OUTPUTS = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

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
      { extension: 'ico', mimeTypes: ['image/x-icon', 'image/vnd.microsoft.icon'] },
      { extension: 'tiff', mimeTypes: ['image/tiff'] },
      { extension: 'tif', mimeTypes: ['image/tiff'] },
      { extension: 'heic', mimeTypes: ['image/heic', 'image/heif'] },
    ];
  }

  // GIF and AVIF were previously listed, but no mainstream browser can encode
  // them through canvas: toBlob() silently falls back to PNG.
  get outputFormats() {
    return ['png', 'jpg', 'webp', 'bmp', 'ico'];
  }

  async convert(file, targetFormat, onProgress = () => {}, options = {}) {
    onProgress(0.1);
    const inputExt = (options.inputExtension || file.name.split('.').pop()).toLowerCase();

    const source = await decodeImage(file, inputExt);
    onProgress(0.4);

    let { width, height } = source;
    if (targetFormat === 'ico') ({ width, height } = fitWithin(width, height, 256));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    if (targetFormat === 'jpg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(source.image, 0, 0, width, height);
    source.close();
    onProgress(0.6);

    let blob;
    if (targetFormat === 'bmp') {
      const { data } = ctx.getImageData(0, 0, width, height);
      blob = new Blob([encodeBmp(data, width, height)], { type: 'image/bmp' });
    } else if (targetFormat === 'ico') {
      const png = await canvasToBlob(canvas, 'image/png');
      const bytes = new Uint8Array(await png.arrayBuffer());
      blob = new Blob([encodeIcoFromPng(bytes, width, height)], { type: 'image/x-icon' });
    } else if (NATIVE_OUTPUTS[targetFormat]) {
      const quality = targetFormat === 'png' ? undefined : 0.92;
      blob = await canvasToBlob(canvas, NATIVE_OUTPUTS[targetFormat], quality);
    } else {
      throw new Error(`Unsupported image output format: ${targetFormat}`);
    }

    // Release canvas memory promptly; matters when converting many images.
    canvas.width = canvas.height = 0;
    onProgress(1);
    return { blob, filename: `converted.${targetFormat}` };
  }
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (!b) return reject(new Error(`Browser cannot encode ${mimeType}`));
        // Browsers silently fall back to PNG for unsupported types.
        if (b.type !== mimeType) return reject(new Error(`This browser cannot encode ${mimeType}`));
        resolve(b);
      },
      mimeType,
      quality
    );
  });
}

async function decodeImage(file, ext) {
  // createImageBitmap() rejects SVG blobs, so go through an <img> element.
  if (ext === 'svg' || file.type === 'image/svg+xml') {
    return decodeViaImgElement(file, true);
  }
  try {
    const bitmap = await createImageBitmap(file);
    return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    try {
      return await decodeViaImgElement(file, false);
    } catch {
      const hint = ext === 'heic' || ext === 'tiff' || ext === 'tif'
        ? ` ${ext.toUpperCase()} images can only be decoded by browsers with native support (e.g. Safari).`
        : '';
      throw new Error(`This browser could not decode the image.${hint}`);
    }
  }
}

function decodeViaImgElement(file, isSvg) {
  return new Promise((resolve, reject) => {
    const blob = isSvg && file.type !== 'image/svg+xml' ? new Blob([file], { type: 'image/svg+xml' }) : file;
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      // SVGs without intrinsic size report 0x0; fall back to a sensible default.
      const width = img.naturalWidth || 512;
      const height = img.naturalHeight || 512;
      resolve({ image: img, width, height, close: () => URL.revokeObjectURL(url) });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image could not be decoded'));
    };
    img.src = url;
  });
}

registry.register(new ImageConverter());
