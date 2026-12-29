import { scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { changesBetween } from './audit-changes.mjs';
import { knownAuditActions } from './audit-actions.mjs';
import { clientName, recordName, shownName } from './audit-names.mjs';
import { midnight } from './dashboard.mjs';
import { invitationToken } from './invite-link.mjs';
import { ready as mailReady } from './mail.mjs';
import { AppError, audit, clientFor, digest, id, iso, requireAdmin, system, token } from './store.mjs';
import { bool, choice, email, int, list, object, str, validate } from './validation.mjs';

const derive = promisify(scrypt);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const sessionMs = 12 * 60 * 60 * 1000;
const setupMs = 24 * 60 * 60 * 1000;
const unusedHash = `${'0'.repeat(64)}.${'0'.repeat(64)}`;
const fields = 'id,name,email,role,enabled,oauth_subject,onboarding_alerts,created_at,password_hash IS NOT NULL AS has_password';
const userRow = (store, userId) => store.get(`SELECT ${fields} FROM users WHERE id=?`, userId);
const principal = (user) => ({ kind: 'user', id: user.id, name: user.name, email: user.email, role: user.role });

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    throw new AppError(400, 'Use a password between 12 and 256 characters.');
  }
  const salt = digest(token());
  return `${salt}.${(await derive(password, salt, 32, scryptOptions)).toString('hex')}`;
}

async function matchesPassword(password, stored) {
  const [salt, expected] = (stored || unusedHash).split('.');
  const actual = await derive(password, salt, 32, scryptOptions);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex')) && Boolean(stored);
}

export function rateLimit(store, key, limit, windowMs) {
  const now = Date.now();
  const row = store.get(`INSERT INTO rate_limits(key,expires_at,attempts) VALUES(?,?,1)
    ON CONFLICT(key) DO UPDATE SET
      attempts=CASE WHEN rate_limits.expires_at<=? THEN 1 ELSE rate_limits.attempts+1 END,
      expires_at=CASE WHEN rate_limits.expires_at<=? THEN excluded.expires_at ELSE rate_limits.expires_at END
    RETURNING attempts`, digest(key), now + windowMs, now, now);
  if (row.attempts > limit) throw new AppError(429, 'Too many attempts. Try again shortly.');
}

function issueSetup(store, userId, value = token(), { reset = false, replace = true } = {}) {
  const expiresAt = Date.now() + (reset ? 60 * 60 * 1000 : setupMs);
  if (replace) store.run('DELETE FROM setup_tokens WHERE user_id=?', userId);
  store.run('INSERT INTO setup_tokens VALUES(?,?,?)', digest(value), userId, expiresAt);
  return { path: `/setup/${value}`, expires_at: new Date(expiresAt).toISOString() };
}

export function bootstrap(store, name, address) {
  name = validate(str(100), name, 'Name');
  address = email(address);
  return store.tx(() => {
    if (store.get("SELECT 1 FROM users WHERE role='admin' AND enabled=1 AND password_hash IS NOT NULL")) {
      throw new AppError(409, 'An active admin already exists. Invite users from Admin.');
    }
    const existing = store.get('SELECT id FROM users WHERE email=?', address);
    const userId = existing?.id ?? id();
    if (existing) store.run("UPDATE users SET role='admin',enabled=1,name=? WHERE id=?", name, userId);
    else store.run(`INSERT INTO users(id,name,email,role,onboarding_alerts,created_at)
      VALUES(?,?,?,'admin',1,?)`, userId, name, address, iso());
    audit(store, system, 'account.bootstrap', 'user', userId);
    return issueSetup(store, userId);
  });
}

export function listAccounts(store, actor) {
  requireAdmin(actor);
  return store.all(`SELECT ${fields} FROM users ORDER BY lower(name), id`);
}

function queueAccountEmail(store, config, user, invitedBy, replace = true) {
  const reset = Boolean(user.has_password);
  const kind = reset ? 'password_reset' : 'team_invite';
  const messageId = id();
  const setup = issueSetup(store, user.id, invitationToken(config.linkSecret, messageId), { reset, replace });
  const subject = reset ? 'Reset your Branded Tools password' : 'Your invitation to Branded Tools';
  const body = reset
    ? 'Use the link below within one hour to choose a new Branded Tools password. If you did not request this, you can ignore this email.'
    : invitedBy + ' invited you to Branded Tools. Use the link below within 24 hours to choose your password and join the team.';
  store.run(`INSERT INTO dispatches(id,dedupe_key,kind,recipient,subject,body,created_at)
    VALUES(?,?,?,?,?,?,?)`, messageId, kind + ':' + messageId, kind, user.email, subject, body, iso());
  return { setup, delivery: 'queued', dispatch_id: messageId };
}

