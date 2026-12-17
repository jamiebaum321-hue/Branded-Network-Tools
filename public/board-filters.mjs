// Advanced filters and sort for the Solutions engagement board.
// Everything lives in the page address, so a refresh or a shared link keeps the same view.
// Field names match the labels the app already shows on the engagement page.
import { btn, h, icon } from './ui.mjs';
import { labels, money } from './business-lines.mjs';

const column = (row) => (row.signed_at ? 'signed' : row.stage);
const signedDay = (row) => (row.signed_at ? String(row.signed_at).slice(0, 10) : '');
const detail = (key) => (row) => row.details?.[key];

const engagement = 'Engagement', agreement = 'Strategic Collaboration Agreement';
// type: pick = tick boxes, text = contains, amount = min/max in dollars, date = from/to.
export const filterFields = [
  { key: 'owner', label: 'Owner', group: engagement, type: 'owner' },
  { key: 'stage', label: 'Stage', group: engagement, type: 'pick', get: column },
  { key: 'source', label: labels.source, group: engagement, type: 'pick', get: detail('source') },
  { key: 'direction', label: labels.direction, group: engagement, type: 'pick', get: detail('direction') },
  { key: 'outcome', label: 'Outcome', group: engagement, type: 'text', get: detail('outcome') },
  { key: 'due', label: labels.due, group: engagement, type: 'date', get: detail('due') },
  { key: 'first_meeting_day', label: labels.first_meeting_day, group: engagement, type: 'date', get: detail('first_meeting_day') },
  { key: 'signed', label: 'Signed', group: engagement, type: 'date', get: signedDay },
  { key: 'deal_value', label: labels.deal_value, group: agreement, type: 'amount', get: detail('deal_value') },
  { key: 'monthly', label: labels.monthly, group: agreement, type: 'amount', get: detail('monthly') },
  { key: 'project_fee', label: labels.project_fee, group: agreement, type: 'amount', get: detail('project_fee') },
];
export const sortFields = [
  { key: 'company', label: 'Company', get: (row) => row.company, text: true },
  { key: 'deal_value', label: labels.deal_value, get: detail('deal_value') },
  { key: 'monthly', label: labels.monthly, get: detail('monthly') },
  { key: 'due', label: labels.due, get: detail('due') },
  { key: 'first_meeting_day', label: labels.first_meeting_day, get: detail('first_meeting_day') },
  { key: 'signed', label: 'Signed', get: signedDay },
];
const directions = { inbound: 'Inbound', outbound: 'Outbound' };
const paramsOf = (f) =>
  f.type === 'amount' ? [f.key + '_min', f.key + '_max'] : f.type === 'date' ? [f.key + '_from', f.key + '_to'] : [f.key];
const filterParams = filterFields.flatMap(paramsOf);
const blank = (v) => v === undefined || v === null || v === '';
const cents = (v) => (blank(v) || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100));
const usd = (c) => money(c).replace(/\.00$/, '');
const shortDay = (d) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));

export const searchText = (row) =>
  [row.company, row.title, row.owner, row.details?.contact, row.intake_contact].join(' ').toLowerCase();
export const matchesSearch = (row, q) => searchText(row).includes(String(q || '').trim().toLowerCase());

// One test per filter that has a value in the address.
function tests(query) {
  const out = [];
  for (const f of filterFields) {
    if (f.type === 'owner') {
      const v = query.get('owner');
      if (v) out.push((row) => row.owner_id === v);
    } else if (f.type === 'pick') {
      const picked = query.getAll(f.key).filter(Boolean);
      if (picked.length) out.push((row) => picked.includes(String(f.get(row) ?? '')));
    } else if (f.type === 'text') {
      const v = (query.get(f.key) || '').trim().toLowerCase();
      if (v) out.push((row) => String(f.get(row) ?? '').toLowerCase().includes(v));
    } else if (f.type === 'amount') {
      const lo = cents(query.get(f.key + '_min')), hi = cents(query.get(f.key + '_max'));
      if (lo !== null || hi !== null)
        out.push((row) => {
          const v = f.get(row);
          return !blank(v) && (lo === null || v >= lo) && (hi === null || v <= hi);
        });
    } else {
      const from = query.get(f.key + '_from') || '', to = query.get(f.key + '_to') || '';
      if (from || to)
        out.push((row) => {
          const v = f.get(row);
          return !blank(v) && (!from || v >= from) && (!to || v <= to);
        });
    }
  }
  return out;
}
export const applyFilters = (rows, query) => {
  const checks = tests(query);
  return rows.filter((row) => checks.every((check) => check(row)));
};
// Empty values always go last, whichever way the sort runs.
export function applySort(rows, query) {
  const field = sortFields.find((f) => f.key === query.get('sort'));
  if (!field) return rows;
  const sign = query.get('dir') === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = field.get(a), y = field.get(b);
    if (blank(x) || blank(y)) return blank(x) - blank(y);
    return sign * (field.text ? String(x).localeCompare(String(y), undefined, { sensitivity: 'base' }) : x < y ? -1 : x > y ? 1 : 0);
  });
}

