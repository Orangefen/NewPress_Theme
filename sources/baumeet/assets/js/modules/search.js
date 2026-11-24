import { plainClick } from './shared.js';

export function initSearch(doc) {
  const dialog = doc.getElementById('site-search');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  let opener = null;
  doc.querySelectorAll('[data-search-open]').forEach(link => {
    link.addEventListener('click', event => {
      if (!plainClick(event)) return;
      try {
        if (!dialog.open) dialog.showModal();
      } catch { return; }
      event.preventDefault();
      opener = link;
      doc.getElementById('search-query')?.focus();
    });
  });
  dialog.querySelectorAll('[data-search-close]').forEach(button => button.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (opener?.isConnected) opener.focus();
    opener = null;
  });
}
