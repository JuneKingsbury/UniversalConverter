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
      { extension: 'rtf', mimeTypes: ['application/rtf'] },
      { extension: 'docx', mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'] },
    ];
  }

  get outputFormats() {
    return ['txt', 'md', 'html', 'pdf'];
  }

  async convert(file, targetFormat, onProgress) {
    onProgress(0.1);
    const inputExt = file.name.split('.').pop().toLowerCase();
    let text = '';

    if (inputExt === 'docx') {
      const mammoth = await import('mammoth');
      const buffer = await file.arrayBuffer();
      if (targetFormat === 'html' || targetFormat === 'pdf') {
        const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
        text = result.value;
      } else {
        const result = await mammoth.extractRawText({ arrayBuffer: buffer });
        text = result.value;
      }
    } else if (inputExt === 'rtf') {
      const raw = await file.text();
      text = raw.replace(/\{\\[^{}]*\}/g, '').replace(/\\[a-z]+\d*\s?/g, '').replace(/[{}]/g, '');
    } else {
      text = await file.text();
    }

    onProgress(0.5);

    let outputBlob;

    if (targetFormat === 'txt') {
      let plainText = text;
      if (inputExt === 'html' || (inputExt === 'docx' && text.startsWith('<'))) {
        const doc = new DOMParser().parseFromString(text, 'text/html');
        plainText = doc.body.textContent || '';
      } else if (inputExt === 'md') {
        const { marked } = await import('marked');
        const html = marked(text);
        const doc = new DOMParser().parseFromString(html, 'text/html');
        plainText = doc.body.textContent || '';
      }
      outputBlob = new Blob([plainText], { type: 'text/plain' });
    } else if (targetFormat === 'md') {
      let markdown = text;
      if (inputExt === 'html' || (inputExt === 'docx' && text.startsWith('<'))) {
        markdown = htmlToMarkdown(text);
      }
      outputBlob = new Blob([markdown], { type: 'text/markdown' });
    } else if (targetFormat === 'html') {
      let html = text;
      if (inputExt === 'md') {
        const { marked } = await import('marked');
        html = marked(text);
      } else if (inputExt === 'txt') {
        html = `<pre>${escapeHtml(text)}</pre>`;
      }
      const fullHtml = `<!DOCTYPE html>\n<html><head><meta charset="utf-8"></head><body>${html}</body></html>`;
      outputBlob = new Blob([fullHtml], { type: 'text/html' });
    } else if (targetFormat === 'pdf') {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF();

      let plainText = text;
      if (inputExt === 'md') {
        const { marked } = await import('marked');
        const html = marked(text);
        const parsed = new DOMParser().parseFromString(html, 'text/html');
        plainText = parsed.body.textContent || '';
      } else if (inputExt === 'html' || (inputExt === 'docx' && text.startsWith('<'))) {
        const parsed = new DOMParser().parseFromString(text, 'text/html');
        plainText = parsed.body.textContent || '';
      }

      const lines = doc.splitTextToSize(plainText, 180);
      let y = 15;
      for (const line of lines) {
        if (y > 280) {
          doc.addPage();
          y = 15;
        }
        doc.text(line, 15, y);
        y += 6;
      }

      outputBlob = doc.output('blob');
    }

    onProgress(1);
    return { blob: outputBlob, filename: `converted.${targetFormat}` };
  }
}

function htmlToMarkdown(html) {
  return html
    .replace(/<h[1-6][^>]*>(.*?)<\/h[1-6]>/gi, (_, content) => `## ${content}\n\n`)
    .replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n')
    .replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**')
    .replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

registry.register(new DocumentConverter());
