export async function bundleAsZip(files) {
  const { zipSync, strToU8 } = await import('fflate');

  const zipData = {};
  for (const { filename, blob } of files) {
    const buffer = await blob.arrayBuffer();
    zipData[filename] = [new Uint8Array(buffer), { level: 6 }];
  }

  const zipped = zipSync(zipData);
  return new Blob([zipped], { type: 'application/zip' });
}
