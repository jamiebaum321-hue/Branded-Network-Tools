import dns from 'node:dns';
import { isIP } from 'node:net';
import { createHash } from 'node:crypto';
import { AppError, audit, digest, id, requireAdmin, token } from './store.mjs';
import { rateLimit } from './accounts.mjs';
import { clientIp } from './dispatch.mjs';
import { empty, json } from './http.mjs';
import { choice, int, object, str, validate } from './validation.mjs';

// Built-in OAuth 2.1 authorization server for /mcp. Clients register with a Client ID Metadata Document (Claude,
// ChatGPT, Claude Code) or Dynamic Client Registration. Every client is public: PKCE S256 is the proof of possession.
export const NEVER = 253402300799000;
export const scopes = ['mcp'];
const accessMs = 60 * 60 * 1000, codeMs = 2 * 60 * 1000, retryMs = 2 * 60 * 1000;
const touchMs = 60 * 1000;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version', 'Access-Control-Max-Age': '600' };
const noStore = { ...cors, Pragma: 'no-cache' };
// Exposed so tests can stand in for DNS when they serve a client metadata document.
export const network = { lookup: host => dns.promises.lookup(host, { all: true }) };

export const issuer = config => config.origin.origin;
export const resourceUrl = config => new URL('/mcp', config.origin).href;
const endpoint = (config, path) => new URL(path, config.origin).href;
const loopback = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
const sha = value => createHash('sha256').update(value).digest('base64url');
const fail = (error, description, status = 400) => Object.assign(new AppError(status, description), { oauth: error });

export function resourceMetadata(config) {
  return { resource: resourceUrl(config), authorization_servers: [issuer(config), ...(config.oauth ? [config.oauth.issuer] : [])],
    scopes_supported: scopes, bearer_methods_supported: ['header'], resource_name: 'Branded Network Tools',
    resource_documentation: endpoint(config, '/connect') };
}

export function serverMetadata(config) {
  return { issuer: issuer(config), authorization_endpoint: endpoint(config, '/oauth/authorize'),
    token_endpoint: endpoint(config, '/oauth/token'), registration_endpoint: endpoint(config, '/oauth/register'),
    revocation_endpoint: endpoint(config, '/oauth/revoke'), scopes_supported: [...scopes, 'offline_access'],
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'], client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true, service_documentation: endpoint(config, '/connect') };
}

// Redirect URIs: HTTPS, loopback HTTP, or a native app's private scheme. No fragments or credentials.
function redirectUri(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (typeof value !== 'string' || value.length > 2000 || url.hash || url.username || url.password) return null;
  if (url.protocol === 'https:') return url;
  if (url.protocol === 'http:') return loopback(url.hostname) ? url : null;
  const scheme = url.protocol.slice(0, -1);
  return /^[a-z][a-z0-9+.-]*$/.test(scheme) && !['javascript', 'data', 'file', 'vbscript', 'about', 'blob', 'ftp', 'ws', 'wss', 'filesystem']
    .includes(scheme) ? url : null;
}

// Exact match, except that a loopback redirect may use any port (RFC 8252 section 7.3).
export function redirectMatches(registered, requested) {
  if (registered === requested) return true;
  const a = redirectUri(registered), b = redirectUri(requested);
  if (!a || !b || a.protocol !== 'http:' || b.protocol !== 'http:' || !loopback(a.hostname)) return false;
  return a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
}

const privateAddress = address => isIP(address) === 4
  ? /^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|22[4-9]|2[3-5]\d)\./.test(address + '.')
  : /^(?:::1?$|f[cd]|fe[89ab]|ff|::ffff:)/i.test(address);

