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

  async convert(file, targetFormat, onProgress) {
    onProgress(0.1);
    const inputExt = file.name.split('.').pop().toLowerCase();
    let rows = [];

    if (inputExt === 'xlsx' || inputExt === 'ods') {
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer);
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
    } else if (inputExt === 'csv') {
      const text = await file.text();
      rows = parseCSV(text, ',');
    } else if (inputExt === 'tsv') {
      const text = await file.text();
      rows = parseCSV(text, '\t');
    } else if (inputExt === 'json') {
      const text = await file.text();
      const data = JSON.parse(text);
      rows = jsonToRows(data);
    } else if (inputExt === 'xml') {
      const text = await file.text();
      rows = xmlToRows(text);
    }

    onProgress(0.5);
    let outputBlob;

    if (targetFormat === 'csv') {
      const text = rowsToCSV(rows, ',');
      outputBlob = new Blob([text], { type: 'text/csv' });
    } else if (targetFormat === 'tsv') {
      const text = rowsToCSV(rows, '\t');
      outputBlob = new Blob([text], { type: 'text/tab-separated-values' });
    } else if (targetFormat === 'json') {
      const headers = rows[0] || [];
      const data = rows.slice(1).map((row) => {
        const obj = {};
        headers.forEach((h, i) => {
          obj[h] = row[i] ?? null;
        });
        return obj;
      });
      outputBlob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    } else if (targetFormat === 'xml') {
      const xml = rowsToXML(rows);
      outputBlob = new Blob([xml], { type: 'application/xml' });
    } else if (targetFormat === 'xlsx') {
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.aoa_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      outputBlob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    }

    onProgress(1);
    return { blob: outputBlob, filename: `converted.${targetFormat}` };
  }
}

function parseCSV(text, delimiter) {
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
      } else if (ch === '\n' || (ch === '\r' && text[i + 1] === '\n')) {
        current.push(field);
        field = '';
        rows.push(current);
        current = [];
        if (ch === '\r') i++;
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

function rowsToCSV(rows, delimiter) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const str = String(cell ?? '');
          if (str.includes(delimiter) || str.includes('"') || str.includes('\n')) {
            return `"${str.replace(/"/g, '""')}"`;
          }
          return str;
        })
        .join(delimiter)
    )
    .join('\n');
}

function jsonToRows(data) {
  if (!Array.isArray(data)) {
    if (typeof data === 'object' && data !== null) {
      data = [data];
    } else {
      return [['value'], [data]];
    }
  }
  if (data.length === 0) return [];

  const headers = [...new Set(data.flatMap((item) => Object.keys(item)))];
  const rows = [headers];
  for (const item of data) {
    rows.push(headers.map((h) => item[h] ?? ''));
  }
  return rows;
}

function xmlToRows(text) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'application/xml');
  const root = doc.documentElement;
  const items = root.children;

  if (items.length === 0) return [];

  const headers = [...new Set([...items].flatMap((item) => [...item.children].map((c) => c.tagName)))];
  const rows = [headers];

  for (const item of items) {
    const row = headers.map((h) => {
      const el = item.querySelector(h);
      return el ? el.textContent : '';
    });
    rows.push(row);
  }
  return rows;
}

function rowsToXML(rows) {
  if (rows.length < 2) return '<?xml version="1.0"?>\n<data></data>';
  const headers = rows[0];
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<data>\n';
  for (let i = 1; i < rows.length; i++) {
    xml += '  <row>\n';
    headers.forEach((h, j) => {
      const val = escapeXml(String(rows[i][j] ?? ''));
      xml += `    <${h}>${val}</${h}>\n`;
    });
    xml += '  </row>\n';
  }
  xml += '</data>';
  return xml;
}

function escapeXml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

registry.register(new DataConverter());
