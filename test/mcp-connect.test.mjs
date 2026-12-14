import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { bootstrap } from '../server/accounts.mjs';
import { createApp } from '../server/app.mjs';
import { openStore } from '../server/store.mjs';
import { network } from '../server/oauth.mjs';
import { actions, excluded, routeKey } from '../server/mcp-catalog.mjs';

const password = 'Example-Test-Password-24';
const redirect = 'https://claude.ai/api/mcp/auth_callback';

async function fixture(t) {
  let database = ':memory:', cleanupDatabase;
  if (process.env.BRANDED_TEST_DATABASE_URL) {
    const url = new URL(process.env.BRANDED_TEST_DATABASE_URL);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Use a local disposable Postgres for tests.');
    const control = new pg.Client({ connectionString: url.href });
    await control.connect();
    const schema = 'qa_' + randomUUID().replaceAll('-', '');
    await control.query('CREATE SCHEMA ' + schema);
    url.searchParams.set('options', '-c search_path=' + schema + ',public');
    database = url.href;
    cleanupDatabase = async () => { await control.query('DROP SCHEMA ' + schema + ' CASCADE'); await control.end(); };
  }
  const store = openStore(database);
  const config = { production: false, demo: false, origin: new URL('http://127.0.0.1:1'), timeZone: 'America/New_York', mediaFollowupDays: 3,
    linkSecret: 'disposable-test-link-secret-0123456789', oauth: null, mcpOrigins: new Set() };
  const server = createApp(store, config);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  config.origin = new URL(`http://127.0.0.1:${server.address().port}`);
  config.mcpOrigins.add(config.origin.origin);
  t.after(async () => { const closed = new Promise(resolve => server.close(resolve)); server.closeAllConnections(); await closed; store.db.close(); if (cleanupDatabase) await cleanupDatabase(); });
  const resource = new URL('/mcp', config.origin).href;
  const http = (path, { method = 'GET', body, cookie, headers = {}, form } = {}) => fetch(new URL(path, config.origin), { method, redirect: 'manual',
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json', Origin: config.origin.origin } : {}),
      ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : form ? { body: new URLSearchParams(form).toString() } : {}) });
  const check = async (path, options, status = 200) => {
    const res = await http(path, options), text = await res.text(), result = text ? JSON.parse(text) : null;
    assert.equal(res.status, status, `${path}: ${text}`);
    return { result, res };
  };
  const activate = async link => {
    const { res } = await check(`/api${link}`, { method: 'POST', body: { password } });
    return res.headers.get('set-cookie').split(';')[0];
  };
  const admin = await activate(bootstrap(store, 'First Admin', 'admin@example.test').path);
  const as = cookie => async (path, body, method, status) => (await check(path, { cookie, method: method || (body === undefined ? 'GET' : 'POST'),
    ...(body === undefined ? {} : { body }) }, status)).result;
  const member = async (name, email) => {
    const invited = await as(admin)('/api/admin/accounts', { name, email, role: 'member', delivery: 'link' });
    return { id: invited.user.id, cookie: await activate(invited.setup.path) };
  };
  let rpcId = 0;
  const rpc = async (token, method, params = {}, status = 200) => {
    const res = await http('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: ++rpcId, method, params },
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' } });
    const json = await res.json();
    assert.equal(res.status, status, JSON.stringify(json));
    return { body: json.result ?? json.error, res };
  };
  const call = async (token, name, args) => (await rpc(token, 'tools/call', { name, arguments: args })).body.structuredContent;
  const act = async (token, method, path, extra = {}) => call(token, 'run_app_action', { method, path, ...extra });
  return { store, config, resource, http, check, admin, as, member, rpc, call, act, server };
}

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

