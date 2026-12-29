// Settings > Audit log side panel: turns an entry's saved details into plain lines, using the names people see in the app.
// Each line is { label, value } or { label, from, value }. Entries saved before old values were kept have no "from",
// and none is ever guessed. Record ids and anything without a readable form stay under Technical details.
import { billingStates, labels, lines, money, stages as dealStages, statuses } from '../public/business-lines.mjs';
import { groups, healthStates, introKinds, introOrigins, milestoneStates, projectIcons, relationshipStages } from '../public/solution-model.mjs';
import { stages as cardStages } from '../public/ui.mjs';

const pretty = text => { const words = String(text).replaceAll('_', ' ').trim(); return words.charAt(0).toUpperCase() + words.slice(1); };
const names = {
  ...labels, owner_id: 'Owner', member_ids: 'Team', next_step: 'Next step', due_at: 'Due date', enabled: 'Account active',
  onboarding_alerts: 'Onboarding alerts', oauth_subject: 'Sign-in ID', job_title: 'Job title', all_clients: 'All clients', client_count: 'Clients',
  sca: 'SCA terms', workspaces: 'Workspace access', step: 'Milestone', milestones: 'Milestones', milestone_order: 'Milestone order',
  checklist: 'Intake checklist', branded_relationship: 'Branded relationship', cadence: 'Repeats', category: 'Group', health: 'Relationship health',
  person: 'Person', contact_name: 'Contact name', signed_day: 'Signed on', signed_at: 'Was signed on', notified: 'Accounting emailed',
  destination: 'Deals moved to', moved: 'Deals moved', line: 'Workspace', kind: 'Type', occurred_at: 'Activity time', meeting_at: 'Meeting time', reportable: 'In the client’s weekly update',
  solutions_copied: 'Shared Solutions mailbox copied', recipient: 'Referred to', recipient_title: 'Referred contact title', recipient_email: 'Referred contact email', to: 'Sent to', order: 'New order', revision: 'Version',
};
// Ids and nested data that mean nothing on their own. They stay in Technical details.
const technical = new Set(['via', 'connection', 'changes', 'edited', 'fields', 'event', 'card_id', 'suggestion_id', 'followup_id', 'namespace', 'counts', 'internal']);
// Says which milestone or activity was changed, so it shows next to the changes themselves.
const context = new Set(['step', 'period', 'kind']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

const date = (value, zone, options) => new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'short', day: 'numeric', year: 'numeric', ...options }).format(new Date(value));
const own = (map, key) => Object.hasOwn(map, key) ? map[key] : undefined;

