import { eventBus } from '../core/event-bus.js';
import { registry } from '../core/registry.js';
import { createFileCard } from './file-card.js';
import { downloadBlob } from '../utils/download.js';
import { runWithConcurrency } from '../utils/concurrency.js';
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

  let cards = [];
  let batchFormat = null;
  let batchRunning = false;

  function activeCards() {
    return cards.filter((c) => !c.isRemoved());
  }

  function convertibleCards() {
    return activeCards().filter((c) => c.getExtension());
  }

  function getCommonFormats() {
    const validCards = convertibleCards();
    if (validCards.length === 0) return [];

    const formatSets = validCards.map((c) => new Set(registry.getOutputFormats(c.getExtension())));
    return [...formatSets[0]].filter((fmt) => formatSets.every((s) => s.has(fmt)));
  }

  function rebuildBatchFormats() {
    batchFormats.innerHTML = '';
    const common = getCommonFormats();
    if (!common.includes(batchFormat)) batchFormat = null;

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
      btn.dataset.format = fmt;
      if (fmt === batchFormat) btn.classList.add('format-picker__btn--active');
      btn.addEventListener('click', () => {
        batchFormats.querySelectorAll('.format-picker__btn').forEach((b) =>
          b.classList.remove('format-picker__btn--active')
        );
        btn.classList.add('format-picker__btn--active');
        batchFormat = fmt;
        for (const card of activeCards()) card.setFormat(fmt);
      });
      batchFormats.appendChild(btn);
    }
  }

  function updateBatchControls() {
    const active = activeCards();
    el.style.display = active.length ? '' : 'none';
    batchControls.style.display = active.length >= 2 ? '' : 'none';

    // Offer the ZIP as soon as anything is done; one failed or unsupported
    // file shouldn't block downloading the rest.
    const completed = active.filter((c) => c.getState() === 'complete');
    const busy = active.some((c) => c.getState() === 'converting' || c.getState() === 'detecting');
    downloadAllBtn.style.display = completed.length >= 1 && active.length >= 2 && !busy ? '' : 'none';
    downloadAllBtn.textContent = completed.length === convertibleCards().length
      ? 'Download All as ZIP'
      : `Download ${completed.length} as ZIP`;
  }

  function onCardRemoved() {
    cards = cards.filter((c) => !c.isRemoved());
    rebuildBatchFormats();
    updateBatchControls();
  }

  eventBus.on('files:added', async (files) => {
    el.style.display = '';
    const added = [];
    for (const file of files) {
      const card = createFileCard(file, {
        onStateChange: () => updateBatchControls(),
        onRemove: onCardRemoved,
      });
      cards.push(card);
      added.push(card);
      cardsContainer.appendChild(card.el);
    }
    updateBatchControls();

    // Wait for every card to finish detecting its type before computing the
    // formats they have in common.
    await Promise.all(added.map((c) => c.ready));
    if (batchFormat) for (const card of added) card.setFormat(batchFormat);
    rebuildBatchFormats();
    updateBatchControls();
  });

  convertAllBtn.addEventListener('click', async () => {
    if (batchRunning) return;
    batchRunning = true;
    convertAllBtn.disabled = true;

    await Promise.all(activeCards().map((c) => c.ready));
    const pending = activeCards().filter((c) => c.needsConversion());
    let done = 0;
    const label = () => `Converting ${done}/${pending.length}...`;
    convertAllBtn.textContent = label();

    // Converting everything at once exhausts memory with large images and
    // previously corrupted ffmpeg jobs. Media jobs are additionally serialized
    // inside the ffmpeg runner.
    const limit = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    const results = await runWithConcurrency(
      pending.map((card) => async () => {
        try {
          return await card.convert();
        } finally {
          done++;
          convertAllBtn.textContent = label();
        }
      }),
      limit
    );

    const failed = results.filter((r) => r.status === 'rejected').length;
    if (pending.length > 1) {
      if (failed) showToast(`${pending.length - failed} converted, ${failed} failed`, 'error', 5000);
      else showToast(`Converted ${pending.length} files`);
    }

    batchRunning = false;
    convertAllBtn.disabled = false;
    convertAllBtn.textContent = 'Convert All';
    updateBatchControls();
  });

  downloadAllBtn.addEventListener('click', async () => {
    const completed = activeCards().filter((c) => c.getState() === 'complete' && c.getResult());
    if (completed.length === 0) return;

    downloadAllBtn.disabled = true;
    try {
      const files = completed.map((c) => ({ filename: c.getOutputFilename(), blob: c.getResult() }));
      const zipBlob = await bundleAsZip(files);
      downloadBlob(zipBlob, 'converted-files.zip');
      showToast(`Downloaded ${files.length} files as ZIP`);
    } catch (err) {
      console.error(err);
      showToast(`Could not create ZIP: ${err.message}`, 'error');
    } finally {
      downloadAllBtn.disabled = false;
    }
  });

  return { el, getCards: () => activeCards() };
}