async function register(f, uris = [redirect], name = 'Claude') {
  return (await f.check('/oauth/register', { method: 'POST', body: { client_name: name, redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'], token_endpoint_auth_method: 'none' } }, 201)).result;
}

// Runs the consent screen's two calls the way the page does, and returns the code from the redirect.
async function authorize(f, cookie, clientId, { uri = redirect, challenge, resource = f.resource, state = 'xyz' } = {}) {
  const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: uri, code_challenge: challenge,
    code_challenge_method: 'S256', state, scope: 'mcp offline_access', ...(resource ? { resource } : {}) }).toString();
  const view = await f.as(cookie)('/api/oauth/authorize?' + query);
  if (view.redirect) return { redirect: new URL(view.redirect) };
  const approved = await f.as(cookie)('/api/oauth/authorize', { query, decision: 'approve' });
  const url = new URL(approved.redirect);
  return { view, url, code: url.searchParams.get('code') };
}

const exchange = (f, form, status = 200) => f.check('/oauth/token', { method: 'POST', form }, status).then(r => r.result);

async function connect(f, cookie, clientId) {
  const { verifier, challenge } = pkce();
  const { code } = await authorize(f, cookie, clientId, { challenge });
  return exchange(f, { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier, resource: f.resource });
}

test('discovery, registration and the full sign-in flow act as the signed-in person until disconnected', async t => {
  const f = await fixture(t);
  const challenge = await f.http('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'initialize' } });
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get('www-authenticate'), /resource_metadata="http:\/\/127\.0\.0\.1:\d+\/\.well-known\/oauth-protected-resource\/mcp", scope="mcp"/);
  const prm = (await f.check('/.well-known/oauth-protected-resource/mcp')).result;
  assert.equal(prm.resource, f.resource);
  assert.deepEqual(prm.authorization_servers, [f.config.origin.origin]);
  const meta = await f.check('/.well-known/oauth-authorization-server');
  assert.equal(meta.res.headers.get('access-control-allow-origin'), '*');
  assert.equal(meta.result.issuer, f.config.origin.origin);
  assert.deepEqual(meta.result.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(meta.result.token_endpoint_auth_methods_supported, ['none']);
  assert.equal(meta.result.client_id_metadata_document_supported, true);
  assert.equal(meta.result.authorization_response_iss_parameter_supported, true);
  const preflight = await f.http('/oauth/token', { method: 'OPTIONS', headers: { Origin: 'https://inspector.example', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.equal((await f.http('/oauth/authorize?client_id=x')).status, 200, 'the consent page is served by the app shell');

  const client = await register(f);
  assert.match(client.client_id, /^bntc_/);
  assert.equal(client.token_endpoint_auth_method, 'none');
  await f.check('/oauth/register', { method: 'POST', body: { redirect_uris: ['http://evil.example/cb'] } }, 400);
  await f.check('/oauth/register', { method: 'POST', body: { redirect_uris: ['javascript:alert(1)'] } }, 400);

  const { verifier, challenge: codeChallenge } = pkce();
  await f.check('/api/oauth/authorize', { method: 'POST', body: { query: 'x=1', decision: 'approve' } }, 401);
  const signedOut = (await f.check('/api/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: client.client_id,
    redirect_uri: redirect, code_challenge: codeChallenge, code_challenge_method: 'S256' }))).result;
  assert.equal(signedOut.signed_in, false);
  assert.equal(signedOut.name, 'Claude');
  assert.equal(signedOut.redirect_host, 'claude.ai');
  const { url, code, view } = await authorize(f, f.admin, client.client_id, { challenge: codeChallenge });
  assert.equal(view.signed_in, true);
  assert.equal(url.origin + url.pathname, redirect);
  assert.equal(url.searchParams.get('state'), 'xyz');
  assert.equal(url.searchParams.get('iss'), f.config.origin.origin);
  const tokens = await exchange(f, { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier, resource: f.resource });
  assert.match(tokens.access_token, /^bnta_/);
  assert.match(tokens.refresh_token, /^bntr_/);
  assert.equal(tokens.token_type, 'Bearer');
  assert.equal(tokens.expires_in, 3600);
  assert.equal(f.store.get('SELECT count(*) n FROM mcp_connections WHERE refresh_hash=?', tokens.refresh_token).n, 0, 'tokens are stored hashed');

  const init = await f.rpc(tokens.access_token, 'initialize', { protocolVersion: '2025-11-25' });
  assert.match(init.body.instructions, /First Admin/);
  const names = (await f.rpc(tokens.access_token, 'tools/list')).body.tools.map(tool => tool.name);
  for (const name of ['list_app_actions', 'run_app_action', 'log_reply', 'move_sales_stage', 'add_media_campaign_targets', 'get_client_workspace']) assert(names.includes(name), name);
  const created = await f.act(tokens.access_token, 'POST', '/api/clients', { body: { name: 'Connected Client' } });
  assert.equal(created.status, 200);
  assert.equal((await f.call(tokens.access_token, 'find_clients', {})).items[0].name, 'Connected Client');
  const listed = await f.call(tokens.access_token, 'list_app_actions', {});
  assert(listed.areas.some(area => area.area === 'Settings'), 'admins see settings actions');
  assert(listed.areas.flatMap(area => area.actions).some(row => row.path === '/api/clients/{client_id}/notes' && /key\*/.test(row.input) && !/client_id/.test(row.input)));
  assert.equal((await f.as(f.admin)('/api/mcp/connections')).mine[0].label, 'Claude');

  const refreshed = await exchange(f, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id, resource: f.resource });
  assert.notEqual(refreshed.refresh_token, tokens.refresh_token);
  const retried = await exchange(f, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id });
  assert.ok(retried.access_token, 'a lost refresh response can be retried briefly');
  await exchange(f, { grant_type: 'refresh_token', refresh_token: retried.refresh_token, client_id: 'someone-else' }, 400);
  assert.equal((await f.rpc(retried.access_token, 'tools/list')).res.status, 200);

  await f.check('/oauth/revoke', { method: 'POST', form: { token: retried.refresh_token, client_id: client.client_id } });
  await f.rpc(retried.access_token, 'tools/list', {}, 401);
  await f.rpc(tokens.access_token, 'tools/list', {}, 401);
  assert.equal((await exchange(f, { grant_type: 'refresh_token', refresh_token: retried.refresh_token, client_id: client.client_id }, 400)).error, 'invalid_grant');
  const audit = (await f.as(f.admin)('/api/admin/audit')).items.map(row => row.action);
  for (const action of ['oauth.approved', 'oauth.granted', 'oauth.refreshed', 'oauth.revoked', 'mcp.action']) assert(audit.includes(action), action);
});

test('sign-in rejects wrong redirects, reused codes, bad verifiers, other resources and disabled or disconnected people', async t => {
  const f = await fixture(t);
  const client = await register(f);
  const { verifier, challenge } = pkce();
  await f.check('/api/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: 'https://claude.ai/other',
    code_challenge: challenge, code_challenge_method: 'S256' }), { cookie: f.admin }, 400);
  await f.check('/api/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: 'bntc_unknown', redirect_uri: redirect,
    code_challenge: challenge, code_challenge_method: 'S256' }), { cookie: f.admin }, 400);
  const noPkce = (await f.as(f.admin)('/api/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: redirect, state: 's1' }))).redirect;
  assert.equal(new URL(noPkce).searchParams.get('error'), 'invalid_request');
  assert.equal(new URL(noPkce).searchParams.get('iss'), f.config.origin.origin);
  const plain = await authorize(f, f.admin, client.client_id, { challenge: 'x'.repeat(43), resource: 'https://elsewhere.example/mcp' });
  assert.equal(plain.redirect.searchParams.get('error'), 'invalid_target');
  const denied = await f.as(f.admin)('/api/oauth/authorize', { query: new URLSearchParams({ response_type: 'code', client_id: client.client_id,
    redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'd' }).toString(), decision: 'deny' });
  assert.equal(new URL(denied.redirect).searchParams.get('error'), 'access_denied');

  const base = { grant_type: 'authorization_code', redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier };
  let { code } = await authorize(f, f.admin, client.client_id, { challenge });
  assert.equal((await exchange(f, { ...base, code, redirect_uri: 'https://claude.ai/other' }, 400)).error, 'invalid_grant');
  assert.equal((await exchange(f, { ...base, code }, 400)).error, 'invalid_grant', 'a code works once, even after a failed attempt');
  ({ code } = await authorize(f, f.admin, client.client_id, { challenge }));
  assert.equal((await exchange(f, { ...base, code, code_verifier: pkce().verifier }, 400)).error, 'invalid_grant');
  ({ code } = await authorize(f, f.admin, client.client_id, { challenge }));
  assert.equal((await exchange(f, { ...base, code, resource: 'https://elsewhere.example/mcp' }, 400)).error, 'invalid_target');
  ({ code } = await authorize(f, f.admin, client.client_id, { challenge }));
  const good = await exchange(f, { ...base, code });
  assert.equal((await exchange(f, { ...base, code }, 400)).error, 'invalid_grant');
  await f.rpc(good.access_token, 'tools/list', {}, 401);
  assert(f.store.get('SELECT revoked_at FROM mcp_connections').revoked_at, 'reusing a code disconnects what it issued');
  assert.equal((await exchange(f, { grant_type: 'password', client_id: client.client_id }, 400)).error, 'unsupported_grant_type');
  await f.check('/oauth/token', { method: 'POST', body: { grant_type: 'authorization_code' } }, 400);

  const person = await f.member('Morgan Member', 'morgan@example.test');
  const tokens = await connect(f, person.cookie, client.client_id);
  assert.equal((await f.rpc(tokens.access_token, 'tools/list')).res.status, 200);
  await f.as(f.admin)(`/api/admin/accounts/${person.id}`, { enabled: false }, 'PATCH');
  await f.rpc(tokens.access_token, 'tools/list', {}, 401);
  assert.equal((await exchange(f, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id }, 400)).error, 'invalid_grant');
  await f.as(f.admin)(`/api/admin/accounts/${person.id}`, { enabled: true }, 'PATCH');
  await f.rpc(tokens.access_token, 'tools/list', {}, 401);

  const again = await connect(f, f.admin, client.client_id);
  const connection = (await f.as(f.admin)('/api/mcp/connections')).mine[0];
  await f.as(f.admin)(`/api/mcp/connections/${connection.id}/disconnect`, {});
  await f.rpc(again.access_token, 'tools/list', {}, 401);
  assert.equal((await exchange(f, { grant_type: 'refresh_token', refresh_token: again.refresh_token, client_id: client.client_id }, 400)).error, 'invalid_grant');

  const stolen = await connect(f, f.admin, client.client_id);
  const rotated = await exchange(f, { grant_type: 'refresh_token', refresh_token: stolen.refresh_token, client_id: client.client_id });
  f.store.run('UPDATE mcp_connections SET rotated_at=rotated_at-600000 WHERE refresh_hash IS NOT NULL AND revoked_at IS NULL');
  await exchange(f, { grant_type: 'refresh_token', refresh_token: stolen.refresh_token, client_id: client.client_id }, 400);
  await f.rpc(rotated.access_token, 'tools/list', {}, 401);
});

