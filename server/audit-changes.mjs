// What changed in a save, for the audit log: old and new values side by side.
// Only the fields listed here have their values copied into the log. Anything else that changed (long text, links,
// phone numbers, sign-in ids) is listed by name only, so a new field stays private until someone adds it here.
const recorded = new Set([
  // people and access
  'name', 'first_name', 'last_name', 'role', 'enabled', 'onboarding_alerts', 'owner_id', 'member_ids', 'workspaces', 'job_title', 'department', 'title',
  // deals, cards, map connections, milestones, projects
  'stage', 'status', 'due', 'due_at', 'next_action', 'next_step', 'outcome', 'company', 'person', 'contact_name', 'email', 'category', 'health', 'origin',
  'contact', 'direction', 'contact_email', 'campaign', 'agency', 'parent_agency', 'advertiser', 'source', 'first_meeting_day', 'term',
  'billing_name', 'billing_email', 'report_email', 'monthly', 'deal_value', 'project_fee', 'target', 'raised', 'fee_percent', 'open_signal',
  'billing_state', 'kind', 'occurred_at', 'meeting_at', 'reportable', 'solutions_copied', 'invoice_ref', 'cadence', 'icon', 'all_clients', 'clients', 'milestones',
]);
const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

// Compares the named fields and returns { changes: { field: [old, new] }, edited: [field] }.
// changes is always there, even when empty, which tells a new entry from one saved before old values were kept.
export function changesBetween(before, after, fields = Object.keys(after)) {
  const changes = {}, edited = [];
  for (const field of fields) {
    if (same(before[field], after[field])) continue;
    if (recorded.has(field)) changes[field] = [before[field] ?? '', after[field] ?? ''];
    else edited.push(field);
  }
  return { changes, ...(edited.length ? { edited } : {}) };
}

// For lists (team, clients, milestones): who or what was added and removed. Empty when the list is the same.
export function listChange(field, before, after) {
  const added = [...new Set(after)].filter(v => !before.includes(v)), removed = before.filter(v => !after.includes(v));
  return added.length || removed.length ? { [field]: { added, removed } } : {};
}
