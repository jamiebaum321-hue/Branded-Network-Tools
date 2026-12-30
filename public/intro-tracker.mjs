// Overview page (/overview): four key numbers, what needs doing today and what is coming up, recent replies
// nobody has scheduled, then projects and deals. "View all introductions" (or any filter in the address) swaps the
// replies for the full table with its filters, in the same place. A side panel shows one person's timeline.
import { engagementPath, pipelinesPath } from './addresses.mjs';
import { btn, emptyState, field, formatDate, h, icon, initials, link, overdue, pageHead, select, stageClass, stageDot } from './ui.mjs';
import { mapButton } from './map-button.mjs';
import { introKinds, reportChoices } from './solution-model.mjs';
import { listTools } from './board-filters.mjs';
import { hasValue, moneyCard, moneyText, pipelineSummary, sumMoney, firstYearValue } from './sales-summary.mjs';

export const statuses = { followup:'Needs follow-up', bcc:'Moved to BCC', waiting:'Waiting', replied:'Replied', notstarted:'Not started', closed:'Closed' };
// Each status has one dot colour, defined in calm.css (.status-<key>) and used in its filter and pill.
const tone = key => 'status-' + (key || 'total');
const day = 86400000;
let latest = null, latestBoard = null;

const dash = '<span class="ov-quiet">—</span>';
const pill = status => `<span class="intro-pill ${tone(status)}"><i aria-hidden="true"></i>${h(statuses[status])}</span>`;
const ago = days => days == null ? '' : days <= 0 ? 'today' : days + 'd ago';
const href = (query, changes) => {
  const next = new URLSearchParams(query);
  for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
  const text = next.toString();
  return '/overview' + (text ? '?' + text : '');
};
const openKey = i => i.client_id + '~' + i.key;

function followUp(i, today) {
  if (!i.due) return dash;
  const late = i.due < today;
  const label = i.due === today ? 'Today' : late ? overdue(i.due, today) : shortDate(i.due);
  return `<span${late ? ` class="late" title="Due ${h(shortDate(i.due))}"` : ''}>${h(label)}</span>`;
}
function lastActivity(i) {
  if (!i.latest) return dash;
  const label = introKinds[i.latest.kind] || i.latest.kind;
  const note = i.latest.notes.split('\n')[0].trim();
  return `<span title="${h(note || label)}">${h(note || label)}</span><small>${h(ago(i.idle_days))}</small>`;
}

// One table row. In a group the shared name is already in the group's own line, so its cell stays empty on screen.
function row(i, data, query, user, open, grouped = '') {
  const shared = (name, text) => grouped === name ? `<span class="visually-hidden">${h(text)}</span>` : h(text) || dash;
  return `<div class="intro-line"><a class="intro-row${open ? ' selected' : ''}" href="${h(href(query, { open: openKey(i) }))}">
    <span class="intro-who"><b>${h(i.person || i.company)}</b>${i.title ? `<small>${h(i.title)}</small>` : ''}</span>
    <span class="intro-company">${shared('company', i.company)}</span>
    <span class="intro-client">${shared('client', i.client)}</span><span class="intro-status">${pill(i.status)}</span>
    <span class="intro-last">${lastActivity(i)}</span>
    <span class="intro-due">${followUp(i, data.today)}</span>
    <span class="intro-owner">${i.owner ? h(i.owner_id === user.id ? 'You' : i.owner) : '<span class="ov-quiet">Unassigned</span>'}</span></a>${mapButton(i.client_id, i.client)}</div>`;
}

const unique = (rows, id, name) => [...new Map(rows.filter(r => id(r)).map(r => [String(id(r)), name(r)]))]
  .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));

