import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { blockedFileName, uploadPartBytes } from '../public/solution-model.mjs';
import { bootstrap } from '../server/accounts.mjs';
import { copyFormLink, insertClient } from '../server/clients.mjs';
import { dealUpload, intakeUpload, renameFile } from '../server/files.mjs';
import { openStore } from '../server/store.mjs';

const config = { linkSecret: 'disposable-test-link-secret-0123456789' };
const b64 = bytes => Buffer.from(bytes).toString('base64');
const refused = { status: 400, message: /Programs, scripts and web pages/ };
function setup(t) {
  const store = openStore(':memory:');
  t.after(() => store.db.close());
  bootstrap(store, 'Admin', 'admin@example.test');
  const actor = { kind: 'user', ...store.get('SELECT id,name,role FROM users') };
  const client = insertClient(store, actor, { name: 'Upload Co' });
  const token = copyFormLink(store, actor, client.id, config.linkSecret).path.split('/').at(-1);
  const staff = (name, bytes = 'hello', extra = {}) => dealUpload(store, actor, client.id, { name, purpose: 'asset', data: b64(bytes), ...extra }, config);
  const intake = (name, bytes = 'hello', extra = {}) => intakeUpload(store, token, { name, purpose: 'asset', data: b64(bytes), ...extra }, config);
  return { store, actor, staff, intake };
}

test('programs, scripts, web pages, shortcuts and disc images are refused on the staff form and the intake link', async t => {
  const { store, staff, intake } = setup(t);
  for (const name of ['setup.exe', 'SETUP.EXE', 'invoice.pdf.exe', 'setup.exe.', 'setup.exe ', 'run.bat', 'a.ps1', 'a.js', 'page.html', 'link.lnk', 'disc.iso', 'phone.apk'])
    for (const upload of [staff, intake]) await assert.rejects(upload(name), refused, name);
  assert.equal(store.get('SELECT count(*) n FROM attachments').n, 0);
});

test('client files still upload, including formats the app does not know', async t => {
  const { staff, intake } = setup(t);
  for (const name of ['deck.pptx', 'brief.docx', 'book.xlsm', 'reel.mp4', 'files.zip', 'export.custom', 'notes.txt', 'no extension', 'exe', 'v1.2 plan'])
    for (const upload of [staff, intake]) assert.equal((await upload(name)).name, name);
  assert.equal((await staff('list.csv', 'a,b')).name, 'list.csv');
  // Text that happens to start with the letters MZ is not a program.
  assert.equal((await staff('mz.txt', 'MZ' + 'notes '.repeat(40))).name, 'mz.txt');
});

test('a program renamed to look like a document is refused by its contents', async t => {
  const { intake } = setup(t);
  const windows = Buffer.alloc(256);
  windows.write('MZ', 0, 'latin1'); windows.writeUInt32LE(128, 60); windows.write('PE\0\0', 128, 'latin1');
  await assert.rejects(intake('deck.pptx', windows), refused);
  await assert.rejects(intake('deck.pptx', Buffer.from('7f454c4602010100', 'hex')), refused);
  await assert.rejects(intake('deck.pptx', Buffer.from('cffaedfe07000001', 'hex')), refused);
});

test('a large program is refused at its first part, and renaming cannot create one', async t => {
  const { store, actor, staff, intake } = setup(t);
  const part = Buffer.alloc(uploadPartBytes, 122), extra = { upload_id: randomUUID(), part: 0, size: uploadPartBytes * 2 };
  for (const upload of [staff, intake]) await assert.rejects(upload('big.exe', part, extra), refused);
  assert.equal(store.get('SELECT count(*) n FROM staged_uploads').n, 0);
  const file = await staff('no extension');
  assert.throws(() => renameFile(store, actor, file.id, { name: 'setup.exe' }), { status: 400 });
  assert.equal(renameFile(store, actor, file.id, { name: 'Read me' }).name, 'Read me');
});

test('a program uploaded before this rule keeps working', async t => {
  const { store, actor, staff } = setup(t);
  const file = await staff('old.bin');
  store.run("UPDATE attachments SET name='old.exe' WHERE id=?", file.id);
  assert.equal(renameFile(store, actor, file.id, { name: 'older' }).name, 'older.exe');
  assert.equal(blockedFileName('older.exe'), true);
});
