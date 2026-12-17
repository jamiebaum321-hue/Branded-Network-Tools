// Introductions tracker page: counts that filter the list, people grouped by company (or client),
// and a side panel with one person's update timeline.
import { btn, emptyState, formatDate, h, icon, select } from './ui.mjs';
import { introKinds } from './solution-model.mjs';

export const statuses = { followup:'Needs follow-up', bcc:'Moved to BCC', waiting:'Waiting', replied:'Replied', closed:'Closed' };
const tones = { followup:'red', bcc:'violet', waiting:'amber', replied:'green', closed:'neutral' };
const day = 86400000;

const pill = status => `<span class="intro-pill ${tones[status]}">${h(statuses[status])}</span>`;
const ago = days => days == null ? '' : days <= 0 ? 'today' : days + 'd ago';
const href = (query, changes) => {
  const next = new URLSearchParams(query);
  for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
  const text = next.toString();
  return '/introductions' + (text ? '?' + text : '');
};
const openKey = i => i.client_id + '~' + i.key;

function followUp(i, today, zone) {
  if (!i.due) return '<span class="muted">—</span>';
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
  return `<a class="intro-row${open ? ' selected' : ''}${['followup','bcc'].includes(i.status) ? ' urgent' : ''}" href="${h(href(query, { open: openKey(i) }))}">
    <span class="intro-who"><b>${h(i.person || i.company)}</b>${i.title ? `<small>${h(i.title)}</small>` : ''}</span>
    <span class="intro-client">${h(i.client)}</span>${pill(i.status)}
    <span class="intro-last">${lastActivity(i)}</span>
    <span class="intro-due">${followUp(i, data.today, zone)}<small>${h(i.owner || 'Unassigned')}</small></span></a>`;
}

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
    <div class="intro-meta"><span>Introduced <b>${h(i.client)}</b>${i.introduced_at ? ' on ' + h(formatDate(i.introduced_at, zone, { year: undefined })) : ''}</span>${pill(i.status)}</div>
    <div class="intro-next"><span>Next follow-up</span><b>${i.due ? followUp(i, data.today, zone) : 'Not set'}${i.owner ? ' · ' + h(i.owner) : ''}</b></div>
    ${i.next_action ? `<p class="intro-action">${icon('flag')}${h(i.next_action)}</p>` : ''}
    <h3>Updates</h3>
    ${i.events.length ? `<ol class="intro-timeline">${i.events.map((e, n) => `<li${n === 0 ? ' class="latest"' : ''}><b>${h(introKinds[e.kind] || e.kind)}</b>
      ${e.notes ? `<p>${h(e.notes)}</p>` : ''}<small>${h(formatDate(e.at, zone, { year: undefined }))} · ${h(e.author)}</small></li>`).join('')}</ol>` : '<p class="muted">No updates logged yet.</p>'}
    <div class="intro-actions"><a class="button primary" href="${h(mail)}">${icon('mail')}Draft follow-up email</a>
      ${btn('Log update', { action: 'intro-log', data: `data-client="${h(i.client_id)}" data-key="${h(i.key)}"` })}</div>
    <a class="text-link" href="/clients/${h(i.client_id)}">Open ${h(i.client)} profile ${icon('arrow')}</a></aside>`;
}

export function introductionsPage(data, query, user, zone) {
  const status = Object.hasOwn(statuses, query.get('status')) ? query.get('status') : '';
  const group = query.get('group') === 'client' ? 'client' : 'company';
  const owner = query.get('owner') || '', q = (query.get('q') || '').trim().toLowerCase();
  const ownerMatch = i => !owner || (owner === 'unassigned' ? !i.owner_id : i.owner_id === (owner === 'me' ? user.id : owner));
  const textMatch = i => !q || [i.person, i.company, i.client, i.title].join(' ').toLowerCase().includes(q);
  const scoped = data.intros.filter(i => ownerMatch(i) && textMatch(i));
  const shown = scoped.filter(i => !status || i.status === status);
  const count = key => scoped.filter(i => i.status === key).length;
  const tiles = `<nav class="intro-tiles" aria-label="Filter by status">${[['', 'Total', scoped.length], ...Object.entries(statuses).map(([k, v]) => [k, v, count(k)])]
    .map(([k, label, n]) => `<a class="intro-tile ${tones[k] || ''}" href="${h(href(query, { status: k, open: '' }))}"${status === k ? ' aria-current="true"' : ''}><b>${n}</b><span>${h(label)}</span></a>`).join('')}</nav>`;
  const owners = [{ id: '', name: 'Everyone' }, { id: 'me', name: 'Mine' }, ...data.owners.filter(o => o.id !== user.id), { id: 'unassigned', name: 'Unassigned' }]
    .map(o => ({ ...o, name: 'Owner: ' + o.name }));
  const filters = `<form class="intro-filters" data-form="filter">${status ? `<input type="hidden" name="status" value="${h(status)}">` : ''}
    <label class="intro-search">${icon('search')}<input type="search" name="q" value="${h(query.get('q') || '')}" placeholder="Search person, company or client" aria-label="Search"></label>
    ${select('Group by', 'group', [{ id: 'company', name: 'Group by company' }, { id: 'client', name: 'Group by client' }], group)}
    ${select('Owner', 'owner', owners, owner)}${btn('Apply', { type: 'submit' })}</form>`;
  const head = `<div class="intro-row intro-head" aria-hidden="true"><span>Person</span><span>Client</span><span>Status</span><span>Last activity</span><span>Follow-up</span></div>`;
  const opened = data.intros.find(i => openKey(i) === query.get('open'));
  const list = groups(shown, group).map(([name, items]) => `<section class="intro-group"><header>${icon(group === 'client' ? 'team' : 'building')}<b>${h(name)}</b>
    <small>${items.length} ${items.length === 1 ? 'intro' : 'intros'}</small></header>${head}
    ${items.map(i => row(i, data, query, zone, opened === i)).join('')}</section>`).join('');
  return `<div class="intro-page"><header class="intro-title"><span>Solutions</span><h1>Introductions Summary</h1></header>${tiles}${filters}
    ${list || emptyState('No matching introductions.', data.intros.length ? 'Try another filter.' : 'Introductions appear here once a target on a client’s map moves past Identified.')}</div>
    ${opened ? panel(opened, data, query, user, zone) : ''}`;
}