export function auditReader(store, zone = 'UTC') {
  const cache = new Map();
  const lookup = (kind, sql, key) => {
    const at = kind + key;
    if (!cache.has(at)) cache.set(at, store.get(sql, key)?.name);
    return cache.get(at);
  };
  const user = key => lookup('user', 'SELECT name FROM users WHERE id=?', key) || 'Unknown person';
  const client = key => lookup('client', 'SELECT name FROM clients WHERE id=?', key) || 'Unknown client';
  // A Solutions stage uses its column name, also after an admin deletes the column (the log kept its name).
  const dealStage = key => lookup('stage', 'SELECT name FROM solution_sales_stages WHERE id=?', key)
    || lookup('gone', "SELECT json_extract(details,'$.name') name FROM audit_log WHERE action='sales.stage_removed' AND entity_id=? ORDER BY seq DESC LIMIT 1", key)
    || own(dealStages, key) || (key.startsWith('sales_') ? 'Deleted stage' : key);

  function show(field, value, row) {
    if (Array.isArray(value)) return value.map(v => show(field, v, row)).filter(Boolean).join(', ') || 'None';
    if (value === null || value === undefined || value === '') return 'Empty';
    if (typeof value === 'object') return '';
    if (['enabled', 'onboarding_alerts', 'all_clients', 'notified', 'reportable', 'solutions_copied'].includes(field)) return value ? 'Yes' : 'No';
    const text = String(value), module = row.action.split('.')[0];
    if (field === 'owner_id' || field === 'member_ids') return user(text);
    if (field === 'clients') return client(text);
    if (['monthly', 'deal_value', 'project_fee', 'target', 'raised'].includes(field)) return money(value);
    if (field === 'fee_percent') return text + '%';
    if (field === 'stage') return module === 'card' ? own(cardStages, text)?.label ?? text
      : row.entity === 'connection' ? own(relationshipStages, text) ?? text : dealStage(text);
    if (field === 'destination' || (field === 'order' && row.entity === 'sales_stage')) return dealStage(text);
    if (field === 'status') return (row.action === 'project.milestone_updated' ? own(milestoneStates, text) : row.entity === 'work_item' ? own(statuses, text) : undefined) ?? pretty(text);
    if (field === 'step') return lookup('step', 'SELECT name FROM delivery_stages WHERE id=?', text) || 'Deleted milestone';
    if (field === 'period') return /^\d{4}-\d\d$/.test(text) ? date(text + '-15T12:00:00Z', 'UTC', { day: undefined, month: 'long' }) : 'Week of ' + date(text + 'T12:00:00Z', 'UTC');
    if (field === 'cadence') return own({ once: 'Once', week: 'Weekly', month: 'Monthly' }, text) ?? text;
    if (field === 'health') return own(healthStates, text) ?? text;
    if (field === 'category') return own(groups, text) ?? text;
    if (field === 'origin') return own(introOrigins, text) ?? text;
    if (field === 'icon') return own(projectIcons, text) ?? text;
    if (field === 'billing_state') return own(billingStates, text) ?? text;
    if (field === 'workspaces' || field === 'line') return own(lines, text)?.name ?? text;
    if (field === 'kind') return own(introKinds, text) ?? pretty(text);
    if (/^\d{4}-\d\d-\d\d$/.test(text)) return date(text + 'T12:00:00Z', 'UTC');
    if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(text)) return date(text, zone);
    if (['role', 'direction', 'open_signal', 'decision', 'tool', 'source', 'purpose', 'scope'].includes(field)) return pretty(text);
    return text;
  }

  return function readable(row) {
    const d = row.details || {}, out = [];
    // The deal form says Follow-up date; milestones and tasks say Due.
    const label = field => field === 'due' && ['project', 'work_item'].includes(row.entity) ? 'Due date' : own(names, field) ?? pretty(field);
    const line = (field, value, from) => {
      if (typeof value === 'string' && uuid.test(value) && !['owner_id', 'step', 'destination'].includes(field)) return;
      const text = show(field, value, row);
      if (text) out.push({ label: label(field), ...(from === undefined ? {} : { from: show(field, from, row) }), value: text });
    };
    for (const field of context) if (d[field]) line(field, d[field]);

    // Entries that already kept both values before this was added everywhere.
    const pair = { 'card.stage_changed': ['stage', 'from', 'to'], 'engagement.reopened': ['stage', 'from', 'to'],
      'file.renamed': ['name', 'from', 'to'], 'sales.stage_renamed': ['name', 'previous', 'name'] }[row.action];
    const used = new Set(pair && !d.changes?.[pair[0]] ? pair.slice(1) : []);
    if (used.size && d[pair[2]] !== undefined) line(pair[0], d[pair[2]], d[pair[1]]);

    for (const [field, change] of Object.entries(d.changes || {})) {
      if (Array.isArray(change)) { line(field, change[1], change[0]); continue; }
      for (const [from, to] of change.renamed || []) out.push({ label: label(field) + ' renamed', from, value: to });
      if (change.added?.length) out.push({ label: label(field) + ' added', value: show(field, change.added, row) });
      if (change.removed?.length) out.push({ label: label(field) + ' removed', value: show(field, change.removed, row) });
    }
    // Older entries only list which fields were sent, so all that can be said is that they were part of the save.
    for (const field of d.edited || (d.changes ? [] : d.fields || [])) if (d[field] === undefined && !(field === 'stage' && used.size)) out.push({ label: label(field), value: 'Edited' });

    // Everything else that was saved. When the changes are known, unchanged values are left out: they would read as changes.
    if (!d.changes) for (const [field, value] of Object.entries(d)) {
      if (technical.has(field) || context.has(field) || used.has(field) || value === null || value === '') continue;
      line(field, value);
    }
    else if (!Object.keys(d.changes).length && !d.edited?.length && !used.size && !d.kind) out.push({ label: 'Changes', value: 'None. It was saved as it was.' });
    return out;
  };
}