async function fetchDocument(clientId) {
  const url = new URL(clientId);
  if (url.protocol !== 'https:' || url.pathname === '/' || url.hash || url.username || url.password || url.port
    || /\/\.\.?(?:\/|$)/.test(url.pathname) || isIP(url.hostname.replace(/^\[|\]$/g, '')) || loopback(url.hostname)) {
    throw fail('invalid_client', 'The app’s client ID is not a valid HTTPS address.');
  }
  const addresses = await network.lookup(url.hostname).catch(() => []);
  if (!addresses.length || addresses.some(row => privateAddress(row.address))) throw fail('invalid_client', 'The app’s details could not be reached.');
  let response, text;
  try {
    response = await fetch(url, { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    if (!response.ok || Number(response.headers.get('content-length')) > 16384) throw new Error('Unavailable');
    text = await response.text();
    if (text.length > 16384) throw new Error('Too large');
  } catch { throw fail('invalid_client', 'The app’s details could not be loaded.'); }
  let doc;
  try { doc = JSON.parse(text); } catch { doc = null; }
  if (!doc || doc.client_id !== clientId || !Array.isArray(doc.redirect_uris) || !doc.redirect_uris.length || doc.redirect_uris.length > 20
    || !doc.redirect_uris.every(uri => redirectUri(uri))) throw fail('invalid_client', 'The app’s details are not valid.');
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') || '')?.[1] ?? 3600);
  const name = typeof doc.client_name === 'string' && doc.client_name.trim() ? doc.client_name.trim().slice(0, 100) : url.hostname;
  return { name, redirect_uris: doc.redirect_uris, ttl: Math.min(86400, Math.max(300, maxAge)) * 1000 };
}

export async function resolveClient(store, clientId) {
  if (typeof clientId !== 'string' || !clientId || clientId.length > 500) throw fail('invalid_client', 'The app did not identify itself.');
  const cached = store.get('SELECT id,kind,name,redirect_uris,refresh_at FROM oauth_clients WHERE id=?', clientId);
  if (!/^https:\/\//i.test(clientId)) {
    if (!cached || cached.kind !== 'dcr') throw fail('invalid_client', 'This app is not registered. Remove it and add it again.');
    return { ...cached, redirect_uris: JSON.parse(cached.redirect_uris) };
  }
  if (cached && cached.refresh_at > Date.now()) return { ...cached, redirect_uris: JSON.parse(cached.redirect_uris) };
  let doc;
  try { doc = await fetchDocument(clientId); }
  catch (error) { if (cached) return { ...cached, redirect_uris: JSON.parse(cached.redirect_uris) }; throw error; }
  const now = Date.now();
  store.run(`INSERT INTO oauth_clients(id,kind,name,redirect_uris,created_at,refresh_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,redirect_uris=excluded.redirect_uris,refresh_at=excluded.refresh_at`,
  clientId, 'cimd', doc.name, JSON.stringify(doc.redirect_uris), now, now + doc.ttl);
  return { id: clientId, kind: 'cimd', name: doc.name, redirect_uris: doc.redirect_uris };
}

const sameResource = (config, value) => {
  try { const url = new URL(value); return url.href === resourceUrl(config) || url.href === resourceUrl(config) + '/'; } catch { return false; }
};

function withParams(uri, params) {
  const url = new URL(uri);
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null) url.searchParams.set(key, value);
  return url.href;
}

// Validates an authorization request. Errors before the redirect URI is trusted are shown in the app, later ones
// go back to the client with the issuer (RFC 9207).
export async function authorizationRequest(store, config, params) {
  const get = key => params.get(key) ?? undefined;
  const client = await resolveClient(store, get('client_id'));
  let redirect = get('redirect_uri');
  if (!redirect && client.redirect_uris.length === 1) redirect = client.redirect_uris[0];
  if (!redirect || !redirectUri(redirect) || !client.redirect_uris.some(uri => redirectMatches(uri, redirect)))
    throw new AppError(400, 'The app sent a return address that it did not register.');
  const state = get('state');
  const back = (error, description) => ({ redirect: withParams(redirect, { error, error_description: description, state, iss: issuer(config) }) });
  if (state !== undefined && state.length > 2000) return back('invalid_request', 'State is too long.');
  if (get('response_type') !== 'code') return back('unsupported_response_type', 'Only the authorization code flow is supported.');
  const challenge = get('code_challenge');
  if (!challenge) return back('invalid_request', 'PKCE code_challenge is required.');
  if (get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return back('invalid_request', 'Use PKCE with S256.');
  const resources = params.getAll('resource');
  if (resources.length > 1 || (resources.length && !sameResource(config, resources[0]))) return back('invalid_target', 'This server only issues access for its MCP address.');
  const url = redirectUri(redirect);
  const host = url.protocol === 'http:' || url.protocol === 'https:' ? url.host : url.protocol + '//' + url.host;
  const clientHost = /^https:\/\//i.test(client.id) ? new URL(client.id).host : '';
  return { client, redirect_uri: redirect, state, challenge, resource: resourceUrl(config), scope: scopes.join(' '),
    view: { name: client.name, client_host: clientHost, registered: client.kind === 'dcr', redirect_host: host,
      loopback: url.protocol === 'http:' } };
}

const userPrincipal = row => ({ kind: 'user', id: row.user_id, name: row.user_name, email: row.email, role: row.role });

// Call after the connection row exists; the access token references it.
function issue(store, connectionId, now) {
  const access = 'bnta_' + token(), refresh = 'bntr_' + token();
  store.run('DELETE FROM oauth_access_tokens WHERE expires_at<=?', now);
  store.run('INSERT INTO oauth_access_tokens VALUES(?,?,?)', digest(access), connectionId, now + accessMs);
  return { refresh, body: { access_token: access, token_type: 'Bearer', expires_in: accessMs / 1000, refresh_token: refresh, scope: scopes.join(' ') } };
}

function revoke(store, connection, actor, action = 'mcp.connection_revoked') {
  store.run('UPDATE mcp_connections SET revoked_at=? WHERE id=? AND revoked_at IS NULL', Date.now(), connection.id);
  store.run('DELETE FROM oauth_access_tokens WHERE connection_id=?', connection.id);
  audit(store, actor, action, 'mcp_connection', connection.id, null, { kind: connection.kind, label: connection.label });
}

const connectionWithUser = `SELECT c.*,u.name user_name,u.email,u.role,u.enabled FROM mcp_connections c JOIN users u ON u.id=c.user_id`;

function exchangeCode(store, config, form) {
  const code = form.get('code') || '', clientId = form.get('client_id') || '', verifier = form.get('code_verifier') || '';
  return store.tx(() => {
    const now = Date.now();
    const row = store.get('SELECT * FROM oauth_codes WHERE code_hash=?', digest(code));
    if (!row) return fail('invalid_grant', 'The authorization code is not valid.');
    if (row.used_at) {
      const connection = row.connection_id && store.get(connectionWithUser + ' WHERE c.id=?', row.connection_id);
      if (connection && !connection.revoked_at) revoke(store, connection, userPrincipal(connection), 'oauth.code_reused');
      return fail('invalid_grant', 'The authorization code was already used.');
    }
    store.run('UPDATE oauth_codes SET used_at=? WHERE code_hash=?', now, row.code_hash);
    if (row.expires_at <= now) return fail('invalid_grant', 'The authorization code expired.');
    if (row.client_id !== clientId) return fail('invalid_grant', 'The code belongs to a different app.');
    if (form.get('redirect_uri') !== row.redirect_uri) return fail('invalid_grant', 'The return address does not match.');
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || sha(verifier) !== row.challenge) return fail('invalid_grant', 'The PKCE verifier does not match.');
    if (form.has('resource') && !sameResource(config, form.get('resource'))) return fail('invalid_target', 'This server only issues access for its MCP address.');
    const user = store.get('SELECT id user_id,name user_name,email,role FROM users WHERE id=? AND enabled=1', row.user_id);
    if (!user) return fail('invalid_grant', 'The account is no longer active.');
    const client = store.get('SELECT name FROM oauth_clients WHERE id=?', row.client_id);
    const connectionId = id();
    let host = '';
    try { host = new URL(row.redirect_uri).host; } catch { /* stored values were validated */ }
    store.run(`INSERT INTO mcp_connections(id,user_id,kind,label,client_id,redirect_host,resource,scope,created_at,last_used_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, connectionId, user.user_id, 'oauth', client?.name || 'AI assistant', row.client_id, host,
    row.resource, row.scope, now, now);
    const tokens = issue(store, connectionId, now);
    store.run('UPDATE mcp_connections SET refresh_hash=? WHERE id=?', digest(tokens.refresh), connectionId);
    store.run('UPDATE oauth_codes SET connection_id=? WHERE code_hash=?', connectionId, row.code_hash);
    audit(store, userPrincipal(user), 'oauth.granted', 'mcp_connection', connectionId, null, { client: client?.name || '', client_id: row.client_id });
    return tokens.body;
  });
}

function refreshGrant(store, config, form) {
  const value = form.get('refresh_token') || '', clientId = form.get('client_id') || '';
  return store.tx(() => {
    const now = Date.now(), hash = digest(value);
    const current = store.get(connectionWithUser + ' WHERE c.refresh_hash=?', hash);
    const previous = current ? null : store.get(connectionWithUser + ' WHERE c.previous_refresh_hash=?', hash);
    const row = current || previous;
    if (!row || row.kind !== 'oauth') return fail('invalid_grant', 'The refresh token is not valid.');
    if (row.revoked_at) return fail('invalid_grant', 'This connection was disconnected.');
    // A replaced refresh token is accepted briefly so a lost response can be retried. Later reuse means it leaked.
    if (previous && now - row.rotated_at > retryMs) {
      revoke(store, row, userPrincipal(row), 'oauth.refresh_reused');
      return fail('invalid_grant', 'This refresh token was already used.');
    }
    if (row.client_id !== clientId) return fail('invalid_grant', 'The refresh token belongs to a different app.');
    if (!row.enabled) return fail('invalid_grant', 'The account is no longer active.');
    if (form.has('resource') && !sameResource(config, form.get('resource'))) return fail('invalid_target', 'This server only issues access for its MCP address.');
    const tokens = issue(store, row.id, now);
    if (current) store.run('UPDATE mcp_connections SET refresh_hash=?,previous_refresh_hash=?,rotated_at=?,last_used_at=? WHERE id=?',
      digest(tokens.refresh), hash, now, now, row.id);
    else store.run('UPDATE mcp_connections SET refresh_hash=?,last_used_at=? WHERE id=?', digest(tokens.refresh), now, row.id);
    audit(store, userPrincipal(row), 'oauth.refreshed', 'mcp_connection', row.id, null, { client_id: row.client_id });
    return tokens.body;
  });
}

function revokeToken(store, form) {
  const hash = digest(form.get('token') || ''), clientId = form.get('client_id');
  store.tx(() => {
    const row = store.get(connectionWithUser + ' WHERE c.refresh_hash=? OR c.previous_refresh_hash=? OR c.token_hash=?', hash, hash, hash);
    if (row && !row.revoked_at && (!clientId || row.client_id === clientId || row.kind === 'personal')) {
      revoke(store, row, userPrincipal(row), 'oauth.revoked');
      return;
    }
    const access = store.get('SELECT t.connection_id,c.client_id FROM oauth_access_tokens t JOIN mcp_connections c ON c.id=t.connection_id WHERE t.token_hash=?', hash);
    if (access && (!clientId || access.client_id === clientId)) store.run('DELETE FROM oauth_access_tokens WHERE token_hash=?', hash);
  });
}

function register(store, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('invalid_client_metadata', 'Send the client metadata as a JSON object.');
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 10) throw fail('invalid_redirect_uri', 'Provide between one and ten redirect URIs.');
  if (!uris.every(uri => redirectUri(uri))) throw fail('invalid_redirect_uri', 'Redirect URIs must use HTTPS, a loopback address or an app scheme.');
  const grants = body.grant_types ?? ['authorization_code', 'refresh_token'];
  if (!Array.isArray(grants) || grants.some(grant => !['authorization_code', 'refresh_token'].includes(grant)))
    throw fail('invalid_client_metadata', 'Only authorization_code and refresh_token grants are supported.');
  if (body.response_types !== undefined && (!Array.isArray(body.response_types) || body.response_types.some(type => type !== 'code')))
    throw fail('invalid_client_metadata', 'Only the code response type is supported.');
  const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : 'AI assistant';
  const clientId = 'bntc_' + token(), now = Date.now();
  store.run('INSERT INTO oauth_clients(id,kind,name,redirect_uris,created_at,refresh_at) VALUES(?,?,?,?,?,?)',
    clientId, 'dcr', name, JSON.stringify(uris), now, NEVER);
  return { client_id: clientId, client_id_issued_at: Math.floor(now / 1000), client_name: name, redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
}

function readBody(req, limit = 16384) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on('data', chunk => { bytes += chunk.length; if (bytes <= limit) chunks.push(chunk); });
    req.on('end', () => bytes > limit ? reject(fail('invalid_request', 'The request is too large.', 413)) : resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readForm(req) {
  const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  const text = await readBody(req);
  if (type === 'application/x-www-form-urlencoded') return new URLSearchParams(text);
  if (type === 'application/json') {
    try {
      const value = JSON.parse(text);
      return new URLSearchParams(Object.entries(value && typeof value === 'object' ? value : {}).filter(([, v]) => typeof v === 'string'));
    } catch { throw fail('invalid_request', 'Invalid JSON.'); }
  }
  throw fail('invalid_request', 'Use application/x-www-form-urlencoded.');
}

// Public clients may still send Basic credentials; only the client ID is read from them.
function basicClient(req, form) {
  const basic = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(req.headers.authorization || '')?.[1];
  if (basic && !form.has('client_id')) form.set('client_id', decodeURIComponent(Buffer.from(basic, 'base64').toString().split(':')[0]));
  return form;
}

const wellKnown = ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server'];
const posts = ['/oauth/token', '/oauth/register', '/oauth/revoke'];

// Handles discovery and the server-to-server OAuth endpoints. Returns false for other paths.
export async function oauthHttp(req, res, store, config, path) {
  if (!wellKnown.includes(path) && !posts.includes(path)) return false;
  if (req.method === 'OPTIONS') { req.resume(); empty(res, 204, cors); return true; }
  if (wellKnown.includes(path)) {
    req.resume();
    if (!['GET', 'HEAD'].includes(req.method)) { empty(res, 405, { ...cors, Allow: 'GET, OPTIONS' }); return true; }
    json(res, 200, path.includes('authorization-server') ? serverMetadata(config) : resourceMetadata(config), { ...cors, 'Cache-Control': 'public, max-age=300' });
    return true;
  }
  if (req.method !== 'POST') { req.resume(); empty(res, 405, { ...noStore, Allow: 'POST, OPTIONS' }); return true; }
  const ip = clientIp(req, config);
  try {
    if (path === '/oauth/register') {
      rateLimit(store, 'oauth-register:' + ip, 120, 60 * 60 * 1000);
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw fail('invalid_client_metadata', 'Use application/json.');
      let body;
      try { body = JSON.parse(await readBody(req)); } catch (error) { throw error.oauth ? error : fail('invalid_client_metadata', 'Invalid JSON.'); }
      json(res, 201, register(store, body), noStore);
    } else if (path === '/oauth/token') {
      rateLimit(store, 'oauth-token:' + ip, 600, 15 * 60 * 1000);
      const form = basicClient(req, await readForm(req));
      const grant = form.get('grant_type');
      const result = grant === 'authorization_code' ? exchangeCode(store, config, form)
        : grant === 'refresh_token' ? refreshGrant(store, config, form) : fail('unsupported_grant_type', 'Use authorization_code or refresh_token.');
      if (result instanceof Error) throw result;
      json(res, 200, result, noStore);
    } else {
      rateLimit(store, 'oauth-revoke:' + ip, 300, 15 * 60 * 1000);
      revokeToken(store, basicClient(req, await readForm(req)));
      json(res, 200, {}, noStore);
    }
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    req.resume();
    const code = error.oauth || (error.status === 429 ? 'slow_down' : 'invalid_request');
    json(res, error.status === 429 ? 429 : error.status === 413 ? 413 : code === 'invalid_client' ? 401 : 400,
      { error: code, error_description: error.message }, noStore);
  }
  return true;
}

// Access tokens and personal tokens act as the person who approved them, with their current role and access.
export function tokenActor(store, config, value) {
  const now = Date.now();
  let row;
  if (/^bnta_[A-Za-z0-9_-]{43}$/.test(value)) row = store.get(`${connectionWithUser} JOIN oauth_access_tokens t ON t.connection_id=c.id
    WHERE t.token_hash=? AND t.expires_at>? AND c.revoked_at IS NULL AND u.enabled=1`, digest(value), now);
  else if (/^bntp_[A-Za-z0-9_-]{43}$/.test(value)) row = store.get(`${connectionWithUser} WHERE c.token_hash=? AND c.kind='personal'
    AND c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at>?) AND u.enabled=1`, digest(value), now);
  else return undefined;
  if (!row || !sameResource(config, row.resource)) return null;
  if (!row.last_used_at || now - row.last_used_at > touchMs) store.run('UPDATE mcp_connections SET last_used_at=? WHERE id=?', now, row.id);
  return { ...userPrincipal(row), connectionId: row.id, via: row.kind };
}

export function connectionActor(store, connectionId) {
  const row = store.get(`${connectionWithUser} WHERE c.id=? AND c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at>?) AND u.enabled=1`,
    connectionId, Date.now());
  return row ? { ...userPrincipal(row), connectionId: row.id, via: row.kind } : null;
}

const listFields = `c.id,c.kind,c.label,c.client_id,c.redirect_host,c.created_at,c.last_used_at,c.expires_at,c.user_id,u.name user_name`;
const listed = row => ({ ...row, client_host: /^https:\/\//i.test(row.client_id || '') ? new URL(row.client_id).host : '' });

export function connections(store, actor, team = false) {
  if (team) requireAdmin(actor);
  const active = 'c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at>?) AND u.enabled=1';
  return store.all(`SELECT ${listFields} FROM mcp_connections c JOIN users u ON u.id=c.user_id WHERE ${active} ${team ? '' : 'AND c.user_id=?'}
    ORDER BY coalesce(c.last_used_at,c.created_at) DESC`, Date.now(), ...(team ? [] : [actor.id])).map(listed);
}

export function createPersonalToken(store, config, actor, input) {
  if (actor.kind !== 'user' || actor.readOnly) throw new AppError(403, 'Use your own account to create a personal token.');
  const data = validate(object({ label: str(100), days: int(1, 3650) }, ['label']), input);
  rateLimit(store, 'personal-token:' + actor.id, 20, 60 * 60 * 1000);
  const value = 'bntp_' + token(), connectionId = id(), now = Date.now();
  const expiresAt = data.days ? now + data.days * 86400000 : null;
  store.tx(() => {
    store.run(`INSERT INTO mcp_connections(id,user_id,kind,label,resource,scope,token_hash,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?)`, connectionId, actor.id, 'personal', data.label, resourceUrl(config), scopes.join(' '), digest(value), now, expiresAt);
    audit(store, actor, 'mcp.personal_token_created', 'mcp_connection', connectionId, null, { expires: Boolean(expiresAt) });
  });
  return { id: connectionId, token: value, expires_at: expiresAt && new Date(expiresAt).toISOString() };
}

export function disconnect(store, actor, connectionId) {
  return store.tx(() => {
    const row = store.get(connectionWithUser + ' WHERE c.id=? AND c.revoked_at IS NULL', connectionId);
    if (!row || (row.user_id !== actor.id && !(actor.kind === 'user' && actor.role === 'admin'))) throw new AppError(404, 'Connection not found.');
    revoke(store, row, actor);
    return { ok: true };
  });
}

export function registerConnectRoutes(route, store, config) {
  // The consent page reads the request first; signed-out visitors are asked to sign in.
  route('GET', '/api/oauth/authorize', async ({ actor, url, ip }) => {
    rateLimit(store, 'oauth-authorize:' + ip, 300, 15 * 60 * 1000);
    const request = await authorizationRequest(store, config, url.searchParams);
    if (request.redirect) return { redirect: request.redirect };
    return { ...request.view, signed_in: Boolean(actor), user: actor ? { name: actor.name, email: actor.email } : null };
  }, { public: true });
  route('POST', '/api/oauth/authorize', async ({ actor, data }) => {
    const input = validate(object({ query: str(8000), decision: choice('approve', 'deny') }), data);
    rateLimit(store, 'oauth-approve:' + actor.id, 60, 15 * 60 * 1000);
    const request = await authorizationRequest(store, config, new URLSearchParams(input.query));
    if (request.redirect) return { redirect: request.redirect };
    const back = params => withParams(request.redirect_uri, { ...params, state: request.state, iss: issuer(config) });
    return store.tx(() => {
      if (input.decision === 'deny') {
        audit(store, actor, 'oauth.denied', 'oauth_client', null, null, { client: request.client.name });
        return { redirect: back({ error: 'access_denied', error_description: 'The person declined the connection.' }) };
      }
      const code = token(), now = Date.now();
      store.run('DELETE FROM oauth_codes WHERE expires_at<=?', now - 24 * 60 * 60 * 1000);
      store.run('INSERT INTO oauth_codes(code_hash,client_id,user_id,redirect_uri,challenge,resource,scope,expires_at) VALUES(?,?,?,?,?,?,?,?)',
        digest(code), request.client.id, actor.id, request.redirect_uri, request.challenge, request.resource, request.scope, now + codeMs);
      audit(store, actor, 'oauth.approved', 'oauth_client', null, null, { client: request.client.name, client_id: request.client.id });
      return { redirect: back({ code }) };
    });
  });
  route('GET', '/api/mcp/connections', ({ actor }) => ({ endpoint: resourceUrl(config), mine: connections(store, actor),
    ...(actor.kind === 'user' && actor.role === 'admin' ? { team: connections(store, actor, true) } : {}) }));
  route('POST', '/api/mcp/tokens', ({ actor, data }) => createPersonalToken(store, config, actor, data));
  route('POST', '/api/mcp/connections/([\\w-]{1,80})/disconnect', ({ actor, ids }) => disconnect(store, actor, ids[0]));
}