export function inviteAccount(store, actor, input, config = {}) {
  requireAdmin(actor);
  const data = validate(object({ name:str(100), email:str(254), role:choice('admin','member'),
    workspaces:list(choice('solutions','media','capital'),3), delivery:choice('link','email') }, ['name','email','role']),input);
  const delivery = data.delivery ?? (mailReady(config) ? 'email' : 'link');
  if (delivery === 'email' && !mailReady(config)) throw new AppError(409,'Configure a workspace email sender or choose a shareable link.');
  data.email = email(data.email);
  return store.tx(() => {
    if (store.get('SELECT 1 FROM users WHERE email=?', data.email)) throw new AppError(409, 'An account already uses that email.');
    const userId = id();
    store.run('INSERT INTO users(id,name,email,role,created_at) VALUES(?,?,?,?,?)', userId, data.name, data.email, data.role, iso());
    audit(store, actor, 'account.invited', 'user', userId, null, { role: data.role });
    for (const line of new Set(data.workspaces ?? ['solutions'])) store.run('INSERT INTO workspace_members VALUES(?,?) ON CONFLICT DO NOTHING',userId,line);
    const user = userRow(store, userId);
    return delivery === 'email' ? { user, ...queueAccountEmail(store, config, user, actor.name) }
      : { user, setup: issueSetup(store, userId), delivery: 'link' };
  });
}

export function changeAccount(store, actor, userId, input) {
  requireAdmin(actor);
  const data = validate(object({ name: str(100), role: choice('admin', 'member'), enabled: bool,
    oauth_subject: str(300, 0), onboarding_alerts: bool }, []), input);
  return store.tx(() => {
    const user = userRow(store, userId);
    if (!user) throw new AppError(404, 'Account not found.');
    const role = data.role ?? user.role;
    const enabled = data.enabled === undefined ? user.enabled : Number(data.enabled);
    const subject = data.oauth_subject === undefined ? user.oauth_subject : data.oauth_subject || null;
    if (actor.id === userId && (!enabled || role !== user.role)) throw new AppError(409, 'Ask another admin to change your access.');
    if (user.role === 'admin' && user.enabled && user.has_password && (role !== 'admin' || !enabled)
      && !store.get("SELECT 1 FROM users WHERE role='admin' AND enabled=1 AND password_hash IS NOT NULL AND id<>?", userId)) {
      throw new AppError(409, 'Keep at least one active admin.');
    }
    if (subject && store.get('SELECT 1 FROM users WHERE oauth_subject=? AND id<>?', subject, userId)) {
      throw new AppError(409, 'That OAuth subject is already assigned.');
    }
    const alerts = data.onboarding_alerts === undefined ? user.onboarding_alerts : Number(data.onboarding_alerts);
    store.run('UPDATE users SET name=?,role=?,enabled=?,oauth_subject=?,onboarding_alerts=?,profile_version=profile_version+1 WHERE id=?',
      data.name ?? user.name, role, enabled, subject, alerts, userId);
    if (!enabled) {
      revokeConnections(store, userId);
      store.run('DELETE FROM sessions WHERE user_id=?', userId);
      store.run('DELETE FROM setup_tokens WHERE user_id=?', userId);
    }
    audit(store, actor, 'account.updated', 'user', userId, null, { role, enabled: Boolean(enabled), onboarding_alerts: Boolean(alerts),
      ...changesBetween(user, { name: data.name ?? user.name, role, enabled, onboarding_alerts: alerts, oauth_subject: subject }) });
    return userRow(store, userId);
  });
}

export function resetAccount(store, actor, userId, input = {}, config = {}) {
  requireAdmin(actor);
  const { delivery } = validate(object({ delivery: choice('link', 'email') }, []), input);
  if (delivery === 'email' && !mailReady(config)) throw new AppError(409, 'The workspace email sender is unavailable.');
  return store.tx(() => {
    const user = userRow(store, userId);
    if (!user?.enabled) throw new AppError(404, 'Active account not found.');
    if (delivery === 'email') {
      audit(store, actor, user.has_password ? 'account.reset_emailed' : 'account.invitation_resent', 'user', userId);
      return queueAccountEmail(store, config, user, actor.name);
    }
    audit(store, actor, 'account.setup_link_issued', 'user', userId);
    return { setup: issueSetup(store, userId), delivery: 'link' };
  });
}

