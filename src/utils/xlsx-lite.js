import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';

export function readXlsx(buffer) {
  const zip = unzipSync(new Uint8Array(buffer));
  const sheetPath = findFirstSheet(zip);
  if (!sheetPath) return [];

  const sharedStrings = parseSharedStrings(zip);
  const sheetXml = strFromU8(zip[sheetPath]);
  return parseSheet(sheetXml, sharedStrings);
}

export function writeXlsx(rows) {
  const sharedStrings = [];
  const stringIndex = new Map();

  function internString(str) {
    if (stringIndex.has(str)) return stringIndex.get(str);
    const idx = sharedStrings.length;
    sharedStrings.push(str);
    stringIndex.set(str, idx);
    return idx;
  }

  let sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  sheetXml += '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
  sheetXml += '<sheetData>';

  for (let r = 0; r < rows.length; r++) {
    sheetXml += `<row r="${r + 1}">`;
    for (let c = 0; c < rows[r].length; c++) {
      const ref = colRef(c) + (r + 1);
      const val = rows[r][c];
      if (val == null || val === '') {
        continue;
      } else if (typeof val === 'number' && isFinite(val)) {
        sheetXml += `<c r="${ref}"><v>${val}</v></c>`;
      } else {
        const idx = internString(String(val));
        sheetXml += `<c r="${ref}" t="s"><v>${idx}</v></c>`;
      }
    }
    sheetXml += '</row>';
  }

  sheetXml += '</sheetData></worksheet>';

  let sst = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  sst += `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">`;
  for (const s of sharedStrings) {
    sst += `<si><t>${escapeXml(s)}</t></si>`;
  }
  sst += '</sst>';

  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>';

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
    '</Relationships>';

  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    '</Types>';

  const zipData = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rels),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
    'xl/sharedStrings.xml': strToU8(sst),
  };

  const zipped = zipSync(zipData, { level: 6 });
  return new Blob([zipped], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function findFirstSheet(zip) {
  const candidates = Object.keys(zip).filter(
    (p) => p.match(/xl\/worksheets\/sheet\d+\.xml/i)
  );
  candidates.sort();
  return candidates[0] || null;
}

function parseSharedStrings(zip) {
  const path = Object.keys(zip).find((p) => p.toLowerCase().includes('sharedstrings.xml'));
  if (!path) return [];

  const xml = strFromU8(zip[path]);
  const strings = [];
  const regex = /<si[^>]*>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    const inner = match[1];
    let text = '';
    const tRegex = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      text += tMatch[1];
    }
    strings.push(unescapeXml(text));
  }
  return strings;
}

function parseSheet(xml, sharedStrings) {
  const rows = [];
  const rowRegex = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const cells = [];
    const cellRegex = /<c\s([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch;

    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1];
      const content = cellMatch[2];

      const refMatch = attrs.match(/r="([A-Z]+)(\d+)"/);
      const col = refMatch ? colIndex(refMatch[1]) : cells.length;

      while (cells.length < col) cells.push('');

      const valMatch = content.match(/<v>([\s\S]*?)<\/v>/);
      const val = valMatch ? valMatch[1] : '';

      if (attrs.includes('t="s"')) {
        cells.push(sharedStrings[parseInt(val, 10)] ?? val);
      } else if (val && !isNaN(Number(val))) {
        cells.push(Number(val));
      } else {
        cells.push(val);
      }
    }

    rows.push(cells);
  }

  return rows;
}

function colRef(index) {
  let ref = '';
  let n = index;
  while (n >= 0) {
    ref = String.fromCharCode(65 + (n % 26)) + ref;
    n = Math.floor(n / 26) - 1;
  }
  return ref;
}

function colIndex(ref) {
  let idx = 0;
  for (let i = 0; i < ref.length; i++) {
    idx = idx * 26 + (ref.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeXml(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}
