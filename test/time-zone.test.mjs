import test from 'node:test';
import assert from 'node:assert/strict';
import { configuration } from '../server/config.mjs';
import { openStore } from '../server/store.mjs';
import { loadDemo } from '../server/demo.mjs';
import { clientWorkspace, recordIntroduction, saveConnection, trackerStatus } from '../server/solution-clients.mjs';
import { queueErrorAlert, queueTestAlert } from '../server/error-alerts.mjs';
import { shell, zoneLabel } from '../public/ui.mjs';

const zone = 'America/New_York';

test('the automatic follow-up is two New York days after the introduction', async () => {
  const store = openStore(':memory:'), config = configuration({}, { demo: true });
  try {
    await loadDemo(store, config);
    const actor = { ...store.get("SELECT * FROM users WHERE role='admin' LIMIT 1"), kind: 'user' }, client = store.get("SELECT id FROM clients WHERE name='Northline'").id;
    const due = (sentAt, timeZone = zone) => {
      const company = 'Co ' + sentAt + timeZone, find = () => clientWorkspace(store, actor, client).connections.find(n => n.company === company);
      saveConnection(store, actor, { client_id: client, version: 0, company, person: 'Pat', category: 'other', health: 'unrated', stage: 'contacted' });
      recordIntroduction(store, actor, { client_id: client, key: find().key, kind: 'sent', occurred_at: sentAt, source_key: company }, { ...config, timeZone });
      return find().due;
    };
    assert.equal(due('2026-12-29T20:00:00Z'), '2026-12-31'); // 3 PM
    assert.equal(due('2026-12-30T01:00:00Z'), '2026-12-31'); // 8 PM, already Dec 30 in UTC
    assert.equal(due('2026-12-30T04:59:00Z'), '2026-12-31'); // 11:59 PM
    assert.equal(due('2026-12-30T05:00:00Z'), '2027-01-01'); // midnight
    // Clocks go forward Mar 8 2026 and back Nov 1 2026.
    assert.equal(due('2026-03-08T04:30:00Z'), '2026-03-09'); // Mar 7, 11:30 PM EST
    assert.equal(due('2026-03-09T03:30:00Z'), '2026-03-10'); // Mar 8, 11:30 PM EDT
    assert.equal(due('2026-11-01T03:30:00Z'), '2026-11-02'); // Oct 31, 11:30 PM EDT
    assert.equal(due('2026-11-02T04:30:00Z'), '2026-11-03'); // Nov 1, 11:30 PM EST
    assert.equal(due('2026-12-29T20:00:00Z', 'Asia/Manila'), '2027-01-01'); // follows the setting
  } finally { store.db.close(); }
});

test('evening activity the day before a follow-up date does not hide "Needs follow-up"', () => {
  const status = (due, at) => trackerStatus({ stage: 'introduced', due, events: [{ kind: 'sent', occurred_at: at }] }, { today: '2027-01-05', zone });
  assert.equal(status('2026-12-29', '2026-12-29T01:00:00Z'), 'followup'); // Dec 28, 8 PM
  assert.equal(status('2026-12-29', '2026-12-29T04:59:00Z'), 'followup'); // Dec 28, 11:59 PM
  assert.equal(status('2026-12-29', '2026-12-29T05:00:00Z'), 'waiting'); // Dec 29, midnight
  assert.equal(status('2026-03-09', '2026-03-09T03:59:00Z'), 'followup'); // Mar 8, 11:59 PM EDT
  assert.equal(status('2026-03-09', '2026-03-09T04:00:00Z'), 'waiting');
  assert.equal(status('2026-11-02', '2026-11-02T04:59:00Z'), 'followup'); // Nov 1, 11:59 PM EST
  assert.equal(status('2026-11-02', '2026-11-02T05:00:00Z'), 'waiting');
});

test('error alert emails give the time in the workspace time zone', t => {
  const at = (now, timeZone, queue) => {
    const store = openStore(':memory:');
    t.mock.timers.enable({ apis: ['Date'], now: new Date(now) });
    try {
      queue(store, { errorAlertEmail: 'owner@example.test', mail: { resendKey: 'x', resendFrom: 'app@example.test' }, timeZone });
      return /^Time: (.*)$/m.exec(store.get('SELECT body FROM dispatches').body)[1];
    } finally { t.mock.timers.reset(); store.db.close(); }
  };
  const real = (store, config) => queueErrorAlert(store, config, { place: 'GET /api/a', error: new TypeError('x'), incident: 'ref' });
  const trial = (store, config) => queueTestAlert(store, { id: 'u1', name: 'Taylor', role: 'admin', kind: 'user' }, config);
  assert.equal(at('2026-12-30T00:04:00Z', zone, real), 'Dec 29, 2026, 7:04 PM EST');
  assert.equal(at('2026-07-01T00:04:00Z', zone, trial), 'Jun 30, 2026, 8:04 PM EDT');
});

test('the top bar names the workspace time zone beside the date', () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {} };
  assert.deepEqual([zone, 'America/Los_Angeles', 'America/Chicago', 'UTC'].map(zoneLabel), ['NY', 'LA', 'Chicago', 'UTC']);
  assert.match(shell({ id: 'u1', name: 'Taylor Reed', role: 'admin' }, '/introductions', zone), /class="top-date" title="The app’s dates use New York time">.*?\d{4} · NY<\/span>/);
});
