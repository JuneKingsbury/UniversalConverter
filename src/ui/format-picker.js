import { registry } from '../core/registry.js';

export function createFormatPicker(extension, onChange) {
  const formats = registry.getOutputFormats(extension);
  const wrapper = document.createElement('div');
  wrapper.className = 'format-picker';

  const label = document.createElement('span');
  label.className = 'format-picker__label';
  label.textContent = 'Convert to:';
  wrapper.appendChild(label);

  let selected = formats[0] || null;

  formats.forEach((fmt) => {
    const btn = document.createElement('button');
    btn.className = 'format-picker__btn';
    btn.textContent = fmt;
    btn.type = 'button';

    if (fmt === selected) {
      btn.classList.add('format-picker__btn--active');
    }

    btn.addEventListener('click', () => {
      wrapper.querySelectorAll('.format-picker__btn').forEach((b) =>
        b.classList.remove('format-picker__btn--active')
      );
      btn.classList.add('format-picker__btn--active');
      selected = fmt;
      onChange(fmt);
    });

    wrapper.appendChild(btn);
  });

  if (selected) onChange(selected);

  return { el: wrapper, getSelected: () => selected };
}
