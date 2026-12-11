const FONT_SIZE = 12;
const LINE_HEIGHT = 14;
const MARGIN = 50;
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const CHAR_WIDTH = FONT_SIZE * 0.5;
const MAX_CHARS_PER_LINE = Math.floor(CONTENT_WIDTH / CHAR_WIDTH);

// Unicode code points for WinAnsiEncoding bytes 0x80-0x9F (the rest of the
// 0xA0-0xFF range maps 1:1 to Latin-1).
const WIN_ANSI_EXTRA = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86,
  0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c,
  0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95,
  0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Convert a JS string to a "binary string" where every char is one WinAnsi byte. */
export function toWinAnsi(str) {
  let out = '';
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp === 0x09) out += '    ';
    else if (cp < 0x20) continue;
    else if (cp < 0x7f || (cp >= 0xa0 && cp <= 0xff)) out += ch;
    else if (WIN_ANSI_EXTRA[cp]) out += String.fromCharCode(WIN_ANSI_EXTRA[cp]);
    else out += '?';
  }
  return out;
}

function binaryStringToBytes(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xff;
  return bytes;
}

export function generatePdf(text) {
  const normalized = String(text).replace(/\r\n?/g, '\n');
  const lines = wrapText(normalized, MAX_CHARS_PER_LINE).map(toWinAnsi);
  const linesPerPage = Math.floor((PAGE_HEIGHT - MARGIN * 2) / LINE_HEIGHT);
  const pages = [];

  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }

  if (pages.length === 0) pages.push([]);

  const objects = [];
  let nextId = 1;
  const alloc = () => nextId++;

  const catalogId = alloc();
  const pagesId = alloc();
  const fontId = alloc();

  const pageIds = pages.map(() => alloc());
  const streamIds = pages.map(() => alloc());

  // Build objects
  objects.push({ id: catalogId, content: `<< /Type /Catalog /Pages ${pagesId} 0 R >>` });
  objects.push({
    id: pagesId,
    content: `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  });
  objects.push({
    id: fontId,
    content: `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`,
  });

  for (let i = 0; i < pages.length; i++) {
    const streamContent = buildPageStream(pages[i]);

    objects.push({
      id: pageIds[i],
      content: `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Contents ${streamIds[i]} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
    });
    objects.push({
      id: streamIds[i],
      content: `<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream`,
    });
  }

  return serializePdf(objects, catalogId);
}

function buildPageStream(lines) {
  let stream = `BT\n/F1 ${FONT_SIZE} Tf\n${MARGIN} ${PAGE_HEIGHT - MARGIN} Td\n${LINE_HEIGHT} TL\n`;
  for (const line of lines) {
    stream += `(${escapePdfString(line)}) Tj T*\n`;
  }
  stream += 'ET';
  return stream;
}

function escapePdfString(str) {
  return str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapText(text, maxChars) {
  const result = [];
  for (const paragraph of text.split('\n')) {
    if (paragraph.length === 0) {
      result.push('');
      continue;
    }
    const words = paragraph.split(' ').flatMap((w) => {
      // Hard-break words longer than a line so they don't run off the page.
      const parts = [];
      for (let i = 0; i < w.length; i += maxChars) parts.push(w.slice(i, i + maxChars));
      return parts.length ? parts : [''];
    });
    let line = '';
    for (const word of words) {
      if (line && line.length + word.length + 1 > maxChars) {
        result.push(line);
        line = word;
      } else {
        line = line ? line + ' ' + word : word;
      }
    }
    if (line) result.push(line);
  }
  return result;
}

function serializePdf(objects, catalogId) {
  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];

  for (const obj of objects) {
    offsets.push({ id: obj.id, offset: pdf.length });
    pdf += `${obj.id} 0 obj\n${obj.content}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += 'xref\n';
  pdf += `0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';

  const sorted = [...offsets].sort((a, b) => a.id - b.id);
  for (const entry of sorted) {
    pdf += `${String(entry.offset).padStart(10, '0')} 00000 n \n`;
  }

  pdf += 'trailer\n';
  pdf += `<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\n`;
  pdf += 'startxref\n';
  pdf += `${xrefOffset}\n`;
  pdf += '%%EOF\n';

  // `pdf` is a binary string (one char per byte), so offsets above are byte
  // offsets. Encode it byte-for-byte rather than as UTF-8.
  return new Blob([binaryStringToBytes(pdf)], { type: 'application/pdf' });
}
