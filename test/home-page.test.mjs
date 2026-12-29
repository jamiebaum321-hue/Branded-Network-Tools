import test from 'node:test';
import assert from 'node:assert/strict';
import { homePath } from '../public/ui.mjs';

test('signing in opens Overview, unless the person has no Solutions access', () => {
  assert.equal(homePath({ role: 'member', workspaces: ['solutions'] }), '/introductions');
  assert.equal(homePath({ role: 'admin', workspaces: [] }), '/introductions');
  assert.equal(homePath({ role: 'member', workspaces: ['media'] }), '/work');
  assert.equal(homePath({ role: 'member' }), '/work');
});
