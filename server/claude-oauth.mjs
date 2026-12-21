import { createHash, createHmac } from 'node:crypto';
import { AppError, audit, digest, id, iso, token } from './store.mjs';
import { rateLimit } from './accounts.mjs';
import { empty, json, readBody, readJson } from './http.mjs';
import { bool, object, str, validate } from './validation.mjs';

export const scopes = ['pipeline:read', 'pipeline:write', 'offline_access'];
const hostedRedirect = 'https://claude.ai/api/mcp/auth_callback';
// ChatGPT's two published OAuth callbacks (developers.openai.com/apps-sdk/build/auth): one stable, one per connector.
const chatgptRedirect = /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]{1,128})$/;
// Which AI app a callback belongs to. It names the connection, the consent page and the audit entry.
export const appName = uri => uri === hostedRedirect ? 'Claude' : chatgptRedirect.test(uri) ? 'ChatGPT' : 'Claude Code';
const accessSeconds = 3600;
const resource = config => new URL('/mcp', config.origin).href;

export function authorizationMetadata(config) {
  const issuer = config.origin.origin;
  return {
    issuer, registration_endpoint: issuer + '/oauth/register', authorization_endpoint: issuer + '/oauth/authorize',
    token_endpoint: issuer + '/oauth/token', revocation_endpoint: issuer + '/oauth/revoke',
    token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'],
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], scopes_supported: scopes,
  };
}

// The hosted Claude apps share one callback. Claude Code picks a new local port per sign-in.
function callback(value) {
  if (value === hostedRedirect || chatgptRedirect.test(value)) return value;
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(?::([1-9][0-9]{0,4}))?\/callback$/.exec(value);
  if (!local || Number(local[2]) > 65535) return null;
  return 'http://' + local[1] + '/callback';
}

function register(s, data) {
  const redirects = data?.redirect_uris;
  if (!Array.isArray(redirects) || !redirects.length || redirects.length > 10 ||
      redirects.some(url => typeof url !== 'string' || !callback(url))) return { error: 'invalid_redirect_uri' };
  if (data.token_endpoint_auth_method && data.token_endpoint_auth_method !== 'none')
    return { error: 'invalid_client_metadata', error_description: 'Register a public client using PKCE.' };
  const clientId = id();
  s.run('INSERT INTO claude_clients(id,redirects,created_at) VALUES(?,?,?)', clientId, JSON.stringify(redirects), iso());
  return { client_id: clientId, client_id_issued_at: Math.floor(Date.now()/1000), client_name: appName(redirects[0]),
    redirect_uris: redirects, grant_types: ['authorization_code','refresh_token'], response_types: ['code'],
    token_endpoint_auth_method: 'none', scope: scopes.join(' ') };
}

function singleValues(params) {
  const fields = Object.fromEntries(params);
  if (Object.keys(fields).length !== params.size) throw new AppError(400, 'Repeated OAuth parameter.');
  return fields;
}

function authorization(s, config, query) {
  const d = singleValues(new URLSearchParams(query));
  const client = s.get('SELECT redirects FROM claude_clients WHERE id=?', d.client_id || '');
  const destination = callback(d.redirect_uri);
  if (!client || !destination || !JSON.parse(client.redirects).some(uri => callback(uri) === destination))
    throw new AppError(400, 'Unrecognized AI app or callback. Start the connection again in Claude or ChatGPT.');
  if (d.response_type !== 'code' || d.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(d.code_challenge || ''))
    throw new AppError(400, 'Start a new connection with a SHA-256 proof key.');
  if (d.resource !== undefined && d.resource !== resource(config)) throw new AppError(400, 'Incorrect MCP resource.');
  const requested = d.scope ? [...new Set(d.scope.trim().split(/\s+/))] : scopes;
  if (!requested.includes('pipeline:read') || requested.some(scope => !scopes.includes(scope)))
    throw new AppError(400, 'Unsupported permissions.');
  return { ...d, scope: requested.join(' '), redirect: new URL(d.redirect_uri) };
}

function decision(s, actor, config, data) {
  const input = validate(object({ query: str(16384), approved: bool, user_id: str(80) }), data);
  if (input.user_id !== actor.id) throw new AppError(409, 'Your account changed. Reload before connecting.');
  const request = authorization(s, config, input.query);
  const callbackUrl = request.redirect;
  if (request.state !== undefined) callbackUrl.searchParams.set('state', request.state);
  if (input.approved) {
    const code = token();
    s.run(`INSERT INTO claude_codes(code_hash,user_id,client_id,redirect_uri,resource,challenge,scope,expires_at)
      VALUES(?,?,?,?,?,?,?,?)`, digest(code), actor.id, request.client_id, request.redirect_uri, resource(config),
      request.code_challenge, request.scope, Date.now() + 300000);
    callbackUrl.searchParams.set('code', code);
  } else callbackUrl.searchParams.set('error', 'access_denied');
  return { redirect: callbackUrl.href };
}

