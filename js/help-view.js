// Help panel: how to use the tool and what every number means, in one searchable place.
// Opens from the top bar. The short "?" explainers next to each number say the same thing in place.

import { t } from './i18n.js';

const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON_X = '<path d="M6 6l12 12M18 6 6 18"/>';
const ICON_SEARCH = '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>';
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const strip = (s) => String(s).replace(/<[^>]+>/g, '');

// Each section: a title key and a list of [term key, text key]. Text keys may hold simple HTML.
function sections() {
  return [
    { id: 'start', title: 'help.secStart', items: [1, 2, 3, 4].map((n) => [`dash.g${n}Title`, `dash.g${n}Text`]) },
    {
      id: 'status', title: 'help.secStatus',
      items: ['estimated', 'waiting', 'in_progress', 'done'].map((s) => [`status.${s}`, `dash.info_${s}`]),
      badge: (i) => ['estimated', 'waiting', 'in_progress', 'done'][i],
    },
    {
      id: 'metrics', title: 'help.secMetrics',
      items: [
        ['dash.maeLabel', 'dash.info_mae'],
        ['dash.withinLabel', 'dash.info_within'],
        ['log.statDir', 'help.direction'],
        ['help.tHoldout', 'help.holdout'],
        ['help.tRulesNew', 'dash.info_rules'],
        ['help.tScope', 'help.scope'],
        ['cal.gapTitle', 'help.gap'],
        ['cal.trendTitle', 'help.trend'],
      ],
    },
    {
      id: 'estimate', title: 'help.secEstimate',
      items: [
        ['help.tTotal', 'help.total'],
        ['help.tUnknown', 'help.unknown'],
        ['help.tAssumed', 'help.assumed'],
        ['est.questions', 'help.questions'],
        ['est.mults', 'help.mults'],
        ['help.tAi', 'help.ai'],
        ['help.tRules', 'help.rules'],
      ],
    },
    { id: 'data', title: 'help.secData', items: [['help.tSim', 'help.dataSim'], ['help.tLocal', 'help.dataLocal'], ['help.tKey', 'help.dataKey']] },
  ];
}

export function initHelp() {
  const el = {
    panel: document.getElementById('help'),
    body: document.getElementById('help-body'),
    backdrop: document.getElementById('help-backdrop'),
    open: document.getElementById('help-open'),
  };
  let isOpen = false;
  let query = '';
  let returnTo = null;

  function list() {
    const q = query.trim().toLowerCase();
    let shown = 0;
    const html = sections().map((sec) => {
      const items = sec.items
        .map(([term, text], i) => ({ term: t(term), text: t(text), i }))
        .filter(({ term, text }) => !q || `${term} ${strip(text)}`.toLowerCase().includes(q));
      if (!items.length) return '';
      shown += items.length;
      return `<section class="help-sec" aria-labelledby="help-${sec.id}">
        <h3 id="help-${sec.id}">${t(sec.title)}</h3>
        <dl class="help-list">${items.map(({ term, text, i }) => `
          <div class="help-item">
            <dt>${sec.id === 'start' ? `<span class="guide-num">${i + 1}</span>` : ''}${sec.badge ? `<span class="status-dot status-${sec.badge(i)}"></span>` : ''}${esc(term)}</dt>
            <dd>${text}</dd>
          </div>`).join('')}</dl>
      </section>`;
    }).join('');
    return shown ? html : `<p class="help-empty">${t('help.noMatch', { q: esc(query) })}</p>`;
  }

  function render() {
    el.body.innerHTML = `
      <header class="drawer-head">
        <div>
          <h2 id="help-title">${t('help.title')}</h2>
          <p class="help-intro">${t('help.intro')}</p>
        </div>
        <button type="button" class="icon-btn" data-help-close aria-label="${t('log.drawerClose')}">${svg(ICON_X)}</button>
      </header>
      <div class="help-search">
        <label class="top-search">${svg(ICON_SEARCH)}<span class="sr-only">${t('help.search')}</span>
          <input type="search" id="help-search" value="${esc(query)}" placeholder="${esc(t('help.searchPh'))}" autocomplete="off">
        </label>
      </div>
      <div class="drawer-scroll" id="help-list">${list()}</div>`;
  }

  function open() {
    if (isOpen) return;
    returnTo = document.activeElement;
    isOpen = true;
    render();
    el.panel.hidden = false;
    el.backdrop.hidden = false;
    document.body.classList.add('has-drawer');
    requestAnimationFrame(() => {
      el.panel.classList.add('is-open');
      el.backdrop.classList.add('is-open');
      document.getElementById('help-search')?.focus();
    });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    el.panel.classList.remove('is-open');
    el.backdrop.classList.remove('is-open');
    el.panel.hidden = true;
    el.backdrop.hidden = true;
    document.body.classList.remove('has-drawer');
    if (returnTo && document.contains(returnTo)) returnTo.focus();
  }

  el.open.addEventListener('click', open);
  el.backdrop.addEventListener('click', close);
  el.panel.addEventListener('click', (e) => { if (e.target.closest('[data-help-close]')) close(); });
  el.panel.addEventListener('input', (e) => {
    if (e.target.id !== 'help-search') return;
    query = e.target.value;
    document.getElementById('help-list').innerHTML = list();
  });
  document.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...el.panel.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])')].filter((n) => n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  });

  return {
    open,
    // language changed
    rerender() { if (isOpen) render(); },
  };
}
