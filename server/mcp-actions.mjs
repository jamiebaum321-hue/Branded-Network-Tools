import { Writable } from 'node:stream';
import { AppError, audit } from './store.mjs';
import { findRoute, runRoute } from './dispatch.mjs';
import { actions, describeInput, excluded, routeKey, template } from './mcp-catalog.mjs';

// list_app_actions and run_app_action give a signed-in person's assistant every app action, through the same
// handlers and checks as the browser. Files come back as base64 up to fileCap.
export const fileCap = 4 * 1024 * 1024;
const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const scalar = { type: ['string', 'number', 'boolean'] };

function catalogFor(routes, actor) {
  const areas = new Map();
  for (const route of routes) {
    const key = routeKey(route), entry = actions[key];
    if (!entry || (route.path.startsWith('/api/admin/') && actor.role !== 'admin')) continue;
    const [area, description, input] = entry, path = template(route.path);
    if (!areas.has(area)) areas.set(area, []);
    areas.get(area).push({ method: route.method, path, description, ...(input ? { input: describeInput(input, path) } : {}) });
  }
  return [...areas].map(([area, rows]) => ({ area, actions: rows }));
}

// Collects what a handler writes to `res` (sendFile, CSV and ZIP exports), streamed or not.
function capture() {
  const chunks = [];
  let size = 0, started = false;
  const res = new Writable({ write(chunk, encoding, done) {
    size += chunk.length;
    if (size <= fileCap) chunks.push(Buffer.from(chunk, encoding));
    done();
  } });
  const headers = {};
  res.statusCode = 200;
  res.setHeader = (name, value) => { headers[name.toLowerCase()] = value; };
  res.getHeader = name => headers[name.toLowerCase()];
  res.writeHead = (status, values = {}) => { started = true; res.statusCode = status; for (const [k, v] of Object.entries(values)) res.setHeader(k, v); return res; };
  Object.defineProperty(res, 'headersSent', { get: () => started });
  const finished = new Promise(resolve => res.once('finish', resolve));
  return { res, headers, finished, size: () => size, bytes: () => Buffer.concat(chunks), started: () => started };
}

function filename(disposition = '') {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded) try { return decodeURIComponent(encoded); } catch { /* fall through */ }
  return /filename="([^"]+)"/i.exec(disposition)?.[1] || 'download';
}

function input(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new AppError(400, 'Arguments must be an object.');
  const unknown = Object.keys(args).find(key => !['method', 'path', 'query', 'body'].includes(key));
  if (unknown) throw new AppError(400, `Arguments contain an unknown field (${unknown.slice(0, 50)}).`);
  const method = typeof args.method === 'string' ? args.method.trim().toUpperCase() : '';
  if (!methods.includes(method)) throw new AppError(400, 'method must be GET, POST, PUT, PATCH or DELETE.');
  if (typeof args.path !== 'string' || !args.path.startsWith('/api/') || args.path.length > 2000 || args.path.includes('//') || /\/\.\.?(?:\/|$|\?)/.test(args.path))
    throw new AppError(400, 'path must be an app path that starts with /api/, such as /api/clients.');
  if (args.query !== undefined && (typeof args.query !== 'object' || args.query === null || Array.isArray(args.query)
    || Object.values(args.query).some(value => !['string', 'number', 'boolean'].includes(typeof value))))
    throw new AppError(400, 'query must be an object of text, number or true/false values.');
  if (method === 'GET' && args.body !== undefined) throw new AppError(400, 'GET actions take query values, not a body.');
  return { method, path: args.path, query: args.query ?? {}, body: args.body };
}

export const actionTools = {
  list_app_actions: { full: true, description: 'List every action this app supports, grouped by area, with its method, path, a plain description and what it takes. '
    + 'Use it to find the right call for run_app_action. Replace {placeholders} in a path with real IDs from earlier results.',
  schema: { type: 'object', properties: { area: { type: 'string', description: 'Only list one area, such as Clients or Projects.' },
    q: { type: 'string', description: 'Only list actions whose path or description contains this text.' } }, additionalProperties: false },
  check: args => {
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(key => !['area', 'q'].includes(key))
      || Object.values(args).some(value => typeof value !== 'string' || value.length > 200)) throw new AppError(400, 'Use optional text filters area and q.');
    return args;
  },
  run: (store, actor, args, config, { routes }) => {
    const q = args.q?.toLowerCase(), area = args.area?.toLowerCase();
    const areas = catalogFor(routes, actor).filter(group => !area || group.area.toLowerCase() === area)
      .map(group => ({ ...group, actions: group.actions.filter(row => !q || (row.path + ' ' + row.description).toLowerCase().includes(q)) }))
      .filter(group => group.actions.length);
    return { note: 'Call run_app_action with method, path, query and body. Actions run as you, with your permissions. Files return as base64.', areas };
  } },
  run_app_action: { full: true, write: 'staff', destructive: true,
    description: 'Run any app action as the signed-in person, with the same permission checks as the web app. Takes method, path (from list_app_actions, '
      + 'with real IDs), optional query values and an optional JSON body. Returns the app’s JSON result, or a file as name, mime and base64 data.',
    schema: { type: 'object', properties: { method: { type: 'string', enum: methods }, path: { type: 'string', description: 'For example /api/clients/abc123/workspace' },
      query: { type: 'object', additionalProperties: scalar, description: 'Query string values.' },
      body: { type: 'object', description: 'JSON body for POST, PUT, PATCH and DELETE.' } }, required: ['method', 'path'], additionalProperties: false },
    check: input,
    run: async (store, actor, args, config, { routes, ip }) => {
      const url = new URL(args.path, config.origin);
      for (const [key, value] of Object.entries(args.query)) url.searchParams.set(key, String(value));
      const path = url.pathname;
      const { found, allowed } = findRoute(routes, args.method, path);
      if (!found) throw allowed.length ? new AppError(405, `Use ${allowed.join(' or ')} for ${path}.`)
        : new AppError(404, 'No app action matches that path. Call list_app_actions to find it.');
      const key = routeKey(found);
      if (Object.hasOwn(excluded, key) || !Object.hasOwn(actions, key)) throw new AppError(403, 'Only available in the app. ' + (excluded[key] || ''));
      const data = args.method === 'GET' ? undefined : args.body ?? {};
      if (data !== undefined && Buffer.byteLength(JSON.stringify(data)) > (found.policy.bodyLimit ?? 262144)) throw new AppError(413, 'The request is too large.');
      const out = capture();
      let response, status = 200;
      try { response = await runRoute(store, config, { found, path, method: args.method, actor, data, url, res: out.res, ip }); }
      catch (error) { status = error instanceof AppError ? error.status : 500; throw error; }
      finally { audit(store, actor, 'mcp.action', 'mcp_action', null, null, { action: key, status }); }
      if (!out.started()) return { status: 200, data: response ?? null };
      await out.finished;
      const name = filename(out.headers['content-disposition']), mime = String(out.headers['content-type'] || 'application/octet-stream');
      if (out.size() > fileCap) throw new AppError(413, `${name} is ${(out.size() / 1048576).toFixed(1)} MB, over the ${fileCap / 1048576} MB limit for assistant downloads. `
        + 'Download it in the app' + (path.startsWith('/api/files/') ? ', or read it in chunks with get_client_asset.' : '.'));
      return { status: out.res.statusCode, file: { name, mime, size: out.size(), data: out.bytes().toString('base64') } };
    } },
};