function issue(s, actor, config, { clientId = null, label, scope }) {
  const key = id();
  const access = (clientId ? 'bna_' : 'bnk_') + token();
  const refresh = clientId && scope.split(' ').includes('offline_access') ? 'bnr_' + token() : null;
  s.run(`INSERT INTO claude_connections(id,user_id,client_id,label,resource,scope,access_hash,access_expires,refresh_hash,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`, key, actor.id, clientId, label, resource(config), scope, digest(access),
    clientId ? Date.now() + accessSeconds * 1000 : null, refresh ? digest(refresh) : null, iso());
  audit(s, actor, 'claude.connected', 'claude_connection', key, null, { label, scope });
  if (!clientId) return { id: key, token: access };
  return { token_type: 'Bearer', access_token: access, expires_in: accessSeconds, scope,
    ...(refresh ? { refresh_token: refresh } : {}) };
}

function exchangeCode(s, config, d) {
  const code = s.get(`SELECT c.*, u.name FROM claude_codes c JOIN users u ON u.id=c.user_id
    WHERE c.code_hash=? AND c.expires_at>? AND u.enabled=1`, digest(d.code || ''), Date.now());
  if (!code || code.client_id !== d.client_id || code.redirect_uri !== d.redirect_uri || code.resource !== resource(config) ||
      !/^[a-zA-Z0-9._~-]{43,128}$/.test(d.code_verifier || '') ||
      createHash('sha256').update(d.code_verifier).digest('base64url') !== code.challenge)
    return { error: 'invalid_grant' };
  s.run('DELETE FROM claude_codes WHERE code_hash=?', code.code_hash);
  const label = appName(code.redirect_uri);
  return issue(s, { kind: 'user', id: code.user_id, name: code.name }, config,
    { clientId: code.client_id, label, scope: code.scope });
}

function rotate(s, config, d) {
  const presented = digest(d.refresh_token || '');
  const row = s.get(`SELECT c.*, h.used_at FROM claude_connections c JOIN users u ON u.id=c.user_id
    LEFT JOIN claude_used_refresh h ON h.connection_id=c.id AND h.token_hash=?
    WHERE c.client_id=? AND c.resource=? AND (c.refresh_hash=? OR h.token_hash IS NOT NULL)
    AND c.revoked_at IS NULL AND u.enabled=1`, presented, d.client_id || '', resource(config), presented);
  if (!row) return { error: 'invalid_grant' };
  if (d.scope && d.scope.trim().split(/\s+/).some(scope => !row.scope.split(' ').includes(scope)))
    return { error: 'invalid_scope' };

  // A lost HTTP response or concurrent refresh can retry the same exchange briefly.
  // Derive the same successors without storing any recoverable token in the database.
  const next = prefix => prefix + createHmac('sha256',config.linkSecret).update(prefix + d.refresh_token).digest('base64url');
  const refresh = next('bnr_'), access = next('bna_'), now = Date.now();
  if (row.used_at != null) {
    if (now - row.used_at > 30000 || row.refresh_hash !== digest(refresh)) {
      s.run('UPDATE claude_connections SET revoked_at=? WHERE id=?', iso(), row.id);
      audit(s, { kind: 'user', name: 'Claude', id: row.user_id }, 'claude.refresh_reuse', 'claude_connection', row.id);
      return { error: 'invalid_grant' };
    }
  } else {
    s.run('INSERT INTO claude_used_refresh(token_hash,connection_id,used_at) VALUES(?,?,?)', presented, row.id, now);
    s.run('UPDATE claude_connections SET access_hash=?,access_expires=?,refresh_hash=? WHERE id=?',
      digest(access), now + accessSeconds * 1000, digest(refresh), row.id);
  }
  return { token_type: 'Bearer', access_token: access, refresh_token: refresh, scope: row.scope,
    expires_in: row.used_at == null ? accessSeconds : Math.floor((row.access_expires-now)/1000) };
}

