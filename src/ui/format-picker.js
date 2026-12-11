import { registry } from '../core/registry.js';

export function createFormatPicker(extension, onChange) {
  const formats = registry.getOutputFormats(extension);
  const wrapper = document.createElement('div');
  wrapper.className = 'format-picker';

  const label = document.createElement('span');
  label.className = 'format-picker__label';
  label.textContent = 'Convert to:';
  wrapper.appendChild(label);

  let selected = null;
  const buttons = new Map();

  function select(fmt) {
    if (!buttons.has(fmt)) return false;
    selected = fmt;
    for (const [f, btn] of buttons) {
      const active = f === fmt;
      btn.classList.toggle('format-picker__btn--active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    onChange(fmt);
    return true;
  }

  for (const fmt of formats) {
    const btn = document.createElement('button');
    btn.className = 'format-picker__btn';
    btn.textContent = fmt;
    btn.type = 'button';
    btn.dataset.format = fmt;
    btn.addEventListener('click', () => select(fmt));
    buttons.set(fmt, btn);
    wrapper.appendChild(btn);
  }

  if (formats.length) select(formats[0]);

  return { el: wrapper, getSelected: () => selected, select };
}
