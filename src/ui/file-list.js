import { eventBus } from '../core/event-bus.js';
import { registry } from '../core/registry.js';
import { createFileCard } from './file-card.js';
import { downloadBlob, changeExtension } from '../utils/download.js';
import { bundleAsZip } from '../utils/zip-bundle.js';
import { showToast } from './toast.js';

export function createFileList() {
  const el = document.createElement('div');
  el.className = 'file-list';
  el.style.display = 'none';

  const batchControls = document.createElement('div');
  batchControls.className = 'batch-controls';
  batchControls.style.display = 'none';

  const batchFormatPicker = document.createElement('div');
  batchFormatPicker.className = 'batch-format-picker';

  const batchLabel = document.createElement('span');
  batchLabel.className = 'batch-format-picker__label';
  batchLabel.textContent = 'Set all to:';
  batchFormatPicker.appendChild(batchLabel);

  const batchFormats = document.createElement('div');
  batchFormats.className = 'batch-format-picker__formats';
  batchFormatPicker.appendChild(batchFormats);

  const batchActions = document.createElement('div');
  batchActions.className = 'batch-controls__actions';

  const convertAllBtn = document.createElement('button');
  convertAllBtn.className = 'btn btn--primary';
  convertAllBtn.textContent = 'Convert All';

  const downloadAllBtn = document.createElement('button');
  downloadAllBtn.className = 'btn btn--success';
  downloadAllBtn.textContent = 'Download All as ZIP';
  downloadAllBtn.style.display = 'none';

  batchActions.appendChild(convertAllBtn);
  batchActions.appendChild(downloadAllBtn);

  batchControls.appendChild(batchFormatPicker);
  batchControls.appendChild(batchActions);
  el.appendChild(batchControls);

  const cardsContainer = document.createElement('div');
  cardsContainer.className = 'file-list__cards';
  el.appendChild(cardsContainer);

  const cards = [];

  function getCommonFormats() {
    const validCards = cards.filter((c) => c.getExtension());
    if (validCards.length === 0) return [];

    const formatSets = validCards.map((c) => new Set(registry.getOutputFormats(c.getExtension())));
    const common = [...formatSets[0]].filter((fmt) => formatSets.every((s) => s.has(fmt)));
    return common;
  }

  function rebuildBatchFormats() {
    batchFormats.innerHTML = '';
    const common = getCommonFormats();

    if (common.length === 0) {
      batchFormatPicker.style.display = 'none';
      return;
    }

    batchFormatPicker.style.display = '';
    for (const fmt of common) {
      const btn = document.createElement('button');
      btn.className = 'format-picker__btn';
      btn.textContent = fmt;
      btn.type = 'button';
      btn.addEventListener('click', () => {
        batchFormats.querySelectorAll('.format-picker__btn').forEach((b) =>
          b.classList.remove('format-picker__btn--active')
        );
        btn.classList.add('format-picker__btn--active');
        for (const card of cards) {
          card.setFormat(fmt);
        }
      });
      batchFormats.appendChild(btn);
    }
  }

  function updateBatchControls() {
    batchControls.style.display = cards.length >= 2 ? '' : 'none';
    const allComplete = cards.every((c) => c.getState() === 'complete');
    downloadAllBtn.style.display = allComplete && cards.length >= 2 ? '' : 'none';
  }

  eventBus.on('files:added', (files) => {
    el.style.display = '';
    for (const file of files) {
      const card = createFileCard(file, () => updateBatchControls());
      cards.push(card);
      cardsContainer.appendChild(card.el);
    }
    // Delay slightly so card init (async detectFile) completes
    setTimeout(() => {
      rebuildBatchFormats();
      updateBatchControls();
    }, 50);
  });

  convertAllBtn.addEventListener('click', async () => {
    convertAllBtn.disabled = true;
    convertAllBtn.textContent = 'Converting...';

    const pending = cards.filter((c) => c.getState() === 'pending' || c.getState() === 'error');
    await Promise.allSettled(pending.map((c) => c.convert()));

    convertAllBtn.disabled = false;
    convertAllBtn.textContent = 'Convert All';
    updateBatchControls();
  });

  downloadAllBtn.addEventListener('click', async () => {
    const completed = cards.filter((c) => c.getState() === 'complete' && c.getResult());
    if (completed.length === 0) return;

    const files = completed.map((c) => ({
      filename: changeExtension(c.getFile().name, c.getSelectedFormat()),
      blob: c.getResult(),
    }));

    const zipBlob = await bundleAsZip(files);
    downloadBlob(zipBlob, 'converted-files.zip');
    showToast(`Downloaded ${files.length} files as ZIP`);
  });

  return { el, getCards: () => cards };
}