test('client metadata documents identify Claude Code with any loopback port and reject mismatched documents', async t => {
  const f = await fixture(t);
  const clientId = 'https://claude.example.test/oauth/claude-code-client-metadata';
  const local = globalThis.fetch;
  t.mock.method(network, 'lookup', async () => [{ address: '203.0.113.10', family: 4 }]);
  t.mock.method(globalThis, 'fetch', (input, options) => {
    const url = String(input);
    if (url === clientId) return Promise.resolve(Response.json({ client_id: clientId, client_name: 'Claude Code', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'] }));
    if (url === 'https://bad.example.test/client.json') return Promise.resolve(Response.json({ client_id: 'https://other.example/client.json', redirect_uris: [redirect] }));
    return local(input, options);
  });
  const { verifier, challenge } = pkce();
  const uri = 'http://localhost:51234/callback';
  const { code, view } = await authorize(f, f.admin, clientId, { uri, challenge });
  assert.equal(view.client_host, 'claude.example.test');
  assert.equal(view.loopback, true);
  const tokens = await exchange(f, { grant_type: 'authorization_code', code, redirect_uri: uri, client_id: clientId, code_verifier: verifier });
  assert.equal((await f.rpc(tokens.access_token, 'tools/list')).res.status, 200);
  await f.check('/api/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: 'http://localhost:9/other',
    code_challenge: challenge, code_challenge_method: 'S256' }), { cookie: f.admin }, 400);
  await f.check('/api/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: 'https://bad.example.test/client.json', redirect_uri: redirect,
    code_challenge: challenge, code_challenge_method: 'S256' }), { cookie: f.admin }, 400);
  network.lookup.mock.mockImplementation(async () => [{ address: '10.0.0.5', family: 4 }]);
  await f.check('/api/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: 'https://internal.example.test/client.json', redirect_uri: redirect,
    code_challenge: challenge, code_challenge_method: 'S256' }), { cookie: f.admin }, 400);
});

