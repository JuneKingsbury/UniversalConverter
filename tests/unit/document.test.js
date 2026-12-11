import { describe, it, expect } from 'vitest';
import { registry } from '../../src/core/registry.js';
import '../../src/converters/document.js';
import { rtfToText, htmlToMarkdown } from '../../src/converters/document.js';

const convert = async (content, name, target, inputExtension) => {
  const ext = inputExtension || name.split('.').pop();
  const { blob } = await registry.getConverter(ext, target).convert(new File([content], name), target, () => {}, { inputExtension: ext });
  return blob;
};

describe('rtfToText', () => {
  it('drops font/color tables and keeps text, escapes and paragraphs', () => {
    const rtf = String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0\fswiss Helvetica;}{\f1 Times New Roman;}}{\colortbl;\red255\green0\blue0;}
{\*\generator Riched20;}\f0\fs24 Hello {\b bold} world\par
Caf\'e9 costs \u8364? 5 \{braces\}\par
}`;
    expect(rtfToText(rtf)).toBe('Hello bold world\nCafé costs € 5 {braces}');
  });
});

describe('htmlToMarkdown', () => {
  it('keeps heading levels, links and decodes entities once', () => {
    const md = htmlToMarkdown('<h1>Title</h1><h3>Sub</h3><p>A <strong>b</strong> <a href="https://x.y">link</a> &amp;lt;tag&amp;gt;</p>');
    expect(md).toBe('# Title\n\n### Sub\n\nA **b** [link](https://x.y) &lt;tag&gt;');
  });
});

describe('document converter', () => {
  it('md -> html', async () => {
    const html = await (await convert('# Hi\n\nSome *text*', 'a.md', 'html')).text();
    expect(html).toContain('<h1>Hi</h1>');
    expect(html).toContain('<em>text</em>');
    expect(html).toMatch(/^<!DOCTYPE html>/);
  });

  it('txt -> html escapes markup', async () => {
    const html = await (await convert('<script>alert(1)</script>', 'a.txt', 'html')).text();
    expect(html).toContain('&lt;script&gt;');
  });

  it('html -> txt keeps paragraph breaks', async () => {
    const txt = await (await convert('<p>One</p><p>Two<br>Three</p>', 'a.html', 'txt')).text();
    expect(txt).toBe('One\nTwo\nThree');
  });

  it('uses the detected extension rather than the file name', async () => {
    const txt = await (await convert('<p>Detected</p>', 'download', 'txt', 'html')).text();
    expect(txt).toBe('Detected');
  });

  it('md -> pdf produces a PDF', async () => {
    const pdf = await convert('# Title\n\nBody', 'a.md', 'pdf');
    expect(pdf.type).toBe('application/pdf');
    const head = new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 8));
    expect(head).toBe('%PDF-1.4');
  });
});
