import test from 'node:test';
import assert from 'node:assert/strict';
import { greeting, introductionsPage, recentReplies } from '../public/intro-tracker.mjs';

const today = '2026-12-17';
const intro = (person, status, due, extra = {}) => ({ key: person, client_id: 'c1', client: 'Northline', company: person + ' Co', person, title: '', email: '',
  status, owner_id: 'u1', owner: 'Taylor Reed', due, next_action: 'Follow up', latest: null, events: [], ...extra });
const data = { today, clients: [], owners: [], intros: [
  intro('Late Lee', 'waiting', '2026-12-10'),
  intro('Today Tia', 'notstarted', today),
  intro('Closed Cal', 'closed', '2026-12-01'),
  intro('Soon Sam', 'replied', '2026-12-20'),
  intro('Far Fay', 'bcc', '2027-01-20'),
] };
const stages = [{ id: 'outreach', name: 'Initial Contact' }, { id: 'first_engagement', name: 'Engagement' }, { id: 'signed', name: 'Signed / Won' }, { id: 'dead', name: 'Lost' }];
const deal = (company, stage, due, signed_at = null) => ({ id: company, company, title: 'Advisory', stage, signed_at, owner: 'Taylor Reed', details: { due, next_action: 'Call' } });
const board = { stages, deals: [
  deal('Open Deal', 'outreach', '2026-12-15'),
  deal('Lost Deal', 'dead', '2026-12-15'),
  deal('Won Deal', 'signed', '2026-12-15', '2026-12-01T00:00:00Z'),
  deal('Signed Mid Stage', 'first_engagement', '2026-12-15', '2026-12-02T00:00:00Z'),
  deal('Client Only', 'active', '2026-12-15'),
] };
const projects = [{ id: 'c1', name: 'Northline', owner: 'Taylor Reed', steps: {
  kickoff: { status: 'working', due: '2026-12-16' }, intake: { status: 'done', due: '2026-12-01' }, follow_1: { status: 'waiting', due: '2026-12-21' } } }];
