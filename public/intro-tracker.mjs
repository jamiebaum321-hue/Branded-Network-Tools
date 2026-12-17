// Introductions tracker page: a summary, what needs the signed-in person, then one section per client
// with introductions grouped by the company the client was introduced to.
import { badge, btn, emptyState, formatDate, h, hero, icon, link, metricStrip, select } from './ui.mjs';
import { groups, introKinds, relationshipStages } from './solution-model.mjs';

const stageTone = { identified:'neutral', planning:'blue', contacted:'amber', introduced:'violet', followup:'amber', closed:'green' };
const views = { all:'All introductions', action:'Needs action', moved:'Moved this week' };
const needsAction = i => i.stage !== 'closed' && (i.needs_followup || i.overdue || i.bcc);

function flags(i) {
  return [
    i.bcc ? badge('Moved to BCC · check in', 'red', 'flag') : '',
    i.overdue ? badge('Overdue', 'red', 'clock') : '',
    i.unanswered ? badge('Awaiting reply', 'amber', 'mail') : '',
    i.moved ? badge('Moved this week', 'blue', 'arrow') : '',
  ].join('');
}

function latest(i, zone) {
  if (!i.latest) return `<span class="muted">Status set to ${h(relationshipStages[i.stage] || i.stage)}</span>`;
  const e = i.latest;
  return `<strong>${h(introKinds[e.kind] || e.kind)}</strong><small>${h(formatDate(e.at, zone))} · ${h(e.author)}</small>${e.notes ? `<p class="intro-note">${h(e.notes)}</p>` : ''}`;
}

function row(i, client, zone) {
  const name = i.person || i.company;
  return `<tr${needsAction(i) ? ' class="needs-action"' : ''}><td><strong>${h(name)}</strong>${i.title ? `<small>${h(i.title)}</small>` : ''}</td>
    <td>${badge(relationshipStages[i.stage] || i.stage, stageTone[i.stage] || 'neutral')}<div class="intro-flags">${flags(i)}</div></td>
    <td>${latest(i, zone)}</td>
    <td>${h(i.next_action || '—')}${i.due ? `<small>Due ${h(i.due)}</small>` : ''}</td>
    <td>${h(i.owner || 'Unassigned')}</td>
    <td>${btn('Log activity', { action:'intro-log', data:`data-client="${h(client.id)}" data-key="${h(i.key)}"` })}</td></tr>`;
}

function companyGroups(client, intros, zone) {
  const byCompany = new Map();
  for (const i of intros) {
    const company = i.company || 'No company recorded';
    if (!byCompany.has(company)) byCompany.set(company, []);
    byCompany.get(company).push(i);
  }
  return [...byCompany].sort(([a], [b]) => a.localeCompare(b)).map(([company, list]) =>
    `<tbody class="intro-company"><tr class="company-row"><th colspan="6" scope="rowgroup">${icon('building')}${h(company)}
      <small>${h(groups[list[0].category] || '')} · ${list.length} ${list.length === 1 ? 'contact' : 'contacts'}</small></th></tr>
      ${list.map(i => row(i, client, zone)).join('')}</tbody>`).join('');
}

const table = body => `<div class="tracking-table"><table class="intro-table"><thead><tr><th>Contact</th><th>Status</th><th>Latest update</th>
  <th>Next action</th><th>Branded owner</th><th></th></tr></thead>${body}</table></div>`;

function needsYou(data, user, zone) {
  const mine = data.clients.flatMap(c => c.intros.filter(i => i.owner_id === user.id && needsAction(i)).map(i => ({ ...i, client: c })));
  const unassigned = data.clients.reduce((n, c) => n + c.intros.filter(i => !i.owner_id && needsAction(i)).length, 0);
  const items = mine.sort((a, b) => Number(b.bcc) - Number(a.bcc) || Number(b.overdue) - Number(a.overdue) || (a.due || '9').localeCompare(b.due || '9'));
  return `<section class="panel intro-needs-you"><div class="section-toolbar"><h2>Needs you · ${items.length}</h2>
    ${unassigned ? `<a class="text-link" href="/introductions?owner=unassigned&amp;view=action">${unassigned} unassigned ${unassigned === 1 ? 'introduction needs' : 'introductions need'} an owner</a>` : ''}</div>
    ${items.length ? `<ul class="needs-list">${items.map(i => `<li><div><strong>${h(i.client.name)} → ${h(i.company || i.person)}</strong>
      ${i.company && i.person ? `<small>${h(i.person)}</small>` : ''}</div><div class="intro-flags">${flags(i)}${!i.bcc && !i.overdue && !i.unanswered ? badge('Follow up', 'amber', 'flag') : ''}</div>
      <span>${h(i.next_action || (i.bcc ? 'Check in with both sides' : 'Decide the next step'))}${i.due ? `<small>Due ${h(i.due)}</small>` : ''}</span>
      ${btn('Log activity', { action:'intro-log', data:`data-client="${h(i.client.id)}" data-key="${h(i.key)}"` })}</li>`).join('')}</ul>`
      : '<p class="muted">Nothing is waiting on you. Introductions you own appear here when they need a reply, a check-in or are past due.</p>'}</section>`;
}