export function requestPasswordReset(store, config, input, ip) {
  rateLimit(store, 'forgot:ip:' + ip, 30, 15 * 60 * 1000);
  const address = email(input?.email);
  if (!mailReady(config)) throw new AppError(503, 'Email is unavailable. Ask a team administrator for a setup link.');
  rateLimit(store, 'forgot:address:' + address, 5, 60 * 60 * 1000);
  return store.tx(() => {
    const user = store.get('SELECT id,email,1 AS has_password FROM users WHERE email=? AND enabled=1 AND password_hash IS NOT NULL', address);
    if (!user) return;
    const recent = store.get(`SELECT 1 FROM dispatches WHERE kind='password_reset' AND recipient=? AND created_at>?
      AND status IN ('queued','sending','accepted','check_delivery')`, address, new Date(Date.now() - 60000).toISOString());
    if (recent) return;
    audit(store, system, 'account.reset_requested', 'user', user.id);
    return queueAccountEmail(store, config, user, '', false).dispatch_id;
  });
}

function validSetup(store, value) {
  const user = store.get(`SELECT u.id,u.name,u.email,u.role,u.password_hash IS NOT NULL AS has_password FROM setup_tokens t JOIN users u ON u.id=t.user_id
    WHERE t.token_hash=? AND t.expires_at>? AND u.enabled=1`, digest(value), Date.now());
  if (!user) throw new AppError(410, 'This setup link has expired or already been used. Ask an admin for a new link.');
  return user;
}

export function setupInfo(store, value) {
  const user = validSetup(store, value);
  return { name: user.name, email: user.email, reset: Boolean(user.has_password) };
}

function issueSession(store, user) {
  const value = token();
  store.run('INSERT INTO sessions VALUES(?,?,?)', digest(value), user.id, Date.now() + sessionMs);
  return { value, maxAge: sessionMs / 1000, user: principal(user) };
}

function revokeConnections(store, userId) {
  store.run('DELETE FROM claude_codes WHERE user_id=?', userId);
  store.run('UPDATE claude_connections SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL', iso(), userId);
}

export async function finishSetup(store, value, password, ip) {
  rateLimit(store, `setup:${ip}`, 30, 15 * 60 * 1000);
  validSetup(store, value);
  const hash = await hashPassword(password);
  return store.tx(() => {
    const user = validSetup(store, value);
    store.run('UPDATE users SET password_hash=? WHERE id=?', hash, user.id);
    store.run('DELETE FROM setup_tokens WHERE user_id=?', user.id);
    revokeConnections(store, user.id);
    store.run('DELETE FROM sessions WHERE user_id=?', user.id);
    audit(store, principal(user), 'account.password_set', 'user', user.id);
    return issueSession(store, user);
  });
}

export async function signIn(store, input, ip, currentSession) {
  if (typeof input?.email !== 'string' || input.email.length > 254 || typeof input.password !== 'string' || input.password.length > 256) {
    throw new AppError(401, 'Email or password is incorrect.');
  }
  const address = input.email.trim().toLowerCase();
  rateLimit(store, `signin:ip:${ip}`, 100, 15 * 60 * 1000);
  rateLimit(store, `signin:account:${address}`, 10, 15 * 60 * 1000);
  const user = store.get('SELECT id,name,email,role,password_hash FROM users WHERE email=? AND enabled=1', address);
  if (!await matchesPassword(input.password, user?.password_hash) || !user) throw new AppError(401, 'Email or password is incorrect.');
  return store.tx(() => {
    const current = store.get('SELECT id,name,email,role,password_hash FROM users WHERE id=? AND enabled=1', user.id);
    if (!current || current.password_hash !== user.password_hash) throw new AppError(401, 'Email or password is incorrect.');
    if (currentSession) store.run('DELETE FROM sessions WHERE token_hash=?', digest(currentSession));
    store.run('DELETE FROM rate_limits WHERE key=?', digest(`signin:account:${address}`));
    audit(store, principal(current), 'session.signed_in', 'user', current.id);
    return issueSession(store, current);
  });
}

export function sessionUser(store, value) {
  if (!value || !/^[a-zA-Z0-9_-]{43}$/.test(value)) return null;
  const user = store.get(`SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.enabled=1`, digest(value), Date.now());
  return user ? principal(user) : null;
}

export function signOut(store, actor, value) {
  store.tx(() => {
    store.run('DELETE FROM sessions WHERE token_hash=?', digest(value));
    audit(store, actor, 'session.signed_out', 'user', actor.id);
  });
}

