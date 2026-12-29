import test from 'node:test';
import assert from 'node:assert/strict';
import { configuration } from '../server/config.mjs';
import { openStore } from '../server/store.mjs';
import { loadDemo } from '../server/demo.mjs';
import { clientWorkspace, projectConnections, recordIntroduction, saveConnection } from '../server/solution-clients.mjs';
import { introductionTracker } from '../server/intro-tracker.mjs';
import { todayKey } from '../server/engagements.mjs';

// One in-memory demo workspace per test: no network and no shared state.
async function demo() {
  const store = openStore(':memory:'), config = configuration({}, { demo: true });
  await loadDemo(store, config);
  const user = store.get("SELECT * FROM users WHERE role='admin' LIMIT 1"), actor = { ...user, kind: 'user' };
  const client = store.get("SELECT id FROM clients WHERE name='Northline'").id, today = todayKey(config.timeZone);
  const add = (company, due) => {
    saveConnection(store, actor, { client_id: client, version: 0, company, person: 'Pat', category: 'other', health: 'unrated', stage: 'contacted', due });
    return find(company).key;
  };
  const find = company => clientWorkspace(store, actor, client).connections.find(n => n.company === company);
  const log = (key, kind, at, extra = {}) => recordIntroduction(store, actor, { client_id: client, key, kind, occurred_at: at, source_key: company(key) + kind + at, ...extra }, config);
  const company = key => key.slice(0, 12);
  return { store, config, actor, client, today, add, find, log };
}
const shift = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

test('logging an update clears a follow-up date that has been reached, unless a new date is given', async () => {
  const { store, today, add, find, log } = await demo(), now = new Date().toISOString();
  try {
    log(add('Late Co', shift(today, -1)), 'followup', now);
    assert.equal(find('Late Co').due, '');
    log(add('Today Co', today), 'reply', now);
    assert.equal(find('Today Co').due, '');
    log(add('Dated Co', shift(today, -1)), 'followup', now, { due: shift(today, 3) });
    assert.equal(find('Dated Co').due, shift(today, 3));
    // A date still ahead stays, and so does a passed date when the activity being logged is older than it.
    log(add('Ahead Co', shift(today, 5)), 'reply', now);
    assert.equal(find('Ahead Co').due, shift(today, 5));
    log(add('Backfill Co', shift(today, -1)), 'reply', shift(today, -4) + 'T17:00:00Z');
    assert.equal(find('Backfill Co').due, shift(today, -1));
  } finally { store.db.close(); }
});

test('the project boards and Overview agree on who needs a follow-up', async () => {
  const { store, config, actor, client, today, add, log } = await demo();
  try {
    const late = add('Late Co', shift(today, -1));
    const done = add('Done Co', shift(today, -1)), never = add('Never Contacted Co', '');
    log(done, 'followup', new Date().toISOString());
    const board = projectConnections(store, [{ id: client, name: 'Northline' }], today).filter(n => n.needs_followup).map(n => n.key).sort();
    const overview = introductionTracker(store, actor, config).intros.filter(i => i.client_id === client && i.status === 'followup').map(i => i.key).sort();
    assert.deepEqual(board, overview);
    assert(board.includes(late));
    assert(!board.includes(done) && !board.includes(never));
  } finally { store.db.close(); }
});
