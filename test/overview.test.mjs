import test from 'node:test';
import assert from 'node:assert/strict';
import { introductionsPage } from '../public/intro-tracker.mjs';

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
const library = [{ id: 'onboarding', name: 'Onboarding', done: 3, total: 12, stage_ids: ['kickoff', 'intake'] }, { id: 'follow-ups', name: 'Client follow-ups', done: 0, total: 6, stage_ids: ['follow_1'] }];
const html = introductionsPage(data, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC', { board, projects, library });
const dueSection = html.slice(html.indexOf('ov-due'), html.indexOf('ov-intros'));
const text = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('Due today lists late and today items only, and skips closed intros and won, lost or client-only deals', () => {
  for (const name of ['Late Lee', 'Today Tia', 'Open Deal', 'Northline']) assert.match(dueSection, new RegExp(name));
  for (const name of ['Closed Cal', 'Soon Sam', 'Far Fay', 'Lost Deal', 'Won Deal', 'Signed Mid Stage', 'Client Only']) assert.doesNotMatch(dueSection.slice(dueSection.indexOf('<ul>'), dueSection.indexOf('ov-soon')), new RegExp(name));
  assert.match(dueSection, /class="ov-count">4</);
  assert.match(text(dueSection), /Overdue since Dec 10/);
});

test('Coming up names items due in the next two weeks only, beside Due today', () => {
  const next = text(dueSection.slice(dueSection.indexOf('class="ov-next"'), dueSection.indexOf('</aside>')));
  assert.match(next, /Dec 20 Soon Sam/);
  assert.match(next, /Dec 21 Northline/);
  assert.doesNotMatch(next, /Far Fay/);
  // Each name opens its person or its client's row on the right board.
  assert.match(dueSection, /href="\/introductions\?open=c1%7ESoon\+Sam"[^>]*>Soon Sam/);
  assert.match(dueSection, /href="\/projects\?board=follow-ups&amp;client=c1"[^>]*>Northline/);
  assert.match(dueSection, /aria-label="6 items due in the next two weeks"/);
});

test('Introductions title shows the open count; Projects and pipeline counts match the data', () => {
  assert.match(text(html.slice(html.indexOf('ov-intros'), html.indexOf('ov-toolbar'))), /4 open of 5/);
  const glance = text(html.slice(html.indexOf('ov-glance')));
  assert.match(glance, /Projects and pipeline/);
  assert.doesNotMatch(glance, /Introductions by status|Due in the next two weeks/);
  assert.match(glance, /Onboarding 3 of 12/);
  // Signed deals count as Won whatever their stage, like the Pipelines board; Lost and client-only deals are not listed.
  assert.match(glance, /Initial Contact 1/);
  assert.match(glance, /Engagement 0/);
  assert.match(glance, /Signed \/ Won 2/);
  assert.doesNotMatch(glance, /Lost/);
});

test('Without deal or project access the introductions still render', () => {
  const only = introductionsPage(data, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  assert.match(only, /Late Lee/);
  assert.doesNotMatch(only, /Deals by stage|Project progress|Projects and pipeline/);
});

test('Due today adds one row for milestones that look done and links to the board', () => {
  const lib = [{ id: 'follow-ups', name: 'Client follow-ups', done: 0, total: 6, looks_done: 2 }, { id: 'onboarding', name: 'Onboarding', done: 1, total: 4, looks_done: 0 }];
  const page = introductionsPage(data, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC', { board, projects, library: lib });
  const due = page.slice(page.indexOf('ov-due'), page.indexOf('ov-intros'));
  assert.match(text(due), /2 milestones look done Client follow-ups Confirm them/);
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
  assert.match(text(page('due_from=2026-12-15&due_to=2026-12-31')), /2 All/);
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

test('Due today has column labels and shows each row type as a tag', () => {
  assert.match(text(dueSection), /Type Item Next step Owner/);
  assert.match(dueSection, /class="ov-kind kind-deal">Deal</);
  assert.match(dueSection, /class="ov-kind kind-introduction">Introduction</);
  assert.match(dueSection, /class="ov-kind kind-milestone">Milestone</);
});

test('Notes & activity names the work status with the Update outcome wording', async () => {
  const { clientFeed } = await import('../public/solution-ui.mjs');
  const feed = { items: [{ kind: 'work', id: 'w1', engagement_id: 'e1', at: '2026-12-18T10:00:00Z', author: 'Taylor Reed', title: 'Initial Contact → Proposal Sent', detail: 'done' }] };
  const out = clientFeed(feed, 'c1', 'UTC');
  assert.match(out, /Status: Done/);
  assert.doesNotMatch(text(out), / done Update outcome/);
});

test('Each introductions group is labelled as a company or as the client', () => {
  assert.match(html, /<span class="intro-group-kind">Company<\/span><b>Late Lee Co<\/b>/);
  const byClient = introductionsPage(data, new URLSearchParams('group=client'), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  assert.match(byClient, /<span class="intro-group-kind">Introduced to<\/span><b>Northline<\/b>/);
});

test('Introductions show the column labels once, above all the company cards', () => {
  const intros = html.slice(html.indexOf('ov-intros'));
  assert.equal(intros.match(/intro-line-head/g).length, 1);
  assert.ok(intros.indexOf('intro-colhead') < intros.indexOf('intro-group'));
});

test('A missing follow-up date reads No date', () => {
  const page = introductionsPage({ ...data, intros: [intro('Pat Lee', 'notstarted', '')] }, new URLSearchParams(), { id: 'u1', name: 'Taylor Reed' }, 'UTC');
  assert.match(page, /<span class="muted no-date">No date<\/span>/);
});
