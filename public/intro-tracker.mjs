// Overview page (/introductions): what is due today, then the introductions tracker (status filters,
// people grouped by company or client, a side panel with one person's timeline), then a small "at a glance" row.
import { btn, emptyState, field, formatDate, h, icon, link, select } from './ui.mjs';
import { mapButton } from './map-button.mjs';
import { introKinds, reportChoices } from './solution-model.mjs';
import { listTools } from './board-filters.mjs';

export const statuses = { followup:'Needs follow-up', bcc:'Moved to BCC', waiting:'Waiting', replied:'Replied', notstarted:'Not started', closed:'Closed' };
// Each status has one colour, defined in intro-tracker.css (.status-<key>) and used for its count, pill and row edge.
const tone = key => 'status-' + (key || 'total');
const day = 86400000;
let latest = null;

const pill = status => `<span class="intro-pill ${tone(status)}">${h(statuses[status])}</span>`;
const ago = days => days == null ? '' : days <= 0 ? 'today' : days + 'd ago';
const href = (query, changes) => {
  const next = new URLSearchParams(query);
  for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
  const text = next.toString();
  return '/introductions' + (text ? '?' + text : '');
};
const openKey = i => i.client_id + '~' + i.key;

function followUp(i, today, zone) {
  if (!i.due) return '<span class="muted no-date">No date</span>';
  const late = i.due < today, days = Math.round((Date.parse(today) - Date.parse(i.due)) / day);
  const label = i.due === today ? 'Today' : late ? `Overdue ${days}d` : formatDate(i.due + 'T12:00:00Z', 'UTC', { year: undefined });
  return `<span class="${late || i.due === today ? 'late' : ''}">${h(label)}</span>`;
}
function lastActivity(i) {
  if (!i.latest) return '<span class="muted">No activity yet</span>';
  const label = introKinds[i.latest.kind] || i.latest.kind;
  const note = i.latest.notes.split('\n')[0].trim();
  return `${h(note || label)}<small>${h(ago(i.idle_days))}${note ? ' · ' + h(label) : ''}</small>`;
}

function row(i, data, query, zone, open) {
  return `<div class="intro-line"><a class="intro-row ${tone(i.status)}${open ? ' selected' : ''}" href="${h(href(query, { open: openKey(i) }))}">
    <span class="intro-who"><b>${h(i.person || i.company)}</b>${i.title ? `<small>${h(i.title)}</small>` : ''}</span>
    <span class="intro-client">${h(i.client)}</span>${pill(i.status)}
    <span class="intro-last">${lastActivity(i)}</span>
    <span class="intro-due">${followUp(i, data.today, zone)}<small>${h(i.owner || 'Unassigned')}</small></span></a>${mapButton(i.client_id, i.client)}</div>`;
}

const unique = (rows, id, name) => [...new Map(rows.filter(r => id(r)).map(r => [String(id(r)), name(r)]))]
  .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));

// Advanced filters and Sort, using the names already shown on this page (column heads, Add introduction form).
function introTools(user, zone) {
  const localDay = at => at ? new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at)) : '';
  const lastDay = i => localDay(i.latest?.at);
  const group = 'Introductions';
  return listTools({ id: 'intro', ownerLabel: 'Everyone', sortNote: 'Rows are sorted inside each group.',
    fields: [
      { key: 'status', label: 'Status', group, type: 'pick', get: i => i.status, options: () => Object.entries(statuses).map(([id, name]) => ({ id, name })) },
      { key: 'client', label: 'Introduced to', group, type: 'pick', get: i => i.client_id, options: d => unique(d.intros, i => i.client_id, i => i.client) },
      { key: 'company', label: 'Company', group, type: 'pick', get: i => i.company, options: d => unique(d.intros, i => i.company, i => i.company) },
      { key: 'owner', label: 'Owner', group, type: 'owner', options: d => owners(d, user),
        match: (i, v) => v === 'unassigned' ? !i.owner_id : i.owner_id === (v === 'me' ? user.id : v) },
      { key: 'activity', label: 'Last activity', group, type: 'date', get: lastDay },
      { key: 'due', label: 'Follow-up date', group, type: 'date', get: i => i.due },
    ],
    sorts: [
      { key: 'person', label: 'Person', get: i => i.person || i.company, text: true },
      { key: 'client', label: 'Introduced to', get: i => i.client, text: true },
      { key: 'activity', label: 'Last activity', get: i => i.latest?.at || '' },
      { key: 'due', label: 'Follow-up date', get: i => i.due },
    ] });
}
const owners = (data, user) => [{ id: 'me', name: 'Mine' }, ...data.owners.filter(o => o.id !== user.id), { id: 'unassigned', name: 'Unassigned' }];

