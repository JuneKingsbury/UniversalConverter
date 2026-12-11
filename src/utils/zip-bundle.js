import { uniqueFilenames } from './download.js';

// Already-compressed formats gain nothing from deflate; just store them.
const STORE_ONLY = /\.(png|jpe?g|webp|gif|avif|ico|mp3|mp4|m4a|aac|ogg|ogv|opus|webm|flac|zip|gz|tgz|xlsx|docx|woff2?|pdf)$/i;

export async function bundleAsZip(files) {
  const { zipSync } = await import('fflate');

  const names = uniqueFilenames(files.map((f) => f.filename));
  const zipData = {};
  for (let i = 0; i < files.length; i++) {
    const buffer = await files[i].blob.arrayBuffer();
    zipData[names[i]] = [new Uint8Array(buffer), { level: STORE_ONLY.test(names[i]) ? 0 : 6 }];
  }

  const zipped = zipSync(zipData);
  return new Blob([zipped], { type: 'application/zip' });
}
