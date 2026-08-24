import { eventBus } from '../core/event-bus.js';

export function createDropzone() {
  const el = document.createElement('div');
  el.className = 'dropzone';
  el.innerHTML = `
    <div class="dropzone__icon">&#128194;</div>
    <div class="dropzone__text">Drop files here to convert</div>
    <div class="dropzone__hint">or click to browse</div>
    <input type="file" class="dropzone__input" multiple />
  `;

  const input = el.querySelector('.dropzone__input');

  el.addEventListener('click', () => input.click());

  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.classList.add('dropzone--active');
  });

  el.addEventListener('dragleave', () => {
    el.classList.remove('dropzone--active');
  });

  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('dropzone--active');
    const files = [...e.dataTransfer.files];
    if (files.length) eventBus.emit('files:added', files);
  });

  input.addEventListener('change', () => {
    const files = [...input.files];
    if (files.length) eventBus.emit('files:added', files);
    input.value = '';
  });

  return { el };
}
