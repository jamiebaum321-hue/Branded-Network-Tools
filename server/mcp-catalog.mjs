import { itemSchema, targetsSchema } from './engagements.mjs';
import { stepSchema } from './solution-projects.mjs';
import { connectionSchema, contactSchema, introEventSchema, noteSchema, removeConnectionSchema } from './solution-clients.mjs';

// Every app action an assistant can run through run_app_action, keyed by "METHOD /path/{placeholder}".
// The path is the route's pattern with each capture group named after the segment before it (see template()).
// Add one line per new route: 'METHOD /api/path/{thing_id}': [area, plain description, what the body or query takes].
// The input is text, or a validation schema whose fields are listed for the assistant. A route that an assistant
// must never drive goes in `excluded` instead, with the reason. test/mcp-connect.test.mjs fails on a missing route.

const fieldsOf = (schema, omit = []) => 'JSON body: ' + Object.keys(schema.properties).filter(key => !omit.includes(key))
  .map(key => key + (schema.required.includes(key) ? '*' : '') + (schema.properties[key].type === 'array' ? '[]' : '')
    + (schema.properties[key].enum ? ' (' + schema.properties[key].enum.join('|') + ')' : '')).join(', ') + '. * = required.';

export const actions = {
  // Workspace and your day
  'GET /api/health': ['Workspace', 'Check that the app is up.'],
  'GET /api/context': ['Workspace', 'List the clients you can open and the people who own them (IDs and names).'],
  'GET /api/workspaces': ['Workspace', 'List the business lines (solutions, media, capital) you can use.'],
  'GET /api/workspaces/{solutions|media|capital}': ['Workspace', 'Open a business line: its deals, sales stages, owners and today’s date.'],
  'GET /api/work-due': ['Workspace', 'List your due follow-ups, tasks and unanswered Media outreach.'],
  'GET /api/today': ['Workspace', 'Read the Today summary: due follow-ups, new replies and onboarding.'],
  'POST /api/today/seen': ['Workspace', 'Mark Today’s replies as seen up to a cursor.', 'JSON body: reply_cursor* (number from GET /api/today).'],
  'GET /api/alerts': ['Workspace', 'List your alerts and the unread count.'],
  'POST /api/alerts/seen': ['Workspace', 'Mark alerts as read.', 'JSON body: ids* (up to 30 alert IDs).'],
  'GET /api/skills/{branded-introductions|branded-weekly-update|branded-media-tracker}': ['Workspace', 'Download a Claude skill bundle (ZIP file).'],
  'GET /api/profile': ['Profile', 'Read your profile (name, job title, phone, bio, alert preference, version).'],
  'PATCH /api/profile': ['Profile', 'Update your profile. Read it first for the current version.', 'JSON body: name*, job_title*, phone*, bio*, onboarding_alerts* (true|false), version*.'],

  // Sales pipelines and engagements
  'POST /api/workspaces/{solutions|media|capital}/engagements': ['Pipelines', 'Create a deal (engagement). In Solutions, pick an existing client or create one.',
    'JSON body: company, title, owner_id, details{}, and for solutions client_mode (new|existing), client_id, member_ids[], stage, request_id (reuse to avoid duplicates).'],
  'GET /api/engagements/{engagement_id}': ['Pipelines', 'Read a deal: terms, stage, intake, files, research, work items and reports.'],
  'PATCH /api/engagements/{engagement_id}': ['Pipelines', 'Change a deal’s title, owner, stage or details. Signing (stage signed) needs the contract value in details. Moving a signed Solutions deal to another stage takes it out of Won and off the project boards; its records are kept.',
    'JSON body: version*, title, owner_id, stage, details{} (e.g. deal_value, monthly, next_action, due), clear[] (amount fields to empty).'],
  'PUT /api/engagements/{engagement_id}/team': ['Pipelines', 'Admins: choose who else can see a deal.', 'JSON body: users* (account IDs).'],
  'POST /api/engagements/{engagement_id}/existing-agreement': ['Pipelines', 'Record an agreement that was signed before the app (Solutions clients).',
    'JSON body: version*, signed_day* (YYYY-MM-DD), agreement_url*, notify_accounting* (true|false).'],
  'POST /api/engagements/{engagement_id}/work': ['Pipelines', 'Log work or a to-do on a deal.', itemSchema],
  'PATCH /api/engagements/{engagement_id}/work/{work_id}': ['Pipelines', 'Update a work item’s status, notes, due date or owner.', 'JSON body: status*, notes, due, owner_id, previous_at (recorded_at you last read).'],
  'POST /api/engagements/{engagement_id}/research': ['Pipelines', 'Save introduction research for the deal’s client.', 'JSON body: client_id* (the deal’s client) plus the save_introduction_research fields.'],
  'POST /api/engagements/{engagement_id}/files': ['Pipelines', 'Upload a file to a deal (base64, up to 25 MiB).', 'JSON body: name*, data* (base64), purpose* (asset|logo|agreement|collateral|…).'],
  'GET /api/files/{file_id}': ['Pipelines', 'Download a client or deal file. Query: preview=1 to view images inline.'],
  'POST /api/engagements/{engagement_id}/reports': ['Weekly updates', 'Start a weekly report draft for a deal.', 'JSON body: start_day*, end_day* (YYYY-MM-DD, up to 32 days).'],
  'PATCH /api/engagements/{engagement_id}/reports/{report_id}': ['Weekly updates', 'Edit a report draft, email it, or mark it sent manually.', 'JSON body: body*, version*, send_to, manual_sent (true|false).'],
  'GET /api/engagements/{engagement_id}/reports/{report_id}/{pdf|xlsx}': ['Weekly updates', 'Download a saved weekly report as PDF or Excel. Query: version.'],
  'POST /api/workspaces/solutions/stages': ['Pipelines', 'Admins: add a Solutions sales stage.', 'JSON body: name*, after (stage ID).'],
  'PUT /api/workspaces/solutions/stages/order': ['Pipelines', 'Admins: reorder Solutions sales stages.', 'JSON body: order* (stage IDs), previous* (current order).'],
  'PATCH /api/workspaces/solutions/stages/{stage_id}': ['Pipelines', 'Admins: rename a sales stage.', 'JSON body: name*, previous* (current name).'],
  'DELETE /api/workspaces/solutions/stages/{stage_id}': ['Pipelines', 'Admins: remove a sales stage, moving its deals.', 'JSON body: destination (stage ID for its deals).'],
  'POST /api/workspaces/media/targets': ['Media', 'Add target companies to a Media campaign.', targetsSchema],
  'GET /api/podcast': ['Media', 'List Hospitality Hangout guest pitches assigned to you.'],
  'PATCH /api/podcast/{podcast_id}': ['Media', 'Change a guest pitch’s status or owner.', 'JSON body: status*, owner_id.'],

  // Clients
  'GET /api/clients': ['Clients', 'Search the clients you can open. Query: q, limit, offset.'],
  'POST /api/clients': ['Clients', 'Admins: create a client profile.', 'JSON body: name*, owner_id, member_ids[], contact, contact_email, pipeline_stage.'],
  'GET /api/clients/{client_id}': ['Clients', 'Open a client profile with its engagements and intake status.'],
  'PATCH /api/clients/{client_id}': ['Clients', 'Change a client’s name, owner or who has access.', 'JSON body: name, owner_id, member_ids[].'],
  'DELETE /api/clients/{client_id}': ['Clients', 'Delete a client that was created in error (admins, or the client’s owner). It leaves every list; an admin can restore it with all its records.', 'JSON body: confirm* (the word DELETE).'],
  'GET /api/admin/deleted-clients': ['Clients', 'Admins: list deleted clients that can be restored.'],
  'POST /api/admin/deleted-clients/{deleted_client_id}/restore': ['Clients', 'Admins: restore a deleted client with its engagements, files, intake and milestones.'],
  'GET /api/clients/{client_id}/workspace': ['Clients', 'Read the client’s introduction map, sources, client group and notes.'],
  'GET /api/clients/{client_id}/timeline': ['Clients', 'Read the client’s notes and activity, newest first. Query: before (cursor).'],
  'POST /api/clients/{client_id}/notes': ['Clients', 'Add a note; naming a company or person adds them to the map.', noteSchema],
  'PUT /api/clients/{client_id}/connections': ['Clients', 'Create or edit a node on the introduction map.', connectionSchema],
  'DELETE /api/clients/{client_id}/connections': ['Clients', 'Remove a node from the introduction map. Its logged activity is kept, and adding it again brings it back.', removeConnectionSchema],
  'POST /api/clients/{client_id}/introductions/activity': ['Clients', 'Log an introduction, reply, meeting or follow-up against a map node.', introEventSchema],
  'PUT /api/clients/{client_id}/people': ['Clients', 'Add or edit a client group member.', contactSchema],
  'GET /api/clients/{client_id}/intake-review': ['Intake', 'Read the latest intake submission and the team’s review checklist.'],
  'POST /api/clients/{client_id}/form-link': ['Intake', 'Create (or reuse) the client’s intake form link.'],
  'POST /api/clients/{client_id}/form-link/email': ['Intake', 'Email the intake form link to the client.', 'JSON body: recipient* (email), request_id* (stable, avoids sending twice).'],
  'POST /api/clients/{client_id}/form-link/revoke': ['Intake', 'Turn off the active intake link and discard its unfinished draft.'],
  'GET /api/clients/{client_id}/submissions': ['Intake', 'List the client’s intake submissions. Query: before (cursor).'],
  'GET /api/clients/{client_id}/submissions/{submission_id}': ['Intake', 'Read one intake submission. Query: compare=1 to include the previous version and file changes.'],
  'GET /api/clients/{client_id}/submissions/{submission_id}/pdf': ['Intake', 'Download an intake submission as a PDF.'],
  'GET /api/clients/{client_id}/weekly-update': ['Weekly updates', 'Preview the client’s weekly update. Query: start_day, end_day (YYYY-MM-DD).'],
  'GET /api/clients/{client_id}/weekly-update/{pdf|xlsx}': ['Weekly updates', 'Export the weekly update. Query: start_day, end_day, revision* (from the preview).'],

  // Projects
  'GET /api/projects': ['Projects', 'Read the project grid for a month. Query: month (YYYY-MM).'],
  'GET /api/clients/{client_id}/project': ['Projects', 'Read a client’s project board for a month. Query: month (YYYY-MM).'],
  'PUT /api/clients/{client_id}/project': ['Projects', 'Save a client’s goals and deliverables.', 'JSON body: goals*, deliverables*, version*.'],
  'PUT /api/clients/{client_id}/milestones': ['Projects', 'Set a milestone’s status, owner, due date or notes.', stepSchema],
  'GET /api/project-library': ['Projects', 'List project boards with progress. Query: date (YYYY-MM-DD).'],
  'POST /api/project-library': ['Projects', 'Create a project board.', 'JSON body: name*, cadence*, stages*[] (names), description, icon, all_clients, clients[].'],
  'GET /api/project-library/export': ['Projects', 'Export every project’s progress to CSV. Query: date.'],
  'GET /api/project-library/{project_library_id}': ['Projects', 'Open one project board. Query: date.'],
  'GET /api/project-library/{project_library_id}/export': ['Projects', 'Export one project’s progress to CSV. Query: date.'],
  'PATCH /api/project-library/{project_library_id}': ['Projects', 'Edit a project’s name, description, icon, cadence, stages or clients.', 'JSON body: version* plus the fields to change (stages as [{id, name}]).'],
  'DELETE /api/project-library/{project_library_id}': ['Projects', 'Delete a project board (creator or admin).', 'JSON body: version*.'],
  'POST /api/project-library/{project_library_id}/stages': ['Projects', 'Add a stage to a project.', 'JSON body: name*, phase, cadence.'],
  'POST /api/project-library/{project_library_id}/clients': ['Projects', 'Add clients to a project.', 'JSON body: clients* (client IDs).'],

  // Introduction contacts (older pipeline cards) and suggested leads
  'GET /api/board': ['Contacts', 'Read introduction contacts grouped by stage. Query: q, client_id, owner_id, stage, due, limit, offset.'],
  'GET /api/cards': ['Contacts', 'List introduction contacts. Query: q, client_id, owner_id, stage, due, limit, offset.'],
  'POST /api/cards': ['Contacts', 'Add an introduction contact for a client.', 'JSON body: client_id*, company*, person, title, email, owner_id, stage, next_step, due_at, branded_relationship.'],
  'GET /api/cards/{card_id}': ['Contacts', 'Open a contact with its drafts and recent activity.'],
  'PATCH /api/cards/{card_id}': ['Contacts', 'Edit a contact or move its stage.', 'JSON body: version* plus company, person, title, email, owner_id, stage, next_step, outcome, due_at, branded_relationship.'],
  'POST /api/cards/{card_id}/followups/{followup_id}/complete': ['Contacts', 'Mark a contact’s follow-up as done.'],
  'GET /api/cards/{card_id}/activity': ['Contacts', 'Read a contact’s activity. Query: before (cursor).'],
  'POST /api/cards/{card_id}/activity': ['Contacts', 'Log a note, introduction, sent email or reply.', 'JSON body: kind* (note|introduction|sent|reply), subject, body, occurred_at, mailbox_scope, outlook_message_id, draft_id.'],
  'POST /api/cards/{card_id}/activity/{activity_id}/source': ['Contacts', 'Link an Outlook message ID to a logged email.', 'JSON body: mailbox_scope*, outlook_message_id*.'],
  'POST /api/cards/{card_id}/drafts': ['Contacts', 'Save an email draft for a contact.', 'JSON body: subject*, body*, recipient, draft_id and updated_at (to edit an existing draft).'],
  'POST /api/cards/{card_id}/drafts/{draft_id}/review': ['Contacts', 'Mark a draft as reviewed.', 'JSON body: updated_at* (the draft’s current value).'],
  'GET /api/metrics': ['Contacts', 'Read outreach metrics. Query: client_id, owner_id, from, to (YYYY-MM-DD).'],
  'GET /api/suggestions': ['Suggested leads', 'List suggested leads. Query: client_id, status (pending|approved|dismissed), q, fit, source, limit, offset.'],
  'GET /api/suggestions/{suggestion_id}': ['Suggested leads', 'Read a suggested lead with its evidence.'],
  'POST /api/suggestions/{suggestion_id}/decision': ['Suggested leads', 'Approve a lead into the pipeline or dismiss it.', 'JSON body: decision* (approved|dismissed).'],

  // Settings (admins)
  'GET /api/admin/accounts': ['Settings', 'Admins: list team accounts.'],
  'POST /api/admin/accounts': ['Settings', 'Admins: invite a teammate (email, or a setup link in the result).', 'JSON body: name*, email*, role* (admin|member), workspaces[], delivery (email|link).'],
  'PATCH /api/admin/accounts/{account_id}': ['Settings', 'Admins: change a teammate’s name, role, access or alerts.', 'JSON body: name, role, enabled, oauth_subject, onboarding_alerts.'],
  'PUT /api/admin/accounts/{account_id}/workspaces': ['Settings', 'Admins: set which business lines a teammate can use.', 'JSON body: workspaces* (solutions|media|capital).'],
  'GET /api/admin/operations': ['Settings', 'Admins: read workspace settings, inquiry links and email delivery.'],
  'POST /api/admin/inquiry-sources': ['Settings', 'Admins: create a public inquiry link.', 'JSON body: line*, label*, owner_id*.'],
  'POST /api/admin/inquiry-sources/{inquiry_source_id}/disable': ['Settings', 'Admins: turn off an inquiry link.'],
  'POST /api/admin/media-matches/{media_match_id}': ['Settings', 'Admins: match a Media email to the right engagement.', 'JSON body: engagement_id (empty to ignore the message).'],
  'POST /api/admin/dispatches/{dispatch_id}': ['Settings', 'Admins: retry an email or confirm it was sent.', 'JSON body: decision* (retry|confirmed_sent).'],
  'GET /api/admin/audit': ['Settings', 'Admins: read the audit log. Query: after (cursor), user_id, action.'],
  'POST /api/admin/import/{preview|apply}': ['Settings', 'Admins: preview or apply a version 1 JSON import.', 'JSON body: the import file (version 1 format).'],
  'GET /api/admin/job-tokens': ['Settings', 'Admins: list Claude job credentials.'],
  'POST /api/admin/job-tokens/{job_token_id}/revoke': ['Settings', 'Admins: revoke a Claude job credential.'],
  'GET /api/mcp/connections': ['Settings', 'List your AI connections and personal tokens (admins also see the team’s).'],
  'POST /api/mcp/connections/{connection_id}/disconnect': ['Settings', 'Disconnect an AI connection or personal token.'],
};