test('the action tool holds a member to their own clients and lets an admin run admin actions', async t => {
  const f = await fixture(t);
  const person = await f.member('Morgan Member', 'morgan@example.test');
  const mine = (await f.as(f.admin)('/api/clients', { name: 'Assigned Client', member_ids: [person.id] })).client;
  const other = (await f.as(f.admin)('/api/clients', { name: 'Someone Else’s Client' })).client;
  const client = await register(f);
  const member = (await connect(f, person.cookie, client.client_id)).access_token;
  const visible = await f.act(member, 'GET', '/api/clients');
  assert.deepEqual(visible.data.items.map(row => row.id), [mine.id]);
  const hidden = await f.act(member, 'GET', `/api/clients/${other.id}/workspace`);
  assert.match(hidden.error, /not found/i);
  assert.equal(hidden.status, 404);
  assert.equal((await f.act(member, 'GET', `/api/clients/${mine.id}/workspace`)).status, 200);
  assert.equal((await f.act(member, 'GET', '/api/admin/accounts')).status, 403);
  assert.equal((await f.act(member, 'POST', '/api/clients', { body: { name: 'Not allowed' } })).status, 403);
  const note = await f.act(member, 'POST', `/api/clients/${mine.id}/notes`, { body: { body: 'Met the buyer at the trade show.', source_key: 'note-1' } });
  assert.equal(note.status, 200, JSON.stringify(note));
  assert.equal((await f.act(member, 'POST', `/api/clients/${other.id}/notes`, { body: { body: 'Nope', source_key: 'note-2' } })).status, 404);
  assert(!(await f.call(member, 'list_app_actions', {})).areas.some(area => area.actions.some(row => row.path.startsWith('/api/admin/'))));
  assert.equal((await f.act(member, 'POST', '/api/session', { body: { email: 'a', password: 'b' } })).status, 403);
  assert.equal((await f.act(member, 'POST', '/api/mcp/tokens', { body: { label: 'x' } })).status, 403);
  assert.equal((await f.act(member, 'GET', '/api/nothing-here')).status, 404);
  assert.equal((await f.act(member, 'DELETE', '/api/clients')).status, 405);
  assert.equal((await f.act(member, 'GET', '/api/clients', { body: {} })).status, 400);

  const owner = (await connect(f, f.admin, client.client_id)).access_token;
  const invited = await f.act(owner, 'POST', '/api/admin/inquiry-sources', { body: { line: 'solutions', label: 'Website', owner_id: person.id } });
  assert.equal(invited.status, 200, JSON.stringify(invited));
  assert.equal((await f.act(owner, 'GET', '/api/admin/operations')).data.sources[0].label, 'Website');
  assert.equal((await f.act(owner, 'PATCH', `/api/admin/accounts/${person.id}`, { body: { role: 'admin' } })).data.user.role, 'admin');
  const audit = (await f.as(f.admin)('/api/admin/audit?action=account.updated')).items[0];
  assert.equal(audit.actor_id, (await f.as(f.admin)('/api/session')).user.id);
});

