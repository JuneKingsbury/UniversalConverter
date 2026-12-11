import { BaseConverter } from './base-converter.js';
import { registry } from '../core/registry.js';

class DocumentConverter extends BaseConverter {
  get category() {
    return 'document';
  }

  get inputFormats() {
    return [
      { extension: 'txt', mimeTypes: ['text/plain'] },
      { extension: 'md', mimeTypes: ['text/markdown'] },
      { extension: 'html', mimeTypes: ['text/html'] },
      { extension: 'htm', mimeTypes: [] },
      { extension: 'markdown', mimeTypes: [] },
      { extension: 'rtf', mimeTypes: ['application/rtf'] },
      { extension: 'docx', mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'] },
    ];
  }

  get outputFormats() {
    return ['txt', 'md', 'html', 'pdf'];
  }

  async convert(file, targetFormat, onProgress = () => {}, options = {}) {
    onProgress(0.1);
    const inputExt = (options.inputExtension || file.name.split('.').pop()).toLowerCase();

    // Normalize every input into either HTML or plain/markdown text.
    let text = '';
    let isHtml = false;

    if (inputExt === 'docx') {
      const mammoth = await import('mammoth');
      const arrayBuffer = await file.arrayBuffer();
      if (targetFormat === 'txt') {
        text = (await mammoth.extractRawText({ arrayBuffer })).value;
      } else {
        text = (await mammoth.convertToHtml({ arrayBuffer })).value;
        isHtml = true;
      }
    } else if (inputExt === 'rtf') {
      text = rtfToText(await file.text());
    } else {
      text = await file.text();
      isHtml = inputExt === 'html' || inputExt === 'htm';
    }
    const isMarkdown = inputExt === 'md' || inputExt === 'markdown';

    onProgress(0.5);

    const toPlainText = async () => {
      if (isHtml) return htmlToText(text);
      if (isMarkdown) {
        const { marked } = await import('marked');
        return htmlToText(await marked.parse(text));
      }
      return text;
    };

    let outputBlob;
    if (targetFormat === 'txt') {
      outputBlob = new Blob([await toPlainText()], { type: 'text/plain' });
    } else if (targetFormat === 'md') {
      const markdown = isHtml ? htmlToMarkdown(text) : text;
      outputBlob = new Blob([markdown], { type: 'text/markdown' });
    } else if (targetFormat === 'html') {
      let html;
      if (isHtml) html = text;
      else if (isMarkdown) {
        const { marked } = await import('marked');
        html = await marked.parse(text);
      } else html = `<pre>${escapeHtml(text)}</pre>`;
      const fullHtml = isHtml && /<html[\s>]/i.test(html)
        ? html
        : `<!DOCTYPE html>\n<html><head><meta charset="utf-8"></head><body>${html}</body></html>`;
      outputBlob = new Blob([fullHtml], { type: 'text/html' });
    } else if (targetFormat === 'pdf') {
      const { generatePdf } = await import('../utils/pdf-writer.js');
      outputBlob = generatePdf(await toPlainText());
    } else {
      throw new Error(`Unsupported document output format: ${targetFormat}`);
    }

    onProgress(1);
    return { blob: outputBlob, filename: `converted.${targetFormat}` };
  }
}

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Preserve paragraph/line breaks that textContent would otherwise collapse.
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  doc.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, tr, pre, blockquote').forEach((el) => {
    el.append('\n');
  });
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

const RTF_SKIP_DESTINATIONS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer',
  'headerl', 'headerr', 'footerl', 'footerr', 'listtable', 'listoverridetable',
  'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles',
  'datastore', 'filetbl', 'revtbl', 'object',
]);

/** Minimal RTF to plain-text extraction (skips font tables, pictures, etc.). */
export function rtfToText(raw) {
  let out = '';
  let i = 0;
  const stack = [];
  let skip = false;
  let ucSkip = 1;

  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '{') {
      stack.push(skip);
      i++;
    } else if (ch === '}') {
      skip = stack.length ? stack.pop() : false;
      i++;
    } else if (ch === '\\') {
      const next = raw[i + 1];
      if (next === '\\' || next === '{' || next === '}') {
        if (!skip) out += next;
        i += 2;
      } else if (next === "'") {
        if (!skip) out += String.fromCharCode(parseInt(raw.substr(i + 2, 2), 16));
        i += 4;
      } else if (next === '*') {
        skip = true;
        i += 2;
      } else if (next === '~') {
        if (!skip) out += ' ';
        i += 2;
      } else if (next === '\n' || next === '\r') {
        if (!skip) out += '\n';
        i += 2;
      } else {
        const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(raw.slice(i, i + 40));
        if (!m) {
          i += 2;
          continue;
        }
        const [token, word, param] = m;
        i += token.length;
        if (RTF_SKIP_DESTINATIONS.has(word)) skip = true;
        if (skip) continue;
        if (word === 'par' || word === 'line' || word === 'sect' || word === 'row') out += '\n';
        else if (word === 'tab' || word === 'cell') out += '\t';
        else if (word === 'uc') ucSkip = Number(param) || 0;
        else if (word === 'u') {
          let cp = Number(param);
          if (cp < 0) cp += 65536;
          out += String.fromCharCode(cp);
          i += ucSkip; // skip the ANSI fallback character(s)
        } else if (word === 'emdash') out += '—';
        else if (word === 'endash') out += '–';
        else if (word === 'lquote') out += '‘';
        else if (word === 'rquote') out += '’';
        else if (word === 'ldblquote') out += '“';
        else if (word === 'rdblquote') out += '”';
        else if (word === 'bullet') out += '•';
      }
    } else if (ch === '\r' || ch === '\n') {
      i++; // raw newlines are not significant in RTF
    } else {
      if (!skip) out += ch;
      i++;
    }
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function htmlToMarkdown(html) {
  return html
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, content) => `${'#'.repeat(Number(level))} ${content}\n\n`)
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '$1\n\n')
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**')
    .replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

registry.register(new DocumentConverter());