// Advanced filters and Sort, using the names already shown on this page (column heads, Add introduction form).
function introTools(user, zone) {
  const localDay = at => at ? new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at)) : '';
  const lastDay = i => localDay(i.latest?.at);
  const group = 'Introductions';
  return listTools({ id: 'intro', sortNote: 'Rows are sorted inside each group.',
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
  return map;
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
    <div class="intro-next"><span>Next follow-up</span><b>${i.due ? followUp(i, data.today) : 'Not set'}${i.owner ? ' · ' + h(i.owner_id === user.id ? 'You' : i.owner) : ''}</b>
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

// "Copper Kettle Group → Northline": who the person is with, then the client they were introduced to.
const introSub = i => i.person && i.company ? i.company + ' → ' + i.client : 'For ' + i.client;
// An introduction is clear from its arrow; deals and project steps name themselves.
const under = i => i.kind === 'Introduction' ? i.sub : [i.kind === 'Steps' ? 'Project step' : i.kind, i.sub].filter(Boolean).join(' · ');
const hover = i => [under(i), i.todo].filter(Boolean).join('\n');
// "Add next step" opens the edit popup that already exists for the item, at its Next action field.
const addStep = i => `data-action="sol-connection" data-client="${h(i.client_id)}" data-key="${h(i.key)}" data-focus="next_action"`;

const dealStep = d => `data-action="ws-edit" data-id="${h(d.id)}" data-focus="next_action"`;

const isOpenStage = s => !['signed', 'dead'].includes(s.id);
// Same rule as the Pipelines page's open-deal count: not signed, and in a live stage (not Won or Lost).
const openDeals = board => { const live = new Set((board?.stages || []).filter(isOpenStage).map(s => s.id));
  return (board?.deals || []).filter(d => !d.signed_at && live.has(d.stage)); };

// Everything with a follow-up date: open introductions, open deals and unfinished project steps.
// `href` is where the item is handled; the rows in Today and Coming up both go there.
function dueItems(data, board, projects, library) {
  const items = [];
  for (const i of data.intros) if (i.status !== 'closed' && i.due) items.push({ due: i.due, kind: 'Introduction', title: i.person || i.company,
    sub: introSub(i), client: i.client, todo: i.next_action, owner: i.owner, owner_id: i.owner_id, add: addStep(i), key: openKey(i),
    href: href(new URLSearchParams(), { open: openKey(i) }) });
  for (const d of openDeals(board)) if (d.details?.due) items.push({ due: d.details.due, kind: 'Deal', title: d.company,
    sub: d.title, client: d.company, todo: d.details.next_action, owner: d.owner, owner_id: d.owner_id,
    add: dealStep(d), href: engagementPath('solutions', d.id) });
  const boardOf = key => (library || []).find(b => b.stage_ids?.includes(key))?.id;
  for (const p of projects || []) for (const [key, step] of Object.entries(p.steps || {})) if (step.due && step.status !== 'done')
    // A step is its own next step, so its name stands in when nobody has written a note.
    items.push({ due: step.due, kind: 'Project step', title: p.name, sub: step.notes ? stepName(key) : '', client: p.name, todo: step.notes || stepName(key), owner: p.owner, owner_id: p.owner_id,
      href: boardOf(key) ? '/projects?' + new URLSearchParams({ board: boardOf(key), client: p.id }) : '/projects' });
  return items.sort((a, b) => a.due.localeCompare(b.due));
}

// Project steps whose activity suggests they are done. A person confirms each one on its board.
function looksDone(library) {
  const boards = (library || []).filter(p => p.looks_done > 0);
  const total = boards.reduce((n, p) => n + p.looks_done, 0);
  if (!total) return null;
  const target = boards.length === 1 ? '/projects?board=' + encodeURIComponent(boards[0].id) : '/projects';
  return { kind: 'Steps', title: total + (total === 1 ? ' step looks done' : ' steps look done'), sub: boards.map(p => p.name).join(' · '),
    todo: total === 1 ? 'Confirm it' : 'Confirm them', href: target };
}

const listed = 6;
const card = (cls, id, title, count, body, action = '') => `<section class="ov-card ${cls}" id="${cls}" aria-labelledby="${id}"><header><h2 id="${id}">${title}${count == null ? '' : ` <span class="ov-count">${count}</span>`}</h2>${action}</header>${body}</section>`;
// Long lists show the first few rows and fold the rest, so the page stays a summary. One extra row just shows.
const folded = (rows, cls) => {
  const first = rows.length > listed + 1 ? listed : rows.length, rest = rows.slice(first);
  return `<ul class="${cls}">${rows.slice(0, first).join('')}</ul>${rest.length ? `<details class="ov-more"><summary class="disclosure">Show ${rest.length} more</summary><ul class="${cls}">${rest.join('')}</ul></details>` : ''}`;
};

const dueNow = (items, today, library) => {
  const hint = looksDone(library);
  return [...items.filter(i => i.due <= today), ...(hint ? [hint] : [])];
};

// Small initials: a square tile for the client and a circle for a teammate who owns the item, dashed when nobody does.
// Your own items have no circle. The names are on hover and for screen readers.
const clientMark = i => `<span class="ov-client" ${i.client ? `title="${h(i.client)}"` : ''} aria-hidden="true">${i.client ? h(initials(i.client)) : icon('check')}</span>`;
const ownerMark = (i, user) => { const label = !i.due || i.owner_id === user.id ? '' : i.owner ? 'Owner: ' + i.owner : 'Unassigned';
  return label ? `<span class="ov-owner${i.owner ? '' : ' is-open'}" title="${h(label)}"><span aria-hidden="true">${i.owner ? h(initials(i.owner)) : ''}</span><span class="visually-hidden">${h(label)}</span></span>` : '<span class="ov-owner"></span>'; };

// One line of a list. The title is the link and stretches over the whole line, with the full text on hover; "Add next step" sits above it.
const line = (i, { when, late = '', body = '', mark = '', owner = '' }) => `<li class="ov-item">${mark}<a class="ov-what" href="${h(i.href)}" title="${h(hover(i))}"><b>${h(i.title)}</b><small>${h(under(i))}</small></a>
      ${body}${owner}<span class="ov-when${late ? ' ov-late' : ''}"${late ? ` title="${h(late)}"` : ''}>${h(when)}</span>${icon('chevron')}</li>`;

// Overdue first, then due today, in one list. The owner shows only when it is somebody else.
function needsYou(now, today, user) {
  const rows = now.map(i => {
    const late = i.due && i.due < today, owner = !i.due || i.owner_id === user.id ? '' : i.owner || 'Unassigned';
    const todo = i.todo ? `<span>${h(i.todo)}</span>` : i.add ? `<button type="button" class="ov-add" ${i.add} aria-label="Add next step for ${h(i.title)}">Add next step</button>` : '';
    return line(i, { when: late ? overdue(i.due, today) : i.due ? 'Today' : 'To confirm', late: late ? 'Due ' + shortDate(i.due) : '', mark: clientMark(i), owner: ownerMark(i, user),
      body: `<span class="ov-todo">${todo}${owner ? `<small>${h(owner)}</small>` : ''}</span>` });
  });
  return card('ov-due', 'ov-due-title', 'Today', now.length, rows.length ? folded(rows, 'ov-items ov-marked') : '<p class="ov-clear">Nothing is overdue or due today.</p>');
}

// The next 14 days as a dated list.
const upcoming = (items, today) => items.filter(i => i.due > today && i.due <= addDays(today, 14));
// An empty list is one line with something useful to do, not an empty card.
const slim = (cls, id, title, text, actions) => `<section class="ov-card ov-slim ${cls}" id="${cls}" aria-labelledby="${id}"><h2 id="${id}">${title}</h2><p>${text}</p>${actions}</section>`;
function comingUp(soon, user, canAdd) {
  if (!soon.length) return slim('ov-soon', 'ov-soon-title', 'Coming up', 'Nothing due in the next 14 days.', canAdd ? btn('Add next step', { action: 'intro-next' }) : '');
  const rows = soon.map(i => `<li class="ov-item"><time datetime="${h(i.due)}">${h(shortDate(i.due))}</time>${clientMark(i)}<a class="ov-what" href="${h(i.href)}" title="${h(hover(i))}"><b>${h(i.title)}</b><small>${h(i.kind === 'Introduction' ? i.sub : [i.kind, i.todo].filter(Boolean).join(' · '))}</small></a>${ownerMark(i, user)}${icon('chevron')}</li>`);
  return card('ov-soon', 'ov-soon-title', 'Coming up', soon.length, folded(rows, 'ov-items ov-next'));
}

// People whose latest update is a reply from the last 14 days and who are in neither list above, so a reply that nobody
// has scheduled doesn't get lost. Newest first.
export function recentReplies(intros, listedKeys) {
  return intros.filter(i => i.status !== 'closed' && i.latest?.kind === 'reply' && i.idle_days <= 14 && !listedKeys.has(openKey(i)))
    .sort((a, b) => b.latest.at.localeCompare(a.latest.at));
}
function repliesCard(replies) {
  const all = link('/overview?view=all', 'View all introductions →');
  if (!replies.length) return slim('ov-replies', 'ov-replies-title', 'Recent replies', 'None in the last 14 days, apart from anyone listed above.', all);
  const rows = replies.map(i => { const said = i.latest.notes.trim();
    return line({ kind: 'Introduction', title: i.person || i.company, sub: introSub(i), todo: said, href: href(new URLSearchParams(), { open: openKey(i) }) }, { when: ago(i.idle_days).replace(/^t/, 'T'),
      body: `<span class="ov-todo"><span>${h(said || 'Reply received')}</span></span>` }); });
  return card('ov-replies', 'ov-replies-title', 'Recent replies', replies.length, folded(rows, 'ov-items'), all);
}

const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

// Four key numbers, neutral except for overdue counts in red. Each uses the same rule as the page it opens, so the two always agree.
// "All caught up" is only said when dates were set and none has passed: without dates nothing can ever be late.
const caughtUp = (open, dated, none, noDates) => !open ? h(none) : !dated ? h(noDates)
  : `<span class="ov-ok">${icon('check')}All caught up</span>${open > dated ? ' · ' + (open - dated) + ' without a date' : ''}`;

// `extra` is markup under the note.
// Whose items the card counts, so it agrees with the greeting, which counts your own. Left out when they are all yours.
function whose(now, user) {
  const dated = now.filter(i => i.due), mine = dated.filter(i => i.owner_id === user.id).length, free = dated.filter(i => !i.owner_id).length, theirs = dated.length - mine - free;
  return mine === now.length ? '' : [mine && mine + ' yours', theirs && plural(theirs, 'teammate'), free && free + ' unassigned', now.length > dated.length && '1 to confirm'].filter(Boolean).join(' · ');
}
function keyNumbers(now, data, board, library, projects, user) {
  const late = now.filter(i => i.due && i.due < data.today).length, today = now.filter(i => i.due === data.today).length;
  const following = data.intros.filter(i => i.status === 'followup'), follow = following.length, lateIntros = following.filter(i => i.due && i.due < data.today).length;
  const live = data.intros.filter(i => i.status !== 'closed'), openIntros = plural(live.length, 'open intro');
  // An intro can be past its date without needing a follow-up (something was logged since), and then Today still lists it.
  const introNote = follow || live.some(i => i.due && i.due < data.today) ? h(lateIntros ? openIntros : 'of ' + openIntros)
    : caughtUp(live.length, live.filter(i => i.due).length, 'No open intros', 'No follow-up dates set');
  const cards = [['#ov-due', 'Needs attention', now.length, now.length ? (today ? today + ' today' : '') : 'Nothing waiting', !now.length, late, 0, whose(now, user) && `<small>${whose(now, user)}</small>`],
    ['/overview?view=all&status=followup#ov-intros', 'Intros needing follow-up', follow, introNote, !follow, lateIntros]];
  if (board) {
    const { open } = pipelineSummary(board.deals, board.stages.filter(isOpenStage).map(s => s.id)), worth = moneyCard(open);
    cards.push([pipelinesPath, 'Open pipeline value', worth.value, h([worth.note, plural(open.count, 'open deal')].filter(Boolean).join(' · ')), !open.monthly && !open.once, 0, 0, stageBar(stageTotals(board).filter(isOpenStage), 'ov-bar ov-bar-slim')]);
  }
  if (library) {
    // The same count as on Project management; it opens the one project that has them, or the page where each project shows its own.
    const boards = library.filter(p => p.overdue), steps = boards.reduce((n, p) => n + p.overdue, 0);
    const open = library.reduce((n, p) => n + p.total - p.done, 0), shown = new Set(library.flatMap(p => p.stage_ids || []));
    const dated = (projects || []).reduce((n, p) => n + Object.entries(p.steps || {}).filter(([key, step]) => shown.has(key) && step.due && step.status !== 'done').length, 0);
    const stepNote = steps ? 'in ' + plural(boards.length, 'project') : caughtUp(open, dated, 'No open steps', 'No due dates set');
    cards.push([boards.length === 1 ? '/projects?board=' + encodeURIComponent(boards[0].id) : '/projects', 'Overdue steps', steps, stepNote, !steps, 0, steps]);
  }
  return `<nav class="ov-stats" aria-label="Key numbers">${cards.map(([url, label, value, note, zero, late, red, extra = '']) =>
    `<a href="${h(url)}"><span>${h(label)}</span><b${zero ? ' class="ov-quiet"' : red ? ' class="ov-late"' : ''}>${h(value)}</b><small>${late ? `<span class="ov-late">${late} overdue</span>${note ? ' · ' : ''}` : ''}${note}</small>${extra}</a>`).join('')}</nav>`;
}

// Same numbers as the Project management page: each project's done and total steps across clients.
function projectsCard(library) {
  const rows = library.map(p => { const share = p.total ? Math.round(p.done / p.total * 100) : 0;
    return `<li><a href="${h('/projects?board=' + encodeURIComponent(p.id))}"><span>${h(p.name)}</span><progress max="${p.total || 1}" value="${p.done}" aria-label="${h(p.name)}: ${p.done} of ${p.total} steps done"></progress><small>${p.done} of ${p.total}</small><b${share ? '' : ' class="ov-quiet"'}>${share}%</b></a></li>`; }).join('');
  return card('ov-projects', 'ov-projects-title', 'Projects', null, rows ? `<ul class="ov-progress">${rows}</ul>` : '<p class="ov-clear">No projects yet.</p>', link('/projects', 'Open projects'));
}

// Deals and value per stage. A deal sits in the Won column once it is signed, whatever its stage says, the same as on the Pipelines board.
const stageTotals = board => board.stages.map(s => { const deals = board.deals.filter(d => (d.signed_at ? 'signed' : d.stage) === s.id);
  return { id: s.id, name: s.name, count: deals.length, unpriced: deals.filter(d => !hasValue(d.details)).length,
    pays: deals.length && !deals.some(d => hasValue(d.details)) ? 'No value yet' : moneyText(sumMoney(deals)), value: deals.reduce((n, d) => n + firstYearValue(d.details), 0) }; });
// A thin bar split by stage colour and sized by first-year value. A stage worth $0 has no part, and nothing is drawn when every stage is $0.
function stageBar(stages, cls = 'ov-bar') {
  const total = stages.reduce((n, s) => n + s.value, 0);
  let x = 0;
  // Widths are SVG attributes: the content security policy blocks inline style attributes.
  const parts = stages.filter(s => s.value > 0).map(s => { const w = s.value / total * 100, part = `<rect class="${stageClass(s.id)}" x="${x.toFixed(2)}" y="0" width="${Math.max(w - 0.4, 0.4).toFixed(2)}" height="10"><title>${h(s.name)}: ${plural(s.count, 'deal')}, ${h(s.pays)}</title></rect>`; x += w; return part; }).join('');
  return total ? `<svg class="${cls}" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">${parts}</svg>` : '';
}

// Every deal on the Pipelines board, Lost included, so the bar matches the list.
function dealsCard(board) {
  const stages = stageTotals(board), bar = stageBar(stages), unpriced = stages.reduce((n, s) => n + s.unpriced, 0);
  const note = bar && `<p class="ov-bar-note">Bar sized by first-year value${unpriced ? ' · ' + (unpriced === 1 ? '1 deal has' : unpriced + ' deals have') + ' no value yet' : ''}</p>`;
  return card('ov-deals', 'ov-deals-title', 'Deals by stage', null, `${bar}${note}
    <ul class="ov-stages">${stages.map(s => `<li${s.count ? '' : ' class="ov-quiet"'}>${stageDot(s.id)}<span>${h(s.name)}</span><small>${plural(s.count, 'deal')}</small><b>${h(s.pays).replace(' + ', ' +<br>')}</b></li>`).join('')}</ul>`, link(pipelinesPath, 'Open pipelines'));
}

const tableHead = `<div class="intro-line intro-line-head" aria-hidden="true"><div class="intro-row intro-head"><span>Person</span><span>Company</span><span>Introduced to</span><span>Status</span><span>Last activity</span><span>Follow-up</span><span>Owner</span></div><span></span></div>`;
// One flat table. A company (or client) gets its own line only when it has two or more introductions in the list.
function introTable(rows, by, draw) {
  const names = groups(rows, by), seen = new Set(), name = i => (by === 'client' ? i.client : i.company) || 'No company recorded';
  const body = rows.map(i => {
    const key = name(i), items = names.get(key);
    if (seen.has(key)) return '';
    seen.add(key);
    return items.length < 2 ? draw(i, '') : `<div class="intro-group"><header><b>${h(key)}</b><small>${items.length} intros</small></header>${items.map(x => draw(x, by)).join('')}</div>`;
  }).join('');
  return `<div class="intro-table">${tableHead}${body}</div>`;
}

// The hour comes from the viewer's own clock, not the workspace time zone, so it reads right wherever they are.
// `mine` counts only what the signed-in person owns; when the list holds nothing of theirs, it never says "you".
export function greeting(name, mine, total, hour = new Date().getHours()) {
  const part = hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'evening', first = String(name || '').trim().split(/\s+/)[0];
  return `Good ${part}${first ? ', ' + first : ''}. ` + (total ? plural(mine || total, 'thing') + ((mine || total) === 1 ? ' needs' : ' need') + (mine ? ' you' : ' attention') + ' today.' : 'You’re all caught up.');
}

export function introductionsPage(data, query, user, zone, { board = null, projects = null, library = null } = {}) {
  latest = data;
  latestBoard = board;
  const items = dueItems(data, board, projects, library), now = dueNow(items, data.today, library), soon = upcoming(items, data.today);
  const opened = data.intros.find(i => openKey(i) === query.get('open'));
  // Any filter, search or sort in the address means the full list; an open side panel alone does not.
  const all = [...query].some(([key, value]) => key !== 'open' && value);
  const draw = (i, grouped) => row(i, data, query, user, opened === i, grouped);
  const empty = emptyState('No matching introductions.', data.intros.length ? 'Try another filter.' : 'Introductions appear here once a target on a client’s map moves past Identified.');
  const full = all ? allIntroductions(data, query, user, zone, draw, empty) : null;
  const intros = full ? card('ov-intros', 'ov-intros-title', 'Introductions', data.intros.length || null, full.html, link('/overview', 'Back to summary'))
    : repliesCard(recentReplies(data.intros, new Set([...now, ...soon].map(i => i.key))));
  return `<div class="intro-page">${pageHead('Overview', greeting(user.name, now.filter(i => i.owner_id === user.id).length, now.length), btn('Add introduction', { action: 'intro-add', kind: 'primary', glyph: 'plus' }), { extra: 'is-band' })}
    ${keyNumbers(now, data, board, library, projects, user)}
    <div class="ov-pair ov-pair-due">${needsYou(now, data.today, user)}${comingUp(soon, user, stepChoices(data, board).length)}</div>
    ${intros}
    ${library || board ? `<div class="ov-pair">${library ? projectsCard(library) : ''}${board ? dealsCard(board) : ''}</div>` : ''}</div>
    ${opened ? panel(opened, data, query, user, zone) : ''}${full ? full.popups : ''}`;
}

// What "Add next step" can be for: open deals and introductions, those without a date first.
const stepChoices = (data, board) => [...openDeals(board).map(d => ({ kind: 'Deal', title: d.company, sub: d.title, client: d.company, due: d.details?.due, add: dealStep(d) })),
  ...data.intros.filter(i => i.status !== 'closed').map(i => ({ kind: 'Introduction', title: i.person || i.company, sub: introSub(i), client: i.client, due: i.due, add: addStep(i) }))]
  .sort((a, b) => Boolean(a.due) - Boolean(b.due));

// The full table with every filter: status, search, group by, owner, advanced filters and sort.
function allIntroductions(data, query, user, zone, draw, empty) {
  const tools = introTools(user, zone);
  const picked = query.getAll('status').filter(k => Object.hasOwn(statuses, k));
  const status = picked.length === 1 ? picked[0] : '';
  const group = query.get('group') === 'client' ? 'client' : 'company';
  const q = (query.get('q') || '').trim().toLowerCase();
  const textMatch = i => !q || [i.person, i.company, i.client, i.title].join(' ').toLowerCase().includes(q);
  // The status filters count everything that passes the other filters, so each one shows what clicking it would list.
  const others = new URLSearchParams(query);
  others.delete('status');
  const scoped = tools.applyFilters(data.intros.filter(textMatch), others);
  const sorted = tools.applySort(scoped.filter(i => !picked.length || picked.includes(i.status)), query);
  // Groups run A to Z; people keep the chosen sort inside their group.
  const name = i => (group === 'client' ? i.client : i.company) || 'No company recorded';
  const shown = [...sorted].sort((a, b) => name(a).localeCompare(name(b)));
  const count = key => scoped.filter(i => i.status === key).length;
  const tiles = `<nav class="intro-tiles" aria-label="Filter by status">${[['', 'Total', scoped.length], ...Object.entries(statuses).map(([k, v]) => [k, v, count(k)])]
    .map(([k, label, n]) => `<a class="intro-tile ${tone(k)}${n ? '' : ' is-zero'}" href="${h(href(query, { view: 'all', status: k, open: '' }))}"${(k ? status === k : !picked.length) ? ' aria-current="true"' : ''}>${k ? '<i aria-hidden="true"></i>' : ''}<span>${h(k ? label : 'All')}</span><b>${n}</b></a>`).join('')}</nav>`;
  const ownerChoices = owners(data, user);
  const filters = `<form class="filter-bar" data-form="list-search" data-live-search role="search">
    ${field('Search', 'q', query.get('q') || '', { type: 'search', placeholder: 'Person, company or client', max: 180, glyph: 'search', autocomplete: 'off' })}
    ${select('Owner', 'owner', ownerChoices, query.get('owner') || '', 'All owners')}
    ${select('Group by', 'group', [{ id: 'company', name: 'Group by company' }, { id: 'client', name: 'Group by client' }], group)}${tools.toolButtons(query, data)}</form>
    ${tools.filterChips(query, data, '/overview')}`;
  return { html: `<div class="ov-toolbar">${tiles}${filters}</div>${shown.length ? introTable(shown, group, draw) : empty}`, popups: tools.filterDrawer(query, data) + tools.sortMenu(query) };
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
    // Pick the deal or introduction, then its own edit popup opens at Next action, next to the follow-up date.
    'intro-next': () => {
      const rows = stepChoices(latest, latestBoard).map(i => `<li class="ov-item">${clientMark(i)}<button type="button" class="ov-what" ${i.add}><b>${h(i.title)}</b><small>${h(under(i))}</small></button>
        <span class="ov-when">${i.due ? h(shortDate(i.due)) : 'No date'}</span>${icon('chevron')}</li>`);
      showDialog('Add next step', `<p class="quiet">Choose what the next step is for.</p><div class="ov-pick">${folded(rows, 'ov-items ov-marked')}</div>`);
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