test('files and exports come back as base64 through the action tool, with a clear size limit', async t => {
  const f = await fixture(t);
  const client = await register(f);
  const owner = (await connect(f, f.admin, client.client_id)).access_token;
  const deal = await f.as(f.admin)('/api/workspaces/solutions/engagements', { client_mode: 'new', company: 'Export Co' });
  const csv = await f.act(owner, 'GET', '/api/project-library/export');
  assert.equal(csv.status, 200);
  assert.match(csv.file.mime, /^text\/csv/);
  assert.match(csv.file.name, /\.csv$/);
  assert.match(Buffer.from(csv.file.data, 'base64').toString('utf8'), /"Project","Client"/);
  const bytes = Buffer.from('%PDF-1.4 small agreement');
  const upload = await f.act(owner, 'POST', `/api/engagements/${deal.id}/files`, { body: { name: 'agreement.pdf', data: bytes.toString('base64'), purpose: 'agreement' } });
  assert.equal(upload.status, 200, JSON.stringify(upload));
  const fileId = upload.data.file?.id ?? upload.data.id;
  const download = await f.act(owner, 'GET', `/api/files/${fileId}`);
  assert.equal(download.file.name, 'agreement.pdf');
  assert.equal(download.file.mime, 'application/pdf');
  assert.equal(Buffer.from(download.file.data, 'base64').toString(), bytes.toString());
  const streamed = Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(3 * 1024 * 1024)]);
  const medium = await f.act(owner, 'POST', `/api/engagements/${deal.id}/files`, { body: { name: 'brief.pdf', data: streamed.toString('base64'), purpose: 'collateral' } });
  const piped = await f.act(owner, 'GET', `/api/files/${medium.data.file?.id ?? medium.data.id}`);
  assert(Buffer.from(piped.file.data, 'base64').equals(streamed), 'a streamed download arrives whole');
  const large = Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(5 * 1024 * 1024)]);
  const big = await f.act(owner, 'POST', `/api/engagements/${deal.id}/files`, { body: { name: 'deck.pdf', data: large.toString('base64'), purpose: 'collateral' } });
  assert.equal(big.status, 200, JSON.stringify(big));
  const tooLarge = await f.act(owner, 'GET', `/api/files/${big.data.file?.id ?? big.data.id}`);
    assert.equal(tooLarge.status, 413);
  assert.match(tooLarge.error, /deck\.pdf is 5\.0 MB.*get_client_asset/);
});

