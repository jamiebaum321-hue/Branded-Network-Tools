import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { profile, saveProfile, changePassword } from './accounts.mjs';
import { registerSolutionRoutes } from './solution-routes.mjs';
import { registerWorkspaceRoutes } from './workspace-routes.mjs';
import { workspaceLines } from './engagements.mjs';
import { readFileSync } from 'node:fs';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError, audit, clientScope, digest, requireAdmin, requireHuman } from './store.mjs';
import { describeAudit, restoreFromAudit } from './audit-restore.mjs';
import { recentlyDeleted } from './recently-deleted.mjs';
import { auditPage, changeAccount, cleanExpired, createJobToken, finishSetup, inviteAccount, listAccounts, listJobTokens, rateLimit,
  requestPasswordReset, resetAccount, revokeJobToken, sessionUser, setupInfo, signIn, signOut } from './accounts.mjs';
import { guides } from '../public/tutorial-content.mjs';
import { alertError, routeName } from './error-alerts.mjs';
import { drainMail, ready as mailReady, scheduledMail } from './mail.mjs';
import { clientDetail, queueIntakeEmail, copyFormLink, createClient, getSubmission, listClients, listSubmissions, publicForm,
  revokeFormLinks, saveIntake, submitIntake, updateClient } from './clients.mjs';
import { acknowledgeToday, metrics, today } from './dashboard.mjs';
import { alerts, seeAlerts } from './events.mjs';
import { metadata, mcpHttp } from './mcp.mjs';
import { authorizationMetadata, connectionList, oauthEndpoint, registerClaudeRoutes } from './claude-oauth.mjs';
import { attachMailId, board, cardDetail, completeFollowup, createCard, decideSuggestion, listActivity, listCards,
  listSuggestions, manualActivity, refreshDue, reviewDraft, staffDraft, stages, suggestionFor, updateCard } from './pipeline.mjs';
import { submissionPdf } from './pdf.mjs';
import { importSeed } from './seed.mjs';
import { boundedInt, choice, int, list, object, str, validate } from './validation.mjs';
import { assertWebOrigin, empty, json, protect, readJson, readSession, sessionCookie } from './http.mjs';
import { lastAccountEmails, lastSent } from './client-emails.mjs';

