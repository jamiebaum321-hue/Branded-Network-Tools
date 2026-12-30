import { btn, emptyState, formatDate, h, icon } from './ui.mjs';

// One place for email status words and colours, used by Settings, the client Emails tab and the Last sent lines.
export const mailStatus = (k) =>
  ({ queued: 'Queued', sending: 'Sending', accepted: 'Accepted', check_delivery: 'Verify delivery', failed: 'Failed', cancelled: 'Cancelled' })[k] || '';
export const mailTone = { accepted: 'ok', queued: 'wait', sending: 'wait', check_delivery: 'bad', failed: 'bad' };
// Admins can cancel an email that hasn't gone out yet. The click opens a confirm first.
export const cancelButton = (m, admin) => admin && m.status === 'queued'
  ? btn('Cancel email', { action: 'mail-cancel', kind: 'quiet mail-cancel', glyph: 'close', data: `data-id="${h(m.id)}" data-subject="${h(m.subject)}"` }) : '';
export const statusChip = (status) => `<span class="mail-status ${mailTone[status] || ''}">${h(mailStatus(status))}</span>`;
// The ⓘ beside a list of emails, so nobody reads Accepted as delivered.
export const acceptedInfo = `<span class="map-info"><button type="button" class="map-info-button" aria-label="What Accepted means" aria-describedby="mail-tip">${icon('info')}</button><span class="map-tooltip" role="tooltip" id="mail-tip">Accepted means our email service took the message. It doesn’t confirm the email reached the inbox.</span></span>`;
const kindNames = {
  client_intake: 'Intake form',
  weekly_report: 'Weekly update',
  agreement_signed: 'Accounting handoff',
  billing_completed: 'Billing handoff',
  team_invite: 'Invitation',
  password_reset: 'Password reset',
  error_alert: 'App alert',
};
const when = (value, zone) => formatDate(value, zone, { hour: 'numeric', minute: '2-digit' });

// "Last sent Dec 18, 9:32 PM · Accepted" under a Send button, so nobody resends by mistake.
export function lastSentLine(last, zone, { compact = false } = {}) {
  if (!last) return compact ? '' : `<p class="last-sent quiet">${icon('mail')}<span>Not sent yet</span></p>`;
  return `<p class="last-sent${compact ? ' compact' : ''}">${compact ? '' : icon('mail')}<span>Last sent <time datetime="${h(last.sent_at)}">${h(when(last.sent_at, zone))}</time>${
    last.recipient && !compact ? ` to ${h(last.recipient)}` : ''}</span>${statusChip(last.status)}</p>`;
}

// Client page > Emails: everything sent for this client, newest first.
export function emailsView(data, zone, admin) {
  const rows = data.items.map((m) => `<article class="mail-row client-mail">
      <span class="mail-kind">${h(kindNames[m.kind] || m.kind)}</span><strong>${h(m.subject)}</strong>
      <small>${h(m.recipient || (m.status === 'cancelled' ? 'No recipient' : 'Waiting for accounting address'))} · <time datetime="${h(m.sent_at)}">${h(when(m.sent_at, zone))}</time></small>
      ${statusChip(m.status)}${cancelButton(m, admin)}</article>`).join('');
  const problems = data.items.some((m) => ['failed', 'check_delivery'].includes(m.status));
  return `<h2 class="visually-hidden">Emails</h2>
    <section class="panel client-emails">${rows ? `<h3>${data.items.length === 1 ? '1 email' : (data.items.length === 200 ? 'Latest 200' : data.items.length) + ' emails'}${acceptedInfo}</h3>` : ''}${rows ? `<div class="mail-list">${rows}</div>` : emptyState('No emails sent for this client yet.', 'Intake forms, weekly updates and accounting handoffs will show here.')}</section>
    ${problems && admin ? `<p class="muted">An email needs attention. <a class="text-link" href="/settings?tab=email">Review it in Email delivery</a>.</p>` : ''}`;
}
