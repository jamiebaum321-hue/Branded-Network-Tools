// Advanced filters and sort: the engagement board's setup, plus listTools() so other lists reuse the same drawer,
// Sort menu and chips. Everything lives in the page address, so a refresh or a shared link keeps the same view.
// Field names match the labels the app already shows on each page.
import { btn, h, icon, stageDot } from './ui.mjs';
import { labels, money } from './business-lines.mjs';

const column = (row) => (row.signed_at ? 'signed' : row.stage);
const signedDay = (row) => (row.signed_at ? String(row.signed_at).slice(0, 10) : '');
const detail = (key) => (row) => row.details?.[key];

const uniqueValues = (rows, get) =>
  [...new Set(rows.map(get).filter((v) => v !== undefined && v !== null && v !== '').map(String))].sort((a, b) => a.localeCompare(b)).map((v) => ({ id: v, name: v }));
const engagement = 'Engagement', agreement = 'Strategic Collaboration Agreement';
export const filterFields = [
  { key: 'owner', label: 'Owner', group: engagement, type: 'owner', get: (row) => row.owner_id, options: (data) => data.owners || [] },
  { key: 'stage', label: 'Stage', group: engagement, type: 'pick', get: column, options: (data) => (data.stages || []).map((s) => ({ id: s.id, name: s.name, dot: stageDot(s.id) })) },
  { key: 'source', label: labels.source, group: engagement, type: 'pick', get: detail('source'), options: (data) => uniqueValues(data.deals || [], detail('source')) },
  { key: 'direction', label: labels.direction, group: engagement, type: 'pick', get: detail('direction'), options: () => Object.entries(directions).map(([id, name]) => ({ id, name })) },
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
const blank = (v) => v === undefined || v === null || v === '';
const cents = (v) => (blank(v) || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100));
const usd = (c) => money(c).replace(/\.00$/, '');
const shortDay = (d) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
const paramsOf = (f) =>
  f.type === 'amount' ? [f.key + '_min', f.key + '_max'] : f.type === 'date' ? [f.key + '_from', f.key + '_to'] : [f.key];
const sortUp = '<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>';
const sortDown = '<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>';