test('personal tokens and job credentials keep working with no expiry until revoked', async t => {
  const f = await fixture(t);
  const person = await f.member('Morgan Member', 'morgan@example.test');
  const created = await f.as(person.cookie)('/api/mcp/tokens', { label: 'Claude Code on my laptop' });
  assert.match(created.token, /^bntp_/);
  assert.equal(created.expires_at, null);
  assert.equal(f.store.get('SELECT expires_at FROM mcp_connections WHERE id=?', created.id).expires_at, null);
  f.store.run('UPDATE mcp_connections SET created_at=created_at-? WHERE id=?', 5 * 365 * 86400000, created.id);
  const tools = (await f.rpc(created.token, 'tools/list')).body.tools.map(tool => tool.name);
  assert(tools.includes('run_app_action'));
  assert.equal((await f.act(created.token, 'GET', '/api/profile')).data.name, 'Morgan Member');
  const listed = await f.as(person.cookie)('/api/mcp/connections');
  assert.equal(listed.mine[0].label, 'Claude Code on my laptop');
  assert.equal(listed.team, undefined);
  assert.equal((await f.as(f.admin)('/api/mcp/connections')).team[0].user_name, 'Morgan Member');
  await f.as(f.admin)(`/api/mcp/connections/${created.id}/disconnect`, {});
  await f.rpc(created.token, 'tools/list', {}, 401);
  await f.as(person.cookie)(`/api/mcp/connections/${created.id}/disconnect`, {}, 'POST', 404);
  const expiring = await f.as(person.cookie)('/api/mcp/tokens', { label: 'Short', days: 1 });
  assert.ok(expiring.expires_at);

  const job = await f.as(f.admin)('/api/admin/job-tokens', { label: 'Nightly job', all_clients: true });
  assert.equal(job.expires_at, null);
  const tools2 = (await f.rpc(job.token, 'tools/list')).body.tools.map(tool => tool.name);
  assert(tools2.includes('log_reply') && !tools2.includes('run_app_action'), 'job credentials keep their curated tools only');
  const row = (await f.as(f.admin)('/api/admin/job-tokens')).items.find(item => item.id === job.id);
  assert(row.expires_at > Date.UTC(9000, 0, 1));
});

test('every registered route has a catalog entry or an explicit exclusion', async t => {
  const f = await fixture(t);
  const keys = f.server.appRoutes.map(route => routeKey(route));
  const missing = keys.filter(key => !Object.hasOwn(actions, key) && !Object.hasOwn(excluded, key));
  assert.deepEqual(missing, [], 'Add these routes to server/mcp-catalog.mjs (actions, or excluded with a reason):\n  ' + missing.join('\n  '));
  const stale = [...Object.keys(actions), ...Object.keys(excluded)].filter(key => !keys.includes(key));
  assert.deepEqual(stale, [], 'These catalog entries no longer match a route:\n  ' + stale.join('\n  '));
  assert.deepEqual(keys.filter(key => Object.hasOwn(actions, key) && Object.hasOwn(excluded, key)), [], 'A route is both an action and excluded.');
  assert.equal(new Set(keys).size, keys.length, 'Two routes share one catalog key.');
  for (const [key, [area, description]] of Object.entries(actions)) assert(area && description, key);
});
