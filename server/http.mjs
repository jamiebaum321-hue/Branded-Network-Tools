import { AppError } from './store.mjs';

export function json(res, status, value, headers = {}) {
  const bytes = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': bytes.length,
    'Cache-Control': 'no-store', ...headers });
  res.end(bytes);
}

export function empty(res, status, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end();
}

export function readBody(req, type, limit) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== type) {
    req.resume();
    throw new AppError(415, 'Use ' + type + '.');
  }
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    throw new AppError(413, 'The request is too large.');
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes <= limit) chunks.push(chunk);
    });
    req.on('end', () => {
      if (bytes > limit) return reject(new AppError(413, 'The request is too large.'));
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
    req.on('aborted', () => reject(new AppError(400, 'Request interrupted.')));
  });
}

export async function readJson(req, limit = 262144) {
  const body = await readBody(req, 'application/json', limit);
  try { return JSON.parse(body); }
  catch { throw new AppError(400, 'Invalid JSON.'); }
}

export function protect(res, config) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (config.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

export function assertWebOrigin(req, config, host = req.headers.host?.toLowerCase()) {
  const expected = config.appHosts?.has(host) ? config.origin.protocol + '//' + host : config.origin.origin;
  if (req.headers.origin !== expected) {
    req.resume();
    throw new AppError(403, 'This request must come from the app.');
  }
}

const cookieName = config => {
  if(config.origin.protocol==='https:') return '__Host-branded_session';
  return config.demo ? 'branded_demo_'+(config.origin.port||'80')+'_session' : 'branded_session';
};

export function readSession(req, config) {
  const prefix = `${cookieName(config)}=`;
  return req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(prefix))?.slice(prefix.length);
}

export function sessionCookie(config, value, maxAge) {
  return `${cookieName(config)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.origin.protocol === 'https:' ? '; Secure' : ''}`;
}
