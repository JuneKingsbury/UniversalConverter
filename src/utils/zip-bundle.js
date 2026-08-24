export async function bundleAsZip(files) {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();

  for (const { filename, blob } of files) {
    zip.file(filename, blob);
  }

  return await zip.generateAsync({ type: 'blob' });
}
