import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { configuration } from '../server/config.mjs';
import { openStore } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';
import { demoEmail, demoPassword, loadDemo } from '../server/demo.mjs';
import { auditReader } from '../server/audit-readable.mjs';
import { todayKey } from '../server/engagements.mjs';

// One in-memory demo workspace per test, signed in as its admin.
async function demo(run) {
  const store = openStore(':memory:'), config = configuration({}, { demo: true });
  await loadDemo(store, config);
  const server = createApp(store, config).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    config.origin = new URL('http://127.0.0.1:' + server.address().port);
    let cookie = '';
    const call = async (path, body, method = body ? 'POST' : 'GET', status = 0) => {
      const response = await fetch(new URL(path, config.origin), { method, body: body && JSON.stringify(body),
        headers: { origin: config.origin.origin, cookie, ...(body ? { 'content-type': 'application/json' } : {}) } });
      const text = await response.text();
      assert(status ? response.status === status : response.ok, path + ' ' + response.status + ' ' + text);
      cookie ||= (response.headers.get('set-cookie') || '').split(';')[0];
      return JSON.parse(text);
    };
    await call('/api/session', { email: demoEmail, password: demoPassword });
    const client = store.get("SELECT id FROM clients WHERE name='Northline'").id, root = '/api/clients/' + client;
    const node = async key => (await call(root + '/workspace')).connections.find(n => n.key === key);
    const intro = async key => (await call('/api/introductions')).intros.find(i => i.key === key);
    await run({ store, config, call, client, root, node, intro, today: todayKey(config.timeZone) });
  } finally { server.close(); server.closeAllConnections?.(); store.db.close(); }
}
const shift = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

test('a saved update can be corrected, and the status, weekly update and audit log follow', () => demo(async ({ store, config, call, client, root, node, intro, today }) => {
  const { key } = await call('/api/introductions', { client_id: client, person: 'Ari Wrong', company: 'Mistake Co', sent: true, reportable: true, due: shift(today, 4), source_key: 'a1' });
  assert.equal((await intro(key)).status, 'waiting');
  const before = await node(key), event = before.events[0];
  const edit = { key, event: event.id, version: before.version, kind: 'reply', occurred_at: event.occurred_at, notes: 'They wrote back', reportable: false };
  await call(root + '/introductions/activity', edit, 'PUT');
  const after = await node(key);
  assert.equal(after.events.length, 1);
  assert.equal(after.events[0].notes, 'They wrote back');
  assert.equal(after.stage, 'followup');
  assert.equal(after.due, shift(today, 4), 'the follow-up date is not part of the correction');
  assert.equal((await intro(key)).status, 'replied');
  assert.doesNotMatch((await call(root + '/weekly-update')).body, /Mistake Co/);
  // Two people editing at once: the second is told, not overwritten.
  await call(root + '/introductions/activity', edit, 'PUT', 409);
  await call(root + '/introductions/activity', { ...edit, version: after.version, event: 'missing' }, 'PUT', 404);
  await call(root + '/introductions/activity', { ...edit, version: after.version, kind: 'note', notes: '' }, 'PUT', 400);
  const row = store.get("SELECT * FROM audit_log WHERE action='introduction.activity_edited'");
  const lines = auditReader(store, config.timeZone)({ ...row, details: JSON.parse(row.details) });
  assert(lines.some(l => l.from === 'Introduction email sent' && l.value === 'Reply received'));
  assert(lines.some(l => l.from === 'Yes' && l.value === 'No'));
  assert(!row.details.includes('They wrote back'), 'note text stays out of the audit log');
}));

test('a stage chosen by hand is kept when an older update is corrected', () => demo(async ({ call, client, root, node }) => {
  const { key } = await call('/api/introductions', { client_id: client, person: 'Cleo Closed', company: 'Closed Co', sent: true, reportable: false, source_key: 'c1' });
  const n = await node(key);
  await call(root + '/connections', { version: n.version, key, company: n.company, person: n.person, category: n.category, health: n.health, stage: 'closed' }, 'PUT');
  const closed = await node(key), e = closed.events[0];
  await call(root + '/introductions/activity', { key, event: e.id, version: closed.version, kind: 'followup', occurred_at: e.occurred_at, reportable: false }, 'PUT');
  assert.equal((await node(key)).stage, 'closed');
}));

test('a connection edit reaches the client only when it is shared', () => demo(async ({ call, root, today }) => {
  const save = async extra => {
    const n = (await call(root + '/workspace')).connections.find(c => c.company === 'Harbor Distribution');
    await call(root + '/connections', { version: n.version, key: n.key, company: n.company, person: n.person, category: n.category, health: 'red', stage: n.stage, ...extra }, 'PUT');
    return (await call(root + '/weekly-update')).body;
  };
  assert.doesNotMatch(await save({ next_action: 'Chase them again', due: shift(today, 2) }), /Harbor Distribution/);
  const shared = await save({ next_action: 'Meet the regional lead', reportable: true });
  assert.match(shared, /Harbor Distribution · Drew Hayes · Following up · Meet the regional lead/);
  assert.doesNotMatch(shared, /At risk/);
  // A later internal edit does not change what was shared.
  const later = await save({ next_action: 'Private plan' });
  assert.match(later, /Meet the regional lead/);
  assert.doesNotMatch(later, /Private plan/);
}));

test('Add introduction records what the person said: not sent, sent earlier, or sent and internal', () => demo(async ({ config, call, client, root, node, intro, today }) => {
  const add = (person, extra) => call('/api/introductions', { client_id: client, person, company: person + ' Co', source_key: person, ...extra });
  const planned = await add('Not Yet', { sent: false, due: shift(today, 3) });
  assert.equal((await intro(planned.key)).status, 'notstarted');
  assert.equal((await node(planned.key)).due, shift(today, 3));
  assert.equal((await node(planned.key)).events.length, 0);
  const earlier = await add('Sent Before', { sent: true, sent_on: shift(today, -3), reportable: true });
  assert.equal(todayKey(config.timeZone, new Date((await node(earlier.key)).events[0].occurred_at)), shift(today, -3));
  await add('Kept Private', { sent: true, sent_on: today, reportable: false });
  await call('/api/introductions', { client_id: client, person: 'Future', sent: true, sent_on: shift(today, 1), source_key: 'f' }, 'POST', 400);
  const { body } = await call(root + '/weekly-update?start_day=' + shift(today, -6) + '&end_day=' + today);
  assert.match(body, /Sent Before/);
  assert.doesNotMatch(body, /Not Yet|Kept Private/);
}));
