const FONT_SIZE = 12;
const LINE_HEIGHT = 14;
const MARGIN = 50;
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const CHAR_WIDTH = FONT_SIZE * 0.5;
const MAX_CHARS_PER_LINE = Math.floor(CONTENT_WIDTH / CHAR_WIDTH);

export function generatePdf(text) {
  const lines = wrapText(text, MAX_CHARS_PER_LINE);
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
    const streamBytes = new TextEncoder().encode(streamContent);

    objects.push({
      id: pageIds[i],
      content: `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Contents ${streamIds[i]} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
    });
    objects.push({
      id: streamIds[i],
      content: `<< /Length ${streamBytes.length} >>\nstream\n${streamContent}\nendstream`,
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
    const words = paragraph.split(' ');
    let line = '';
    for (const word of words) {
      if (line.length + word.length + 1 > maxChars) {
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

  return new Blob([pdf], { type: 'application/pdf' });
}
