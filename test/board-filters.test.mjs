import test from 'node:test';
import assert from 'node:assert/strict';
import { activeFilters, applyFilters, applySort, matchesSearch } from '../public/board-filters.mjs';
import { slimStages } from '../public/workspace.mjs';

const rows = [
  { id: 'a', company: 'Kite Kitchen', owner_id: 'u1', stage: 'outreach', details: { source: 'Referral', direction: 'inbound', deal_value: 500000, due: '2026-12-20' } },
  { id: 'b', company: 'atlas Hotels', owner_id: 'u2', stage: 'agreement_sent', details: { source: 'LinkedIn', deal_value: 9000000, due: '2027-01-05' } },
  { id: 'c', company: 'Brightside', owner_id: 'u1', stage: 'won', signed_at: '2026-11-02T15:00:00Z', details: { outcome: 'Chose another advisor' } },
];
const ids = (list) => list.map((r) => r.id).join(',');
const q = (s) => new URLSearchParams(s);

test('filters combine and read dollars, dates and Signed', () => {
  assert.equal(ids(applyFilters(rows, q('owner=u1'))), 'a,c');
  assert.equal(ids(applyFilters(rows, q('stage=signed&stage=outreach'))), 'a,c');
  assert.equal(ids(applyFilters(rows, q('source=Referral&source=LinkedIn&deal_value_min=10000'))), 'b');
  assert.equal(ids(applyFilters(rows, q('deal_value_max=5000'))), 'a');
  assert.equal(ids(applyFilters(rows, q('due_from=2026-12-01&due_to=2026-12-31'))), 'a');
  assert.equal(ids(applyFilters(rows, q('signed_from=2026-11-01'))), 'c');
  assert.equal(ids(applyFilters(rows, q('outcome=ANOTHER'))), 'c');
  assert.equal(ids(applyFilters(rows, q('direction=outbound'))), '');
  assert.equal(ids(applyFilters(rows, q('deal_value_min=abc'))), 'a,b,c');
});

test('sort puts empty values last both ways and ignores case for Company', () => {
  assert.equal(ids(applySort(rows, q('sort=company'))), 'b,c,a');
  assert.equal(ids(applySort(rows, q('sort=deal_value&dir=desc'))), 'b,a,c');
  assert.equal(ids(applySort(rows, q('sort=deal_value'))), 'a,b,c');
  assert.equal(ids(applySort(rows, q('sort=nonsense'))), 'a,b,c');
});

test('search matches company and contact; chips describe each filter and how to remove it', () => {
  assert.ok(matchesSearch({ company: 'Kite Kitchen', details: { contact: 'Casey Park' } }, ' casey '));
  const chips = activeFilters(q('stage=signed&deal_value_min=10000&due_to=2026-12-31&sort=company'),
    { stages: [{ id: 'signed', name: 'Signed / Won' }], owners: [] });
  assert.deepEqual(chips.map((c) => c.label + ': ' + c.text), ['Stage: Signed / Won', 'Follow-up date: until Dec 31, 2026', 'Total contract value: at least $10,000']);
  assert.equal(String(chips[0].remove), 'deal_value_min=10000&due_to=2026-12-31&sort=company');
});

test('a stage with no deals closes by itself, but hand choices win', () => {
  const stages = ['outreach', 'agreement_sent', 'signed', 'dead'].map((id) => ({ id }));
  const slim = (deals, folded, opened) => [...slimStages(stages, deals, new Set(folded), new Set(opened))].join(',');
  assert.equal(slim(rows), 'dead');
  assert.equal(slim(rows, [], ['dead']), '');
  assert.equal(slim(rows, ['outreach']), 'outreach,dead');
  assert.equal(slim([rows[2]]), 'outreach,agreement_sent,dead');
  assert.equal(slim([]), '');
});