// Readable chips for the filters in use, each with the address that removes it.
export function activeFilters(query, data) {
  const stageName = Object.fromEntries(data.stages.map((s) => [s.id, s.name]));
  const ownerName = Object.fromEntries(data.owners.map((o) => [o.id, o.name]));
  const chips = [];
  for (const f of filterFields) {
    const keys = paramsOf(f);
    let text = '';
    if (f.type === 'owner') text = query.get('owner') ? ownerName[query.get('owner')] || 'Unknown' : '';
    else if (f.type === 'pick') {
      const names = { stage: stageName, direction: directions }[f.key] || {};
      text = query.getAll(f.key).filter(Boolean).map((v) => names[v] || v).join(', ');
    } else if (f.type === 'text') text = (query.get(f.key) || '').trim() ? '“' + query.get(f.key).trim() + '”' : '';
    else {
      const [a, b] = keys.map((k) => query.get(k) || '');
      const show = f.type === 'amount' ? (v) => usd(cents(v)) : shortDay;
      const ok = f.type === 'amount' ? (v) => cents(v) !== null : (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
      const lo = ok(a) ? show(a) : '', hi = ok(b) ? show(b) : '';
      text = lo && hi ? lo + ' – ' + hi : lo ? (f.type === 'amount' ? 'at least ' : 'from ') + lo : hi ? (f.type === 'amount' ? 'up to ' : 'until ') + hi : '';
    }
    if (!text) continue;
    const next = new URLSearchParams(query);
    keys.forEach((k) => next.delete(k));
    chips.push({ key: f.key, label: f.label, text, remove: next });
  }
  return chips;
}

const choiceList = (key, rows, picked) =>
  `<div class="filter-picks">${rows
    .map(
      ({ id, name }) =>
        `<label class="filter-pick"><input type="checkbox" name="${h(key)}" value="${h(id)}"${picked.includes(String(id)) ? ' checked' : ''}><span>${h(name)}</span></label>`
    )
    .join('') || '<p class="quiet">No values recorded yet.</p>'}</div>`;
const input = (label, name, value, type, extra = '') =>
  `<label class="field"><span>${h(label)}</span><input type="${type}" name="${h(name)}" value="${h(value || '')}" aria-label="${h(label)}"${extra}></label>`;

function control(f, query, data) {
  if (f.type === 'owner')
    return `<label class="field"><span class="visually-hidden">Owner</span><select name="owner" aria-label="Owner"><option value="">All owners</option>${data.owners
      .map((o) => `<option value="${h(o.id)}"${o.id === query.get('owner') ? ' selected' : ''}>${h(o.name)}</option>`)
      .join('')}</select></label>`;
  if (f.type === 'pick') {
    const rows =
      f.key === 'stage'
        ? data.stages.map((s) => ({ id: s.id, name: s.name }))
        : f.key === 'direction'
          ? Object.entries(directions).map(([id, name]) => ({ id, name }))
          : [...new Set(data.deals.map(f.get).filter((v) => !blank(v)).map(String))]
              .sort((a, b) => a.localeCompare(b))
              .map((v) => ({ id: v, name: v }));
    return choiceList(f.key, rows, query.getAll(f.key));
  }
  if (f.type === 'text') return input('Contains', f.key, query.get(f.key), 'search', ' maxlength="300"');
  const [a, b] = paramsOf(f);
  if (f.type === 'amount')
    return `<div class="filter-range">${input('Minimum ($)', a, query.get(a), 'number', ' min="0" step="any" inputmode="decimal"')}${input('Maximum ($)', b, query.get(b), 'number', ' min="0" step="any" inputmode="decimal"')}</div>`;
  return `<div class="filter-range">${input('From', a, query.get(a), 'date')}${input('To', b, query.get(b), 'date')}</div>`;
}
const isActive = (f, query) => paramsOf(f).some((k) => query.getAll(k).some((v) => String(v).trim()));

export function filterDrawer(query, data) {
  const groups = [...new Set(filterFields.map((f) => f.group))];
  const keep = [...query].filter(([k]) => !filterParams.includes(k));
  return `<dialog class="filter-drawer" id="board-filters" aria-labelledby="board-filters-title">
    <form data-form="board-filters" class="filter-drawer-form">${keep.map(([k, v]) => `<input type="hidden" name="${h(k)}" value="${h(v)}">`).join('')}
      <div class="drawer-head"><h2 id="board-filters-title">Advanced filters</h2><button type="button" class="icon-button" data-action="board-filters-close" aria-label="Close">${icon('close')}</button></div>
      <div class="drawer-search"><label class="field"><span class="visually-hidden">Search fields</span><span class="field-control">${icon('search')}<input type="search" data-field-search placeholder="Search fields" aria-label="Search fields" autocomplete="off"></span></label></div>
      <div class="drawer-body">${groups
        .map(
          (g) => `<details class="filter-group" open><summary>${icon('down')}${h(g)}</summary>${filterFields
            .filter((f) => f.group === g)
            .map(
              (f) =>
                `<details class="filter-field" data-label="${h(f.label.toLowerCase())}"${isActive(f, query) ? ' open' : ''}><summary><span>${h(f.label)}</span>${isActive(f, query) ? '<i class="filter-dot" aria-label="In use"></i>' : ''}${icon('chevron')}</summary><div class="filter-control">${control(f, query, data)}</div></details>`
            )
            .join('')}</details>`
        )
        .join('')}<p class="quiet drawer-empty" hidden>No fields match.</p></div>
      <div class="drawer-foot">${btn('Clear', { action: 'board-filters-clear', kind: 'quiet' })}${btn('Apply filters', { type: 'submit', kind: 'primary' })}</div>
    </form></dialog>`;
}

export function sortMenu(query) {
  const current = sortFields.find((f) => f.key === query.get('sort'));
  const desc = query.get('dir') === 'desc';
  return `<div class="sort-pop" id="board-sort" popover><form data-form="board-sort">
    <div class="sort-head"><strong>Sort by</strong>${current ? `<button type="button" class="text-button" data-action="board-sort-clear">Clear</button>` : ''}</div>
    <div class="sort-row"><label class="field"><span class="visually-hidden">Sort field</span><select name="sort" aria-label="Sort field"><option value="">Select field</option>${sortFields
      .map((f) => `<option value="${f.key}"${current === f ? ' selected' : ''}>${h(f.label)}</option>`)
      .join('')}</select></label>
      <button type="button" class="icon-button sort-dir" data-action="board-sort-dir" aria-label="${desc ? 'Descending, switch to ascending' : 'Ascending, switch to descending'}" title="${desc ? 'Descending' : 'Ascending'}"${current ? '' : ' disabled'}>${desc ? '<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>' : '<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>'}</button></div>
    <p class="quiet sort-note">Cards are sorted inside each stage.</p></form></div>`;
}

export function toolButtons(query, data) {
  const count = activeFilters(query, data).filter((c) => c.key !== 'owner').length;
  const current = sortFields.find((f) => f.key === query.get('sort'));
  return `<button type="button" class="button board-tool${count ? ' is-on' : ''}" data-action="board-filters-open">${icon('filter')}Advanced filters${count ? `<span class="tool-count">${count}</span>` : ''}</button>
    <button type="button" class="button board-tool${current ? ' is-on' : ''}" popovertarget="board-sort">${icon('sort')}${current ? 'Sort: ' + h(current.label) : 'Sort'}</button>`;
}

export function filterChips(query, data, path) {
  const chips = activeFilters(query, data);
  if (!chips.length) return '';
  const all = new URLSearchParams(query);
  filterParams.forEach((k) => all.delete(k));
  const href = (p) => path + (p.size ? '?' + p : '');
  return `<div class="filter-chips" aria-label="Filters in use">${chips
    .map(
      (c) =>
        `<span class="filter-chip"><span><b>${h(c.label)}:</b> ${h(c.text)}</span><a href="${h(href(c.remove))}" aria-label="Remove ${h(c.label)} filter">${icon('close')}</a></span>`
    )
    .join('')}<a class="text-link" href="${h(href(all))}">Clear all</a></div>`;
}

// Live search: hide cards that don't match and keep every count in step, without reloading.
export function runSearch(board, q) {
  const screen = board.closest('.sales-screen');
  let open = 0;
  for (const col of board.querySelectorAll('.deal-column')) {
    let shown = 0;
    for (const card of col.querySelectorAll('.deal-card')) {
      const hit = card.dataset.search.includes(String(q || '').trim().toLowerCase());
      card.hidden = !hit;
      if (hit) { shown++; if (card.dataset.open === '1') open++; }
    }
    col.querySelector('header span').textContent = shown;
    const empty = col.querySelector('.empty-stage');
    if (empty) empty.hidden = shown > 0;
  }
  const label = screen?.querySelector('[data-open-count]');
  if (label) label.textContent = open + ' open engagement' + (open === 1 ? '' : 's');
}

export function boardFilterController({ navigate }) {
  const go = (query) => navigate(location.pathname + (query.size ? '?' + query : ''));
  const current = () => new URLSearchParams(location.search);
  const drawer = () => document.getElementById('board-filters');

  document.addEventListener('input', (event) => {
    const t = event.target;
    if (t.matches('form[data-form="board-search"] [name="q"]')) {
      const board = document.querySelector('.sales-board');
      if (board) runSearch(board, t.value);
      const query = current();
      if (t.value.trim()) query.set('q', t.value);
      else query.delete('q');
      history.replaceState(history.state, '', location.pathname + (query.size ? '?' + query : ''));
    }
    if (t.matches('[data-field-search]')) {
      const words = t.value.trim().toLowerCase(), root = t.closest('form');
      for (const group of root.querySelectorAll('.filter-group')) {
        let any = false;
        for (const row of group.querySelectorAll('.filter-field')) {
          row.hidden = !row.dataset.label.includes(words);
          any ||= !row.hidden;
        }
        group.hidden = !any;
        if (words && any) group.open = true;
      }
      root.querySelector('.drawer-empty').hidden = [...root.querySelectorAll('.filter-group')].some((g) => !g.hidden);
    }
  });
  document.addEventListener('change', (event) => {
    const t = event.target;
    if (t.matches('form[data-form="board-search"] [name="owner"]')) {
      const query = current();
      if (t.value) query.set('owner', t.value);
      else query.delete('owner');
      go(query);
    }
    if (t.matches('form[data-form="board-sort"] [name="sort"]')) {
      const query = current();
      if (t.value) query.set('sort', t.value);
      else { query.delete('sort'); query.delete('dir'); }
      go(query);
    }
  });
  // Clicking the shaded area beside the drawer closes it.
  document.addEventListener('click', (event) => {
    if (event.target.matches?.('dialog.filter-drawer')) event.target.close();
  });
  // Place the sort menu under its button (popovers otherwise open in the middle of the screen).
  document.addEventListener(
    'toggle',
    (event) => {
      if (event.target.id !== 'board-sort' || event.newState !== 'open') return;
      const button = document.querySelector('[popovertarget="board-sort"]');
      const box = button.getBoundingClientRect(), pop = event.target;
      pop.style.top = box.bottom + 8 + 'px';
      pop.style.left = Math.max(12, Math.min(box.left, innerWidth - pop.offsetWidth - 12)) + 'px';
      pop.querySelector('select')?.focus();
    },
    true
  );

  const forms = {
    'board-search'(form, data) {
      const query = current();
      for (const k of ['q', 'owner']) {
        const v = String(data.get(k) || '').trim();
        if (v) query.set(k, v);
        else query.delete(k);
      }
      go(query);
    },
    'board-filters'(form, data) {
      drawer()?.close();
      go(new URLSearchParams([...data].filter(([, v]) => String(v).trim()).map(([k, v]) => [k, String(v).trim()])));
    },
  };
  const actions = {
    'board-filters-open': () => {
      const d = drawer();
      if (!d) return;
      d.showModal();
      d.querySelector('[data-field-search]')?.focus();
    },
    'board-filters-close': () => drawer()?.close(),
    'board-filters-clear': () => {
      const query = current();
      filterParams.forEach((k) => query.delete(k));
      drawer()?.close();
      go(query);
    },
    'board-sort-dir': () => {
      const query = current();
      query.set('dir', query.get('dir') === 'desc' ? 'asc' : 'desc');
      go(query);
    },
    'board-sort-clear': () => {
      const query = current();
      query.delete('sort');
      query.delete('dir');
      go(query);
    },
  };
  return { forms, actions };
}
