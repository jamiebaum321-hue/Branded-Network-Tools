import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { knownAuditActions } from '../server/audit-actions.mjs';
import { wordStart } from '../public/audit-panel.mjs';

test('every fixed action an audit() call writes is in the Action filter list', () => {
  const dir = new URL('../server/', import.meta.url);
  const written = new Set();
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.mjs'))) {
    for (const line of readFileSync(new URL(name, dir), 'utf8').split('\n')) {
      if (!/\baudit\(/.test(line) || /function audit\(/.test(line)) continue;
      for (const m of line.matchAll(/'([a-z_]+\.[a-z_.]+)'/g)) written.add(m[1]);
    }
  }
  const missing = [...written].filter((a) => !knownAuditActions.includes(a));
  assert.deepEqual(missing, [], 'add these to server/audit-actions.mjs');
  for (const a of ['client.deleted', 'client.restored', 'file.deleted', 'file.restored', 'file.renamed', 'project.deleted']) assert.ok(knownAuditActions.includes(a), a);
});

test('Action filter matches from the start of a word', () => {
  assert.ok(wordStart('Deleted', 'de'));
  assert.ok(!wordStart('Added', 'de'));
  assert.ok(wordStart('Signed in', 'in'));
  assert.ok(wordStart('Signed in', '  signed   IN '));
  assert.ok(wordStart('Note added', 'ad'));
  assert.ok(!wordStart('Renamed', 'named'));
  assert.ok(wordStart('Anything', ''));
});