// Advanced filters + Sort for any list, in the same style as the engagement board.
// fields: { key, label, group, type, get, options(data) }. type: owner = one choice, pick = tick boxes,
// text = contains, amount = min/max in dollars, date = from/to. options(data) lists { id, name } choices;
// without it, choices are the distinct values in data.rows. sorts: { key, label, get, text }.
// When rows load from the server in pages, filtering and sorting run there and only the UI is used here.
export function listTools({ id, fields, sorts, sortNote = '', ownerLabel = 'All owners' }) {
  const filterParams = fields.flatMap(paramsOf);
  const choices = (f, data) =>
    f.options
      ? f.options(data)
      : [...new Set((data.rows || []).map(f.get).filter((v) => !blank(v)).map(String))]
          .sort((a, b) => a.localeCompare(b))
          .map((v) => ({ id: v, name: v }));

  // One test per filter that has a value in the address.
  function tests(query) {
    const out = [];
    for (const f of fields) {
      if (f.type === 'owner') {
        const v = query.get(f.key);
        if (v) out.push((row) => (f.match ? f.match(row, v) : String(f.get(row) ?? '') === v));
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
            const v = blank(f.get(row)) ? '' : String(f.get(row)).slice(0, 10);
            return !blank(v) && (!from || v >= from) && (!to || v <= to);
          });
      }
    }
    return out;
  }
  const applyFilters = (rows, query) => {
    const checks = tests(query);
    return rows.filter((row) => checks.every((check) => check(row)));
  };
  // Empty values always go last, whichever way the sort runs.
  function applySort(rows, query) {
    const field = sorts.find((f) => f.key === query.get('sort'));
    if (!field) return rows;
    const sign = query.get('dir') === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
      const x = field.get(a), y = field.get(b);
      if (blank(x) || blank(y)) return blank(x) - blank(y);
      return sign * (field.text ? String(x).localeCompare(String(y), undefined, { sensitivity: 'base' }) : x < y ? -1 : x > y ? 1 : 0);
    });
  }

  // Readable chips for the filters in use, each with the address that removes it.
  function activeFilters(query, data) {
    const chips = [];
    for (const f of fields) {
      const keys = paramsOf(f);
      let text = '';
      if (f.type === 'owner' || f.type === 'pick') {
        const names = Object.fromEntries(choices(f, data).map((c) => [c.id, c.name]));
        text = query.getAll(f.key).filter(Boolean).map((v) => names[v] || (f.type === 'owner' ? 'Unknown' : v)).join(', ');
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
      next.delete('offset');
      chips.push({ key: f.key, label: f.label, text, remove: next });
    }
    return chips;
  }

  const choiceList = (key, rows, picked) =>
    `<div class="filter-picks">${rows
      .map(
        (c) =>
          `<label class="filter-pick"><input type="checkbox" name="${h(key)}" value="${h(c.id)}"${picked.includes(String(c.id)) ? ' checked' : ''}><span>${c.dot || ''}${h(c.name)}</span></label>`
      )
      .join('') || '<p class="quiet">No values recorded yet.</p>'}</div>`;
  const input = (label, name, value, type, extra = '') =>
    `<label class="field"><span>${h(label)}</span><input type="${type}" name="${h(name)}" value="${h(value || '')}" aria-label="${h(label)}"${extra}></label>`;

  function control(f, query, data) {
    if (f.type === 'owner')
      return `<label class="field"><span class="visually-hidden">${h(f.label)}</span><select name="${h(f.key)}" aria-label="${h(f.label)}"><option value="">${h(ownerLabel)}</option>${choices(f, data)
        .map((o) => `<option value="${h(o.id)}"${String(o.id) === query.get(f.key) ? ' selected' : ''}>${h(o.name)}</option>`)
        .join('')}</select></label>`;
    if (f.type === 'pick') return choiceList(f.key, choices(f, data), query.getAll(f.key));
    if (f.type === 'text') return input('Contains', f.key, query.get(f.key), 'search', ' maxlength="300"');
    const [a, b] = paramsOf(f);
    if (f.type === 'amount')
      return `<div class="filter-range">${input('Minimum ($)', a, query.get(a), 'number', ' min="0" step="any" inputmode="decimal"')}${input('Maximum ($)', b, query.get(b), 'number', ' min="0" step="any" inputmode="decimal"')}</div>`;
    return `<div class="filter-range">${input('From', a, query.get(a), 'date')}${input('To', b, query.get(b), 'date')}</div>`;
  }
  const isActive = (f, query) => paramsOf(f).some((k) => query.getAll(k).some((v) => String(v).trim()));

  function filterDrawer(query, data) {
    const groups = [...new Set(fields.map((f) => f.group))];
    const keep = [...query].filter(([k]) => !filterParams.includes(k) && k !== 'offset');
    return `<dialog class="filter-drawer" id="${id}-filters" aria-labelledby="${id}-filters-title">
    <form data-form="list-filters" class="filter-drawer-form">${keep.map(([k, v]) => `<input type="hidden" name="${h(k)}" value="${h(v)}">`).join('')}
      <div class="drawer-head"><h2 id="${id}-filters-title">Advanced filters</h2><button type="button" class="icon-button" data-action="list-filters-close" aria-label="Close">${icon('close')}</button></div>
      <div class="drawer-search"><label class="field"><span class="visually-hidden">Search fields</span><span class="field-control">${icon('search')}<input type="search" data-field-search placeholder="Search fields" aria-label="Search fields" autocomplete="off"></span></label></div>
      <div class="drawer-body">${groups
        .map(
          (g) => `<details class="filter-group" open><summary>${icon('down')}${h(g)}</summary>${fields
            .filter((f) => f.group === g)
            .map(
              (f) =>
                `<details class="filter-field" data-label="${h(f.label.toLowerCase())}"${isActive(f, query) ? ' open' : ''}><summary><span>${h(f.label)}</span>${isActive(f, query) ? '<i class="filter-dot" aria-label="In use"></i>' : ''}${icon('chevron')}</summary><div class="filter-control">${control(f, query, data)}</div></details>`
            )
            .join('')}</details>`
        )
        .join('')}<p class="quiet drawer-empty" hidden>No fields match.</p></div>
      <div class="drawer-foot">${btn('Clear', { action: 'list-filters-clear', kind: 'quiet', data: `data-params="${h(filterParams.join(' '))}"` })}${btn('Apply filters', { type: 'submit', kind: 'primary' })}</div>
    </form></dialog>`;
  }

  function sortMenu(query) {
    const current = sorts.find((f) => f.key === query.get('sort'));
    const desc = query.get('dir') === 'desc';
    return `<div class="sort-pop" id="${id}-sort" popover><form data-form="list-sort">
    <div class="sort-head"><strong>Sort by</strong>${current ? `<button type="button" class="text-button" data-action="list-sort-clear">Clear</button>` : ''}</div>
    <div class="sort-row"><label class="field"><span class="visually-hidden">Sort field</span><select name="sort" aria-label="Sort field"><option value="">Select field</option>${sorts
      .map((f) => `<option value="${f.key}"${current === f ? ' selected' : ''}>${h(f.label)}</option>`)
      .join('')}</select></label>
      <button type="button" class="icon-button sort-dir" data-action="list-sort-dir" aria-label="${desc ? 'Descending, switch to ascending' : 'Ascending, switch to descending'}" title="${desc ? 'Descending' : 'Ascending'}"${current ? '' : ' disabled'}>${desc ? sortDown : sortUp}</button></div>
    ${sortNote ? `<p class="quiet sort-note">${h(sortNote)}</p>` : ''}</form></div>`;
  }

  // The owner chip is left out of the count because the owner menu beside search already shows it.
  function toolButtons(query, data, { filters = true } = {}) {
    const count = activeFilters(query, data).filter((c) => c.key !== 'owner').length;
    const current = sorts.find((f) => f.key === query.get('sort'));
    return `${filters ? `<button type="button" class="button board-tool${count ? ' is-on' : ''}" data-action="list-filters-open" data-target="${id}-filters">${icon('filter')}Advanced filters${count ? `<span class="tool-count">${count}</span>` : ''}</button>` : ''}
    <button type="button" class="button board-tool${current ? ' is-on' : ''}" popovertarget="${id}-sort">${icon('sort')}${current ? 'Sort: ' + h(current.label) : 'Sort'}</button>`;
  }

  function filterChips(query, data, path) {
    const chips = activeFilters(query, data);
    if (!chips.length) return '';
    const all = new URLSearchParams(query);
    filterParams.forEach((k) => all.delete(k));
    all.delete('offset');
    const href = (p) => path + (p.size ? '?' + p : '');
    return `<div class="filter-chips" aria-label="Filters in use">${chips
      .map(
        (c) =>
          `<span class="filter-chip"><span><b>${h(c.label)}:</b> ${h(c.text)}</span><a href="${h(href(c.remove))}" aria-label="Remove ${h(c.label)} filter">${icon('close')}</a></span>`
      )
      .join('')}<a class="text-link" href="${h(href(all))}">Clear all</a></div>`;
  }

  return { filterParams, applyFilters, applySort, activeFilters, filterDrawer, sortMenu, toolButtons, filterChips };
}

