export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Revoking synchronously after click() cancels the download in Firefox and
  // Safari, because the download starts asynchronously. Give it time.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Multi-part extensions that should be replaced as a whole.
const COMPOUND_EXTENSIONS = ['.tar.gz', '.tar.bz2', '.tar.xz'];

export function changeExtension(filename, newExt) {
  const lower = filename.toLowerCase();
  const compound = COMPOUND_EXTENSIONS.find((ext) => lower.endsWith(ext) && lower.length > ext.length);
  let base;
  if (compound) {
    base = filename.slice(0, -compound.length);
  } else {
    const lastDot = filename.lastIndexOf('.');
    base = lastDot > 0 ? filename.substring(0, lastDot) : filename;
  }
  return `${base}.${newExt}`;
}

/**
 * Make every filename in the list unique by appending " (n)" before the
 * extension, e.g. "photo.webp", "photo (2).webp". Comparison is
 * case-insensitive because most file systems (and zip extractors) are.
 */
export function uniqueFilenames(names) {
  const used = new Set();
  return names.map((name) => {
    let candidate = name;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      const dot = name.lastIndexOf('.');
      candidate = dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
      n++;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
