import { registry } from '../core/registry.js';
import { detectFile } from '../core/file-detector.js';
import { createFormatPicker } from './format-picker.js';
import { createProgressBar } from './progress-bar.js';
import { downloadBlob, changeExtension } from '../utils/download.js';
import { showToast } from './toast.js';

export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const CATEGORY_ICONS = {
  audio: '\u{1F3B5}',
  video: '\u{1F3A6}',
  image: '\u{1F5BC}',
  document: '\u{1F4C4}',
  data: '\u{1F4CA}',
  font: '\u{1F521}',
  archive: '\u{1F4E6}',
};

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {File} file
 * @param {object} [hooks]
 * @param {(state:string)=>void} [hooks.onStateChange]
 * @param {()=>void} [hooks.onRemove]
 */
export function createFileCard(file, { onStateChange = () => {}, onRemove = () => {} } = {}) {
  const el = h('div', 'file-card');
  el.dataset.filename = file.name;

  let selectedFormat = null;
  let convertedFormat = null;
  let resultBlob = null;
  let state = 'detecting';
  let extension = null;
  let convertBtn = null;
  let downloadBtn = null;
  let statusIcon = null;
  let picker = null;
  let removed = false;

  function setState(newState) {
    state = newState;
    el.dataset.state = newState;
    onStateChange(newState);
  }

  function remove() {
    removed = true;
    el.remove();
    onRemove();
  }

  function outputFilename() {
    return changeExtension(file.name, convertedFormat || selectedFormat);
  }

  async function runConversion() {
    if (!selectedFormat || state === 'converting' || state === 'detecting' || state === 'unsupported') return;

    const targetFormat = selectedFormat;
    setState('converting');
    el.classList.remove('file-card--complete', 'file-card--error');
    el.classList.add('file-card--converting');
    convertBtn.disabled = true;
    downloadBtn.style.display = 'none';
    statusIcon.style.display = 'none';
    resultBlob = null;

    const existingError = el.querySelector('.file-card__error');
    if (existingError) existingError.remove();

    const progress = createProgressBar();
    el.appendChild(progress.el);

    try {
      const converter = registry.getConverter(extension, targetFormat);
      if (!converter) throw new Error(`No converter for ${extension} -> ${targetFormat}`);

      await converter.initialize();
      const result = await converter.convert(file, targetFormat, (p) => progress.setProgress(p), {
        inputExtension: extension,
      });
      if (!result || !(result.blob instanceof Blob)) throw new Error('Converter returned no output');

      resultBlob = result.blob;
      convertedFormat = targetFormat;
      el.classList.remove('file-card--converting');
      el.classList.add('file-card--complete');
      convertBtn.disabled = false;
      downloadBtn.style.display = '';
      statusIcon.textContent = '✓';
      statusIcon.style.display = '';
      progress.remove();
      setState('complete');
    } catch (err) {
      console.error(`Conversion of ${file.name} failed`, err);
      el.classList.remove('file-card--converting');
      el.classList.add('file-card--error');
      convertBtn.disabled = false;
      progress.remove();

      el.appendChild(h('div', 'file-card__error', err?.message || 'Conversion failed'));
      if (!removed) showToast(`Failed to convert ${file.name}`, 'error');
      setState('error');
      throw err;
    }
  }

  function buildHeader(icon) {
    const header = h('div', 'file-card__header');
    const info = h('div', 'file-card__info');
    if (icon) info.appendChild(h('span', 'file-card__icon', icon));
    const name = h('span', 'file-card__name', file.name);
    name.title = file.name;
    info.appendChild(name);
    info.appendChild(h('span', 'file-card__size', formatFileSize(file.size)));
    header.appendChild(info);

    const actions = h('div', 'file-card__actions');
    statusIcon = h('span', 'file-card__status');
    statusIcon.style.display = 'none';
    actions.appendChild(statusIcon);
    const removeBtn = h('button', 'file-card__remove', '×');
    removeBtn.type = 'button';
    removeBtn.title = 'Remove';
    removeBtn.setAttribute('aria-label', `Remove ${file.name}`);
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      remove();
    });
    actions.appendChild(removeBtn);
    header.appendChild(actions);
    return header;
  }

  async function init() {
    let detected = null;
    try {
      detected = await detectFile(file);
    } catch (err) {
      console.error(`Could not read ${file.name}`, err);
    }

    if (!detected || registry.getOutputFormats(detected.extension).length === 0) {
      el.classList.add('file-card--error');
      el.appendChild(buildHeader(null));
      el.appendChild(h('div', 'file-card__error', 'Unsupported file type'));
      setState('unsupported');
      return;
    }

    extension = detected.extension;
    el.appendChild(buildHeader(CATEGORY_ICONS[detected.category] || CATEGORY_ICONS.document));

    const controls = h('div', 'file-card__controls');
    el.appendChild(controls);

    picker = createFormatPicker(extension, (fmt) => {
      selectedFormat = fmt;
    });
    controls.appendChild(picker.el);

    convertBtn = h('button', 'btn btn--primary', 'Convert');
    convertBtn.type = 'button';
    controls.appendChild(convertBtn);

    downloadBtn = h('button', 'btn btn--success', 'Download');
    downloadBtn.type = 'button';
    downloadBtn.style.display = 'none';
    controls.appendChild(downloadBtn);

    // Errors are already shown on the card; don't leave unhandled rejections.
    convertBtn.addEventListener('click', () => runConversion().catch(() => {}));

    downloadBtn.addEventListener('click', () => {
      if (resultBlob) downloadBlob(resultBlob, outputFilename());
    });

    setState('pending');
  }

  const ready = init();

  return {
    el,
    ready,
    getState: () => state,
    getResult: () => resultBlob,
    getFile: () => file,
    getSelectedFormat: () => selectedFormat,
    getConvertedFormat: () => convertedFormat,
    getOutputFilename: outputFilename,
    getExtension: () => extension,
    isRemoved: () => removed,
    /** True if Convert All should (re)process this card. */
    needsConversion() {
      if (state === 'pending' || state === 'error') return true;
      return state === 'complete' && convertedFormat !== selectedFormat;
    },
    convert: runConversion,
    setFormat(fmt) {
      if (!extension || !picker) return false;
      return picker.select(fmt);
    },
  };
}
