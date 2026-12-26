// Small "?" explainer next to a number or heading. Built on <details>, so it works with
// keyboard and screen readers and needs no script to open or close.

import { t } from './i18n.js';

export function info(key, vars = {}) {
  return `<details class="info"><summary aria-label="${t('help.what')}">?</summary><div class="info-body">${t(key, vars)}</div></details>`;
}

// Close any open explainer when the user clicks elsewhere or presses Escape.
document.addEventListener('click', (e) => {
  for (const d of document.querySelectorAll('details.info[open]')) if (!d.contains(e.target)) d.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const d of document.querySelectorAll('details.info[open]')) d.open = false;
});

// Place the open explainer next to its "?" with fixed positioning, clamped to the window,
// so it is never clipped by a scrolling panel.
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.classList.contains('info') || !d.open) return;
  for (const other of document.querySelectorAll('details.info[open]')) if (other !== d) other.open = false;
  const body = d.querySelector('.info-body');
  const r = d.querySelector('summary').getBoundingClientRect();
  const w = Math.min(300, window.innerWidth - 24);
  body.style.width = `${w}px`;
  body.style.left = `${Math.max(12, Math.min(r.left - 12, window.innerWidth - w - 12))}px`;
  const below = r.bottom + 8;
  body.style.top = `${below}px`;
  requestAnimationFrame(() => {
    const h = body.offsetHeight;
    if (below + h > window.innerHeight - 12) body.style.top = `${Math.max(12, r.top - h - 8)}px`;
  });
}, true);
window.addEventListener('scroll', () => {
  for (const d of document.querySelectorAll('details.info[open]')) d.open = false;
}, { passive: true, capture: true });
