import { escapeHtml } from './sellerData';

export function pill(status) {
  return `<span class="pill ${escapeHtml(String(status).toLowerCase())}">${escapeHtml(status)}</span>`;
}

export function bindTabs(group, onChange) {
  group.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-value]');
    if (!btn) return;
    group.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b === btn));
    });
    onChange(btn.dataset.value);
  });
}

export function escapeHtmlAttr(s) {
  return escapeHtml(s);
}
