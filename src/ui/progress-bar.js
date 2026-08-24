export function createProgressBar() {
  const wrapper = document.createElement('div');
  wrapper.className = 'progress-bar';

  const fill = document.createElement('div');
  fill.className = 'progress-bar__fill progress-bar__fill--indeterminate';
  wrapper.appendChild(fill);

  return {
    el: wrapper,
    setProgress(value) {
      fill.classList.remove('progress-bar__fill--indeterminate');
      fill.style.width = `${Math.round(value * 100)}%`;
    },
    setIndeterminate() {
      fill.classList.add('progress-bar__fill--indeterminate');
      fill.style.width = '';
    },
    remove() {
      wrapper.remove();
    },
  };
}
