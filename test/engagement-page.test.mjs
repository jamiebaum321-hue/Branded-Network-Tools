import test from 'node:test';
import assert from 'node:assert/strict';
import { overview, workView } from '../public/workspace.mjs';

const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const owners = [{ id: 'u1', name: 'Taylor Reed', admin: 1 }, { id: 'u2', name: 'Sam Rivera' }];
const record = (details, extra = {}) => ({ deal: { id: 'd1', line: 'solutions', stage: 'outreach', owner_id: 'u1', owner: 'Taylor Reed', client_id: 'c1', details },
  team: [], files: [], dispatches: [], work: [], ...extra });
const html = (details, user = { id: 'u1', role: 'admin' }) => overview(record(details), owners, user, 'UTC');

test('a late follow-up reads as overdue in red, a future one shows its date', () => {
  assert.match(html({ due: day(-2) }), /class="is-late" title="Due [^"]+">2d overdue</);
  const future = html({ due: day(5) });
  assert.doesNotMatch(future, /is-late/);
  assert.match(future, new RegExp(`<time datetime="${day(5)}">[A-Z][a-z]+ \\d+, \\d{4}</time>`));
});

test('the owner reads You only for the owner', () => {
  assert.match(html({}), /<small>Owner<\/small><strong>You</);
  assert.match(html({}, { id: 'u2', role: 'member' }), /<small>Owner<\/small><strong>Taylor Reed</);
});

test('the contract value shows once, and missing fields are listed in one line', () => {
  const page = html({ deal_value: 2400000, monthly: 200000 });
  assert.equal(page.split('Total contract value').length, 2);
  assert.match(page, /Engagement term, Project fee/);
});

test('only unfinished work shows a due date', () => {
  const work = [{ id: 'w1', kind: 'task', title: 'Chase', status: 'planned', due: day(-3), recorded_at: day(-4) }, { id: 'w2', kind: 'task', title: 'Sent', status: 'done', due: day(-9), recorded_at: day(-9) }];
  const page = workView(record({}, { work }), owners, 'UTC');
  assert.match(page, /3d overdue/);
  assert.doesNotMatch(page, /9d overdue/);
  assert.match(page, /Taylor Reed/);
  assert.match(workView(record({}, { work }), owners, 'UTC', false, { id: 'u1' }), / · You/);
});

test('the Activity tab shows an Add activity button, and the form only in the popup', () => {
  const page = workView(record({}), owners, 'UTC');
  assert.match(page, /data-action="ws-log"[^>]*>.*?Add activity</);
  assert.match(page, /No activity yet\./);
  assert.doesNotMatch(page, /<form/);
  assert.match(workView(record({}), owners, 'UTC', true), /data-form="ws-work"[\s\S]*type="submit"[^>]*>Add activity</);
});
