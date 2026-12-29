import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.sessionStorage ??= { getItem: () => null, setItem() {} };
const { clientFeed } = await import('../public/solution-ui.mjs');
const { overview, profileView } = await import('../public/workspace.mjs');
const { clientRows } = await import('../public/views.mjs');
const { shortRange } = await import('../public/weekly-items.mjs');
const { emailsView } = await import('../public/email-status.mjs');

const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const me = { id: 'u1', name: 'Taylor Reed', role: 'admin' };

test('Notes & activity groups entries by day and names introductions in plain words', () => {
  const item = (kind, at, more) => ({ kind, id: at, at, author: 'Taylor Reed', title: 'Introduction activity', ...more });
  const out = clientFeed({ items: [
    item('introduction', '2025-12-18T15:00:00Z', { detail: 'Bay · Line · reply · Ruth Calder' }),
    item('introduction', '2025-12-18T10:00:00Z', { detail: 'Harbor Distribution · bcc' }),
    item('milestone', '2025-12-17T10:00:00Z', { title: 'Kickoff', detail: 'Onboarding', author: '' }),
  ] }, 'c1', 'UTC');
  assert.equal(out.match(/class="feed-day"/g).length, 2);
  // A company name that contains the separator stays whole.
  assert.match(text(out), /Reply received · Bay · Line Ruth Calder · Taylor Reed/);
  assert.match(text(out), /Branded moved to BCC · Harbor Distribution/);
  assert.doesNotMatch(text(out), /Introduction activity|Onboarding ·/);
});

test('Client intake folds unanswered sections into one line and shows a repeated label once', () => {
  const deal = { id: 'e1', client_id: 'c1' };
  const out = profileView({ deal, files: [], latest: { id: 's1', version: 1, files: [], answers: { icp: 'Fast casual', priorities: 'Two partners' } } }, me);
  assert.match(text(out), /Not supplied: Current customers, ICP targets/);
  assert.equal(out.match(/<section><h3>/g).length, 2);
  assert.match(out, /<dt class="visually-hidden">Engagement priorities<\/dt>/i);
  assert.match(text(profileView({ deal, files: [], latest: null }, me)), /No answers yet/);
});

test('Agreement & billing lists empty fields on one line and calls the signed-in owner You', () => {
  const data = { files: [], team: [], dispatches: [], work: [],
    deal: { id: 'e1', line: 'solutions', stage: 'outreach', client_id: 'c1', owner_id: 'u1', owner: 'Taylor Reed', details: { contact: 'Ari Cruz' } } };
  const out = overview(data, [], me, 'UTC');
  assert.match(text(out), /Owner You/);
  assert.match(text(out), /Not set yet: Next action, Follow-up date, Source, Source link, Outcome Fill in/);
  assert.equal(text(out).match(/Total contract value/g).length, 1);
});

test('Client cards say You for the signed-in owner and escape names', () => {
  const out = clientRows([{ id: 'c1', name: '<b>Bay</b>', owner_id: 'u1', owner_name: 'Taylor Reed', active_introductions: 1 }], 'UTC', me);
  assert.match(text(out), /You .*1 active introduction No intake yet/);
  assert.ok(!out.includes('<b>Bay'));
});

test('Weekly dates drop the year unless the week is in another year', () => {
  assert.equal(shortRange('2026-12-28', '2027-01-03', '2026'), 'Dec 28 – Jan 3');
  assert.equal(shortRange('2025-12-08', '2025-12-14', '2027'), 'Dec 8 – Dec 14, 2025');
});

test('The meaning of Accepted is a tooltip, shown only when there are emails', () => {
  const mail = { id: 'm1', kind: 'client_intake', subject: 'Intake', recipient: 'a@example.test', status: 'accepted', sent_at: '2026-12-18T10:00:00Z' };
  assert.match(emailsView({ items: [mail] }, 'UTC', true), /role="tooltip"[^>]*>Accepted means/);
  assert.doesNotMatch(emailsView({ items: [] }, 'UTC', true), /Accepted means/);
});

test('The map shows five connections in a category and offers the rest', async () => {
  const { mapView } = await import('../public/solution-ui.mjs');
  const connections = (n) => Array.from({ length: n }, (_, i) => ({ key: 'k' + i, category: 'other', company: 'Company ' + i, health: 'unknown', stage: 'identified', added_at: '2026-12-0' + (i + 1) }));
  const page = (n) => mapView({ client: { id: 'c1', name: 'Bay' }, connections: connections(n) }, new URLSearchParams(), true);
  assert.equal(page(7).match(/class="map-item" hidden/g).length, 2);
  assert.match(page(7), /aria-expanded="false">Show 2 more</);
  assert.doesNotMatch(page(5), /map-item" hidden|Show \d+ more/);
  // No connections: one message with the button, no empty tree or zoom.
  assert.match(page(0), /No connections yet/);
  assert.doesNotMatch(page(0), /map-branch|map-zoom/);
});