export async function oauthEndpoint(req, res, s, config, path, ip) {
  if (req.method !== 'POST') { req.resume(); return empty(res, 405, { Allow: 'POST' }); }
  const registering = path === '/oauth/register';
  try {
    rateLimit(s, 'claude:' + path + ':' + ip, registering ? 120 : 1200, 60000);
    if (registering) {
      const result = register(s, await readJson(req, 16384));
      return json(res, result.error ? 400 : 201, result);
    }
    const d = singleValues(new URLSearchParams(await readBody(req, 'application/x-www-form-urlencoded', 16384)));
    if (path === '/oauth/revoke') {
      const hash = digest(d.token || '');
      s.run(`UPDATE claude_connections SET revoked_at=? WHERE client_id=? AND revoked_at IS NULL
        AND (refresh_hash=? OR access_hash=?)`, iso(), d.client_id || '', hash, hash);
      return empty(res, 200);
    }
    if (d.resource !== undefined && d.resource !== resource(config)) return json(res,400,{error:'invalid_target'});
    if (!d.client_id) return json(res,400,{error:'invalid_client'});
    const result = s.tx(() => {
      if (d.grant_type === 'authorization_code') return exchangeCode(s, config, d);
      if (d.grant_type === 'refresh_token') return rotate(s, config, d);
      return { error: 'unsupported_grant_type' };
    });
    return json(res, result.error ? 400 : 200, result, { Pragma: 'no-cache' });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return json(res, error.status, { error: 'invalid_request', error_description: error.message });
  }
}

export function connectedActor(s, config, value) {
  const row = s.get(`SELECT u.id,u.name,u.role,u.email,c.id connection_id,c.scope,c.last_used_at
    FROM claude_connections c JOIN users u ON u.id=c.user_id WHERE c.access_hash=? AND c.resource=?
    AND (c.access_expires IS NULL OR c.access_expires>?) AND c.revoked_at IS NULL AND u.enabled=1`,
    digest(value), resource(config), Date.now());
  if (!row) return null;
  if (!row.last_used_at || Date.parse(row.last_used_at) < Date.now() - 60000)
    s.run('UPDATE claude_connections SET last_used_at=? WHERE id=?', iso(), row.connection_id);
  const canWrite = row.scope.split(' ').includes('pipeline:write');
  return { id: row.id, name: row.name, email: row.email, role: row.role, kind: 'user',
    canWrite, readOnly: !canWrite, connectionId: row.connection_id };
}

export function connectionList(s, actor, config, team = false) {
  const all = team && actor.role === 'admin';
  const connections = s.all(`SELECT c.id,c.label,c.scope,c.created_at,c.last_used_at,c.user_id,u.name,
    CASE WHEN c.client_id IS NULL THEN 'key' ELSE 'oauth' END AS method,
    CASE WHEN c.refresh_hash IS NULL THEN c.access_expires ELSE NULL END AS expires_at
    FROM claude_connections c JOIN users u ON u.id=c.user_id
    WHERE c.revoked_at IS NULL AND (c.refresh_hash IS NOT NULL OR c.access_expires IS NULL OR c.access_expires>?)
    ${all ? '' : 'AND c.user_id=?'} ORDER BY c.created_at DESC`, Date.now(), ...(all ? [] : [actor.id]));
  return { endpoint: resource(config), connections };
}

export function disconnect(s, actor, key) {
  return s.tx(() => {
    const result = s.run(`UPDATE claude_connections SET revoked_at=? WHERE id=? AND revoked_at IS NULL
      AND (user_id=? OR ?=1)`, iso(), key, actor.id, Number(actor.role === 'admin'));
    if (!result.changes) throw new AppError(404,'Connection not found.');
    audit(s,actor,'claude.disconnected','claude_connection',key);
    return { ok:true };
  });
}

export function registerClaudeRoutes(route, s, config) {
  route('GET','/api/claude/authorize',({url}) => {
    const request = authorization(s, config, url.search);
    return { host: request.redirect.host, app: appName(request.redirect_uri), local: appName(request.redirect_uri) === 'Claude Code', scope: request.scope };
  });
  route('POST','/api/claude/authorize',({actor,data}) => decision(s, actor, config, data));
  route('GET','/api/claude/connections',({actor}) => connectionList(s,actor,config));
  route('POST','/api/claude/connections/([a-zA-Z0-9-]{1,80})/revoke',({actor,ids}) => disconnect(s,actor,ids[0]));
  route('POST','/api/claude/personal-key',({actor,data}) => {
    const { label, confirm } = validate(object({ label:str(100), confirm:bool }), data);
    if (!confirm) throw new AppError(400, 'Confirm the permissions for this personal key.');
    return s.tx(() => issue(s, actor, config, { label, scope: 'pipeline:read pipeline:write' }));
  });
}
