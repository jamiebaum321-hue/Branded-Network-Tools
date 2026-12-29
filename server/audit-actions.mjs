// Every action the app writes to the audit log, so the Settings > Audit log "Action" filter can list them all,
// including ones that haven't happened yet (no one has deleted anything, and "Deleted" is still a choice).
// test/audit-actions.test.mjs fails when an audit() call uses an action missing from this list.
// Actions built at run time (report.<status>, activity.<kind>, suggestion.<decision>) come from the log itself.
export const knownAuditActions = Object.freeze([
  'account.bootstrap', 'account.invitation_resent', 'account.invited', 'account.password_set', 'account.reset_emailed',
  'account.reset_requested', 'account.setup_link_issued', 'account.updated', 'activity.message_linked', 'activity.updated',
  'agreement.historical', 'alerts.read', 'card.created', 'card.stage_changed', 'card.updated', 'card.viewed', 'claude.connected',
  'claude.disconnected', 'claude.refresh_reuse', 'client.contact_saved', 'client.created', 'client.deleted', 'client.note_added',
  'client.note_edited', 'client.restored', 'client.updated', 'connection.removed', 'connection.restored', 'connection.saved', 'dispatch.cancelled', 'dispatch.reconciled', 'dispatch.test_alert',
  'draft.reviewed', 'draft.template_created', 'engagement.created', 'engagement.followup', 'engagement.reopened', 'engagement.shared',
  'engagement.updated', 'file.added', 'file.deleted', 'file.renamed', 'file.restored', 'followup.completed', 'inquiry.disabled',
  'intake.email_queued', 'intake.imported', 'intake.link_copied', 'intake.link_created', 'intake.links_revoked', 'intake.pdf_exported',
  'intake.submitted', 'intake.viewed', 'introduction.activity', 'introduction.activity_edited', 'mcp.read', 'mcp.token_issued', 'mcp.token_revoked', 'mcp.write',
  'media.mail_reviewed', 'pitch.updated', 'profile.password_changed', 'profile.updated', 'project.brief_updated', 'project.clients_added',
  'project.created', 'project.deleted', 'project.milestone_updated', 'project.restored', 'project.stage_added', 'project.updated', 'report.drafted',
  'report.exported', 'report.queued', 'research.saved', 'sales.stage_created', 'sales.stage_removed', 'sales.stage_renamed',
  'sales.stages_reordered', 'seed.imported', 'session.signed_in', 'session.signed_out', 'suggestion.created', 'suggestion.viewed',
  'today.viewed', 'workspace.access'
]);
