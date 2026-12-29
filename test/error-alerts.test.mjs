import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { alertError, dailyAlerts, queueErrorAlert, routeName } from '../server/error-alerts.mjs';
import { createApp } from '../server/app.mjs';
import { registerClaudeRoutes } from '../server/claude-oauth.mjs';
import { formToken } from '../server/clients.mjs';
import { configuration } from '../server/config.mjs';
import { registerSolutionRoutes } from '../server/solution-routes.mjs';
import { openStore } from '../server/store.mjs';
import { registerWorkspaceRoutes } from '../server/workspace-routes.mjs';

const mail = { resendKey: 'fixture', resendFrom: 'app@example.test' };
const base = { errorAlertEmail: 'owner@example.test', mail, serverless: true, origin: new URL('https://app.example.test'), linkSecret: 'x'.repeat(40) };
const open = t => { const store = openStore(':memory:'); t.after(() => store.db.close()); return store; };
const rows = store => store.all("SELECT * FROM dispatches WHERE kind='error_alert' ORDER BY created_at");
const crash = (place, error = new TypeError('Northline ana@client.test')) => ({ place, error, incident: 'ref-1' });

test('alerts are off until an address is set', t => {
  const store = open(t);
  assert.equal(queueErrorAlert(store, { ...base, errorAlertEmail: '' }, crash('GET /api/a')), null);
  assert.equal(queueErrorAlert(store, { ...base, mail: {} }, crash('GET /api/a')), null);
  assert.equal(rows(store).length, 0);
  const env = { DATABASE_PATH: ':memory:', LINK_SECRET: 'x'.repeat(40) };
  assert.equal(configuration(env).errorAlertEmail, '');
  assert.equal(configuration({ ...env, ERROR_ALERT_EMAIL: 'Owner@Example.test' }).errorAlertEmail, 'owner@example.test');
});

test('the same error emails once a day, and at most five alerts go out a day', t => {
  const store = open(t);
  assert(queueErrorAlert(store, base, crash('GET /api/a')));
  assert.equal(queueErrorAlert(store, base, crash('GET /api/a')), null);
  for (let i = 0; i < 10; i++) queueErrorAlert(store, base, crash('GET /api/other/' + i));
  assert.equal(rows(store).length, dailyAlerts);
  assert.equal(rows(store).filter(row => /last alert for today/.test(row.body)).length, 1);
  assert(rows(store).every(row => row.recipient === 'owner@example.test'));
  store.run("UPDATE dispatches SET dedupe_key=replace(dedupe_key,'error:','error:past-')");
  assert(queueErrorAlert(store, base, crash('GET /api/a')), 'a new day starts again');
});

test('the email says what broke and links to the logs, with nothing from the error message', async t => {
  const store = open(t), sent = [];
  const error = Object.assign(new Error('duplicate key ana@client.test'), { name: 'Bad <name>', code: '23505' });
  await alertError(store, base, crash('POST /api/onboard/:id/draft', error), async (url, options) => {
    sent.push(options.body); return new Response(JSON.stringify({ id: 'mail-1' }), { status: 200 });
  });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /POST \/api\/onboard\/:id\/draft/);
  assert.match(sent[0], /Error 23505/);
  assert.match(sent[0], /vercel\.com\/d\?to=/);
  assert.doesNotMatch(sent[0], /client\.test|duplicate key|Bad/);
  assert.equal(rows(store)[0].status, 'accepted');
});

test('a broken alert never throws', async t => {
  const store = open(t);
  await alertError(store, base, crash('GET /api/a'), async () => { throw new Error('offline'); });
  await alertError({ tx() { throw new Error('database down'); } }, base, crash('GET /api/b'));
});

test('every declared route turns into a plain name', () => {
  const names = [], route = (method, path) => names.push(routeName(new RegExp(`^${path}$`)));
  for (const register of [registerWorkspaceRoutes, registerSolutionRoutes, registerClaudeRoutes]) register(route, {}, {});
  assert(names.length > 50);
  assert.deepEqual(names.filter(name => !/^[a-z/:-]+$/.test(name)), []);
  assert.equal(routeName(/^\/api\/onboard\/([\w.-]{80})\/draft$/), '/api/onboard/:id/draft');
  assert.equal(routeName(/^\/api\/admin\/import\/(preview|apply)$/), '/api/admin/import/:id');
});

test('a crash behind a private intake link queues an alert without the link key', async t => {
  const store = open(t);
  const config = { ...configuration({ DATABASE_PATH: ':memory:', LINK_SECRET: 'x'.repeat(40) }), mail, errorAlertEmail: 'owner@example.test' };
  const server = createApp(store, config); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => server.close());
  config.appHosts.add(`127.0.0.1:${server.address().port}`);
  store.db.exec('ALTER TABLE form_links RENAME TO form_links_gone');
  const key = formToken('00000000-0000-0000-0000-000000000000', config.linkSecret);
  const log = console.error; console.error = () => {}; t.after(() => { console.error = log; });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/onboard/${key}`), body = await response.json();
  assert.equal(response.status, 500);
  while (!rows(store).length) await new Promise(resolve => setTimeout(resolve, 10));
  const [alert] = rows(store);
  assert.equal(alert.subject, 'Something broke in the client intake form');
  assert.match(alert.body, /Request: GET \/api\/onboard\/:id\n/);
  assert(alert.body.includes(body.incident));
  assert.match(alert.body, /Code: [\w-]+\.mjs:\d+/);
  assert(!(alert.subject + alert.body + alert.dedupe_key).includes(key.split('.')[1]));
});
