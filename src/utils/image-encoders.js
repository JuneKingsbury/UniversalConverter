// Encoders for image formats that browsers can't produce via canvas.toBlob().

/**
 * Encode RGBA pixels as a 32-bit BMP (BITMAPV4HEADER with alpha masks).
 * @param {Uint8ClampedArray|Uint8Array} rgba
 */
export function encodeBmp(rgba, width, height) {
  const headerSize = 14;
  const dibSize = 108;
  const pixelBytes = width * height * 4;
  const fileSize = headerSize + dibSize + pixelBytes;
  const out = new Uint8Array(fileSize);
  const v = new DataView(out.buffer);

  // BITMAPFILEHEADER
  out[0] = 0x42; // B
  out[1] = 0x4d; // M
  v.setUint32(2, fileSize, true);
  v.setUint32(10, headerSize + dibSize, true);

  // BITMAPV4HEADER
  v.setUint32(14, dibSize, true);
  v.setInt32(18, width, true);
  v.setInt32(22, -height, true); // negative = top-down rows
  v.setUint16(26, 1, true); // planes
  v.setUint16(28, 32, true); // bpp
  v.setUint32(30, 3, true); // BI_BITFIELDS
  v.setUint32(34, pixelBytes, true);
  v.setInt32(38, 2835, true); // 72 DPI
  v.setInt32(42, 2835, true);
  v.setUint32(54, 0x00ff0000, true); // R mask
  v.setUint32(58, 0x0000ff00, true); // G mask
  v.setUint32(62, 0x000000ff, true); // B mask
  v.setUint32(66, 0xff000000, true); // A mask
  v.setUint32(70, 0x73524742, true); // 'sRGB'

  let o = headerSize + dibSize;
  for (let i = 0; i < width * height * 4; i += 4) {
    out[o++] = rgba[i + 2];
    out[o++] = rgba[i + 1];
    out[o++] = rgba[i];
    out[o++] = rgba[i + 3];
  }
  return out;
}

/**
 * Wrap a PNG image in an ICO container (supported by all modern OSes/browsers).
 * Width/height must be <= 256.
 */
export function encodeIcoFromPng(pngBytes, width, height) {
  if (width > 256 || height > 256) throw new Error('ICO images must be at most 256x256');
  const out = new Uint8Array(6 + 16 + pngBytes.length);
  const v = new DataView(out.buffer);
  v.setUint16(0, 0, true); // reserved
  v.setUint16(2, 1, true); // type: icon
  v.setUint16(4, 1, true); // count
  out[6] = width === 256 ? 0 : width;
  out[7] = height === 256 ? 0 : height;
  out[8] = 0; // palette
  out[9] = 0; // reserved
  v.setUint16(10, 1, true); // color planes
  v.setUint16(12, 32, true); // bpp
  v.setUint32(14, pngBytes.length, true);
  v.setUint32(18, 22, true); // offset
  out.set(pngBytes, 22);
  return out;
}

/** Scale (w,h) down to fit inside max x max, preserving aspect ratio. */
export function fitWithin(width, height, max) {
  if (width <= max && height <= max) return { width, height };
  const scale = max / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