function groups(list, by) {
  const map = new Map();
  for (const i of list) {
    const name = (by === 'client' ? i.client : i.company) || 'No company recorded';
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(i);
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b));
}

function panel(i, data, query, user, zone) {
  const first = (i.person || '').split(/\s+/)[0] || 'there';
  const subject = `Following up: ${i.client} and ${i.company || i.person}`;
  const body = `Hi ${first},\n\nI wanted to check in on my introduction to ${i.client}. Is there anything I can do to help move things forward?\n\nBest,\n${user.name}`;
  const mail = `mailto:${encodeURIComponent(i.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return `<aside class="intro-panel" aria-label="${h(i.person || i.company)} introduction">
    <header><div><h2>${h(i.person || i.company)}</h2><small>${h([i.title, i.company].filter(Boolean).join(' · '))}</small></div>
      <a class="intro-close" href="${h(href(query, { open: '' }))}" aria-label="Close">${icon('close')}</a></header>
    <div class="intro-meta"><span>Introduced to <b>${h(i.client)}</b>${i.introduced_at ? ' on ' + h(formatDate(i.introduced_at, zone, { year: undefined })) : ''}</span>${pill(i.status)}</div>
    <div class="intro-next"><span>Next follow-up</span><b>${i.due ? followUp(i, data.today, zone) : 'Not set'}${i.owner ? ' · ' + h(i.owner) : ''}</b>
      ${btn(i.due ? 'Change' : 'Set', { action: 'intro-due', kind: 'quiet', data: `data-client="${h(i.client_id)}" data-key="${h(i.key)}" aria-label="${i.due ? 'Change' : 'Set'} follow-up date"` })}</div>
    ${i.next_action ? `<p class="intro-action">${icon('flag')}${h(i.next_action)}</p>` : ''}
    <h3>Updates</h3>
    ${i.events.length ? `<ol class="intro-timeline">${i.events.map((e, n) => `<li${n === 0 ? ' class="latest"' : ''}><b>${h(introKinds[e.kind] || e.kind)}</b>
      ${e.notes ? `<p>${h(e.notes)}</p>` : ''}<small>${h(formatDate(e.at, zone, { year: undefined }))} · ${h(e.author)}${e.reportable === false ? ' · Internal' : ''}</small>
      ${e.id ? btn('Edit', { action: 'intro-edit', kind: 'quiet', data: `data-client="${h(i.client_id)}" data-key="${h(i.key)}" data-event="${h(e.id)}" aria-label="Edit ${h(introKinds[e.kind] || e.kind)}"` }) : ''}</li>`).join('')}</ol>` : '<p class="muted">No updates logged yet.</p>'}
    <div class="intro-actions"><a class="button primary" href="${h(mail)}">${icon('mail')}Draft follow-up email</a>
      ${btn('Log update', { action: 'intro-log', data: `data-client="${h(i.client_id)}" data-key="${h(i.key)}"` })}</div>
    <a class="text-link" href="/clients/${h(i.client_id)}">Open ${h(i.client)} profile ${icon('arrow')}</a></aside>`;
}

const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * day).toISOString().slice(0, 10);
const shortDate = date => formatDate(date + 'T12:00:00Z', 'UTC', { year: undefined });
const stepName = key => key.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

// Everything with a follow-up date: open introductions, open deals and unfinished project milestones.
// `href` is where the item is handled; the Due today button and the Coming up name both go there.
function dueItems(data, board, projects, library) {
  const items = [];
  for (const i of data.intros) if (i.status !== 'closed' && i.due) items.push({ due: i.due, kind: 'Introduction', title: i.person || i.company,
    sub: [i.company, 'for ' + i.client].filter(Boolean).join(' · '), todo: i.next_action, owner: i.owner,
    href: href(new URLSearchParams(), { open: openKey(i) }), open: 'Open' });
  // Same rule as the Pipelines page's open-deal count: not signed, and in a live stage (not Won or Lost).
  const live = new Set((board?.stages || []).filter(st => !['signed', 'dead'].includes(st.id)).map(st => st.id));
  for (const d of board?.deals || []) if (!d.signed_at && live.has(d.stage) && d.details?.due) items.push({ due: d.details.due, kind: 'Deal', title: d.company,
    sub: d.title, todo: d.details.next_action, owner: d.owner, href: '/work/solutions/' + encodeURIComponent(d.id), open: 'Open deal' });
  const boardOf = key => (library || []).find(b => b.stage_ids?.includes(key))?.id;
  for (const p of projects || []) for (const [key, step] of Object.entries(p.steps || {})) if (step.due && step.status !== 'done')
    items.push({ due: step.due, kind: 'Milestone', title: p.name, sub: stepName(key), todo: step.notes, owner: p.owner,
      href: boardOf(key) ? '/projects?' + new URLSearchParams({ board: boardOf(key), client: p.id }) : '/projects', open: 'Open project' });
  return items.sort((a, b) => a.due.localeCompare(b.due));
}

// Milestones whose activity suggests they are done. A person confirms each one on its board.
function looksDone(library) {
  const boards = (library || []).filter(p => p.looks_done > 0);
  const total = boards.reduce((n, p) => n + p.looks_done, 0);
  if (!total) return null;
  const target = boards.length === 1 ? '/projects?board=' + encodeURIComponent(boards[0].id) : '/projects';
  return { kind: 'Milestones', title: total + (total === 1 ? ' milestone looks done' : ' milestones look done'), sub: boards.map(p => p.name).join(' · '),
    todo: total === 1 ? 'Confirm it' : 'Confirm them', owner: ' ', href: target, open: 'Review' };
}

// The next two weeks, day by day. The Today bar includes late items, so it matches the Due today count.
function twoWeeks(items, today) {
  const days = Array.from({ length: 14 }, (_, n) => addDays(today, n)), per = days.map((d, n) => items.filter(i => n === 0 ? i.due <= d : i.due === d).length), most = Math.max(1, ...per);
  // Bar heights are SVG attributes: the app's content security policy blocks inline style attributes.
  const bars = `<svg viewBox="0 0 140 60" preserveAspectRatio="none" aria-hidden="true">${per.map((n, i) => { const height = n ? Math.max(6, Math.round(n / most * 60)) : 2;
    return `<rect class="${i === 0 ? 'today' : ''}" x="${i * 10 + 1.5}" y="${60 - height}" width="7" height="${height}" rx="1.5"><title>${h(shortDate(days[i]))}: ${n} due</title></rect>`; }).join('')}</svg>
    <div class="ov-days">${days.map((d, i) => `<small>${i === 0 ? 'Today' : i % 2 === 0 ? Number(d.slice(8)) : ''}</small>`).join('')}</div>`;
  return `<div class="ov-bars" role="img" aria-label="${per.reduce((a, b) => a + b, 0)} items due in the next two weeks">${bars}</div>`;
}

// Due today: the table on the left, and everything else about dates (the two-week chart, what is coming up) beside it.
function dueToday(items, today, library) {
  const hint = looksDone(library);
  const now = [...(hint ? [hint] : []), ...items.filter(i => i.due <= today)], soon = items.filter(i => i.due > today && i.due < addDays(today, 14)).slice(0, 3);
  const when = i => i.due < today ? `<span class="ov-late">Overdue since ${h(shortDate(i.due))}</span>` : '';
  const next = soon.length ? `<h3>Coming up</h3><ul class="ov-next">${soon.map(i => `<li><span class="ov-date">${h(shortDate(i.due))}</span>${link(i.href, i.title)}</li>`).join('')}</ul>` : '';
  return `<section class="ov-section ov-due" aria-labelledby="ov-due-title"><div class="ov-head"><div class="ov-title"><h2 id="ov-due-title">Due today <span class="ov-count">${now.length}</span></h2>
    <p>Overdue and due today, across introductions, deals and milestones</p></div></div>
    <div class="ov-due-body"><div class="ov-due-main">
    ${now.length ? `<div class="ov-due-head" aria-hidden="true"><span>Type</span><span>Item</span><span>Next step</span><span>Owner</span><span></span></div>
      <ul>${now.map(i => `<li><span class="ov-kind kind-${i.kind.toLowerCase()}">${i.kind === 'Milestones' ? 'Milestone' : i.kind}</span><span class="ov-what"><b>${h(i.title)}</b><small>${h(i.sub || '')}</small></span>
      <span class="ov-todo">${h(i.todo || '')}${when(i)}</span><span class="ov-owner">${h(i.owner || 'Unassigned')}</span><a class="button" href="${h(i.href)}">${h(i.open)}</a></li>`).join('')}</ul>`
      : '<p class="ov-clear">Nothing is due today.</p>'}</div>
    <aside class="ov-soon" aria-label="Coming up"><h3>Next two weeks</h3>${twoWeeks(items, today)}${next}</aside></div></section>`;
}

// Open introductions and the share of each status, shown beside the Introductions title.
function statusMix(list) {
  const order = ['followup', 'waiting', 'replied', 'notstarted', 'bcc', 'closed'];
  const total = list.length, count = key => list.filter(i => i.status === key).length;
  let x = 0;
  // Widths are SVG attributes (the content security policy blocks inline styles); a 1-unit gap separates the parts.
  const parts = order.filter(count).map(key => { const w = count(key) / total * 100, part = `<rect class="${tone(key)}" x="${x.toFixed(2)}" y="0" width="${Math.max(w - 0.6, 0.4).toFixed(2)}" height="8"/>`; x += w; return part; }).join('');
  return `<div class="ov-mix"><span><b>${total - count('closed')}</b> open of ${total}</span>${total ? `<svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">${parts}</svg>` : ''}</div>`;
}

// Reference: where delivery and deals stand. Last on the page because nothing here needs doing today.
function glance(board, library) {
  if (!board && !library) return '';
  // Same numbers as the Project management page: each project's done and total milestones across clients.
  const progress = (library || []).map(p => `<div class="ov-progress"><span>${h(p.name)}</span><small>${p.done} of ${p.total}</small><progress max="${p.total || 1}" value="${p.done}" aria-label="${h(p.name)}: ${p.done} of ${p.total} milestones done"></progress></div>`).join('')
    || '<p class="muted">No projects yet.</p>';
  // A deal sits in the Won column once it is signed, whatever its stage says, the same as on the Pipelines board.
  const column = d => d.signed_at ? 'signed' : d.stage;
  const stages = (board?.stages || []).filter(s => s.id !== 'dead').map(s => `<li><span>${h(s.name)}</span><b>${board.deals.filter(d => column(d) === s.id).length}</b></li>`).join('');
  return `<section class="ov-section ov-glance" aria-labelledby="ov-glance-title"><div class="ov-head"><div class="ov-title"><h2 id="ov-glance-title">Projects and pipeline</h2>
    <p>Where delivery and deals stand</p></div></div><div class="ov-glance-grid">
    ${library ? `<div><h3>Project progress</h3>${progress}</div>` : ''}
    ${board ? `<div><h3>Deals by stage</h3><ul class="ov-stages">${stages}</ul></div>` : ''}</div></section>`;
}

export function introductionsPage(data, query, user, zone, { board = null, projects = null, library = null } = {}) {
  const tools = introTools(user, zone);
  const picked = query.getAll('status').filter(k => Object.hasOwn(statuses, k));
  const status = picked.length === 1 ? picked[0] : '';
  const group = query.get('group') === 'client' ? 'client' : 'company';
  const q = (query.get('q') || '').trim().toLowerCase();
  const textMatch = i => !q || [i.person, i.company, i.client, i.title].join(' ').toLowerCase().includes(q);
  // The status tiles count everything that passes the other filters, so each tile shows what clicking it would list.
  const others = new URLSearchParams(query);
  others.delete('status');
  const scoped = tools.applyFilters(data.intros.filter(textMatch), others);
  const shown = tools.applySort(scoped.filter(i => !picked.length || picked.includes(i.status)), query);
  const count = key => scoped.filter(i => i.status === key).length;
  const tiles = `<nav class="intro-tiles" aria-label="Filter by status">${[['', 'Total', scoped.length], ...Object.entries(statuses).map(([k, v]) => [k, v, count(k)])]
    .map(([k, label, n]) => `<a class="intro-tile ${tone(k)}" href="${h(href(query, { status: k, open: '' }))}"${(k ? status === k : !picked.length) ? ' aria-current="true"' : ''}><b>${n}</b><span>${h(k ? label : 'All')}</span></a>`).join('')}</nav>`;
  const ownerChoices = [{ id: '', name: 'Everyone' }, ...owners(data, user)].map(o => ({ ...o, name: 'Owner: ' + o.name }));
  const filters = `<form class="intro-filters" data-form="list-search" data-live-search role="search">
    <label class="intro-search">${icon('search')}<input type="search" name="q" value="${h(query.get('q') || '')}" placeholder="Search person, company or client" aria-label="Search" autocomplete="off"></label>
    ${select('Group by', 'group', [{ id: 'company', name: 'Group by company' }, { id: 'client', name: 'Group by client' }], group)}
    ${select('Owner', 'owner', ownerChoices, query.get('owner') || '')}${tools.toolButtons(query, data)}</form>
    ${tools.filterChips(query, data, '/introductions')}`;
  const head = `<div class="intro-line intro-line-head" aria-hidden="true"><div class="intro-row intro-head"><span>Person</span><span>Introduced to</span><span>Status</span><span>Last activity</span><span>Follow-up</span></div><span class="map-spacer"></span></div>`;
  const opened = data.intros.find(i => openKey(i) === query.get('open'));
  // Each company (or client) is its own card under one shared row of column labels. The group name sits in the Person column
  // (same grid as the rows), with a tag saying whether it is the company or the client, so it never runs into Introduced to.
  const list = groups(shown, group).map(([name, items]) => `<section class="intro-group"><header><div class="intro-group-cols"><span class="intro-group-who">
    <span class="intro-group-kind">${group === 'client' ? 'Introduced to' : 'Company'}</span><b>${h(name)}</b></span></div>
    <small>${items.length} ${items.length === 1 ? 'intro' : 'intros'}</small></header>
    ${items.map(i => row(i, data, query, zone, opened === i)).join('')}</section>`).join('');
  latest = data;
  const items = dueItems(data, board, projects, library);
  return `<div class="intro-page"><header class="intro-title"><div><span>Solutions</span><h1>Overview</h1></div>
    ${btn('Add introduction', { action: 'intro-add', kind: 'primary', glyph: 'plus' })}</header>
    <div class="ov-sheet">${dueToday(items, data.today, library)}
    <section class="ov-section ov-intros" aria-labelledby="ov-intros-title"><div class="ov-head"><div class="ov-title"><h2 id="ov-intros-title">Introductions</h2>
    <p>Everyone introduced to a client, grouped by ${group === 'client' ? 'client' : 'company'}</p></div>${statusMix(data.intros)}</div><div class="ov-toolbar">${tiles}${filters}</div>
    ${list ? `<div class="intro-colhead">${head}</div>${list}` : emptyState('No matching introductions.', data.intros.length ? 'Try another filter.' : 'Introductions appear here once a target on a client’s map moves past Identified.')}</section>
    ${glance(board, library)}</div></div>
    ${opened ? panel(opened, data, query, user, zone) : ''}${tools.filterDrawer(query, data)}${tools.sortMenu(query)}`;
}

const teamOptions = (client, selected = '') => (client?.team || []).map(u =>
  `<option value="${h(u.id)}"${u.id === selected ? ' selected' : ''}>${h(u.name)}</option>`).join('');

// "Add introduction": creates the person on the chosen client's Introduction map and, when the email already went out, logs it.
export function introController({ api, render, showDialog, notify, getZone }) {
  const connection = async (client, key) => {
    const node = (await api('/api/clients/' + encodeURIComponent(client) + '/workspace')).connections.find(n => n.key === key);
    if (!node) throw new Error('This introduction is no longer on the map. Refresh the page.');
    return node;
  };
  const actions = {
    'intro-due': async b => {
      const { client, key } = b.dataset, node = await connection(client, key);
      showDialog('Follow-up date · ' + (node.contact_name || node.person || node.company), `<form class="stack" data-form="intro-due">
        <input type="hidden" name="client" value="${h(client)}"><input type="hidden" name="key" value="${h(key)}"><input type="hidden" name="version" value="${h(node.version || 0)}">
        ${field('Follow-up date', 'due', node.due || '', { type: 'date' })}<p class="quiet">Leave it empty to clear the date.</p>
        ${btn('Save date', { type: 'submit', kind: 'primary' })}</form>`);
    },
    'intro-add': async () => {
      const data = latest || await api('/api/introductions');
      if (!data.clients.length) throw new Error('Add a client first.');
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: getZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      const due = new Date(Date.parse(today + 'T12:00:00Z') + 2 * day).toISOString().slice(0, 10);
      showDialog('Add introduction', `<form class="stack" data-form="intro-add"><input type="hidden" name="source_key" value="${crypto.randomUUID()}">
        ${field('Person', 'person', '', { required: true, max: 150 })}${field('Company', 'company', '', { max: 180 })}
        ${field('Email (optional)', 'email', '', { type: 'email', max: 254 })}
        ${select('Introduced to', 'client_id', data.clients.map(c => ({ id: c.id, name: c.name })), '', 'Choose a client', true)}
        <label class="field"><span>Owner</span><select name="owner_id" aria-label="Owner"><option value="">Unassigned</option></select></label>
        ${select('Has the introduction email been sent?', 'sent', [{ id: 'yes', name: 'Yes, already sent' }, { id: 'no', name: 'Not yet' }], '', 'Choose one', true)}
        <div class="stack" data-when-sent hidden>${field('Date sent', 'sent_on', today, { type: 'date', required: true })}
        ${select('Show in the client’s weekly update?', 'reportable', reportChoices, '', 'Choose one', true)}</div>
        ${field('Follow-up date', 'due', due, { type: 'date', required: true })}
        ${btn('Add introduction', { type: 'submit', kind: 'primary' })}</form>`);
      sentFields(document.querySelector('#dialog [data-form="intro-add"]'));
    },
  };
  const forms = {
    // Saves through the same connection save as the map's "Follow-up date" field, so the map and this panel stay one record.
    'intro-due': async (f, v) => {
      const { client, key, version, due } = Object.fromEntries(v);
      const node = await connection(client, key);
      await api('/api/clients/' + encodeURIComponent(client) + '/connections', 'PUT', {
        version: Number(version), key: node.key, company: node.company || '', person: node.person || '', contact_name: node.contact_name || node.person || '',
        title: node.title || '', email: node.email || '', origin: node.origin || '', category: node.category, health: node.health, stage: node.stage,
        owner_id: node.owner_id || '', next_action: node.next_action || '', notes: node.notes || '', due,
      });
      document.querySelector('#dialog').close();
      await render();
      notify(due ? 'Follow-up date saved.' : 'Follow-up date cleared.');
    },
    'intro-add': async (f, v) => {
      const d = Object.fromEntries(v);
      d.sent = d.sent === 'yes';
      if (d.sent) d.reportable = d.reportable === 'yes';
      await api('/api/introductions', 'POST', d);
      document.querySelector('#dialog').close();
      await render();
      notify('Introduction added.');
    },
  };
  // The sent date and the weekly update question only apply once the email went out. A disabled field is neither required nor sent.
  const sentFields = form => {
    const group = form.querySelector('[data-when-sent]'), on = form.elements.sent.value === 'yes';
    group.hidden = !on;
    for (const input of group.querySelectorAll('input,select')) input.disabled = !on;
  };
  document.addEventListener('change', e => { if (e.target.matches('[data-form="intro-add"] [name="sent"]')) sentFields(e.target.form); });
  // Only the chosen client's team can own its introductions, so the owner list follows the client.
  document.addEventListener('change', e => {
    if (!e.target.matches('[data-form="intro-add"] [name="client_id"]')) return;
    const client = latest?.clients.find(c => c.id === e.target.value);
    e.target.form.elements.owner_id.innerHTML = '<option value="">Unassigned</option>' + teamOptions(client);
  });
  return { actions, forms };
}
