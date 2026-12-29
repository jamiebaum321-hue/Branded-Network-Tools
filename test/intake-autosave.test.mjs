import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootstrap, cleanExpired } from '../server/accounts.mjs';
import { copyFormLink, insertClient, publicForm, revokeFormLinks, saveIntake, submitIntake } from '../server/clients.mjs';
import { openStore } from '../server/store.mjs';
import { mergeDraft } from '../public/intake-autosave.mjs';

const config = { linkSecret: 'disposable-test-link-secret-0123456789' }, secret = config.linkSecret;
const answers = { company: 'Draft Co', contact_name: 'Ana', contact_email: 'ana@example.test' };
function setup(t) {
  const store = openStore(':memory:');
  t.after(() => store.db.close());
  bootstrap(store, 'Admin', 'admin@example.test');
  const actor = { kind: 'user', ...store.get('SELECT id,name,role FROM users') };
  const client = insertClient(store, actor, { name: 'Draft Co' });
  const token = copyFormLink(store, actor, client.id, secret).path.split('/').at(-1);
  return { store, actor, client, token, stored: () => store.get('SELECT draft FROM form_links').draft };
}
const changed = { status: 409, message: /Someone else changed this form/ };

test('a save from an outdated page is refused and gets the newer draft back', t => {
  const { store, token } = setup(t);
  const opened = publicForm(store, token, secret);
  const first = saveIntake(store, token, answers, secret, opened.draft_version);
  assert.equal(publicForm(store, token, secret).draft_version, first.draft_version);
  assert.throws(() => saveIntake(store, token, { ...answers, contact_name: 'Ben' }, secret, opened.draft_version), error => {
    assert.equal(error.status, 409);
    assert.equal(error.details.draft.contact_name, 'Ana');
    assert.equal(error.details.draft_version, first.draft_version);
    return true;
  });
  assert.equal(publicForm(store, token, secret).draft.contact_name, 'Ana');
  const second = saveIntake(store, token, { ...answers, contact_name: 'Ben' }, secret, first.draft_version);
  assert.equal(second.draft.contact_name, 'Ben');
});

test('submitting from an outdated page is refused, and a repeat submit is still harmless', t => {
  const { store, token } = setup(t);
  const opened = publicForm(store, token, secret);
  const { draft_version } = saveIntake(store, token, answers, secret, opened.draft_version);
  assert.throws(() => submitIntake(store, token, answers, secret, config, opened.draft_version), changed);
  const done = submitIntake(store, token, answers, secret, config, draft_version);
  assert.equal(submitIntake(store, token, answers, secret, config, draft_version).id, done.id);
});

test('pages opened before this check, which send no version, still save', t => {
  const { store, token } = setup(t);
  saveIntake(store, token, answers, secret);
  assert.equal(saveIntake(store, token, { ...answers, phone: '1' }, secret).ok, true);
});

test('the draft is cleared on submit, on cancel and after the link expires', t => {
  const submitted = setup(t), cancelled = setup(t), expired = setup(t);
  for (const f of [submitted, cancelled, expired]) { saveIntake(f.store, f.token, answers, secret); assert.match(f.stored(), /Ana/); }
  submitIntake(submitted.store, submitted.token, answers, secret, config);
  revokeFormLinks(cancelled.store, cancelled.actor, cancelled.client.id);
  expired.store.run('UPDATE form_links SET expires_at=?', Date.now() - 1);
  cleanExpired(expired.store);
  for (const f of [submitted, cancelled, expired]) assert.equal(f.stored(), '{}');
});

test('two people on one form: separate answers are combined, the same answer is a question', () => {
  const base = { company: 'Co', phone: '1', icp: 'Old', team: [{ name: 'A' }] };
  assert.deepEqual(mergeDraft({ base, mine: { ...base, phone: '2' }, theirs: { ...base, icp: 'New' }, visible: ['phone'] }),
    { answers: { ...base, phone: '2', icp: 'New' }, conflicts: [] });
  assert.deepEqual(mergeDraft({ base, mine: { ...base, phone: '2' }, theirs: { ...base, phone: '3' }, visible: [] }).conflicts, ['phone']);
  // Changed by them while it is on my screen: ask, don't swap it unseen.
  assert.deepEqual(mergeDraft({ base, mine: base, theirs: { ...base, phone: '3' }, visible: ['phone'] }).conflicts, ['phone']);
  // Blank rows and empty fields are not changes.
  assert.deepEqual(mergeDraft({ base, mine: { ...base, x: '' }, theirs: { ...base, x: '', team: [{ name: 'A', title: '' }, {}] }, visible: ['x', 'team'] }).conflicts, []);
});
