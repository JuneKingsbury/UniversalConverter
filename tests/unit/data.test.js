import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { registry } from '../../src/core/registry.js';
import '../../src/converters/data.js';
import { parseCSV, rowsToCSV, jsonToRows, xmlToRows, rowsToXML, toXmlName, rowsToObjects } from '../../src/converters/data.js';
import { readXlsx, writeXlsx, readOds } from '../../src/utils/xlsx-lite.js';

const convert = async (content, name, target, inputExtension) => {
  const f = new File([content], name);
  const ext = inputExtension || name.split('.').pop();
  const { blob } = await registry.getConverter(ext, target).convert(f, target, () => {}, { inputExtension: ext });
  return blob;
};

describe('CSV', () => {
  it('parses quotes, escaped quotes, embedded newlines and CRLF', () => {
    const text = 'a,b,c\r\n"x, y","he said ""hi""","multi\nline"\r\n1,2,3';
    expect(parseCSV(text, ',')).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', 'multi\nline'],
      ['1', '2', '3'],
    ]);
  });

  it('handles old-Mac CR-only line endings', () => {
    expect(parseCSV('a,b\r1,2\r', ',')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('round-trips through rowsToCSV', () => {
    const rows = [['a', 'b'], ['x, y', 'q"uote'], ['line\nbreak', '']];
    expect(parseCSV(rowsToCSV(rows, ','), ',')).toEqual(rows);
  });

  it('strips a UTF-8 BOM so the first header is clean', async () => {
    const blob = await convert('﻿name,age\nAda,36\n', 'people.csv', 'json');
    expect(JSON.parse(await blob.text())).toEqual([{ name: 'Ada', age: '36' }]);
  });
});

describe('JSON', () => {
  it('serializes nested values instead of "[object Object]"', () => {
    expect(jsonToRows([{ a: 1, b: { c: 2 } }, { a: 3, d: [1, 2] }])).toEqual([
      ['a', 'b', 'd'],
      [1, '{"c":2}', ''],
      [3, '', '[1,2]'],
    ]);
  });

  it('handles arrays of primitives and single objects', () => {
    expect(jsonToRows([1, 'two', null])).toEqual([['value'], [1], ['two'], ['']]);
    expect(jsonToRows({ k: 'v' })).toEqual([['k'], ['v']]);
  });

  it('reports invalid JSON clearly', async () => {
    await expect(convert('{nope', 'bad.json', 'csv')).rejects.toThrow(/Invalid JSON/);
  });

  it('names blank headers', () => {
    expect(rowsToObjects([['', 'b'], [1, 2]])).toEqual([{ column1: 1, b: 2 }]);
  });
});

describe('XML', () => {
  it('generates valid element names from arbitrary headers', () => {
    expect(toXmlName('First Name', 0)).toBe('First_Name');
    expect(toXmlName('2024', 1)).toBe('_2024');
    expect(toXmlName('', 2)).toBe('column3');
    expect(toXmlName('xmlThing', 3)).toBe('_xmlThing');
  });

  it('produces parseable XML that round-trips', () => {
    const rows = [['First Name', 'Notes'], ['Ada', 'a < b & "c"']];
    const xml = rowsToXML(rows);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.getElementsByTagName('parsererror').length).toBe(0);
    expect(xmlToRows(xml)).toEqual([['First_Name', 'Notes'], ['Ada', 'a < b & "c"']]);
  });

  it('reads attributes as fields', () => {
    expect(xmlToRows('<r><item id="1"><name>A</name></item><item id="2"/></r>')).toEqual([
      ['id', 'name'],
      ['1', 'A'],
      ['2', ''],
    ]);
  });
});

describe('XLSX', () => {
  it('round-trips rows', async () => {
    const rows = [['name', 'n', 'ok'], ['Ada & co', 3.5, true], ['  spaced  ', '', 'x']];
    const blob = writeXlsx(rows);
    const back = readXlsx(await blob.arrayBuffer());
    expect(back).toEqual([['name', 'n', 'ok'], ['Ada & co', 3.5, true], ['  spaced  ', '', 'x']]);
  });

  it('handles self-closing cells, inline strings and sparse rows', () => {
    const sheet = `<?xml version="1.0"?><worksheet><sheetData>
      <row r="1"><c r="A1" s="1"/><c r="B1" t="inlineStr"><is><t>inline</t></is></c><c r="D1"><v>7</v></c></row>
      <row r="3"><c r="A3" t="str"><v>formula &amp; text</v></c></row>
    </sheetData></worksheet>`;
    const zip = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet) });
    expect(readXlsx(zip.buffer)).toEqual([['', 'inline', '', 7], [], ['formula & text']]);
  });

  it('reads the first sheet listed in the workbook, not sheet10 before sheet2', () => {
    const sheet = (v) => strToU8(`<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${v}</t></is></c></row></sheetData></worksheet>`);
    const zip = zipSync({
      'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="Main" sheetId="1" r:id="rId9"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId9" Type="x" Target="worksheets/sheet2.xml"/></Relationships>'),
      'xl/worksheets/sheet10.xml': sheet('ten'),
      'xl/worksheets/sheet2.xml': sheet('two'),
    });
    expect(readXlsx(zip.buffer)).toEqual([['two']]);
  });

  it('converts csv -> xlsx -> csv', async () => {
    const xlsx = await convert('a,b\n1,"x,y"\n', 'in.csv', 'xlsx');
    const csv = await convert(await xlsx.arrayBuffer(), 'in.xlsx', 'csv');
    expect(await csv.text()).toBe('a,b\n1,"x,y"');
  });
});

describe('ODS', () => {
  const ods = (body) =>
    zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
      'content.xml': strToU8(`<?xml version="1.0"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
  <office:body><office:spreadsheet><table:table table:name="Sheet1">${body}</table:table></office:spreadsheet></office:body>
</office:document-content>`),
    });

  it('reads typed cells and repeated columns/rows', () => {
    const data = ods(`
      <table:table-row><table:table-cell office:value-type="string"><text:p>name</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>qty</text:p></table:table-cell></table:table-row>
      <table:table-row><table:table-cell office:value-type="string"><text:p>apple</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="3"><text:p>3</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1000"/></table:table-row>
      <table:table-row table:number-rows-repeated="2"><table:table-cell table:number-columns-repeated="2" office:value-type="boolean" office:boolean-value="true"><text:p>TRUE</text:p></table:table-cell></table:table-row>
      <table:table-row table:number-rows-repeated="1048000"><table:table-cell table:number-columns-repeated="1024"/></table:table-row>`);
    expect(readOds(data.buffer)).toEqual([
      ['name', 'qty'],
      ['apple', 3],
      [true, true],
      [true, true],
    ]);
  });

  it('converts ods -> csv (previously produced an empty file)', async () => {
    const data = ods(`<table:table-row><table:table-cell office:value-type="string"><text:p>hello</text:p></table:table-cell></table:table-row>`);
    const csv = await convert(data, 'sheet.ods', 'csv');
    expect(await csv.text()).toBe('hello');
  });
});