export function profile(s,a) {
  return s.get('SELECT id,name,email,role,job_title,phone,bio,onboarding_alerts,profile_version FROM users WHERE id=? AND enabled=1',a.id);
}
export function saveProfile(s,a,input) {
  const d=validate(object({name:str(100),job_title:str(150,0),phone:str(70,0),bio:str(1500,0),onboarding_alerts:bool,version:int(1,2147483647)}),input);
  return s.tx(()=>{
    const before=profile(s,a);
    if (!s.run('UPDATE users SET name=?,job_title=?,phone=?,bio=?,onboarding_alerts=?,profile_version=profile_version+1 WHERE id=? AND profile_version=?',
      d.name,d.job_title,d.phone,d.bio,Number(d.onboarding_alerts),a.id,d.version).changes) throw new AppError(409,'Your profile changed. Refresh before saving.');
    const after=profile(s,a);
    audit(s,a,'profile.updated','user',a.id,null,changesBetween(before,after,['name','job_title','phone','bio','onboarding_alerts']));
    return after;
  });
}
export async function changePassword(s,a,session,input,ip) {
  const d=validate(object({current:str(256),password:str(256,12)}),input);
  rateLimit(s,'profile-password:'+a.id+':'+ip,10,900000);
  const old=s.get('SELECT password_hash FROM users WHERE id=?',a.id)?.password_hash;
  if (!await matchesPassword(d.current,old)) throw new AppError(400,'The current password is incorrect.');
  const next=await hashPassword(d.password);
  return s.tx(()=>{
    if (!s.run('UPDATE users SET password_hash=? WHERE id=? AND enabled=1 AND password_hash=?',next,a.id,old).changes) throw new AppError(409,'Sign in again before changing your password.');
    revokeConnections(s, a.id);
    s.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?',a.id,digest(session));
    s.run('DELETE FROM setup_tokens WHERE user_id=?',a.id);
    audit(s,a,'profile.password_changed','user',a.id);
    return {ok:true};
  });
}
export function listJobTokens(store, actor) {
  requireAdmin(actor);
  const ids = store.dialect === 'postgres' ? "coalesce(json_agg(client_id),'[]')::text" : 'json_group_array(client_id)';
  return store.all(`SELECT id,label,all_clients,created_at,expires_at,revoked_at,
    (SELECT ${ids} FROM mcp_clients WHERE token_id=t.id) AS client_ids
    FROM mcp_tokens t ORDER BY created_at DESC`).map(row => ({ ...row, client_ids: JSON.parse(row.client_ids) }));
}

export function createJobToken(store, actor, input) {
  requireAdmin(actor);
  const data = validate(object({ label: str(100), all_clients: bool, client_ids: list(str(80), 500), days: int(1, 365),
    persistent: bool }, ['label','all_clients','client_ids']), input);
  if (Boolean(data.days) === Boolean(data.persistent)) throw new AppError(400,'Choose an expiration or Until revoked.');
  const clients = [...new Set(data.client_ids)];
  if (!data.all_clients && !clients.length) throw new AppError(400, 'Choose at least one client or All clients.');
  if (data.all_clients && clients.length) throw new AppError(400, 'Choose either All clients or specific clients.');
  return store.tx(() => {
    clients.forEach(clientId => clientFor(store, actor, clientId));
    const value = `bnt_${token()}`;
    const tokenId = id();
    const expiresAt = data.persistent ? 0 : Date.now() + data.days * 86400000;
    store.run(`INSERT INTO mcp_tokens(id,token_hash,label,all_clients,created_by,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?)`, tokenId, digest(value), data.label, Number(data.all_clients), actor.id, iso(), expiresAt);
    clients.forEach(clientId => store.run('INSERT INTO mcp_clients VALUES(?,?)', tokenId, clientId));
    audit(store, actor, 'mcp.token_issued', 'mcp_token', tokenId, null, { all_clients: data.all_clients, client_count: clients.length });
    return { id: tokenId, token: value, expires_at: expiresAt ? new Date(expiresAt).toISOString() : null };
  });
}

export function revokeJobToken(store, actor, tokenId) {
  requireAdmin(actor);
  return store.tx(() => {
    const result = store.run('UPDATE mcp_tokens SET revoked_at=? WHERE id=? AND revoked_at IS NULL', iso(), tokenId);
    if (!result.changes) throw new AppError(404, 'Active job credential not found.');
    audit(store, actor, 'mcp.token_revoked', 'mcp_token', tokenId);
    return { ok: true };
  });
}

export function jobActor(store, value) {
  if (!/^bnt_[a-zA-Z0-9_-]{43}$/.test(value)) return null;
  const row = store.get('SELECT id,label,all_clients FROM mcp_tokens WHERE token_hash=? AND (expires_at=0 OR expires_at>?) AND revoked_at IS NULL', digest(value), Date.now());
  return row ? { kind: 'claude', id: row.id, name: 'claude', label: row.label, all_clients: row.all_clients } : null;
}

