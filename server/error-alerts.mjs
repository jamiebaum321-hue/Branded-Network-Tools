// Emails one person when the app breaks: what broke, a reference and a link to the logs. Off until ERROR_ALERT_EMAIL is set.
import { drainMail, ready } from './mail.mjs';
import { AppError, audit, digest, id, iso, requireAdmin, requireHuman } from './store.mjs';

export const dailyAlerts = 5;
const testGap = 10 * 60000;
export const alertsOn = config => Boolean(config.errorAlertEmail && ready(config));

// Only names written in this code ever leave the app: the route as we declared it, never the address someone opened,
// and never the error's message, because both can hold names, emails or private link keys.
export const routeName = regex => regex.source.replace(/^\^|\$$/g, '').replaceAll('\\/', '/').replace(/\((?:[^()\\]|\\.)*\)/g, ':id');
// The plain name of the part that broke, for the subject. Anything not listed here is just "the app".
const areas = { onboard: 'the client intake form', clients: 'client pages', projects: 'project management', 'project-library': 'project management',
  introductions: 'introductions', workspaces: 'pipelines', engagements: 'pipelines', files: 'file uploads and downloads', 'accounting-file': 'file uploads and downloads',
  inquire: 'the inquiry form', session: 'sign-in', setup: 'sign-in', 'password-reset': 'sign-in', admin: 'settings', profile: 'profiles', claude: 'the AI connection' };
const areaName = place => { const segment = / \/api\/([a-z-]+)/.exec(place)?.[1]; return segment ? (Object.hasOwn(areas, segment) ? areas[segment] : 'the app') : place; };

// The first line of our own code in the trail, such as clients.mjs:250. Hosting logs are only kept for a short time.
const codeLine = error => String(error?.stack ?? '').split('\n').filter(line => /^ +at /.test(line))
  .map(line => /\/server\/([\w-]+\.mjs:\d+)/.exec(line)?.[1]).find(Boolean) ?? 'unknown';
// Such as "Dec 29, 2026, 7:04 PM EST", in the workspace time zone. Plain spaces, because some mail apps show the narrow one as a box.
const readable = (at, zone = 'America/New_York') => new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(at)).replace(/\s/g, ' ');
const word = value => /^[A-Za-z0-9_]{1,40}$/.test(String(value ?? '')) ? String(value) : '';

export function queueErrorAlert(store, config, { place, error, incident }) {
  if (!alertsOn(config)) return null;
  const at = iso(), day = at.slice(0, 10);
  const type = [word(error?.name) || 'Error', word(error?.code)].filter(Boolean).join(' ');
  const signature = digest(`${place} ${type}`).slice(0, 16);
  const messageId = id();
  return store.tx(() => {
    const today = store.all("SELECT dedupe_key FROM dispatches WHERE kind='error_alert' AND dedupe_key LIKE ?", `error:${day}:%`);
    if (today.length >= dailyAlerts || today.some(row => row.dedupe_key.endsWith(':' + signature))) return null;
    const last = today.length + 1 === dailyAlerts ? '\n\nThis is the last alert for today. Check the logs for anything newer.' : '';
    const added = store.run(`INSERT INTO dispatches(id,dedupe_key,kind,recipient,subject,body,created_at) VALUES(?,?,'error_alert',?,?,?,?)
      ON CONFLICT(dedupe_key) DO NOTHING`, messageId, `error:${day}:${signature}`, config.errorAlertEmail, `Something broke in ${areaName(place)}`,
      `What broke: ${areaName(place)}\nRequest: ${place}\nError type: ${type}\nCode: ${codeLine(error)}\nTime: ${readable(at, config.timeZone)}\nReference: ${incident}\n\nSearch the logs for the reference to see the details. The same error won’t email you again today.${last}`, at);
    return added.changes ? messageId : null;
  });
}

// Settings > Email delivery > Send test alert. Its key starts with error-test:, so it never counts as one of the day's alerts.
// The caller sends it straight away through the same queue as a real alert.
export function queueTestAlert(store, actor, config) {
  requireHuman(actor); requireAdmin(actor);
  if (!alertsOn(config)) throw new AppError(409, 'Error alerts are off. Set ERROR_ALERT_EMAIL in Vercel, then redeploy.');
  const now = Date.now(), at = iso(), messageId = id();
  return store.tx(() => {
    const recent = store.get("SELECT 1 FROM dispatches WHERE kind='error_alert' AND dedupe_key LIKE 'error-test:%' AND created_at>?", new Date(now - testGap).toISOString());
    const added = !recent && store.run(`INSERT INTO dispatches(id,dedupe_key,kind,recipient,subject,body,created_at) VALUES(?,?,'error_alert',?,?,?,?)
      ON CONFLICT(dedupe_key) DO NOTHING`, messageId, `error-test:${Math.floor(now / testGap)}`, config.errorAlertEmail, 'Test: error alerts are working',
      `This is a test. Nothing is broken.\n\nTime: ${readable(at, config.timeZone)}\n\nA real alert says which part of the app broke and gives a reference to search for in the logs.`, at).changes;
    if (!added) throw new AppError(429, 'A test alert was sent in the last 10 minutes. Check the inbox, then try again later.');
    audit(store, actor, 'dispatch.test_alert', 'dispatch', messageId);
    return { status: 'queued', dispatch_id: messageId };
  });
}

// Never throws and never holds the page up for long: a broken alert must not make the original error worse.
export async function alertError(store, config, details, request = fetch) {
  try {
    const dispatchId = queueErrorAlert(store, config, details);
    if (dispatchId && config.serverless && config.mail?.resendKey) await drainMail(store, config, undefined, request, 1, dispatchId);
  } catch (error) { console.error('Error alert:', error.code || error.name); }
}
