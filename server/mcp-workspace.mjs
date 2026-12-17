import { AppError, clientFor } from './store.mjs';
import { bool, choice, int, list, object, str } from './validation.mjs';
import { clientFields, intakeAnswers, intakeSchema, insertSubmission } from './clients.mjs';
import { applyIntakeBilling, editorFields, lineSchema, todayKey, workspaceLines } from './engagements.mjs';
import { cardCreate, cardUpdate, draftFields, staffActivity, stages } from './pipeline.mjs';
import { listPurposes } from './contact-list.mjs';
import { pitchStates } from './inquiries.mjs';
import { connectionList } from './claude-oauth.mjs';
import { searchNotes, editNote } from './mcp-notes.mjs';
import { statuses } from '../public/business-lines.mjs';
import { projectIcons, uploadPartBytes, fileLimitMiB } from '../public/solution-model.mjs';
import { salesSummary } from '../public/sales-summary.mjs';

const id = str(80), version = int(1, 2147483647), day = str(10), cursor = int(0, Number.MAX_SAFE_INTEGER);
const clients = list(id, 1000), workspaces = list(lineSchema, 3), role = choice('admin','member');
const client = '/api/clients/:client_id', deal = '/api/engagements/:engagement_id', card = '/api/cards/:card_id';
const projects = '/api/project-library', project = projects + '/:project_id', stage = '/api/workspaces/solutions/stages';
const accounts = '/api/admin/accounts', account = accounts + '/:user_id';
const cadence = choice('once','week','month');
const projectFields = { name: str(100), description: str(500,0), icon: choice(...Object.keys(projectIcons)), cadence, all_clients: bool, clients };
const dateRange = { start_day: day, end_day: day };
const withCard = schema => object({ card_id: id, ...schema.properties }, ['card_id', ...schema.required]);
const absolute = (config, path, query) => {
  const url = new URL(path, config.origin);
  if (query) url.search = new URLSearchParams(query).toString();
  return url.href;
};

// This explicit catalog is the sole bridge to the app. Neither a path nor a method comes from the model.
// Reuse the app's validation, permissions, version checks, audit trail and delivery queue.
function action(description, method, template, schema = object({}), options = {}) {
  return {
    description, schema, workspace: true, write: method !== 'GET',
    admin: template.startsWith('/api/admin/') || options.admin, external: options.external,
    destructive: options.destructive,
    async run(s, actor, args, config, invoke) {
      const input = { ...args };
      const path = template.replace(/:([a-z_]+)/g, (_, field) => {
        const value = input[field];
        if (!value || !/^(?:[\w-]{1,80}|graph:[a-f0-9]{64})$/.test(value))
          throw new AppError(400, 'Invalid ' + field + '.');
        delete input[field];
        return value;
      });
      const data = options.prepare ? options.prepare(input, args) : input;
      const result = await invoke(actor, method, path, data);
      return options.output ? options.output(result, config, path, args) : result;
    },
  };
}

const emailOnly = {
  external: true,
  prepare: input => ({ ...input, delivery: 'email' }),
  // A setup link grants account access. Only the addressed user should receive it.
  output: ({ user, delivery, dispatch_id }) => ({ user, delivery, dispatch_id }),
};
const csv = { output: (data, config, path, args) => ({ ...data, csv_url: absolute(config, path + '/export', { date: args.date || data.date || todayKey(config.timeZone) }) }) };
function importPayload({ payload }) {
  try { return JSON.parse(payload); }
  catch { throw new AppError(400, 'Provide a valid JSON import.'); }
}

