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
      } else if (typeof val === 'boolean') {
        sheetXml += `<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`;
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
    sst += `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`;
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
  // Prefer the sheet the workbook lists first; fall back to the lowest-numbered sheet file.
  const workbookPath = Object.keys(zip).find((p) => /^xl\/workbook\.xml$/i.test(p));
  const relsPath = Object.keys(zip).find((p) => /^xl\/_rels\/workbook\.xml\.rels$/i.test(p));
  if (workbookPath && relsPath) {
    const wb = strFromU8(zip[workbookPath]);
    const rels = strFromU8(zip[relsPath]);
    const firstSheet = wb.match(/<sheet\b[^>]*\br:id="([^"]+)"/) || wb.match(/<sheet\b[^>]*\bid="([^"]+)"/);
    if (firstSheet) {
      const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)]
        .map((m) => m[0])
        .find((tag) => tag.includes(`Id="${firstSheet[1]}"`));
      const target = rel && rel.match(/Target="([^"]+)"/);
      if (target) {
        const path = target[1].startsWith('/') ? target[1].slice(1) : `xl/${target[1]}`;
        const found = Object.keys(zip).find((p) => p.toLowerCase() === path.toLowerCase());
        if (found) return found;
      }
    }
  }

  const candidates = Object.keys(zip).filter((p) => /xl\/worksheets\/sheet\d+\.xml$/i.test(p));
  candidates.sort((x, y) => Number(x.match(/(\d+)\.xml$/i)[1]) - Number(y.match(/(\d+)\.xml$/i)[1]));
  return candidates[0] || null;
}

function parseSharedStrings(zip) {
  const path = Object.keys(zip).find((p) => p.toLowerCase().endsWith('sharedstrings.xml'));
  if (!path) return [];

  const xml = strFromU8(zip[path]);
  const strings = [];
  const regex = /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    strings.push(extractText(match[1] || ''));
  }
  return strings;
}

function extractText(inner) {
  // Ignore phonetic runs (<rPh>), which duplicate text for East Asian scripts.
  inner = inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let text = '';
  const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let tMatch;
  while ((tMatch = tRegex.exec(inner)) !== null) {
    text += tMatch[1];
  }
  return unescapeXml(text);
}

function parseSheet(xml, sharedStrings) {
  const rows = [];
  const rowRegex = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rowMatch;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowNum = rowMatch[1].match(/\br="(\d+)"/);
    if (rowNum) {
      while (rows.length < Number(rowNum[1]) - 1) rows.push([]);
    }

    const cells = [];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch;
    const body = rowMatch[2] || '';

    while ((cellMatch = cellRegex.exec(body)) !== null) {
      const attrs = cellMatch[1];
      const content = cellMatch[2] || '';

      const refMatch = attrs.match(/\br="([A-Z]+)(\d+)"/);
      const col = refMatch ? colIndex(refMatch[1]) : cells.length;
      while (cells.length < col) cells.push('');

      const type = (attrs.match(/\bt="([^"]+)"/) || [])[1];
      const valMatch = content.match(/<v>([\s\S]*?)<\/v>/);
      const val = valMatch ? unescapeXml(valMatch[1]) : '';

      if (type === 's') {
        cells.push(sharedStrings[parseInt(val, 10)] ?? val);
      } else if (type === 'inlineStr') {
        cells.push(extractText(content));
      } else if (type === 'str' || type === 'e') {
        cells.push(val);
      } else if (type === 'b') {
        cells.push(val === '1');
      } else if (val !== '' && !isNaN(Number(val))) {
        cells.push(Number(val));
      } else {
        cells.push(val);
      }
    }

    rows.push(cells);
  }

  return trimTrailingEmptyRows(rows);
}

function trimTrailingEmptyRows(rows) {
  while (rows.length && rows[rows.length - 1].every((c) => c === '' || c == null)) rows.pop();
  return rows;
}

/**
 * Read the first table of an OpenDocument spreadsheet (.ods).
 * Requires a DOMParser (browser, or happy-dom/jsdom in tests).
 */
export function readOds(buffer) {
  const zip = unzipSync(new Uint8Array(buffer));
  if (!zip['content.xml']) throw new Error('Not a valid ODS file (missing content.xml)');
  const doc = new DOMParser().parseFromString(strFromU8(zip['content.xml']), 'application/xml');

  const localName = (e) => (e.localName || e.tagName).split(':').pop();
  const byLocalName = (el, name) => [...el.getElementsByTagName('*')].filter((e) => localName(e) === name);
  const directChildren = (el, name) => [...el.children].filter((e) => localName(e) === name);
  const getAttr = (el, name) => {
    for (const attr of el.attributes) {
      if (attr.localName === name || attr.name === name || attr.name.endsWith(`:${name}`)) return attr.value;
    }
    return null;
  };

  const table = byLocalName(doc, 'table')[0];
  if (!table) return [];

  // Rows may be nested in <table:table-header-rows>/<table:table-rows> groups.
  const rowEls = byLocalName(table, 'table-row');
  const rows = [];
  const MAX_REPEAT = 10000; // guard against "repeat to end of sheet" filler rows/cells

  for (const rowEl of rowEls) {
    const cells = [];
    for (const cellEl of [...rowEl.children].filter((e) => localName(e) === 'table-cell' || localName(e) === 'covered-table-cell')) {
      const repeat = Math.min(Number(getAttr(cellEl, 'number-columns-repeated')) || 1, MAX_REPEAT);
      const type = getAttr(cellEl, 'value-type');
      let value;
      if (type === 'float' || type === 'percentage' || type === 'currency') value = Number(getAttr(cellEl, 'value'));
      else if (type === 'boolean') value = getAttr(cellEl, 'boolean-value') === 'true';
      else if (type === 'date') value = getAttr(cellEl, 'date-value');
      else value = directChildren(cellEl, 'p').map((p) => p.textContent).join('\n');
      for (let i = 0; i < repeat; i++) cells.push(value ?? '');
    }
    while (cells.length && (cells[cells.length - 1] === '' || cells[cells.length - 1] == null)) cells.pop();

    const repeatRows = Math.min(Number(getAttr(rowEl, 'number-rows-repeated')) || 1, MAX_REPEAT);
    for (let i = 0; i < repeatRows; i++) rows.push([...cells]);
  }

  return trimTrailingEmptyRows(rows);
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
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeXml(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}
