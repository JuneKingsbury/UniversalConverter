import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';

class DataConverter extends BaseConverter {
  get category() {
    return 'data';
  }

  get inputFormats() {
    return [
      { extension: 'csv', mimeTypes: ['text/csv'] },
      { extension: 'tsv', mimeTypes: ['text/tab-separated-values'] },
      { extension: 'json', mimeTypes: ['application/json'] },
      { extension: 'xml', mimeTypes: ['application/xml', 'text/xml'] },
      { extension: 'xlsx', mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] },
      { extension: 'ods', mimeTypes: ['application/vnd.oasis.opendocument.spreadsheet'] },
    ];
  }

  get outputFormats() {
    return ['csv', 'tsv', 'json', 'xml', 'xlsx'];
  }

  async convert(file, targetFormat, onProgress = () => {}, options = {}) {
    onProgress(0.1);
    const inputExt = (options.inputExtension || file.name.split('.').pop()).toLowerCase();
    let rows;

    if (inputExt === 'xlsx') {
      const { readXlsx } = await import('../utils/xlsx-lite.js');
      rows = readXlsx(await file.arrayBuffer());
    } else if (inputExt === 'ods') {
      const { readOds } = await import('../utils/xlsx-lite.js');
      rows = readOds(await file.arrayBuffer());
    } else if (inputExt === 'csv') {
      rows = parseCSV(stripBom(await file.text()), ',');
    } else if (inputExt === 'tsv') {
      rows = parseCSV(stripBom(await file.text()), '\t');
    } else if (inputExt === 'json') {
      let data;
      try {
        data = JSON.parse(stripBom(await file.text()));
      } catch (err) {
        throw new Error(`Invalid JSON: ${err.message}`);
      }
      rows = jsonToRows(data);
    } else if (inputExt === 'xml') {
      rows = xmlToRows(stripBom(await file.text()));
    } else {
      throw new Error(`Unsupported data input format: ${inputExt}`);
    }

    onProgress(0.5);
    let outputBlob;

    if (targetFormat === 'csv') {
      outputBlob = new Blob([rowsToCSV(rows, ',')], { type: 'text/csv' });
    } else if (targetFormat === 'tsv') {
      outputBlob = new Blob([rowsToCSV(rows, '\t')], { type: 'text/tab-separated-values' });
    } else if (targetFormat === 'json') {
      outputBlob = new Blob([JSON.stringify(rowsToObjects(rows), null, 2)], { type: 'application/json' });
    } else if (targetFormat === 'xml') {
      outputBlob = new Blob([rowsToXML(rows)], { type: 'application/xml' });
    } else if (targetFormat === 'xlsx') {
      const { writeXlsx } = await import('../utils/xlsx-lite.js');
      outputBlob = writeXlsx(rows);
    } else {
      throw new Error(`Unsupported data output format: ${targetFormat}`);
    }

    onProgress(1);
    return { blob: outputBlob, filename: `converted.${targetFormat}` };
  }
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function rowsToObjects(rows) {
  const headers = (rows[0] || []).map((h, i) => (String(h ?? '').trim() || `column${i + 1}`));
  return rows.slice(1).map((row) => {
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = row[i] ?? null;
    });
    return obj;
  });
}

export function parseCSV(text, delimiter) {
  const rows = [];
  let current = [];
  let inQuote = false;
  let field = '';

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuote) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuote = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuote = true;
      } else if (ch === delimiter) {
        current.push(field);
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        current.push(field);
        field = '';
        rows.push(current);
        current = [];
        if (ch === '\r' && text[i + 1] === '\n') i++;
      } else {
        field += ch;
      }
    }
  }

  if (field || current.length) {
    current.push(field);
    rows.push(current);
  }

  return rows;
}

export function rowsToCSV(rows, delimiter) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const str = String(cell ?? '');
          if (str.includes(delimiter) || str.includes('"') || str.includes('\n') || str.includes('\r')) {
            return `"${str.replace(/"/g, '""')}"`;
          }
          return str;
        })
        .join(delimiter)
    )
    .join('\n');
}

export function jsonToRows(data) {
  if (!Array.isArray(data)) {
    if (typeof data === 'object' && data !== null) {
      data = [data];
    } else {
      return [['value'], [data]];
    }
  }
  if (data.length === 0) return [];

  // Arrays of primitives become a single "value" column.
  if (data.every((item) => item === null || typeof item !== 'object' || Array.isArray(item))) {
    return [['value'], ...data.map((item) => [cellValue(item)])];
  }

  const objects = data.filter((item) => item && typeof item === 'object' && !Array.isArray(item));
  const headers = [...new Set(objects.flatMap((item) => Object.keys(item)))];
  const rows = [headers];
  for (const item of objects) {
    rows.push(headers.map((h) => cellValue(item[h])));
  }
  return rows;
}

function cellValue(v) {
  if (v === null || v === undefined) return '';
  // Nested objects/arrays would otherwise become "[object Object]".
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

export function xmlToRows(text) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid XML');
  const root = doc.documentElement;
  const items = [...root.children];

  if (items.length === 0) return [];

  const fieldsOf = (item) => {
    const fields = new Map();
    for (const attr of item.attributes) fields.set(attr.name, attr.value);
    for (const child of item.children) {
      if (!fields.has(child.tagName)) fields.set(child.tagName, child.textContent);
    }
    if (fields.size === 0 && item.textContent.trim()) fields.set(item.tagName, item.textContent);
    return fields;
  };

  const records = items.map(fieldsOf);
  const headers = [...new Set(records.flatMap((f) => [...f.keys()]))];
  const rows = [headers];
  for (const fields of records) rows.push(headers.map((h) => fields.get(h) ?? ''));
  return rows;
}

export function rowsToXML(rows) {
  if (rows.length < 2) return '<?xml version="1.0"?>\n<data></data>';
  const tags = rows[0].map((h, i) => toXmlName(h, i));
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<data>\n';
  for (let i = 1; i < rows.length; i++) {
    xml += '  <row>\n';
    tags.forEach((tag, j) => {
      const val = escapeXml(String(rows[i][j] ?? ''));
      xml += `    <${tag}>${val}</${tag}>\n`;
    });
    xml += '  </row>\n';
  }
  xml += '</data>';
  return xml;
}

/** Turn an arbitrary header (e.g. "First Name", "2024") into a valid XML element name. */
export function toXmlName(header, index) {
  let name = String(header ?? '').trim().replace(/[^A-Za-z0-9_.-]+/g, '_');
  if (!name) name = `column${index + 1}`;
  if (!/^[A-Za-z_]/.test(name) || /^xml/i.test(name)) name = `_${name}`;
  return name;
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

registry.register(new DataConverter());