const board = listTools({ id: 'board', fields: filterFields, sorts: sortFields, sortNote: 'Cards are sorted inside each stage.' });
export const { applyFilters, applySort, activeFilters, filterDrawer, sortMenu, toolButtons, filterChips } = board;

export const searchText = (row) =>
  [row.company, row.title, row.owner, row.details?.contact, row.intake_contact].join(' ').toLowerCase();
export const matchesSearch = (row, q) => searchText(row).includes(String(q || '').trim().toLowerCase());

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

// After a live-search reload, put the cursor back in the new search box so typing carries on.
function refocus(old) {
  const name = old.name, selector = 'form[data-live-search] [name="' + name + '"]', caret = old.selectionStart;
  let tries = 0;
  const check = () => {
    const box = document.querySelector(selector);
    if (box && box !== old) {
      box.focus();
      if (caret !== null) box.setSelectionRange(box.value.length, box.value.length);
    } else if (tries++ < 60) setTimeout(check, 50);
  };
  setTimeout(check, 50);
}

// Wires every list that uses listTools(): the filter drawer, the Sort menu and search as you type.
export function boardFilterController({ navigate }) {
  const go = (query, options) => { query.delete('offset'); navigate(location.pathname + (query.size ? '?' + query : ''), options); };
  const current = () => new URLSearchParams(location.search);
  let typing = 0;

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
    // Lists that reload from the server: wait for a pause in typing, then show the matches.
    if (t.matches('form[data-live-search] [name="q"]')) {
      clearTimeout(typing);
      typing = setTimeout(() => {
        const query = current();
        if (t.value.trim()) query.set('q', t.value.trim());
        else query.delete('q');
        query.delete('open');
        go(query, { replace: true });
        refocus(t);
      }, 300);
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
  // Menus beside the search box (owner, group by) apply as soon as they change.
  document.addEventListener('change', (event) => {
    const t = event.target;
    if (t.matches('form[data-form="board-search"] [name="owner"], form[data-live-search] :is(select, input[type="date"], input[type="hidden"])')) {
      // While a year is being typed, the box briefly holds 0002 or 0020. Wait for the whole year.
      if (t.type === 'date' && (t.validity.badInput || (t.value && t.value < '1900'))) return;
      const query = current();
      if (t.value) query.set(t.name, t.value);
      else query.delete(t.name);
      go(query);
      if (t.type === 'date') refocus(t);
    }
    if (t.matches('form[data-form="list-sort"] [name="sort"]')) {
      const query = current();
      if (t.value) query.set('sort', t.value);
      else { query.delete('sort'); query.delete('dir'); }
      go(query);
    }
  });
  // Clicking the shaded area beside the drawer closes it: handled for every popup in outside-close.mjs.
  // Place the sort menu under its button (popovers otherwise open in the middle of the screen).
  document.addEventListener(
    'toggle',
    (event) => {
      if (!event.target.classList?.contains('sort-pop') || event.newState !== 'open') return;
      const button = document.querySelector(`[popovertarget="${event.target.id}"]`);
      if (!button) return;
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
    // Pressing Enter in a live search box: same as waiting, but right away.
    'list-search'(form, data) {
      clearTimeout(typing);
      const query = current();
      for (const k of new Set(data.keys())) {
        const v = String(data.get(k) || '').trim();
        if (v) query.set(k, v);
        else query.delete(k);
      }
      go(query);
    },
    'list-filters'(form, data) {
      form.closest('dialog')?.close();
      go(new URLSearchParams([...data].filter(([, v]) => String(v).trim()).map(([k, v]) => [k, String(v).trim()])));
    },
  };
  const actions = {
    'list-filters-open': (button) => {
      const d = document.getElementById(button.dataset.target);
      if (!d) return;
      d.showModal();
      d.querySelector('[data-field-search]')?.focus();
    },
    'list-filters-close': (button) => button.closest('dialog')?.close(),
    'list-filters-clear': (button) => {
      const query = current();
      button.dataset.params.split(' ').forEach((k) => query.delete(k));
      button.closest('dialog')?.close();
      go(query);
    },
    'list-sort-dir': () => {
      const query = current();
      query.set('dir', query.get('dir') === 'desc' ? 'asc' : 'desc');
      go(query);
    },
    'list-sort-clear': () => {
      const query = current();
      query.delete('sort');
      query.delete('dir');
      go(query);
    },
  };
  return { forms, actions };
}
