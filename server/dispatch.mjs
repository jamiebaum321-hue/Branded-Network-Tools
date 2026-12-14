import { isIP } from 'node:net';
import { AppError } from './store.mjs';
import { drainMail, ready as mailReady } from './mail.mjs';

// One request path for the browser and for assistant actions: route lookup, the admin-only rule, the handler and
// the post-write mail handoff. Callers read the body, authenticate and add their own transport checks.
export function clientIp(req, config) {
  const edgeIp = config.serverless && req.headers['x-vercel-forwarded-for']?.split(',')[0].trim();
  return edgeIp && isIP(edgeIp) ? edgeIp : req.socket.remoteAddress ?? 'unknown';
}

export function findRoute(routes, method, path) {
  const candidates = routes.filter(row => row.regex.test(path));
  return { found: candidates.find(row => row.method === method), allowed: candidates.map(row => row.method) };
}

export function checkAccess(found, path, actor) {
  if (!actor && !found.policy.public) throw new AppError(401, 'Sign in to continue.');
  if (path.startsWith('/api/admin/') && actor?.role !== 'admin') throw new AppError(403, 'Admin access is required.');
}

export async function runRoute(store, config, { found, path, method, actor, data, session, url, res, ip }) {
  checkAccess(found, path, actor);
  const isWrite = method !== 'GET';
  const response = await found.handle({ res, actor, data, session, url, ip, ids: found.regex.exec(path).slice(1) });
  if (isWrite && !path.startsWith('/api/profile/tutorials/') && path !== '/api/password-reset'
    && config.serverless && config.mail?.resendKey && mailReady(config)) {
    try {
      await drainMail(store, config, undefined, fetch, 2, response?.dispatch_id);
      if(response?.status==='queued' && response.dispatch_id) response.status=store.get('SELECT status FROM dispatches WHERE id=?',response.dispatch_id).status;
      if (response?.delivery === 'queued' && response.dispatch_id)
        response.delivery = store.get('SELECT status FROM dispatches WHERE id=?', response.dispatch_id).status;
    }
    catch (error) { console.error('Email queue:', error.code || error.name); }
  }
  return response;
}