const library = [{ id: 'onboarding', name: 'Onboarding', done: 3, total: 12, overdue: 1, stage_ids: ['kickoff', 'intake'] }, { id: 'follow-ups', name: 'Client follow-ups', done: 0, total: 6, overdue: 0, stage_ids: ['follow_1'] }];
const html = introductionsPage(data, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC', { board, projects, library });
const part = (page, from, to) => page.slice(page.indexOf(`id="${from}"`), page.indexOf(`id="${to}"`));
const dueSection = part(html, 'ov-due', 'ov-soon'), soonSection = part(html, 'ov-soon', 'ov-replies');
const text = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('Today lists late then today items, and skips closed intros and won, lost or client-only deals', () => {
  for (const name of ['Late Lee', 'Today Tia', 'Open Deal', 'Northline']) assert.match(dueSection, new RegExp(name));
  for (const name of ['Closed Cal', 'Soon Sam', 'Far Fay', 'Lost Deal', 'Won Deal', 'Signed Mid Stage', 'Client Only']) assert.doesNotMatch(dueSection, new RegExp(name));
  assert.match(dueSection, /class="ov-count">4</);
  assert.match(text(dueSection), /7d overdue/);
  assert.ok(dueSection.indexOf('Late Lee') < dueSection.indexOf('Open Deal') && dueSection.indexOf('Open Deal') < dueSection.indexOf('Today Tia'), 'overdue first');
  assert.match(text(dueSection), /Deal · Advisory/);
});

test('Coming up names items due in the next 14 days only, and each row opens its place', () => {
  assert.match(text(soonSection), /Dec 20 N Soon Sam/);
  assert.match(text(soonSection), /Dec 21 N Northline/);
  assert.doesNotMatch(soonSection, /Far Fay|Late Lee|Today Tia/);
  assert.match(soonSection, /href="\/introductions\?open=c1%7ESoon\+Sam"/);
  assert.match(soonSection, /href="\/projects\?board=follow-ups&amp;client=c1"/);
});

test('The four key numbers match the lists and pages they open', () => {
  const stats = html.slice(html.indexOf('class="ov-stats"'), html.indexOf('id="ov-due"'));
  assert.match(text(stats), /Needs attention 4 3 overdue · 1 today/);
  assert.match(text(stats), /Intros needing follow-up 0 of 4 open intros/);
  assert.equal(stats.match(/ov-late/g).length, 2, 'red only where something is overdue');
  assert.match(text(stats), /Open pipeline value \$0 1 open deal/);
  assert.match(text(stats), /Overdue steps 1 in 1 project/);
  for (const url of ['#ov-due', '/introductions?view=all&amp;status=followup#ov-intros', '/work/solutions', '/projects?board=onboarding']) assert.ok(stats.includes(`href="${url}"`), url);
});

test('Projects and deals match the data, with won and lost deals in the bar', () => {
  assert.match(text(html.slice(html.indexOf('id="ov-projects"'))), /Onboarding 3 of 12 25%/);
  const deals = text(html.slice(html.indexOf('id="ov-deals"')));
  // Signed deals count as Won whatever their stage, like the Pipelines board; client-only deals are not listed.
  assert.match(deals, /Initial Contact 1 deal No value yet/);
  assert.match(deals, /Engagement 0 deals/);
  assert.match(deals, /Signed \/ Won 2 deals/);
  assert.match(deals, /Lost 1 deal/);
});

test('The Overview shows recent replies that are in neither list above; view=all shows the full table and its filters', () => {
  const reply = (at, notes = 'Yes, next week works.') => ({ latest: { kind: 'reply', at, notes }, idle_days: 2 });
  const user = { id: 'u1', name: 'Taylor Reed' };
  const intros = [...data.intros, intro('Reply Ray', 'replied', '', reply('2026-12-15T10:00:00Z')), intro('Newer Nia', 'replied', '2027-02-01', reply('2026-12-16T10:00:00Z')),
    intro('Listed Liv', 'replied', '2026-12-19', reply('2026-12-16T10:00:00Z')), intro('Late Lou', 'replied', '2026-12-16', reply('2026-12-16T10:00:00Z')),
    intro('Old Oz', 'replied', '', { ...reply('2026-11-01T10:00:00Z'), idle_days: 46 }), intro('Done Di', 'closed', '', reply('2026-12-16T10:00:00Z'))];
  assert.deepEqual(recentReplies(intros, new Set(['c1~Listed Liv', 'c1~Late Lou'])).map(i => i.person), ['Newer Nia', 'Reply Ray']);
  const page = introductionsPage({ ...data, intros }, new URLSearchParams(), user, 'UTC');
  const card = page.slice(page.indexOf('id="ov-replies"'));
  assert.match(text(card), /Recent replies 2 .*Newer Nia Newer Nia Co → Northline Yes, next week works\. 2d ago/);
  // Nobody appears twice on the summary.
  for (const name of ['Newer Nia', 'Reply Ray', 'Listed Liv', 'Late Lou', 'Late Lee']) assert.equal(page.split(`<b>${name}</b>`).length, 2, name);
  assert.match(html, /href="\/introductions\?view=all"[^>]*>View all introductions/);
  assert.doesNotMatch(html, /intro-tiles|intro-table|Closed Cal/);
  const all = introductionsPage(data, new URLSearchParams('view=all'), user, 'UTC');
  assert.match(all, /intro-tiles/);
  assert.match(all, /Closed Cal/);
  assert.match(text(all), /7d overdue/);
  // Opening one person from the summary keeps the summary.
  assert.doesNotMatch(introductionsPage(data, new URLSearchParams({ open: 'c1~Late Lee' }), user, 'UTC'), /intro-tiles/);
});

test('A missing next step is a link to the existing popup, and the owner shows only when it is somebody else', () => {
  const intros = [intro('Mine Mo', 'waiting', today, { next_action: '' }), intro('Hers Hana', 'waiting', today, { owner_id: 'u2', owner: 'Sam Hill' }), intro('Free Flo', 'waiting', today, { owner_id: '', owner: '' })];
  const deals = { stages, deals: [{ ...deal('Quiet Deal', 'outreach', today), owner_id: 'u1', details: { due: today } }] };
  const user = { id: 'u1', name: 'Taylor Reed' }, page = introductionsPage({ ...data, intros }, new URLSearchParams(), user, 'UTC', { board: deals });
  const due = part(page, 'ov-due', 'ov-soon');
  assert.match(due, /data-action="sol-connection" data-client="c1" data-key="Mine Mo" data-focus="next_action"/);
  assert.match(due, /data-action="ws-edit" data-id="Quiet Deal" data-focus="next_action"/);
  assert.equal(due.match(/>Add next step</g).length, 2);
  assert.match(text(page), /Good \w+, Taylor\. 2 things need you today/);
  assert.match(text(page), /Needs attention 4 4 today 2 yours · 1 teammate · 1 unassigned/);
  assert.match(text(due), /Follow up Sam Hill/);
  assert.match(text(due), /Follow up Unassigned/);
  assert.doesNotMatch(due, /Taylor Reed|—/);
  assert.match(text(introductionsPage({ ...data, intros }, new URLSearchParams('view=all'), user, 'UTC')), /Today You /);
});

test('The deals bar is sized by value, so a stage worth nothing is in the list only', () => {
  const worth = (d, deal_value) => ({ ...d, details: { ...d.details, deal_value } });
  const page = introductionsPage(data, new URLSearchParams(), { id: 'u1' }, 'UTC', { board: { stages, deals: [worth(deal('A', 'outreach', ''), 100000), worth(deal('B', 'outreach', ''), 200000), worth(deal('C', 'dead', ''), 100000), deal('D', 'first_engagement', '')] } });
  const parts = markup => [...markup.matchAll(/<rect class="stage-is-(\w+)"[^>]*width="([\d.]+)"/g)].map(m => [m[1], Math.round(m[2])]), at = page.indexOf('id="ov-deals"');
  assert.deepEqual(parts(page.slice(at)), [['outreach', 75], ['dead', 25]]);
  assert.deepEqual(parts(page.slice(0, at)), [['outreach', 100]], 'the bar under Open pipeline value has open stages only');
  assert.match(text(page), /Engagement 1 deal No value yet/);
  assert.match(text(page), /Bar sized by first-year value · 1 deal has no value yet/);
  const mixed = introductionsPage(data, new URLSearchParams(), { id: 'u1' }, 'UTC', { board: { stages, deals: [{ ...deal('M', 'outreach', ''), details: { monthly: 100000 } }, worth(deal('O', 'dead', ''), 400000)] } });
  assert.deepEqual(parts(mixed.slice(mixed.indexOf('id="ov-deals"'))), [['outreach', 75], ['dead', 25]], 'a retainer counts twelve months');
});

test('Without deal or project access the introductions still render', () => {
  const only = introductionsPage(data, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  assert.match(only, /Late Lee/);
  assert.doesNotMatch(only, /Deals by stage|Overdue steps|Open pipeline value|id="ov-projects"/);
});

test('Today adds one row for steps that look done and links to the board', () => {
  const lib = [{ id: 'follow-ups', name: 'Client follow-ups', done: 0, total: 6, overdue: 0, looks_done: 2 }, { id: 'onboarding', name: 'Onboarding', done: 1, total: 4, looks_done: 0 }];
  const page = introductionsPage(data, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC', { board, projects, library: lib });
  const due = part(page, 'ov-due', 'ov-soon');
  assert.match(text(due), /2 steps look done Project step · Client follow-ups Confirm them/);
  assert.match(due, /href="\/projects\?board=follow-ups"/);
  assert.match(due, /class="ov-count">5</);
  assert.doesNotMatch(dueSection, /look done/);
});

test('introduction filters and sort use the page\'s own names and keep status tiles in step', () => {
  const page = q => introductionsPage(data, new URLSearchParams(q), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  const people = html => [...html.matchAll(/<span class="intro-who"><b>([^<]+)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(people(page('group=client&due_from=2026-12-15&due_to=2026-12-31')), ['Today Tia', 'Soon Sam']);
  assert.deepEqual(people(page('group=client&status=waiting&status=replied')), ['Late Lee', 'Soon Sam']);
  assert.deepEqual(people(page('group=client&sort=due&dir=desc')), ['Far Fay', 'Soon Sam', 'Today Tia', 'Late Lee', 'Closed Cal']);
  assert.deepEqual(people(page('group=client&sort=person')), ['Closed Cal', 'Far Fay', 'Late Lee', 'Soon Sam', 'Today Tia']);
  assert.deepEqual(people(page('owner=unassigned')), []);
  // The tiles count what passes the other filters, so the Total tile matches the date range.
  assert.match(text(page('due_from=2026-12-15&due_to=2026-12-31')), /All 2/);
  const html = page('client=c1&due_to=2026-12-31');
  for (const label of ['Status', 'Introduced to', 'Company', 'Owner', 'Last activity', 'Follow-up date']) assert.ok(html.includes(`<span>${label}</span>`), label);
  assert.match(text(html), /Introduced to: Northline/);
  assert.match(text(html), /Follow-up date: until Dec 31, 2026/);
  assert.ok(!html.includes('>Apply<'), 'no Apply button');
});

test('Side panel offers Set when no follow-up date exists and Change when one does', () => {
  const page = (due) => introductionsPage({ ...data, intros: [intro('Pat Lee', 'notstarted', due)] }, new URLSearchParams({ open: 'c1~Pat Lee' }), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  const next = html => text(html.slice(html.indexOf('class="intro-next"'), html.indexOf('Updates')));
  assert.match(next(page('')), /Not set .*Set/);
  assert.match(page(''), /data-action="intro-due" data-client="c1" data-key="Pat Lee"/);
  assert.match(next(page('2026-12-20')), /Dec 20 .*Change/);
});

test('Notes & activity names the work status with the Update outcome wording', async () => {
  const { clientFeed } = await import('../public/solution-ui.mjs');
  const feed = { items: [{ kind: 'work', id: 'w1', engagement_id: 'e1', at: '2026-12-18T10:00:00Z', author: 'Taylor Reed', title: 'Initial Contact → Proposal Sent', detail: 'done' }] };
  const out = clientFeed(feed, 'c1', 'UTC');
  assert.match(text(out), /Done/);
  assert.match(out, /Update outcome/);
  assert.doesNotMatch(text(out), / done Update outcome/);
});

test('A company gets its own line only when it has two or more introductions', () => {
  const page = q => introductionsPage({ ...data, intros: [intro('Ann', 'waiting', today, { company: 'Acme' }), intro('Bob', 'waiting', today, { company: 'Acme' }), intro('Cat', 'waiting', today)] }, new URLSearchParams(q), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  for (const q of ['view=all']) {
    assert.equal(page(q).match(/class="intro-group"/g).length, 1);
    assert.match(page(q), /<header><b>Acme<\/b><small>2 intros<\/small>/);
    assert.equal(page(q).match(/intro-line-head/g).length, 1);
  }
  assert.match(page('group=client'), /<header><b>Northline<\/b><small>3 intros<\/small>/);
});

test('Empty cells read Unassigned or a dash', () => {
  const page = introductionsPage({ ...data, intros: [intro('Pat Lee', 'notstarted', '', { owner: '', owner_id: '' })] }, new URLSearchParams('view=all'), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  assert.match(page, /<span class="intro-due"><span class="ov-quiet">—<\/span>/);
  assert.match(page, /<span class="ov-quiet">Unassigned<\/span>/);
});

test('Each pipeline stage has one fixed colour, and added stages stay neutral', async () => {
  const { stageClass, stagePill } = await import('../public/ui.mjs');
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/calm.css', import.meta.url), 'utf8');
  const ids = ['outreach', 'first_engagement', 'agreement_sent', 'signed', 'dead', 'other'];
  const used = ids.map(id => css.match(new RegExp(`\\.stage-is-${id} \\{ --stage: var\\((--c-[a-z-]+)\\)`))?.[1]);
  assert.equal(new Set(used).size, 6, 'six different colours');
  for (const id of ids.slice(0, 5)) assert.equal(stageClass(id), 'stage-is-' + id);
  assert.equal(stageClass('sales_abc'), 'stage-is-other');
  for (const id of ids) assert.match(css, new RegExp(`\\.stage-is-${id} \\{[^}]*--stage-tint: var\\(--c-tint-`));
  // The name is always beside the dot, and is escaped.
  assert.match(stagePill('dead', '<Lost>'), /<i class="stage-dot stage-is-dead" aria-hidden="true"><\/i>&lt;Lost&gt;/);
  // The Overview uses the same class as the board, so a stage looks the same on both.
  for (const id of ['outreach', 'signed', 'dead']) assert.match(html, new RegExp(`<i class="stage-dot stage-is-${id}"`));
});

test('Stat cards are neutral: a zero is quiet, and red is only for a loss above zero', async () => {
  const { statCards } = await import('../public/ui.mjs');
  const cards = statCards([{ label: 'Won', value: '$5' }, { label: 'Lost', value: '$0', zero: true, lost: true }, { label: 'Lost', value: '$9', lost: true }], 'Totals');
  assert.match(cards, /<dd>\$5<\/dd>.*<dd class="is-zero">\$0<\/dd>.*<dd class="is-lost">\$9<\/dd>/);
});

test('An overdue introduction shows its count in red on the follow-up card, and the count is of open introductions', () => {
  const page = introductionsPage({ ...data, intros: [...data.intros, intro('Miss Mae', 'followup', '2026-12-12')] }, new URLSearchParams(), { id: 'u1' }, 'UTC');
  assert.match(page, /Intros needing follow-up<\/span><b>1<\/b><small><span class="ov-late">1 overdue<\/span> · 5 open intros</);
});

test('The greeting follows the hour and counts only your own items', () => {
  assert.equal(greeting('Taylor Reed', 2, 5, 6), 'Good morning, Taylor. 2 things need you today.');
  assert.equal(greeting('Taylor Reed', 1, 1, 12), 'Good afternoon, Taylor. 1 thing needs you today.');
  assert.equal(greeting('Taylor Reed', 0, 0, 18), 'Good evening, Taylor. You’re all caught up.');
  assert.equal(greeting('', 0, 0, 2), 'Good evening. You’re all caught up.');
  // Nothing in the list is theirs: it must not say "you".
  assert.equal(greeting('Taylor Reed', 0, 2, 6), 'Good morning, Taylor. 2 things need attention today.');
  // Four are listed; two are owned by Taylor, the deal and the project step are not.
  assert.match(text(html), /Overview Good \w+, Taylor\. 2 things need you today\./);
});

test('"All caught up" needs dates: without any, a zero says so instead', () => {
  const page = (intros, steps, overdue = 0) => { const out = introductionsPage({ ...data, intros }, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC',
    { board, projects: [{ id: 'c1', name: 'Northline', steps }], library: [{ id: 'onboarding', name: 'Onboarding', done: 1, total: 3, overdue, stage_ids: ['kickoff', 'intake'] }] });
    return text(out.slice(out.indexOf('class="ov-stats"'), out.indexOf('id="ov-due"'))); };
  const none = page([intro('No Date', 'waiting', '')], {});
  assert.match(none, /follow-up 0 No follow-up dates set/);
  assert.match(none, /Overdue steps 0 No due dates set/);
  const fine = page([intro('Soon Sam', 'waiting', '2026-12-20'), intro('No Date', 'waiting', '')], { kickoff: { status: 'working', due: '2026-12-30' }, other: { status: 'working', due: '2026-12-30' } });
  assert.match(fine, /follow-up 0 All caught up · 1 without a date/);
  assert.match(fine, /Overdue steps 0 All caught up · 1 without a date/);
  // Past its date but contacted since: not a follow-up, yet Today lists it, so no "All caught up".
  assert.match(page([intro('Late Lee', 'waiting', '2026-12-10')], {}), /follow-up 0 of 1 open intro/);
  assert.match(page([], {}), /follow-up 0 No open intros/);
});

test('Empty Coming up and Recent replies are one line with a button', () => {
  const page = introductionsPage({ ...data, intros: [intro('No Date', 'waiting', '')] }, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC', { board });
  assert.match(part(page, 'ov-soon', 'ov-replies'), /Nothing due in the next 14 days.*data-action="intro-next"/s);
  assert.match(page.slice(page.indexOf('id="ov-replies"')), /None in the last 14 days.*View all introductions/s);
  assert.equal(page.match(/data-action="intro-add"/g).length, 1, 'Add introduction shows once');
  // Nothing open to add a step to: no dead button.
  assert.doesNotMatch(introductionsPage({ ...data, intros: [] }, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC'), /intro-next/);
});

test('Owner circles show teammates only; nobody is a dashed circle', () => {
  const page = introductionsPage({ ...data, intros: [intro('Mine Mo', 'waiting', '2026-12-10'), intro('Sams Sy', 'waiting', '2026-12-10', { owner_id: 'u2', owner: 'Sam Rivera' }), intro('Open Oz', 'waiting', '2026-12-20', { owner_id: '', owner: '' })] },
    new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  assert.equal(page.match(/class="ov-owner" title="Owner: Sam Rivera"/g).length, 1);
  assert.equal(page.match(/class="ov-owner is-open" title="Unassigned"/g).length, 1);
  assert.doesNotMatch(page, /title="Owner: (You|Taylor)/);
  assert.match(text(page), /1 thing needs you today/);
});