export const workspaceTools = {
  get_connection_status: {
    workspace: true, description: 'Check the signed-in account, permissions, persistence, workspace access and local date.',
    schema: object({}),
    run(s, a, d, config) {
      const current = connectionList(s, a, config).connections.find(c => c.id === a.connectionId);
      return { name: a.name, email: a.email, user_id: a.id, role: a.role, can_write: a.canWrite,
        workspaces: workspaceLines(s, a), time_zone: config.timeZone, today: todayKey(config.timeZone),
        connection: current?.method, until_revoked: current?.expires_at === null };
    },
  },
  get_profile: action('Read your Branded profile, notifications and profile_version.', 'GET', '/api/profile'),
  update_profile: action('Save your complete profile and onboarding alert preference using profile_version as version.', 'PATCH', '/api/profile',
    object({ name: str(100), job_title: str(150,0), phone: str(70,0), bio: str(1500,0), onboarding_alerts: bool, version })),
  get_workspace: action('Read pipeline stages, owners, deals and Solutions sales totals in USD cents.', 'GET', '/api/workspaces/:line',
    object({ line: lineSchema }), { output: (data, c, path, args) => args.line === 'solutions'
      ? { ...data, summary: salesSummary(data.deals, data.today) } : data }),
  list_work_due: action('Read open actions and overdue work across assigned workspaces.', 'GET', '/api/work-due'),
  get_today: action('Read the daily activity and reply dashboard.', 'GET', '/api/today'),
  mark_today_seen: action('Acknowledge replies through the given cursor.', 'POST', '/api/today/seen', object({ reply_cursor: cursor })),
  get_alerts: action('Read visible notifications.', 'GET', '/api/alerts'),
  mark_alerts_seen: action('Mark selected alerts as seen.', 'POST', '/api/alerts/seen', object({ ids: list(id,30) })),
  get_metrics: action('Read introduction and card metrics for an optional owner, client or date range.', 'GET', '/api/metrics',
    object({ client_id: id, owner_id: id, stage: choice(...stages), from: day, to: day, q: str(180) }, [])),

  search_notes: searchNotes,
  edit_client_note: editNote,
  get_client: action('Get a client, owners, access, engagement IDs, attachments and submission history.', 'GET', client, object({ client_id: id })),
  get_client_timeline: action('Read the combined client activity and notes feed. Use next as before for older entries.', 'GET', client + '/timeline',
    object({ client_id: id, before: str(1024) }, ['client_id'])),
  create_client: action('Create a client. Optionally include pipeline_stage to enter the sales board.', 'POST', '/api/clients',
    object({ ...clientFields, contact: str(150,0), contact_email: str(254,0), pipeline_stage: id }, ['name']), { admin: true }),
  update_client: action('Rename a client. Admins can also reassign ownership or replace the member list.', 'PATCH', client,
    object({ client_id: id, ...clientFields }, ['client_id'])),
  delete_client: action('Archive a client with its work. Revokes open intake links and cancels queued engagement mail.', 'DELETE', client,
    object({ client_id: id, confirm: choice('DELETE') })),
  list_deleted_clients: action('List clients available for restoration.', 'GET', '/api/admin/deleted-clients'),
  restore_client: action('Restore an archived client and its records.', 'POST', '/api/admin/deleted-clients/:client_id/restore', object({ client_id: id })),
  remove_client_connection: action('Remove a map connection by key, retaining its history.', 'DELETE', client + '/connections',
    object({ client_id: id, key: str(64) })),
  get_intake_review: action('Read the latest onboarding answers and section review checklist.', 'GET', client + '/intake-review', object({ client_id: id })),
  create_intake_link: action('Generate a private client questionnaire URL. Share only with the intended recipient.', 'POST', client + '/form-link',
    object({ client_id: id }), { output: (data, config) => ({ url: absolute(config, data.path), expires_at: data.expires_at }) }),
  revoke_intake_links: action('Revoke outstanding client questionnaire links.', 'POST', client + '/form-link/revoke', object({ client_id: id })),
  send_intake_email: action('Email the intake invitation to a specific recipient. Reuse request_id for retries.', 'POST', client + '/form-link/email',
    object({ client_id: id, recipient: str(254), request_id: id }), { external: true }),
  record_onboarding_submission: {
    workspace: true, write: true, external: true,
    description: 'Record a full authorized staff intake, including any billing details. Use previous_version 0 for first intake. Creates a new version and triggers normal onboarding alerts.',
    schema: object({ client_id: id, previous_version: int(0,2147483647), answers: object(intakeSchema.properties, ['company','contact_name','contact_email']) }),
    run(s, a, d, config) {
      clientFor(s, a, d.client_id);
      const answers = intakeAnswers(d.answers, { complete: true });
      return s.tx(() => {
        const last = s.get('SELECT max(version) v FROM submissions WHERE client_id=?', d.client_id);
        if ((last.v || 0) !== d.previous_version) throw new AppError(409, 'Read the latest intake before adding a version.');
        const result = insertSubmission(s, a, d.client_id, answers, { sourceRef: 'Staff intake via Claude by ' + a.name });
        applyIntakeBilling(s, d.client_id, answers, config);
        return result;
      });
    },
  },

  create_engagement: action('Create a deal. For Solutions supply an existing client_id or a new company and a stable request_id. Money fields are USD cents.', 'POST',
    '/api/workspaces/:line/engagements', object({ line: lineSchema, company: str(180), title: editorFields.title, owner_id: id,
      details: editorFields.details, client_mode: choice('new','existing'), client_id: id, member_ids: list(id,200), stage: id, request_id: id }, ['line']),
    { prepare: (data, args) => args.line === 'solutions' ? { client_mode: data.client_id ? 'existing' : 'new', ...data } : data }),
  update_engagement: action('Update title, owner, stage (including signed), pipeline note, terms, SCA rules, pricing, billing or next steps. Use current version. Amounts in USD cents. Signing may notify accounting.',
    'PATCH', deal, object({ engagement_id: id, ...editorFields }, ['engagement_id','version']), { external: true }),
  set_engagement_team: action('Set the complete list of engagement team members.', 'PUT', deal + '/team', object({ engagement_id: id, users: list(id,200) }), { admin: true }),
  record_existing_agreement: action('Record a previously signed agreement with its actual date. Only notify accounting on request.', 'POST', deal + '/existing-agreement',
    object({ engagement_id: id, version, signed_day: day, agreement_url: str(1200,0), notify_accounting: bool }), { external: true }),
  update_engagement_work: action('Edit a work item, including its notes or deadline. Pass recorded_at as previous_at.', 'PATCH', deal + '/work/:work_id',
    object({ engagement_id: id, work_id: id, status: choice(...Object.keys(statuses)), notes: str(5000,0), due: str(10,0), owner_id: id,
      previous_at: str(40) }, ['engagement_id','work_id','previous_at','status'])),
  upload_engagement_file: action('Upload base64 file data. Above ' + uploadPartBytes + ' bytes send consecutive parts of that size, final part may be shorter. Supply the same upload_id UUID, total byte size and zero-based part.',
    'POST', deal + '/files', object({ engagement_id: id, purpose: choice('asset','logo','agreement','collateral',...listPurposes),
      name: str(180), data: str(4*uploadPartBytes/3), upload_id: str(36), part: int(0, Math.ceil(fileLimitMiB * 1048576 / uploadPartBytes)-1),
      size: int(1, fileLimitMiB * 1048576) }, ['engagement_id','purpose','name','data'])),
  get_weekly_update: action('Preview the weekly activity export, saved reports and signed-in PDF and Excel links.', 'GET', client + '/weekly-update',
    object({ client_id: id, ...dateRange }, ['client_id']), {
      output(data, config, path) {
        const { start_day, end_day, revision } = data;
        const link = format => absolute(config, path + '/' + format, { start_day, end_day, revision });
        return { ...data, pdf_url: link('pdf'), xlsx_url: link('xlsx') };
      },
    }),
  create_weekly_report: action('Build and save a weekly report from engagement evidence.', 'POST', deal + '/reports', object({ engagement_id: id, ...dateRange })),
  update_weekly_report: action('Edit a report or mark a confirmed manual send. Only include send_to when expressly asked to email the report.', 'PATCH',
    deal + '/reports/:report_id', object({ engagement_id: id, report_id: id, body: str(100000), version, send_to: str(254,0), manual_sent: bool },
      ['engagement_id','report_id','body','version']), { external: true }),

  list_projects: action('Read delivery projects and completion summaries for an optional day. Includes a signed-in CSV export link.', 'GET', projects,
    object({ date: day }, []), csv),
  get_project: action('Read project, client rows, milestones, notes, archived stages, progress and a signed-in CSV link.', 'GET', project,
    object({ project_id: id, date: day }, ['project_id']), csv),
  create_project: action('Create a one-time, weekly or monthly project with ordered stages and client assignments.', 'POST', projects,
    object({ ...projectFields, stages: list(str(90),500) }, ['name','cadence','stages'])),
  update_project: action('Replace a project definition. Include all clients and ordered stages to keep, with existing stage IDs. Omitted stages are archived.',
    'PATCH', project, object({ project_id: id, ...projectFields, stages: list(object({ id, name: str(90) }, ['name']),500), version })),
  delete_project: action('Archive an authorized project using its current version.', 'DELETE', project, object({ project_id: id, version })),
  add_project_stage: action('Append a milestone to a project.', 'POST', project + '/stages',
    object({ project_id: id, name: str(90), phase: str(60), cadence }, ['project_id','name'])),
  add_project_clients: action('Add clients to a delivery project.', 'POST', project + '/clients', object({ project_id: id, clients })),
  get_project_brief: action('Read client project goals, deliverables and current brief version.', 'GET', client + '/project',
    object({ client_id: id, month: str(7) }, ['client_id'])),
  update_project_brief: action('Save client project goals and deliverables. Start with version 0 for a new brief.', 'PUT', client + '/project',
    object({ client_id: id, version: int(0,2147483647), goals: str(8000,0), deliverables: str(8000,0) })),
  add_sales_stage: action('Add a Solutions pipeline stage.', 'POST', stage, object({ name: str(55), after: id }, ['name']), { admin: true }),
  rename_sales_stage: action('Rename a sales stage using its current label as previous.', 'PATCH', stage + '/:stage_id',
    object({ stage_id: id, name: str(55), previous: str(55) }), { admin: true }),
  reorder_sales_stages: action('Reorder sales stages. Supply complete previous and new ID lists.', 'PUT', stage + '/order',
    object({ previous: list(id,1000), order: list(id,1000) }), { admin: true }),
  delete_sales_stage: action('Remove a sales stage. Specify a destination stage for its engagements.', 'DELETE', stage + '/:stage_id',
    object({ stage_id: id, destination: id }, ['stage_id']), { admin: true }),

  get_card_detail: action('Read a full introduction pipeline card with activity, follow-ups and drafts.', 'GET', card, object({ card_id: id })),
  create_pipeline_card: action('Add an introduction pipeline card for a client.', 'POST', '/api/cards', cardCreate),
  update_pipeline_card: action('Edit an introduction card, owner, stage or follow-up.', 'PATCH', card, withCard(cardUpdate)),
  complete_followup: action('Complete an introduction follow-up.', 'POST', card + '/followups/:followup_id/complete', object({ card_id: id, followup_id: id })),
  record_card_activity: action('Record an actual note, introduction or mail event. Does not send mail.', 'POST', card + '/activity', withCard(staffActivity)),
  attach_mail_source: action('Link a card activity to its Outlook message.', 'POST', card + '/activity/:activity_id/source',
    object({ card_id: id, activity_id: id, mailbox_scope: str(160), outlook_message_id: str(1000) })),
  edit_card_draft: action('Create a draft or edit an existing one with draft_id and updated_at.', 'POST', card + '/drafts',
    object({ card_id: id, ...draftFields, draft_id: id, updated_at: str(40) }, ['card_id','subject','body'])),
  review_card_draft: action('Mark the exact version of a card draft reviewed.', 'POST', card + '/drafts/:draft_id/review',
    object({ card_id: id, draft_id: id, updated_at: str(40) })),
  get_suggested_lead: action('Read a lead suggestion and its evidence.', 'GET', '/api/suggestions/:suggestion_id', object({ suggestion_id: id })),
  decide_suggested_lead: action('Approve a suggested lead into the pipeline or dismiss it.', 'POST', '/api/suggestions/:suggestion_id/decision',
    object({ suggestion_id: id, decision: choice('approved','dismissed') })),
  update_guest_pitch: action('Update a Hospitality Hangout pitch and optionally assign an owner.', 'PATCH', '/api/podcast/:pitch_id',
    object({ pitch_id: id, status: choice(...pitchStates), owner_id: str(80,0) }, ['pitch_id','status'])),

  list_team: action('List staff, access roles, account status and invitation email availability.', 'GET', accounts),
  invite_team_member: action('Email a private invitation to an explicitly requested team member with a role and workspaces.', 'POST', accounts,
    object({ name: str(100), email: str(254), role, workspaces }), emailOnly),
  update_team_member: action('Update staff name, role, account status or alerts. Disabling revokes connected access.', 'PATCH', account,
    object({ user_id: id, name: str(100), role, enabled: bool, onboarding_alerts: bool }, ['user_id'])),
  set_team_workspaces: action('Replace a team member’s workspace assignments.', 'PUT', account + '/workspaces', object({ user_id: id, workspaces })),
  send_account_setup: action('Email a password reset or setup link directly to the registered user.', 'POST', account + '/setup', object({ user_id: id }), emailOnly),
  get_operations: action('Read workspace assignments, inquiry sources, delivery queue, unmatched messages and service status.', 'GET', '/api/admin/operations'),
  get_audit_log: action('Read the audit log by cursor, user or action.', 'GET', '/api/admin/audit', object({ after: cursor, user_id: id, action: str(100) }, [])),
  create_inquiry_source: action('Create an inquiry link assigned to a workspace owner.', 'POST', '/api/admin/inquiry-sources',
    object({ line: lineSchema, label: str(180), owner_id: id })),
  disable_inquiry_source: action('Disable a public inquiry link.', 'POST', '/api/admin/inquiry-sources/:source_id/disable', object({ source_id: id })),
  match_media_message: action('Resolve an unmatched media message against the correct engagement.', 'POST', '/api/admin/media-matches/:source_id',
    object({ source_id: id, engagement_id: id })),
  reconcile_delivery: action('Retry a delivery or mark it confirmed sent when verified.', 'POST', '/api/admin/dispatches/:dispatch_id',
    object({ dispatch_id: id, decision: choice('retry','confirmed_sent') }), { external: true }),
  preview_import: action('Validate the Branded JSON import file as a string and preview changes.', 'POST', '/api/admin/import/preview',
    object({ payload: str(5*1024*1024) }), { prepare: importPayload, destructive: false }),
  apply_import: action('Apply a previously reviewed Branded JSON import.', 'POST', '/api/admin/import/apply',
    object({ payload: str(5*1024*1024) }), { prepare: importPayload }),
  list_mcp_connections: action('List active workspace connections and scheduled job credentials without secrets.', 'GET', '/api/admin/job-tokens'),
  revoke_job_access: action('Revoke a scheduled job credential.', 'POST', '/api/admin/job-tokens/:token_id/revoke', object({ token_id: id })),
  disconnect_claude: action('Revoke one Claude connection. Revoking this connection ends access immediately.', 'POST',
    '/api/claude/connections/:connection_id/revoke', object({ connection_id: id })),
};
