import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { configuration } from '../server/config.mjs';
import { openStore } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';
import { demoEmail, demoPassword, loadDemo } from '../server/demo.mjs';

test('the weekly update carries only notes marked for it, and never relationship ratings', async () => {
  const store = openStore(':memory:'), config = configuration({}, { demo: true });
  await loadDemo(store, config);
  const server = createApp(store, config).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    config.origin = new URL('http://127.0.0.1:' + server.address().port);
    let cookie = '';
    const call = async (path, body) => {
      const response = await fetch(new URL(path, config.origin), { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
        headers: { origin: config.origin.origin, cookie, ...(body ? { 'content-type': 'application/json' } : {}) } });
      const text = await response.text();
      assert(response.ok, path + ' ' + response.status + ' ' + text);
      cookie ||= (response.headers.get('set-cookie') || '').split(';')[0];
      return JSON.parse(text);
    };
    await call('/api/session', { email: demoEmail, password: demoPassword });
    const root = '/api/clients/' + store.get("SELECT id FROM clients WHERE name='Northline'").id;
    await call(root + '/notes', { body: 'Private thought', source_key: 'n1' });
    await call(root + '/notes', { body: 'Unticked thought', source_key: 'n2', reportable: false });
    await call(root + '/notes', { body: 'Good news to share', source_key: 'n3', reportable: true });
    const report = await call(root + '/weekly-update');
    assert.match(report.body, /Good news to share/);
    assert.doesNotMatch(report.body, /Private thought|Unticked thought|change in ownership/);
    // The connection is still reported, without its rating.
    assert.match(report.body, /Harbor Distribution · Drew Hayes · Following up/);
    assert.doesNotMatch(report.body, /At risk|Unrated|Developing| · Strong/);
    assert.equal(report.sections.find(s => s.title === 'Client notes').items.length, 1);
  } finally { server.close(); server.closeAllConnections?.(); store.db.close(); }
});

test('notes saved before the choice existed become internal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'branded-notes-')), file = join(dir, 'w.sqlite');
  try {
    openStore(file).db.close();
    // Put the database back to the version before the choice existed, with one note in it.
    const db = new DatabaseSync(file);
    db.exec(`ALTER TABLE client_notes DROP COLUMN reportable; PRAGMA user_version=11;
      INSERT INTO users(id,name,email,role,created_at) VALUES('u','Owner','o@example.test','member','2026-01-01');
      INSERT INTO clients(id,name,owner_id,created_at) VALUES('c','Example','u','2026-01-01');
      INSERT INTO client_notes VALUES('n','c','Old note','Owner','2026-01-01','','','other','k');`);
    db.close();
    const store = openStore(file);
    try {
      assert.deepEqual({ ...store.get('SELECT body,reportable FROM client_notes') }, { body: 'Old note', reportable: 0 });
    } finally { store.db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
