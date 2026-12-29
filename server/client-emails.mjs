import { AppError, audit, clientFor, requireAdmin } from './store.mjs';

// Emails that belong to a client. Intake emails link through their form link; weekly updates and
// accounting handoffs link through the engagement. Team invites and password resets belong to no client.
const fields = 'd.id,d.kind,d.recipient,d.subject,d.status,d.created_at,d.attempted_at,coalesce(d.attempted_at,d.created_at) sent_at';
const linked = (where) => `SELECT ${fields},f.client_id FROM dispatches d JOIN form_links f ON f.public_id=d.intake_link_id WHERE f.client_id ${where}
  UNION ALL SELECT ${fields},e.client_id FROM dispatches d JOIN engagements e ON e.id=d.engagement_id WHERE e.client_id ${where}`;

export function clientEmails(s, actor, clientId) {
  clientFor(s, actor, clientId);
  const items = s.all(`SELECT * FROM (${linked('=?')}) x ORDER BY sent_at DESC,id LIMIT 200`, clientId, clientId);
  return { items };
}

// The newest email of one kind for each client, for the "Last sent" line under a Send button.
// Callers have already checked the person can see these clients.
export function lastSent(s, clientIds, kind) {
  const result = {};
  if (!clientIds.length) return result;
  const keys = JSON.stringify(clientIds), where = 'IN (SELECT value FROM json_each(?))';
  for (const row of s.all(`SELECT * FROM (${linked(where)}) x WHERE kind=? ORDER BY sent_at DESC,id`, keys, keys, kind))
    result[row.client_id] ??= { status: row.status, sent_at: row.sent_at, recipient: row.recipient };
  return result;
}

// The newest invitation or password-reset email for each team account.
export function lastAccountEmails(s) {
  const result = {};
  for (const row of s.all(`SELECT u.id user_id,d.kind,d.status,coalesce(d.attempted_at,d.created_at) sent_at FROM dispatches d
      JOIN users u ON lower(u.email)=lower(d.recipient) WHERE d.kind IN ('team_invite','password_reset') ORDER BY sent_at DESC,d.id`))
    result[row.user_id] ??= { kind: row.kind, status: row.status, sent_at: row.sent_at };
  return result;
}

// Admin-only: stop a queued email for good. It stays in the list as Cancelled, so it never sends,
// even if the accounting address is set later. The send loop only picks queued rows, so this can't race a send.
export function cancelDispatch(s, actor, dispatchId) {
  requireAdmin(actor);
  return s.tx(() => {
    const row = s.get(`SELECT d.id,d.kind,d.subject,d.recipient,coalesce(f.client_id,e.client_id) client_id FROM dispatches d
      LEFT JOIN form_links f ON f.public_id=d.intake_link_id LEFT JOIN engagements e ON e.id=d.engagement_id WHERE d.id=?`, dispatchId);
    if (!row) throw new AppError(404, 'Email not found.');
    const done = s.run("UPDATE dispatches SET status='cancelled',detail=? WHERE id=? AND status='queued'",
      'Cancelled by ' + (actor.name || 'an admin') + '.', dispatchId);
    if (!done.changes) throw new AppError(409, 'Only queued emails can be cancelled. Refresh to see its latest status.');
    audit(s, actor, 'dispatch.cancelled', 'dispatch', dispatchId, row.client_id || null, { kind: row.kind, subject: row.subject, recipient: row.kind === 'error_alert' ? 'Error alert address' : row.recipient });
    return { ok: true, status: 'cancelled' };
  });
}
