// Settings > Audit log: the typeable Action filter and the right-hand details panel.
// The panel reads each entry from its table row (data-audit), so stepping with Previous/Next needs no extra requests.
// Restore shows only when the server says the record is still deleted and can come back (clients, files, projects, map connections).
import { btn, h, icon, initials } from './ui.mjs';

// Typed text matches from the start of any word: "de" finds Deleted, not Added; "in" finds Invited and Signed in.
export const wordStart = (text, typed) => {
  const needle = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  return !needle || (' ' + text.trim().toLowerCase().replace(/\s+/g, ' ')).includes(' ' + needle);
};

const fullDate = (value, zone) => new Intl.DateTimeFormat(undefined, { timeZone: zone, month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(value));

// Who did it, plus where it came from when it wasn't a person clicking in the app.
function source(entry) {
  if (entry.actor === 'System') return 'Automatic, no person involved';
  if (entry.actor === 'Claude') return 'Claude job credential';
  if (entry.details.via === 'Claude') return 'Through Claude';
  return '';
}

// The saved data as it is stored, minus the Claude connection bookkeeping that is already shown under Done by.
function detailsText(details) {
  const { via, connection, ...rest } = details;
  return Object.keys(rest).length ? JSON.stringify(rest, null, 2) : '';
}

// One line per saved value, "Stage: Lead → Outreach". Older entries only have the new value.
const plainLines = lines => `<ul class="audit-lines">${lines.map(line => `<li><span class="audit-line-label">${h(line.label)}:</span> ${line.from === undefined ? ''
  : `<span class="audit-from">${h(line.from)}</span> <span aria-hidden="true">→</span><span class="visually-hidden"> changed to </span> `}<span>${h(line.value)}</span></li>`).join('')}</ul>`;

const item = (label, value) => `<div class="audit-item"><dt>${h(label)}</dt><dd>${value}</dd></div>`;

function panelBody(entry, zone) {
  const recorded = detailsText(entry.details);
  const from = source(entry);
  return `<dl class="audit-items">
    ${item('Module', h(entry.module))}
    ${entry.entity_id ? item('Record ID', `<span class="audit-id"><code>${h(entry.entity_id)}</code><button type="button" class="icon-button" data-action="audit-copy-id" aria-label="Copy record ID" title="Copy">${icon('copy')}</button></span>`) : ''}
    ${item('Name', h(entry.record_name || entry.entity))}
    ${entry.client_name ? item('Client', h(entry.client_name)) : ''}
    ${item('Action', `<span class="audit-action">${h(entry.action)}</span>`)}
    ${item('Date of change', h(fullDate(entry.at, zone)))}
    ${item('Done by', `<span class="audit-who"><span class="audit-avatar${entry.actor === 'System' ? ' system' : ''}" aria-hidden="true">${h(initials(entry.actor))}</span>
      <span><span class="audit-who-name">${h(entry.actor)}</span>${from ? `<small>${h(from)}</small>` : ''}</span></span>`)}
    ${entry.readable.length ? item('Details recorded', plainLines(entry.readable)) : ''}
  </dl>
  ${recorded ? `<details class="audit-technical"><summary>Technical details</summary><pre class="audit-json">${h(recorded)}</pre></details>` : ''}`;
}

export function auditPanel({ api, render, notify, clipboard, getZone, loadMore }) {
  let current = null;
  const rows = () => [...document.querySelectorAll('#audit-list tr.audit-row')];
  const read = row => JSON.parse(row.dataset.audit);

  function drawer() {
    let el = document.querySelector('#audit-drawer');
    if (el) return el;
    el = document.createElement('dialog');
    el.id = 'audit-drawer';
    el.className = 'audit-drawer';
    el.setAttribute('aria-labelledby', 'audit-drawer-title');
    el.innerHTML = `<div class="audit-drawer-shell"><div class="drawer-head"><h2 id="audit-drawer-title">${icon('info')}Entry details</h2>
      <button type="button" class="icon-button" data-action="audit-close" aria-label="Close">${icon('close')}</button></div>
      <div class="audit-drawer-body" tabindex="-1"></div>
      <div class="audit-drawer-foot"><div class="audit-steps">${btn('Previous', { action: 'audit-prev', glyph: 'back' })}${btn('Next', { action: 'audit-next', endGlyph: 'arrow' })}</div>
      <span data-audit-restore></span></div></div>`;
    // Clicking the shaded area beside the panel closes it.
    el.addEventListener('click', event => { if (event.target === el) el.close(); });
    el.addEventListener('close', () => document.querySelectorAll('#audit-list tr.is-current').forEach(r => r.classList.remove('is-current')));
    document.body.append(el);
    return el;
  }

  function show(row) {
    const el = drawer(), entry = read(row), list = rows(), at = list.indexOf(row);
    current = row;
    list.forEach(r => r.classList.toggle('is-current', r === row));
    el.querySelector('.audit-drawer-body').innerHTML = panelBody(entry, getZone());
    el.querySelector('[data-action="audit-prev"]').disabled = at <= 0;
    el.querySelector('[data-action="audit-next"]').disabled = at >= list.length - 1 && !document.querySelector('[data-action="more-audit"]');
    el.querySelector('[data-audit-restore]').innerHTML = entry.restorable
      ? btn('Restore', { action: 'audit-restore', kind: 'primary', glyph: 'history', data: `data-seq="${h(entry.seq)}"` })
      : entry.restore_blocked ? `<small class="audit-blocked">${icon('info')}${h(entry.restore_blocked)}</small>` : '';
    if (!el.open) el.showModal();
    el.querySelector('.audit-drawer-body').scrollTop = 0;
    row.scrollIntoView({ block: 'nearest' });
  }

  async function step(by) {
    let list = rows(), at = list.indexOf(current) + by;
    // At the end of what's loaded, fetch the next page first.
    if (at >= list.length && loadMore) { await loadMore(); list = rows(); }
    if (list[at]) show(list[at]);
  }

  // Clicking anywhere on a row opens it too, unless the click was on a link or button inside the row.
  document.addEventListener('click', event => {
    const row = event.target.closest('#audit-list tr.audit-row');
    if (!row || event.target.closest('a, button, input, select, textarea')) return;
    show(row);
  });

  // Typeable Action filter.
  function combo(root) {
    return { root, input: root.querySelector('[data-combo-input]'), value: root.querySelector('input[type="hidden"]'), list: root.querySelector('[role="listbox"]') };
  }
  function filter(c, words) {
    let any = false;
    for (const option of c.list.querySelectorAll('[role="option"]')) {
      option.hidden = !wordStart(option.textContent, words);
      any ||= !option.hidden;
    }
    c.list.querySelector('.combo-empty').hidden = any;
  }
  function open(c, words = '') {
    filter(c, words);
    c.list.hidden = false;
    c.input.setAttribute('aria-expanded', 'true');
  }
  function shut(c) {
    c.list.hidden = true;
    c.input.setAttribute('aria-expanded', 'false');
    c.input.removeAttribute('aria-activedescendant');
    c.list.querySelectorAll('.active').forEach(o => o.classList.remove('active'));
  }
  function pick(c, option) {
    const changed = c.value.value !== option.dataset.value;
    c.value.value = option.dataset.value;
    c.input.value = option.dataset.value ? option.textContent : '';
    c.list.querySelectorAll('[role="option"]').forEach(o => o.setAttribute('aria-selected', String(o === option)));
    shut(c);
    if (changed) c.value.dispatchEvent(new Event('change', { bubbles: true })); // the filter applies right away
  }
  // Leaving the box with text that matches nothing puts back the last real choice.
  function settle(c) {
    const chosen = c.list.querySelector(`[role="option"][data-value="${CSS.escape(c.value.value)}"]`);
    const typed = c.input.value.trim().toLowerCase();
    const exact = [...c.list.querySelectorAll('[role="option"]')].find(o => o.textContent.trim().toLowerCase() === typed);
    if (!typed) pick(c, c.list.querySelector('[role="option"][data-value=""]'));
    else if (exact) pick(c, exact);
    else { c.input.value = chosen?.dataset.value ? chosen.textContent : ''; shut(c); }
  }

  document.addEventListener('input', event => {
    const root = event.target.closest('[data-combo]');
    if (root && event.target.matches('[data-combo-input]')) open(combo(root), event.target.value);
  });
  document.addEventListener('focusin', event => {
    const root = event.target.closest('[data-combo]');
    if (root && event.target.matches('[data-combo-input]')) { event.target.select(); open(combo(root)); }
  });
  document.addEventListener('focusout', event => {
    const root = event.target.closest('[data-combo]');
    if (root && !root.contains(event.relatedTarget)) settle(combo(root));
  });
  document.addEventListener('mousedown', event => {
    const root = event.target.closest('[data-combo]');
    if (!root) return;
    const c = combo(root), option = event.target.closest('[role="option"]');
    if (option) { event.preventDefault(); pick(c, option); return; }
    if (event.target.closest('[data-combo-toggle]')) {
      event.preventDefault();
      if (c.list.hidden) { c.input.focus(); open(c); } else shut(c);
    }
  });
  document.addEventListener('keydown', event => {
    const root = event.target.closest('[data-combo]');
    if (!root || !event.target.matches('[data-combo-input]')) return;
    const c = combo(root);
    const visible = [...c.list.querySelectorAll('[role="option"]')].filter(o => !o.hidden);
    const active = c.list.querySelector('.active');
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (c.list.hidden) open(c);
      const at = visible.indexOf(active), next = visible[event.key === 'ArrowDown' ? Math.min(visible.length - 1, at + 1) : Math.max(0, at - 1)];
      active?.classList.remove('active');
      if (next) { next.classList.add('active'); c.input.setAttribute('aria-activedescendant', next.id); next.scrollIntoView({ block: 'nearest' }); }
    } else if (event.key === 'Enter' && !c.list.hidden) {
      // Enter picks the highlighted choice, or the first match. It applies right away.
      const choice = active || visible[0];
      if (choice) { event.preventDefault(); pick(c, choice); }
    } else if (event.key === 'Escape' && !c.list.hidden) {
      event.preventDefault();
      settle(c);
    }
  });

  return {
    actions: {
      'audit-open': button => show(button.closest('tr.audit-row')),
      'audit-close': () => document.querySelector('#audit-drawer')?.close(),
      'audit-prev': () => step(-1),
      'audit-next': () => step(1),
      'audit-copy-id': () => current && clipboard(read(current).entity_id, 'Record ID copied.'),
      'audit-restore': async button => {
        const name = current ? read(current).record_name : '';
        await api('/api/admin/audit/' + encodeURIComponent(button.dataset.seq) + '/restore', 'POST', {});
        document.querySelector('#audit-drawer')?.close();
        notify(`Restored${name ? ' ' + name : ''}. It’s back where it was.`);
        await render();
      },
    },
  };
}