export const excluded = {
  'GET /api/session': 'Session state belongs to the browser.',
  'POST /api/session': 'Signing in happens in the app.',
  'POST /api/session/logout': 'Signing out happens in the app.',
  'GET /api/setup/{setup_id}': 'Account setup links are personal.',
  'POST /api/setup/{setup_id}': 'Account setup happens in the app.',
  'POST /api/password-reset': 'Password reset happens in the app.',
  'POST /api/profile/password': 'Password changes happen in the app.',
  'POST /api/admin/accounts/{account_id}/setup': 'Setup links and password reset emails are issued in the app.',
  'POST /api/profile/tutorials/{tutorial_id}': 'Tutorial tracking is for the browser.',
  'GET /api/onboard/{onboard_id}': 'Public client intake form.',
  'POST /api/onboard/{onboard_id}/draft': 'Public client intake form.',
  'POST /api/onboard/{onboard_id}/submit': 'Public client intake form.',
  'POST /api/onboard/{onboard_id}/files': 'Public client intake form.',
  'GET /api/inquire/{inquire_id}': 'Public inquiry form.',
  'POST /api/inquire/{inquire_id}': 'Public inquiry form.',
  'GET /api/accounting-file/{accounting_file_id}': 'Signed link for the accounting team.',
  'GET /api/oauth/authorize': 'Connection approval happens in the app.',
  'POST /api/oauth/authorize': 'Connection approval happens in the app.',
  'POST /api/mcp/tokens': 'Personal tokens are created in the app.',
  'POST /api/admin/job-tokens': 'Job credentials are created in the app.',
};

const segmentName = segment => segment.replace(/ies$/, 'y').replace(/(ch|sh|x|ss)es$/, '$1').replace(/s$/, '').replace(/-/g, '_') + '_id';

// '/api/clients/([\\w-]{1,80})/notes' -> '/api/clients/{client_id}/notes'; '(pdf|xlsx)' -> '{pdf|xlsx}'.
export function template(pattern) {
  const parts = pattern.split('/');
  return parts.map((part, index) => part.replace(/\(([^()]*)\)/g, (_, inner) =>
    /^[\w-]+(?:\|[\w-]+)+$/.test(inner) ? '{' + inner + '}' : '{' + segmentName(parts[index - 1] || 'value') + '}')).join('/');
}
export const routeKey = route => route.method + ' ' + template(route.path);

// Schema inputs list their fields, leaving out any that the path already supplies.
export function describeInput(input, path) {
  if (!input) return '';
  if (typeof input === 'string') return input;
  return fieldsOf(input, [...path.matchAll(/\{(\w+)\}/g)].map(match => match[1]));
}