export function introductionsPage(data, query, user, zone) {
  const view = Object.hasOwn(views, query.get('view')) ? query.get('view') : 'all';
  const owner = query.get('owner') || '';
  const all = data.clients.flatMap(c => c.intros);
  const ownerMatch = i => !owner || (owner === 'unassigned' ? !i.owner_id : i.owner_id === owner);
  const viewMatch = i => view === 'action' ? needsAction(i) : view === 'moved' ? i.moved : true;
  const active = all.filter(i => i.stage !== 'closed');
  const summary = metricStrip([
    ['Introductions', all.length, 'Every target that has moved past Identified, across your clients'],
    ['Active', active.length, 'Not closed'],
    ['Awaiting reply', all.filter(i => i.unanswered).length],
    ['Needs action', all.filter(needsAction).length, 'Awaiting reply, follow-up due, overdue or moved to BCC'],
    ['Moved to BCC', all.filter(i => i.bcc).length, 'Branded was moved to BCC and nobody has checked in since'],
    ['Moved this week', all.filter(i => i.moved).length, `Activity logged or status changed in the last ${data.moved_days} days`],
  ], 'Introductions summary', 'intro-metrics');
  const owners = [{ id:'', name:'Everyone' }, ...data.owners, { id:'unassigned', name:'Unassigned' }];
  const filters = `<form class="intro-filters" data-form="filter"><input type="hidden" name="view" value="${h(view === 'all' ? '' : view)}">
    ${select('Branded owner', 'owner', owners, owner)}${btn('Apply', { type:'submit' })}</form>
    <nav class="tracking-filters" aria-label="Show">${Object.entries(views).map(([k, v]) =>
      `<a href="/introductions?${new URLSearchParams({ ...(owner ? { owner } : {}), ...(k === 'all' ? {} : { view:k }) })}"${view === k ? ' aria-current="page"' : ''}>${h(v)}</a>`).join('')}</nav>`;
  const sections = data.clients.map(c => {
    const shown = c.intros.filter(i => ownerMatch(i) && viewMatch(i));
    if (!shown.length && (owner || view !== 'all')) return '';
    const counts = c.intros.length ? [
      `${c.intros.filter(i => i.stage !== 'closed').length} active`,
      `${c.intros.filter(i => i.unanswered).length} awaiting reply`,
      `${c.intros.filter(needsAction).length} need action`,
      c.not_started ? `${c.not_started} not started yet` : '',
    ].filter(Boolean).join(' · ') : 'No introductions yet' + (c.not_started ? ` · ${c.not_started} targets not started` : '');
    // Clients with nothing to show stay folded so the ones with introductions are easy to scan.
    return `<details class="panel intro-client"${shown.length ? ' open' : ''}><summary><div class="intro-client-head"><h2>${h(c.name)}</h2>
      <small>Client owner: ${h(c.owner)} · ${h(counts)}</small></div>${link('/clients/' + c.id + '?tab=map', 'Open map', 'network')}</summary>
      ${shown.length ? table(companyGroups(c, shown, zone)) : '<p class="muted">No introductions yet. Targets on the map show here once their status moves past Identified or activity is logged.</p>'}</details>`;
  }).join('');
  return `${hero('Introductions', 'Every introduction across your clients: what needs you, what moved, and where each one stands.')}
    ${summary}${needsYou(data, user, zone)}<div class="intro-toolbar">${filters}</div>
    ${sections || emptyState('No matching introductions.', data.clients.length ? 'Try another filter.' : 'Add a client to start tracking introductions.')}`;
}
