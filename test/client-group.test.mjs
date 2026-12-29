import test from 'node:test';
import assert from 'node:assert/strict';
import { configuration } from '../server/config.mjs';
import { openStore } from '../server/store.mjs';
import { loadDemo } from '../server/demo.mjs';
import { createClient } from '../server/clients.mjs';
import { clientWorkspace, savePerson } from '../server/solution-clients.mjs';

test('the contact typed in Add client shows in Client group, and editing it does not add a second person', async () => {
  const store = openStore(':memory:');
  try {
    await loadDemo(store, configuration({}, { demo: true }));
    const actor = { ...store.get("SELECT * FROM users WHERE role='admin' LIMIT 1"), kind: 'user' };
    const people = id => clientWorkspace(store, actor, id).people;
    const later = createClient(store, actor, { name: 'Later Co', contact: 'Robin Vale Smith', contact_email: 'robin@later.example' });
    const [robin] = people(later.id);
    assert.deepEqual([people(later.id).length, robin.first_name, robin.last_name, robin.email], [1, 'Robin', 'Vale Smith', 'robin@later.example']);
    savePerson(store, actor, { client_id: later.id, key: robin.key, version: robin.version, first_name: 'Robin', last_name: 'Vale', title: 'CEO' });
    assert.deepEqual(people(later.id).map(p => [p.last_name, p.title, p.email]), [['Vale', 'CEO', 'robin@later.example']]);
    const onBoard = createClient(store, actor, { name: 'Board Co', pipeline_stage: 'outreach', contact_email: 'only@board.example' });
    assert.deepEqual(people(onBoard.id).map(p => p.email), ['only@board.example']);
    assert.deepEqual(people(createClient(store, actor, { name: 'Nobody Co' }).id), []);
  } finally { store.db.close(); }
});
