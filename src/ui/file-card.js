import { registry } from '../core/registry.js';
import { detectFile } from '../core/file-detector.js';
import { createFormatPicker } from './format-picker.js';
import { createProgressBar } from './progress-bar.js';
import { downloadBlob, changeExtension } from '../utils/download.js';
import { showToast } from './toast.js';

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const CATEGORY_ICONS = {
  audio: '&#127925;',
  video: '&#127910;',
  image: '&#128444;',
  document: '&#128196;',
  data: '&#128202;',
  font: '&#128289;',
  archive: '&#128230;',
};

export function createFileCard(file, onStateChange = () => {}) {
  const el = document.createElement('div');
  el.className = 'file-card';

  let selectedFormat = null;
  let resultBlob = null;
  let state = 'pending';
  let extension = null;
  let convertBtn = null;
  let downloadBtn = null;
  let statusIcon = null;

  function setState(newState) {
    state = newState;
    onStateChange(newState);
  }

  async function runConversion() {
    if (!selectedFormat || state === 'converting') return;

    setState('converting');
    el.classList.remove('file-card--complete', 'file-card--error');
    el.classList.add('file-card--converting');
    convertBtn.disabled = true;
    downloadBtn.style.display = 'none';
    statusIcon.style.display = 'none';

    const existingError = el.querySelector('.file-card__error');
    if (existingError) existingError.remove();

    const progress = createProgressBar();
    el.appendChild(progress.el);

    try {
      const converter = registry.getConverter(extension, selectedFormat);
      if (!converter) throw new Error(`No converter for ${extension} -> ${selectedFormat}`);

      await converter.initialize();
      const result = await converter.convert(file, selectedFormat, (p) => {
        progress.setProgress(p);
      });

      resultBlob = result.blob;
      setState('complete');
      el.classList.remove('file-card--converting');
      el.classList.add('file-card--complete');
      convertBtn.disabled = false;
      downloadBtn.style.display = '';
      statusIcon.textContent = '✓';
      statusIcon.style.display = '';
      progress.remove();
    } catch (err) {
      setState('error');
      el.classList.remove('file-card--converting');
      el.classList.add('file-card--error');
      convertBtn.disabled = false;
      progress.remove();

      const errorEl = document.createElement('div');
      errorEl.className = 'file-card__error';
      errorEl.textContent = err.message || 'Conversion failed';
      el.appendChild(errorEl);
      showToast(`Failed to convert ${file.name}`, 'error');
    }
  }

  async function init() {
    const detected = await detectFile(file);

    if (!detected) {
      el.classList.add('file-card--error');
      el.innerHTML = `
        <div class="file-card__header">
          <div class="file-card__info">
            <span class="file-card__name">${file.name}</span>
            <span class="file-card__size">${formatFileSize(file.size)}</span>
          </div>
          <button class="file-card__remove" title="Remove">&times;</button>
        </div>
        <div class="file-card__error">Unsupported file type</div>
      `;
      el.querySelector('.file-card__remove').addEventListener('click', () => el.remove());
      setState('unsupported');
      return;
    }

    extension = detected.extension;
    const { category } = detected;
    const icon = CATEGORY_ICONS[category] || '&#128196;';

    el.innerHTML = `
      <div class="file-card__header">
        <div class="file-card__info">
          <span class="file-card__icon">${icon}</span>
          <span class="file-card__name">${file.name}</span>
          <span class="file-card__size">${formatFileSize(file.size)}</span>
        </div>
        <div class="file-card__actions">
          <span class="file-card__status"></span>
          <button class="file-card__remove" title="Remove">&times;</button>
        </div>
      </div>
      <div class="file-card__controls"></div>
    `;

    el.querySelector('.file-card__remove').addEventListener('click', () => el.remove());
    statusIcon = el.querySelector('.file-card__status');
    statusIcon.style.display = 'none';

    const controls = el.querySelector('.file-card__controls');

    const picker = createFormatPicker(extension, (fmt) => {
      selectedFormat = fmt;
    });
    controls.appendChild(picker.el);

    convertBtn = document.createElement('button');
    convertBtn.className = 'btn btn--primary';
    convertBtn.textContent = 'Convert';
    controls.appendChild(convertBtn);

    downloadBtn = document.createElement('button');
    downloadBtn.className = 'btn btn--success';
    downloadBtn.textContent = 'Download';
    downloadBtn.style.display = 'none';
    controls.appendChild(downloadBtn);

    convertBtn.addEventListener('click', runConversion);

    downloadBtn.addEventListener('click', () => {
      if (resultBlob) {
        downloadBlob(resultBlob, changeExtension(file.name, selectedFormat));
      }
    });
  }

  init();

  return {
    el,
    getState: () => state,
    getResult: () => resultBlob,
    getFile: () => file,
    getSelectedFormat: () => selectedFormat,
    getExtension: () => extension,
    convert: runConversion,
    setFormat(fmt) {
      if (!extension) return;
      const outputs = registry.getOutputFormats(extension);
      if (!outputs.includes(fmt)) return;
      selectedFormat = fmt;
      const buttons = el.querySelectorAll('.format-picker__btn');
      buttons.forEach((btn) => {
        btn.classList.toggle('format-picker__btn--active', btn.textContent === fmt);
      });
    },
  };
}
