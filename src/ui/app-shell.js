import { createDropzone } from './dropzone.js';
import { createFileList } from './file-list.js';
import { registry } from '../core/registry.js';

const CATEGORY_LABELS = {
  audio: 'Audio',
  video: 'Video',
  image: 'Image',
  document: 'Document',
  data: 'Data / Spreadsheet',
  font: 'Font',
  archive: 'Archive',
};

export function createAppShell() {
  const app = document.getElementById('app');

  const header = document.createElement('header');
  header.className = 'header';
  header.innerHTML = `
    <div>
      <span class="header__title">Universal Converter</span>
      <span class="header__subtitle">Client-side file conversion</span>
    </div>
  `;

  const main = document.createElement('main');
  main.className = 'main';

  const intro = document.createElement('p');
  intro.className = 'intro';
  intro.textContent = 'Convert your files entirely in your browser. Nothing is uploaded to a server, all processing happens locally on your device. Drop your files below to get started.';
  main.appendChild(intro);

  const dropzone = createDropzone();
  const fileList = createFileList();

  main.appendChild(dropzone.el);
  main.appendChild(fileList.el);

  const supported = document.createElement('section');
  supported.className = 'supported-formats';
  supported.innerHTML = buildSupportedFormatsHTML();
  main.appendChild(supported);

  app.appendChild(header);
  app.appendChild(main);
}

function buildSupportedFormatsHTML() {
  let html = '<h2 class="supported-formats__title">Supported Formats</h2>';
  html += '<div class="supported-formats__grid">';

  for (const category of registry.getCategories()) {
    const converter = registry.getConverterByCategory(category);
    if (!converter) continue;

    const label = CATEGORY_LABELS[category] || category;
    const inputs = converter.inputFormats.map((f) => f.extension.toUpperCase());
    const uniqueInputs = [...new Set(inputs)];
    const outputs = converter.outputFormats.map((f) => f.toUpperCase());

    html += `
      <div class="supported-formats__category">
        <h3 class="supported-formats__category-title">${label}</h3>
        <div class="supported-formats__row">
          <span class="supported-formats__label">Input:</span>
          <span class="supported-formats__list">${uniqueInputs.join(', ')}</span>
        </div>
        <div class="supported-formats__row">
          <span class="supported-formats__label">Output:</span>
          <span class="supported-formats__list">${outputs.join(', ')}</span>
        </div>
      </div>
    `;
  }

  html += '</div>';
  return html;
}
