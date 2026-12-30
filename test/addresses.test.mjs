import test from 'node:test';
import assert from 'node:assert/strict';
import { currentAddress, engagementPath } from '../public/addresses.mjs';

test('old page addresses map to the new ones, and nothing else moves', () => {
  assert.equal(currentAddress('/introductions'), '/overview');
  assert.equal(currentAddress('/admin'), '/settings');
  assert.equal(currentAddress('/work/solutions'), '/solutions/pipelines');
  assert.equal(currentAddress('/solutions'), '/solutions/pipelines');
  assert.equal(currentAddress('/work/solutions/a1b2-c3'), '/solutions/pipelines/a1b2-c3');
  // Links inside emails, and the other pages, keep their address.
  for (const path of ['/onboard/key.part', '/setup/key', '/inquire/key', '/forgot-password', '/oauth/authorize', '/clients/c1', '/projects', '/pipeline', '/work', '/work/media', '/work/solutionsx', '/overview', '/settings', '/solutions/pipelines'])
    assert.equal(currentAddress(path), path);
});

test('a deal link carries its workspace', () => {
  assert.equal(engagementPath('solutions'), '/solutions/pipelines');
  assert.equal(engagementPath('solutions', 'd1'), '/solutions/pipelines/d1');
  assert.equal(engagementPath('media', 'd1'), '/work/media/d1');
});
