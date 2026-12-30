import test from 'node:test';
import assert from 'node:assert/strict';
import { configuration } from '../server/config.mjs';
import { openStore } from '../server/store.mjs';
import { loadDemo } from '../server/demo.mjs';
import { cancelDispatch, clientEmails, lastAccountEmails, lastSent } from '../server/client-emails.mjs';
import { emailsView, lastSentLine } from '../public/email-status.mjs';

const store = openStore(':memory:');
await loadDemo(store, configuration({}, { demo: true }));
const [a, b] = store.all('SELECT id FROM clients ORDER BY name').map((r) => r.id);
const deal = store.get('SELECT id FROM engagements WHERE client_id=?', a).id;
const admin = store.get("SELECT id,email,role FROM users WHERE role='admin'");
const actor = { kind: 'user', id: admin.id, role: 'admin' };
store.run("INSERT INTO form_links(token_hash,public_id,client_id,expires_at,created_at) VALUES('h1','pub-a',?,?,?),('h2','pub-b',?,?,?)",
  a, Date.now() + 1e9, '2026-12-01T00:00:00Z', b, Date.now() + 1e9, '2026-12-01T00:00:00Z');
const add = (id, kind, status, at, extra = {}) => store.run(`INSERT INTO dispatches(id,dedupe_key,engagement_id,kind,recipient,subject,body,status,created_at,attempted_at,intake_link_id)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)`, id, 'test:' + id, extra.deal || null, kind, extra.to ?? 'x@example.test', kind + ' ' + id, 'body', status, at, status === 'queued' ? null : at, extra.link || null);
add('i1', 'client_intake', 'accepted', '2026-12-10T10:00:00Z', { link: 'pub-a' });
add('i2', 'client_intake', 'failed', '2026-12-11T10:00:00Z', { link: 'pub-a' });
add('ib', 'client_intake', 'accepted', '2026-12-12T10:00:00Z', { link: 'pub-b' });
add('w1', 'weekly_report', 'accepted', '2026-12-14T17:00:00Z', { deal });
add('t1', 'team_invite', 'accepted', '2026-12-15T09:00:00Z', { to: admin.email.toUpperCase() });

test('client Emails lists only that client’s intake, weekly and handoff emails, newest first', () => {
  const ids = clientEmails(store, actor, a).items.map((m) => m.id).filter((x) => ['i1', 'i2', 'ib', 'w1', 't1'].includes(x));
  assert.deepEqual(ids, ['w1', 'i2', 'i1']);
});

test('client Emails is hidden from people who cannot see the client', () => {
  assert.throws(() => clientEmails(store, { kind: 'user', id: 'nobody', role: 'member' }, a), /Client not found/);
});

test('last sent picks the newest email of one kind per client', () => {
  const last = lastSent(store, [a, b], 'client_intake');
  assert.equal(last[a].status, 'failed');
  assert.equal(last[a].sent_at, '2026-12-11T10:00:00Z');
  assert.equal(last[b].status, 'accepted');
  assert.equal(lastSent(store, [b], 'weekly_report')[b], undefined);
  assert.equal(lastAccountEmails(store)[admin.id].kind, 'team_invite');
});

test('last sent line and Emails list show date and status in plain words', () => {
  const line = lastSentLine({ status: 'accepted', sent_at: '2026-12-18T21:32:00Z', recipient: 'gm@x.test' }, 'UTC').replace(/<[^>]+>/g, ' ');
  assert.match(line, /Last sent\s+Dec 18, 9:32\sPM\s+to gm@x\.test\s+Accepted/);
  assert.match(lastSentLine(null, 'UTC'), /Not sent yet/);
  assert.equal(lastSentLine(null, 'UTC', { compact: true }), '');
  assert.match(emailsView({ items: [] }, 'UTC', false), /No emails sent for this client yet/);
  const view = emailsView({ items: [{ id: '1', kind: 'weekly_report', recipient: '', subject: '<b>', status: 'failed', sent_at: '2026-12-18T21:32:00Z' }] }, 'UTC', true);
  assert.match(view, /Weekly update/);
  assert.match(view, /&lt;b&gt;/);
  assert.match(view, /href="\/settings\?tab=email"/);
});

test('admins can cancel a queued email once, it is logged, and it never sends', () => {
  add('q1', 'agreement_signed', 'queued', '2026-12-16T09:00:00Z', { deal, to: '' });
  assert.throws(() => cancelDispatch(store, { kind: 'user', id: 'm', role: 'member', name: 'M' }, 'q1'), (e) => e.status === 403);
  assert.deepEqual(cancelDispatch(store, { ...actor, name: 'Taylor Reed' }, 'q1'), { ok: true, status: 'cancelled' });
  const row = store.get('SELECT status,detail FROM dispatches WHERE id=?', 'q1');
  assert.equal(row.status, 'cancelled');
  assert.match(row.detail, /Taylor Reed/);
  const log = store.get("SELECT client_id FROM audit_log WHERE action='dispatch.cancelled' AND entity_id='q1'");
  assert.equal(log.client_id, a);
  assert.throws(() => cancelDispatch(store, actor, 'q1'), (e) => e.status === 409);
  assert.throws(() => cancelDispatch(store, actor, 'w1'), (e) => e.status === 409);
  assert.throws(() => cancelDispatch(store, actor, 'nope'), (e) => e.status === 404);
  assert.match(emailsView({ items: [{ id: 'q2', kind: 'agreement_signed', recipient: '', subject: 's', status: 'queued', sent_at: '2026-12-18T00:00:00Z' }] }, 'UTC', true), /data-action="mail-cancel"/);
  assert.doesNotMatch(emailsView({ items: [{ id: 'q2', kind: 'agreement_signed', recipient: '', subject: 's', status: 'queued', sent_at: '2026-12-18T00:00:00Z' }] }, 'UTC', false), /mail-cancel/);
});