const assets = new Map(Object.entries({
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.mjs': ['app.mjs', 'text/javascript; charset=utf-8'],
  '/workspace.mjs': ['workspace.mjs', 'text/javascript; charset=utf-8'],
  '/business-lines.mjs': ['business-lines.mjs', 'text/javascript; charset=utf-8'],
  '/pipeline-editor.mjs': ['pipeline-editor.mjs','text/javascript; charset=utf-8'],
  '/sca-fields.mjs': ['sca-fields.mjs','text/javascript; charset=utf-8'],
  '/sca-ui.mjs': ['sca-ui.mjs','text/javascript; charset=utf-8'],
  '/sales-summary.mjs': ['sales-summary.mjs','text/javascript; charset=utf-8'],
  '/project-views.mjs': ['project-views.mjs','text/javascript; charset=utf-8'],
  '/studio.css': ['studio.css','text/css; charset=utf-8'],
  '/blueprint.css': ['blueprint.css','text/css; charset=utf-8'],
  '/map.css': ['map.css','text/css; charset=utf-8'],
  '/modals.css': ['modals.css','text/css; charset=utf-8'],
  '/controls.css': ['controls.css','text/css; charset=utf-8'],
  '/settings.css': ['settings.css','text/css; charset=utf-8'],
  '/board-filters.css': ['board-filters.css','text/css; charset=utf-8'],
  '/board-filters.mjs': ['board-filters.mjs','text/javascript; charset=utf-8'],
  '/intro-tracker.css': ['intro-tracker.css','text/css; charset=utf-8'],
  '/command.css': ['command.css','text/css; charset=utf-8'],
  '/headers.css': ['headers.css','text/css; charset=utf-8'],
  '/pipelines.css': ['pipelines.css','text/css; charset=utf-8'],
  '/milestones.css': ['milestones.css','text/css; charset=utf-8'],
  '/portal.css': ['portal.css','text/css; charset=utf-8'],
  '/calm.css': ['calm.css','text/css; charset=utf-8'],
  '/map-button.css': ['map-button.css','text/css; charset=utf-8'],
  '/addresses.mjs': ['addresses.mjs','text/javascript; charset=utf-8'],
  '/map-button.mjs': ['map-button.mjs','text/javascript; charset=utf-8'],
  '/intro-tracker.mjs': ['intro-tracker.mjs','text/javascript; charset=utf-8'],
  '/command.mjs': ['command.mjs','text/javascript; charset=utf-8'],
  '/map-actions.mjs': ['map-actions.mjs','text/javascript; charset=utf-8'],
  '/client-actions.mjs': ['client-actions.mjs','text/javascript; charset=utf-8'],
  '/file-actions.mjs': ['file-actions.mjs','text/javascript; charset=utf-8'],
  '/audit-panel.mjs': ['audit-panel.mjs','text/javascript; charset=utf-8'],
  '/deleted-items.mjs': ['deleted-items.mjs','text/javascript; charset=utf-8'],
  '/outside-close.mjs': ['outside-close.mjs','text/javascript; charset=utf-8'],
  '/email-status.mjs': ['email-status.mjs','text/javascript; charset=utf-8'],
  '/audit-panel.css': ['audit-panel.css','text/css; charset=utf-8'],
  '/intake-preview.css': ['intake-preview.css','text/css; charset=utf-8'],
  '/intake-autosave.mjs': ['intake-autosave.mjs','text/javascript; charset=utf-8'],
  '/intake-preview.mjs': ['intake-preview.mjs','text/javascript; charset=utf-8'],
  '/email-brand.mjs': ['email-brand.mjs','text/javascript; charset=utf-8'],
  '/solution-ui.mjs': ['solution-ui.mjs', 'text/javascript; charset=utf-8'],
  '/solution-model.mjs': ['solution-model.mjs', 'text/javascript; charset=utf-8'],
  '/week-range.mjs': ['week-range.mjs', 'text/javascript; charset=utf-8'],
  '/weekly-items.mjs': ['weekly-items.mjs', 'text/javascript; charset=utf-8'],
  '/solutions.css': ['solutions.css', 'text/css; charset=utf-8'],
  '/workspace.css': ['workspace.css', 'text/css; charset=utf-8'],
  '/ui.mjs': ['ui.mjs', 'text/javascript; charset=utf-8'],
  '/views.mjs': ['views.mjs', 'text/javascript; charset=utf-8'],
  '/tutorial-content.mjs': ['tutorial-content.mjs', 'text/javascript; charset=utf-8'],
  '/tutorials.mjs': ['tutorials.mjs', 'text/javascript; charset=utf-8'],
  '/tutorials.css': ['tutorials.css', 'text/css; charset=utf-8'],
  '/intake-fields.mjs': ['intake-fields.mjs', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/favicon.ico': ['assets/brand/favicon.ico', 'image/x-icon'],
  '/assets/brand/network-mark.svg': ['assets/brand/network-mark.svg', 'image/svg+xml'],
  '/assets/apps/claude.svg': ['assets/apps/claude.svg', 'image/svg+xml'],
  '/assets/apps/claude-name.svg': ['assets/apps/claude-name.svg', 'image/svg+xml'],
  '/assets/apps/claude-code-name.svg': ['assets/apps/claude-code-name.svg', 'image/svg+xml'],
  '/assets/apps/chatgpt.svg': ['assets/apps/chatgpt.svg', 'image/svg+xml'],
  '/assets/accents/network-orbits.svg': ['assets/accents/network-orbits.svg', 'image/svg+xml'],
  '/assets/type/plus-jakarta-sans-latin.woff2': ['assets/type/plus-jakarta-sans-latin.woff2', 'font/woff2'],
}));
const imageAssets = [
  ...['wordmark','monogram','blueprint-orbit'].map(name => ['brand/'+name+'.png','image/png']),
  ...['anton-400-normal','ibm-plex-mono-400-normal','inter-400-normal','inter-500-normal','inter-600-normal','inter-700-normal']
    .map(name => ['type/'+name+'.woff2','font/woff2']),
  ...['desk-bell','room-key','field-notes','correspondence'].flatMap(name=>[['artwork/'+name+'.svg','image/svg+xml'],['artwork/'+name+'.png','image/png']]),
  ...['favicon-32', 'favicon-48', 'apple-touch-icon', 'social-share', 'network-touch'].map(name => [`brand/${name}.png`, 'image/png']),
  ...['focus-rings', 'iris-dot-grid', 'connection-ribbon'].map(name => [`accents/${name}.png`, 'image/png']),
  ...['today', 'pipeline', 'clients', 'settings', 'metrics', 'suggested-leads']
    .flatMap(name => ['ink', 'iris'].map(tone => [`icons/${name}-${tone}.png`, 'image/png'])),
  ['icons/alerts-ink.png', 'image/png'],
  ['icons/onboarding-iris.png', 'image/png'],
  ...['pipeline-board', 'client-onboarding', 'suggested-connections', 'pipeline-insights', 'today-caught-up',
    'day-planner', 'pipeline-flow', 'client-portfolio', 'contact-profile', 'workspace-controls', 'onboarding-flow',
    'signal-pipeline', 'signal-today', 'signal-clients', 'signal-intake', 'signal-welcome', 'signal-leads']
    .map(name => [`artwork/${name}.webp`, 'image/webp']),
];
for (const [path, type] of imageAssets) assets.set(`/assets/${path}`, [`assets/${path}`, type]);
const shellPath = /^(?:\/|\/work(?:\/(?:solutions|media|capital)(?:\/[\w-]+)?)?|\/inquire\/[\w-]+|\/oauth\/authorize|\/projects|\/overview|\/introductions|\/profile|\/operations|\/today|\/signin|\/forgot-password|\/pipeline(?:\/(?:metrics|cards\/[\w-]+|suggestions(?:\/[\w-]+)?))?|\/clients(?:\/[\w-]+(?:\/submissions\/[\w-]+)?)?|\/admin|\/settings|\/solutions|\/solutions\/pipelines(?:\/[\w-]+)?|\/setup\/[\w-]+|\/onboard\/[\w.-]+)$/;
const ident = '([a-zA-Z0-9_-]{1,80})';
const options = { public: true };

function selectQuery(url, key, schema = str(180)) {
  const value = url.searchParams.get(key)?.trim();
  return value ? validate(schema, value, key) : undefined;
}

function pageQuery(url, limit = 50) {
  return { limit: Math.max(1, boundedInt(url.searchParams.get('limit'), limit, 100)),
    offset: boundedInt(url.searchParams.get('offset'), 0, 1000000) };
}

function boardQuery(url) {
  return { ...pageQuery(url, 30), q: selectQuery(url, 'q'), client_id: selectQuery(url, 'client_id', str(80)),
    owner_id: selectQuery(url, 'owner_id', str(80)), stage: selectQuery(url, 'stage', choice(...stages)),
    due: selectQuery(url, 'due', choice('due', 'scheduled')) };
}

function visibleOwners(store, actor) {
  if (actor.role === 'admin') return store.all('SELECT id,name,enabled,role FROM users ORDER BY name');
  const [where, args] = clientScope(actor, 'c.id');
  return store.all(`WITH accessible AS (SELECT c.id,c.owner_id FROM clients c WHERE ${where})
    SELECT DISTINCT u.id,u.name,u.enabled,u.role FROM users u WHERE u.id=? OR u.id IN (
      SELECT owner_id FROM accessible UNION SELECT m.user_id FROM client_members m JOIN accessible a ON a.id=m.client_id
      UNION SELECT p.owner_id FROM cards p JOIN accessible a ON a.id=p.client_id) ORDER BY u.name`, ...args, actor.id);
}

export function createApp(store, config) {
  const routes = [];
  const route = (method, path, handle, policy = {}) => routes.push({ method, regex: new RegExp(`^${path}$`), handle, policy });
  registerWorkspaceRoutes(route,store,config);
  registerSolutionRoutes(route,store,config);
  registerClaudeRoutes(route,store,config);
  const staticFiles = new Map([...assets].map(([path, [name, type]]) => [path, {
    bytes: readFileSync(new URL(`../public/${name}`, import.meta.url)), type,
  }]));
  const shellTemplate = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const shareImage = new URL('/assets/brand/social-share.png', config.origin).href;
  const shell = { bytes: Buffer.from(shellTemplate.replace('{{SHARE_IMAGE_URL}}', shareImage)), type: 'text/html; charset=utf-8' };

  route('GET','/api/profile',({actor})=>profile(store,actor));
  route('PATCH','/api/profile',({actor,data})=>saveProfile(store,actor,data));
  route('POST','/api/profile/password',({actor,session,data,ip})=>changePassword(store,actor,session,data,ip));
  route('GET', '/api/health', () => ({ ok: store.get('SELECT 1 AS ok').ok === 1 }), options);
  const sessionInfo=actor=>actor?{...actor,workspaces:workspaceLines(store,actor),
    tutorials_seen:store.all('SELECT guide FROM tutorial_visits WHERE user_id=?',actor.id).map(row=>row.guide)}:null;
  route('POST', '/api/profile/tutorials/([a-z-]+)', ({ actor, ids }) => {
    if (!Object.hasOwn(guides, ids[0])) throw new AppError(404, 'Tutorial not found.');
    store.run('INSERT INTO tutorial_visits(user_id,guide) VALUES(?,?) ON CONFLICT DO NOTHING', actor.id, ids[0]);
    return { ok: true };
  });
  route('POST', '/api/password-reset', async ({ data, ip }) => {
    const dispatchId = requestPasswordReset(store, config, data, ip);
    if (config.serverless && config.mail?.resendKey) {
      // Keep the request alive through handoff. Both known and unknown addresses get the same acknowledgment.
      const handoff = dispatchId ? drainMail(store, config, undefined, fetch, 1, dispatchId)
        .catch(error => console.error('Reset email queue:', error.code || error.name)) : null;
      await Promise.all([handoff, new Promise(resolve => setTimeout(resolve, 1200))]);
    }
    return { ok: true };
  }, options);
  route('GET', '/api/session', ({ actor }) => ({ user: sessionInfo(actor), demo: config.demo, time_zone: config.timeZone }), options);
  route('POST', '/api/session', async ({ res, data, ip, session }) => {
    const auth = await signIn(store, data, ip, session);
    res.setHeader('Set-Cookie', sessionCookie(config, auth.value, auth.maxAge));
    return { user: sessionInfo(auth.user) };
  }, options);
  route('POST', '/api/session/logout', ({ res, actor, session }) => {
    signOut(store, actor, session);
    res.setHeader('Set-Cookie', sessionCookie(config, '', 0));
    return { ok: true };
  });
  route('GET', '/api/setup/([\\w-]{43})', ({ ids, ip }) => {
    rateLimit(store, `setup-read:${ip}`, 80, 900000);
    return setupInfo(store, ids[0]);
  }, options);
  route('POST', '/api/setup/([\\w-]{43})', async ({ ids, data, ip, res }) => {
    const auth = await finishSetup(store, ids[0], data?.password, ip);
    res.setHeader('Set-Cookie', sessionCookie(config, auth.value, auth.maxAge));
    return { user: sessionInfo(auth.user) };
  }, options);

  route('GET', '/api/context', ({ actor }) => ({ clients: listClients(store, actor, { limit: 500 }).items, owners: visibleOwners(store, actor) }));
  route('GET', '/api/today', ({ actor }) => today(store, actor));
  route('POST', '/api/today/seen', ({ actor, data }) => acknowledgeToday(store, actor,
    validate(object({ reply_cursor: int(0, Number.MAX_SAFE_INTEGER) }), data).reply_cursor));
  route('GET', '/api/alerts', ({ actor }) => {
    refreshDue(store);
    const result = alerts(store, actor);
    // Admins are the ones who can retry or confirm a failed email, so only they get the count for the banner.
    if (actor.kind === 'user' && actor.role === 'admin')
      result.mail_problems = store.get("SELECT count(*) n FROM dispatches WHERE status IN ('failed','check_delivery')").n;
    return result;
  });
  route('POST', '/api/alerts/seen', ({ actor, data }) => seeAlerts(store, actor,
    validate(object({ ids: list(str(80), 30) }), data).ids));
  route('GET', '/api/board', ({ actor, url }) => ({ groups: board(store, actor, boardQuery(url)) }));
  route('GET', '/api/cards', ({ actor, url }) => listCards(store, actor, boardQuery(url)));
  route('POST', '/api/cards', ({ actor, data }) => ({ card: createCard(store, actor, data) }));
  route('GET', `/api/cards/${ident}`, ({ actor, ids, url }) => {
    refreshDue(store);
    const result = cardDetail(store, actor, ids[0], selectQuery(url, 'activity_id', str(80)));
    audit(store, actor, 'card.viewed', 'card', result.card.id, result.card.client_id);
    return result;
  });
  route('PATCH', `/api/cards/${ident}`, ({ actor, ids, data }) => ({ card: updateCard(store, actor, ids[0], data) }));
  route('POST', `/api/cards/${ident}/followups/${ident}/complete`, ({ actor, ids }) => ({ card: completeFollowup(store, actor, ...ids) }));
  route('GET', `/api/cards/${ident}/activity`, ({ actor, ids, url }) => listActivity(store, actor, ids[0],
    { before: boundedInt(url.searchParams.get('before'), undefined, Number.MAX_SAFE_INTEGER) }));
  route('POST', `/api/cards/${ident}/activity`, ({ actor, ids, data }) => ({ activity: manualActivity(store, actor, ids[0], data) }));
  route('POST', `/api/cards/${ident}/activity/${ident}/source`, ({ actor, ids, data }) => attachMailId(store, actor, ...ids, data));
  route('POST', `/api/cards/${ident}/drafts`, ({ actor, ids, data }) => ({ draft: staffDraft(store, actor, ids[0], data) }));
  route('POST', `/api/cards/${ident}/drafts/${ident}/review`, ({ actor, ids, data }) => reviewDraft(store, actor, ...ids,
    validate(object({ updated_at: str(40) }), data).updated_at));
  route('GET', '/api/metrics', ({ actor, url }) => metrics(store, actor, { ...boardQuery(url),
    from: selectQuery(url, 'from', str(10)), to: selectQuery(url, 'to', str(10)) }, config.timeZone));

  route('GET', '/api/suggestions', ({ actor, url }) => listSuggestions(store, actor, { ...pageQuery(url, 35),
    client_id: selectQuery(url, 'client_id', str(80)), q: selectQuery(url, 'q'), fit: selectQuery(url, 'fit', str(120)),
    source: selectQuery(url, 'source', str(160)), status: selectQuery(url, 'status', choice('pending','approved','dismissed')) }));
  route('GET', `/api/suggestions/${ident}`, ({ actor, ids }) => {
    const result = suggestionFor(store, actor, ids[0]);
    audit(store, actor, 'suggestion.viewed', 'suggestion', result.id, result.client_id);
    return { suggestion: result };
  });
  route('POST', `/api/suggestions/${ident}/decision`, ({ actor, ids, data }) => ({ suggestion: decideSuggestion(store, actor, ids[0],
    validate(object({ decision: choice('approved','dismissed') }), data).decision) }));

  route('GET', '/api/clients', ({ actor, url }) => listClients(store, actor, { ...pageQuery(url), q: selectQuery(url, 'q'),
    owner: selectQuery(url, 'owner', str(80)), stage: url.searchParams.getAll('stage').slice(0, 30).map(v => validate(str(80), v, 'stage')),
    signed_from: selectQuery(url, 'signed_from', str(10)), signed_to: selectQuery(url, 'signed_to', str(10)),
    sort: selectQuery(url, 'sort', choice('name', 'owner', 'signed', 'intake')), dir: selectQuery(url, 'dir', choice('asc', 'desc')) }));
  route('POST', '/api/clients', ({ actor, data }) => ({ client: createClient(store, actor, data) }));
  route('GET', `/api/clients/${ident}`, ({ actor, ids }) => ({...clientDetail(store,actor,ids[0]),intake_email_ready:mailReady(config),last_intake:lastSent(store,[ids[0]],'client_intake')[ids[0]]||null}));
  route('PATCH', `/api/clients/${ident}`, ({ actor, ids, data }) => ({ client: updateClient(store, actor, ids[0], data) }));
  route('POST', `/api/clients/${ident}/form-link`, ({ actor, ids }) => copyFormLink(store, actor, ids[0], config.linkSecret));
  route('POST', `/api/clients/${ident}/form-link/email`,({actor,ids,data})=>queueIntakeEmail(store,actor,ids[0],data,config,mailReady(config)));
  route('POST', `/api/clients/${ident}/form-link/revoke`, ({ actor, ids }) => revokeFormLinks(store, actor, ids[0]));
  route('GET', `/api/clients/${ident}/submissions`, ({ actor, ids, url }) => listSubmissions(store, actor, ids[0],
    { before: boundedInt(url.searchParams.get('before'), undefined, Number.MAX_SAFE_INTEGER) }));
  route('GET', `/api/clients/${ident}/submissions/${ident}`, ({ actor, ids, url }) => {
    const result = getSubmission(store, actor, ...ids);
    audit(store, actor, 'intake.viewed', 'submission', result.id, result.client_id);
    const previous=url.searchParams.get('compare')==='1' && store.get('SELECT id FROM submissions WHERE client_id=? AND version<? ORDER BY version DESC LIMIT 1',ids[0],result.version);
    if(!previous) return {submission:result};
    const unmatched=(from,to)=>store.all(`SELECT f.name,f.purpose FROM attachments f WHERE f.submission_id=? AND NOT EXISTS
      (SELECT 1 FROM attachments other WHERE other.submission_id=? AND other.name=f.name AND other.purpose=f.purpose
      AND other.mime=f.mime AND length(other.bytes)=length(f.bytes) AND other.bytes=f.bytes) ORDER BY f.name,f.id`,from,to);
    return {submission:result,previous:getSubmission(store,actor,ids[0],previous.id),
      file_changes:{removed:unmatched(previous.id,result.id),added:unmatched(result.id,previous.id)}};
  });
  route('GET', `/api/clients/${ident}/submissions/${ident}/pdf`, async ({ actor, ids, res }) => {
    const result = getSubmission(store, actor, ...ids);
    const document = await submissionPdf(result, config);
    const filename = result.client_name.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 65) || 'client';
    audit(store, actor, 'intake.pdf_exported', 'submission', result.id, result.client_id);
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${filename}-onboarding-v${result.version}.pdf"`,
      'Content-Length': document.length, 'Cache-Control': 'no-store' });
    res.end(document);
  });
  route('GET', '/api/onboard/([\\w.-]{80})', ({ ids, ip }) => {
    rateLimit(store, `form-read:${ip}`, 150, 900000);
    return publicForm(store, ids[0], config.linkSecret);
  }, options);
  route('POST', '/api/onboard/([\\w.-]{80})/draft', ({ ids, data, ip, url }) => {
    rateLimit(store, `form-write:${ip}`, 150, 900000);
    return saveIntake(store, ids[0], data, config.linkSecret, selectQuery(url, 'base', str(16)));
  }, options);
  route('POST', '/api/onboard/([\\w.-]{80})/submit', ({ ids, data, ip, url }) => {
    rateLimit(store, `form-submit:${ip}`, 40, 900000);
    return { submission: submitIntake(store, ids[0], data, config.linkSecret, config, selectQuery(url, 'base', str(16))) };
  }, options);

  route('GET', '/api/admin/accounts', ({ actor }) => ({ items: listAccounts(store, actor), email_ready: mailReady(config), last_emails: lastAccountEmails(store) }));
  route('POST', '/api/admin/accounts', ({ actor, data }) => inviteAccount(store, actor, data, config));
  route('PATCH', `/api/admin/accounts/${ident}`, ({ actor, ids, data }) => ({ user: changeAccount(store, actor, ids[0], data) }));
  route('POST', `/api/admin/accounts/${ident}/setup`, ({ actor, ids, data }) => resetAccount(store, actor, ids[0], data, config));
  route('GET', '/api/admin/job-tokens', ({ actor }) => ({ items: listJobTokens(store, actor), ...connectionList(store,actor,config,true) }));
  route('POST', '/api/admin/job-tokens', ({ actor, data }) => createJobToken(store, actor, data));
  route('POST', `/api/admin/job-tokens/${ident}/revoke`, ({ actor, ids }) => revokeJobToken(store, actor, ids[0]));
  route('GET', '/api/admin/recently-deleted', ({ actor, url }) => recentlyDeleted(store, actor, {
    q: selectQuery(url, 'q', str(120)), type: selectQuery(url, 'type', choice('client', 'project', 'file', 'connection')),
    offset: boundedInt(url.searchParams.get('offset'), 0, 1000000),
  }));
  route('GET', '/api/admin/audit', ({ actor, url }) => describeAudit(store, auditPage(store, actor, {
    after: boundedInt(url.searchParams.get('after'), undefined, Number.MAX_SAFE_INTEGER),
    user_id: selectQuery(url, 'user_id', str(80)), action: selectQuery(url, 'action', str(100)),
    module: selectQuery(url, 'module', str(60)), verb: selectQuery(url, 'verb', str(60)), q: selectQuery(url, 'q', str(120)),
    from: selectQuery(url, 'from', str(10)), to: selectQuery(url, 'to', str(10)),
    sort: selectQuery(url, 'sort', choice('at', 'actor', 'module', 'verb')), dir: selectQuery(url, 'dir', choice('asc', 'desc')),
    offset: boundedInt(url.searchParams.get('offset'), 0, 1000000),
  }, config.timeZone), config.timeZone));
  route('POST', '/api/admin/audit/([0-9]{1,15})/restore', ({ actor, ids }) => restoreFromAudit(store, actor, Number(ids[0])));
  route('POST', '/api/admin/import/(preview|apply)', ({ actor, ids, data }) => importSeed(store, actor, data, ids[0] === 'preview'),
    { bodyLimit: 5 * 1024 * 1024 });

  async function deliverQueuedMail(response) {
    if (!config.serverless || !config.mail?.resendKey || !mailReady(config)) return;
    try {
      await drainMail(store, config, undefined, fetch, 2, response?.dispatch_id);
      if (response?.dispatch_id) {
        const current = store.get('SELECT status FROM dispatches WHERE id=?', response.dispatch_id)?.status;
        if (current && response.status === 'queued') response.status = current;
        if (current && response.delivery === 'queued') response.delivery = current;
      }
    } catch (error) { console.error('Email queue:', error.code || error.name); }
  }

  // MCP tools choose the route from a fixed catalog. The model only supplies validated fields.
  async function workspaceAction(actor, method, path, input) {
    const entry = routes.find(row => row.method === method && row.regex.test(path));
    if (!entry || entry.policy.public) throw new AppError(404, 'Workspace action unavailable.');
    if (path.startsWith('/api/admin/')) requireAdmin(actor);
    if (method !== 'GET') requireHuman(actor);
    const url = new URL(path, config.origin);
    if (method === 'GET') url.search = new URLSearchParams(input).toString();
    const result = await entry.handle({ actor, ids: entry.regex.exec(path).slice(1), data: input, url });
    if (method !== 'GET') await deliverQueuedMail(result);
    return result;
  }

  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000, maxHeaderSize: 16384 }, async (req, res) => {
    protect(res, config);
    let place = 'the app';
    try {
      const host = req.headers.host?.toLowerCase();
      const forwarded = config.serverless && req.headers['x-forwarded-host']?.toLowerCase();
      const appHost = config.appHosts?.has(forwarded) ? forwarded : host;
      if (!appHost || (appHost !== config.origin.host.toLowerCase() && !config.appHosts?.has(appHost))) {
        req.resume();
        throw new AppError(421, 'Use the configured app address.');
      }
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) throw new AppError(400, 'Invalid request URL.');
      const url = new URL(req.url, config.origin);
      const path = url.pathname;
      if (path === '/api/cron/mail' && config.serverless && req.method === 'GET') {
        if (!config.cronSecret || !timingSafeEqual(Buffer.from(digest(req.headers.authorization || '')), Buffer.from(digest('Bearer '+config.cronSecret))))
          throw new AppError(401, 'Authorization required.');
        place = 'the scheduled email run';
        await scheduledMail(store, config, cleanExpired);
        return json(res, 200, { ok: true });
      }
      if (path === '/mcp') {
        place = 'the AI connection';
        return await mcpHttp(req, res, store, config, workspaceAction);
      }
      if (path === '/.well-known/oauth-authorization-server' && req.method === 'GET')
        return json(res, 200, authorizationMetadata(config));
      if (['/oauth/register','/oauth/token','/oauth/revoke'].includes(path)) {
        place = 'the AI connection sign-in';
        const peer = config.serverless && req.headers['x-vercel-forwarded-for']?.split(',')[0].trim();
        return await oauthEndpoint(req, res, store, config, path, peer && isIP(peer) ? peer : req.socket.remoteAddress);
      }
      if (['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'].includes(path)
        && req.method === 'GET') return json(res, 200, metadata(config));
      if (path.startsWith('/api/')) {
        const candidates = routes.filter(row => row.regex.test(path));
        const found = candidates.find(row => row.method === req.method);
        if (!found) {
          req.resume();
          if (candidates.length) return empty(res, 405, { Allow: candidates.map(row => row.method).join(', ') });
          throw new AppError(404, 'This endpoint does not exist.');
        }
        place = req.method + ' ' + routeName(found.regex);
        const session = readSession(req, config);
        const actor = sessionUser(store, session);
        if (!actor && !found.policy.public) { req.resume(); throw new AppError(401, 'Sign in to continue.'); }
        if (path.startsWith('/api/admin/') && actor?.role !== 'admin') { req.resume(); throw new AppError(403, 'Admin access is required.'); }
        const isWrite = req.method !== 'GET';
        if (isWrite) assertWebOrigin(req, config, appHost);
        const data = isWrite ? await readJson(req, found.policy.bodyLimit) : undefined;
        // Revalidate after receiving a body so account revocation during a slow upload takes effect.
        const current = isWrite && actor ? sessionUser(store, session) : actor;
        if (!current && !found.policy.public) throw new AppError(401, 'Sign in to continue.');
        const edgeIp = config.serverless && req.headers['x-vercel-forwarded-for']?.split(',')[0].trim();
        const response = await found.handle({ res, actor: current, data, session, url,
          ids: found.regex.exec(path).slice(1), ip: edgeIp && isIP(edgeIp) ? edgeIp : req.socket.remoteAddress ?? 'unknown' });
        if (isWrite && !path.startsWith('/api/profile/tutorials/') && path !== '/api/password-reset' && !path.startsWith('/api/claude/'))
          await deliverQueuedMail(response);
        if (!res.headersSent && !res.writableEnded) json(res, 200, response);
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) { req.resume(); return empty(res, 405, { Allow: 'GET, HEAD' }); }
      const file = staticFiles.get(path) ?? (shellPath.test(path) ? shell : null);
      if (!file) throw new AppError(404, 'Page not found.');
      res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.bytes.length, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : file.bytes);
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      if (error instanceof AppError) json(res, error.status, { error: error.message, ...(error.details ? { details: error.details } : {}) });
      else {
        const incident = randomUUID();
        console.error(`[${incident}] ${error.name}: ${error.code ?? 'unexpected'}\n${error.stack?.split('\n').slice(1, 4).join('\n')}`);
        json(res, 500, { error: 'Something went wrong. Try again or share the reference with an admin.', incident });
        await alertError(store, config, { place, error, incident });
      }
    }
  });
  server.keepAliveTimeout = 5000;
  server.maxRequestsPerSocket = 1000;
  return server;
}