export function oauthReader(store, subject) {
  const user = store.get('SELECT id,name,email,role FROM users WHERE oauth_subject=? AND enabled=1', subject);
  return user ? { ...principal(user), readOnly: true, oauthSubject: subject } : null;
}

// Filters: user, exact action, module (the part before the dot), the part after the dot,
// a search over the names each row shows plus the record type, ID and action, and a local-date range.
// Sort keys for the audit log: Date & time (newest first by default), Done by, Module, Action.
const auditSorts = { at: 'seq', actor: 'lower(actor)', module: 'action', verb: "substr(action,instr(action,'.')+1)" };

export function auditPage(store, actor, { after, action, user_id, module, verb, q, from, to, sort, dir, offset = 0 }, zone = 'UTC') {
  requireAdmin(actor);
  const filters = [];
  const params = [];
  const like = (text) => '%' + text.toLowerCase().replace(/[\\%_]/g, (c) => '\\' + c) + '%';
  if (after) { filters.push('seq<?'); params.push(after); }
  if (action) { filters.push('action=?'); params.push(action); }
  if (user_id) { filters.push('actor_id=?'); params.push(user_id); }
  if (module) { filters.push("action LIKE ? ESCAPE '\\'"); params.push(module.replace(/[\\%_]/g, (c) => '\\' + c) + '.%'); }
  if (verb) { filters.push("action LIKE ? ESCAPE '\\'"); params.push('%.' + verb.replace(/[\\%_]/g, (c) => '\\' + c)); }
  if (q) {
    const text = [shownName, clientName, 'entity', "COALESCE(entity_id,'')", 'action'];
    filters.push(`(${text.map(column => `LOWER(${column}) LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    params.push(...text.map(() => like(q)));
  }
  if (from) { filters.push('at>=?'); params.push(new Date(midnight(from, zone)).toISOString()); }
  if (to) { filters.push('at<?'); params.push(new Date(midnight(to, zone, 1)).toISOString()); }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  // Known actions plus any in the log, so filter choices like Deleted show before the first delete happens.
  const logged = store.all('SELECT DISTINCT action FROM audit_log').map(row => row.action);
  const actions = [...new Set([...knownAuditActions, ...logged])].sort();
  // AI tools are saved as plain words like "list cards"; every other name is shown exactly as typed.
  const readRow = row => ({ ...row, details: JSON.parse(row.details),
    record_name: row.entity === 'mcp_tool' ? row.record_name.charAt(0).toUpperCase() + row.record_name.slice(1) : row.record_name });
  const key = auditSorts[sort];
  if (!key) {
    const rows = store.all(`SELECT audit_log.*,${recordName} AS record_name,${clientName} AS client_name FROM audit_log ${where} ORDER BY seq DESC LIMIT 51`, ...params);
    const items = rows.slice(0, 50).map(readRow);
    return { items, next: rows.length > 50 ? items.at(-1).seq : null, actions };
  }
  // A chosen sort pages by position instead of by the newest event seen; newest first breaks ties.
  const desc = dir === 'desc' ? 'DESC' : 'ASC';
  const rows = store.all(`SELECT audit_log.*,${recordName} AS record_name,${clientName} AS client_name FROM audit_log ${where} ORDER BY ${key} ${desc},seq DESC LIMIT 51 OFFSET ?`,
    ...params, offset);
  const items = rows.slice(0, 50).map(readRow);
  return { items, next: rows.length > 50 ? offset + 50 : null, actions };
}

export function cleanExpired(store) {
  const now = Date.now();
  store.tx(() => {
    store.run('DELETE FROM claude_codes WHERE expires_at<=?', now);
    store.run('DELETE FROM claude_used_refresh WHERE connection_id IN (SELECT id FROM claude_connections WHERE revoked_at IS NOT NULL)');
    store.run('DELETE FROM sessions WHERE expires_at<=?', now);
    store.run('DELETE FROM staged_uploads WHERE expires_at<=?', new Date(now).toISOString());
    store.run('DELETE FROM setup_tokens WHERE expires_at<=?', now);
    store.run('DELETE FROM rate_limits WHERE expires_at<=?', now);
    store.run("UPDATE form_links SET draft='{}' WHERE expires_at<=? AND draft<>'{}'", now);
    store.run('DELETE FROM attachments WHERE submission_id IS NULL AND form_key IN (SELECT token_hash FROM form_links WHERE expires_at<=? OR revoked=1)',now);
  });
}
