import test from 'node:test';
import assert from 'node:assert/strict';
import { bodySections, itemParts, shortDay } from '../public/weekly-items.mjs';

test('itemParts splits date, title, status tags and due date', () => {
  assert.deepEqual(itemParts('2026-12-18 · BrightFork Burgers · Morgan Ellis · Introduction email sent · Introduced by email. · Due 2026-12-20'), {
    date: '2026-12-18', title: 'BrightFork Burgers', rest: ['Morgan Ellis', 'Introduced by email.'],
    tags: [{ label: 'Introduction email sent', tone: 'blue' }], due: '2026-12-20',
  });
  assert.deepEqual(itemParts('Onboarding · Intake form sent · Done').tags, [{ label: 'Done', tone: 'green' }]);
});

test('itemParts leaves plain text alone', () => {
  assert.deepEqual(itemParts('Done'), { date: '', title: 'Done', rest: [], tags: [], due: '' });
  assert.deepEqual(itemParts('Reach operators · Due soon'), { date: '', title: 'Reach operators', rest: ['Due soon'], tags: [], due: '' });
});

test('shortDay formats ISO days without shifting time zones', () => {
  assert.equal(shortDay('2026-01-01'), 'Jan 1');
  assert.equal(shortDay('not a day'), 'not a day');
});

test('bodySections reads the saved email text, keeping multi-line items together', () => {
  assert.deepEqual(bodySections('Weekly update · X\n\nDec 1 – Dec 7, 2026\n\nIntroductions\n• a · b\n• c\nmore\n\nPress activity\nNo items recorded.'), [
    { title: 'Introductions', items: ['a · b', 'c\nmore'] }, { title: 'Press activity', items: [] },
  ]);
});
