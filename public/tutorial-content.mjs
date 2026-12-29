function guide(name, steps) {
  return { name, steps: steps.map(([target, title, body]) => ({ target, title, body })) };
}

const workspacePicker = '.workspace-switch > summary';
const pausedWorkspace = name => guide(name, [
  ['.construction-panel', 'Check workspace availability', name + ' is under construction. Its tools will appear here when it opens.'],
  [workspacePicker, 'Switch workspaces', 'Open the workspace selector under Branded Network to see your other workspaces.'],
  ['[data-action="account"]', 'Check your access', 'Open your account menu and choose My profile to see your assigned workspaces.'],
]);

export const guides = {
  overview: guide('Overview', [
    ['.ov-due', 'Start with Today', 'Everything overdue or due today, across introductions, deals and project steps. Select a row to open it.'],
    [['.intro-tiles', '.ov-replies'], 'See where introductions stand', 'People who replied and have no date set show here. Choose View all introductions to search, filter by status or sort.'],
    [['.intro-row', '.ov-replies'], 'Record what happened', 'Select a person to see their history, then choose Log update for an email, a reply or a call.'],
  ]),
  pipelines: guide('Pipelines', [
    ['[data-action="ws-new"]', 'Add an engagement', 'Choose New engagement, then select an existing client or create a client profile.'],
    ['.sales-board', 'Move a deal forward', 'Move from Initial Contact to Engagement and Proposal Sent. Drag to Signed / Won, confirm the amount, or move a lost opportunity to Lost.'],
    ['.sales-toolbar', 'Find the right deal', 'Search by company or contact, filter by owner, or switch on Compact cards to fit more on screen.'],
    ['.stat-cards', 'Read your sales totals', 'Won and Lost show contract value. MRR shows active monthly retainers. ARR is MRR multiplied by 12.'],
  ]),
  'deal-overview': guide('Engagement overview', [
    ['.ws-detail-grid', 'Review the engagement', 'Check the owner, contact, next action, commercial terms and agreement files.'],
    ['[data-action="ws-edit"]', 'Update the details', 'Choose Edit engagement to change contact details, the next action or commercial terms.'],
    ['[data-action="ws-stage"]', 'Record progress', 'Choose Move stage when the opportunity advances. Use Activity to record the work behind the change.'],
  ]),
  'deal-activity': guide('Engagement activity', [
    ['[data-form="ws-work"] [name="kind"]', 'Choose the activity', 'Select what happened, set its status and describe the action or outcome.'],
    ['[data-form="ws-work"] [name="owner_id"]', 'Assign the follow-up', 'Choose an owner and enter the activity or due date. Add a source link if you have one.'],
    ['[data-form="ws-work"] button[type="submit"]', 'Save the activity', 'Choose Record activity. You can return to the entry and update its outcome later.'],
  ]),
  projects: guide('Project management', [
    ['.project-library', 'Open a project', 'Select a project to see its clients and steps. Weekly and monthly projects show progress for this week or month.'],
    ['[data-action="project-new"]', 'Build a project', 'Choose New project, name it, pick an icon and add the steps your team needs.'],
    ['a[download]', 'Export progress', 'Choose Export CSV for a spreadsheet of project progress. Use a project’s three-dot menu to manage it if you have access.'],
  ]),
  'project-board': guide('Project board', [
    ['.project-grid-wrap', 'Find a client and step', 'Read across a client’s row. Each column is one step in this project. A grey circle means not started.'],
    [['.step-cell', '.project-grid'], 'Update a step', 'Select a step to update its status and notes. Onboarding includes an intake review checklist. Weekly activity feeds the client’s update.'],
    ['a[download]', 'Share the current board', 'Use Export CSV for a spreadsheet. For recurring projects, first select the reporting period you want.'],
  ]),
  'project-client': guide('Client project brief', [
    ['.project-sheet', 'Read the client brief', 'Review this client’s growth goals and agreed deliverables.'],
    ['[data-action="sol-brief"]', 'Update the brief', 'Choose Edit project brief to record new goals or clarify what the team will deliver.'],
    ['.project-sheet .actions a', 'Open the full client profile', 'Choose Open client for their intake and relationship map, or Close to return to the board.'],
  ]),
  clients: guide('Client Portal', [
    ['.client-search', 'Find a client', 'Type part of the company name and the list narrows as you type. Use Advanced filters for Owner, Stage or Signed, and Sort to change the order.'],
    ['#client-list', 'Open the client profile', 'Select a client card to see their intake, introductions, team, notes and weekly updates.'],
    ['[data-action="ws-new"]', 'Start an engagement', 'Choose New engagement to connect a sales opportunity to an existing or new client.'],
  ]),
  'client-intake': guide('Client intake', [
    ['.intake-share', 'Send the intake form', 'Choose Send client intake form to email it to your contact, or Copy link to share it yourself.'],
    [['.intake-answers', '.client-head'], 'Review the response', 'After submission, return here to read the client’s answers and open the files they provided.'],
    ['.client-tabs a[href*="tab=notes"]', 'Compare submissions', 'Open Notes & activity and choose a submission to see its answers and changes from the previous version.'],
  ]),
  'client-map': guide('Introduction map', [
    [['.relationship-map', '.tab-empty'], 'Follow the connections', 'Start at the client and follow each branch to Ideal Customer Profile (ICP) targets, partners and other contacts.'],
    ['[data-action="sol-connection"]', 'Add or update a connection', 'Choose Add connection for a new target. Open a target and choose Log activity to record a sent email, reply, referral or call and its next action.'],
    [['.map-filter summary', '.client-tabs'], 'Focus the map', 'Open Filter to narrow by relationship health or date, or sort by when a connection was added.'],
  ]),
  'client-people': guide('Contacts', [
    [['.people-grid', '.tab-empty'], 'Find the right contact', 'Contacts are grouped by department. Look here for a person’s title, email and phone number.'],
    ['[data-action="sol-person"]', 'Add a team member', 'Choose Add contact and enter their name, function and contact details.'],
    [['.person-row', '.client-tabs'], 'Keep contacts current', 'Use Edit on a contact to update their role, phone number or notes.'],
  ]),
  'client-notes': guide('Notes & activity', [
    ['.client-feed', 'Read the timeline', 'Find notes, milestones, recorded work and intake submissions together in date order.'],
    ['[data-action="sol-note"]', 'Leave a note', 'Choose Add note to save context from a call, an introduction or the client’s latest update.'],
    [['.feed-entry a', '.client-feed'], 'Inspect an intake change', 'Open a submission entry to read that version and compare it with the previous one.'],
  ]),
  'client-reports': guide('Weekly updates', [
    ['.report-period', 'Set the reporting period', 'Choose the start and end dates, then select Update preview.'],
    ['.weekly-preview', 'Review the update', 'Read each section to see exactly what the export will include for this client and period.'],
    ['.weekly-update a[download]', 'Download the update', 'Choose Export PDF for a readable report or Export workbook for a spreadsheet.'],
  ]),
  'client-account': guide('Agreement & billing', [
    [['.engagement-list', '.client-head'], 'Choose the engagement', 'If this client has several engagements, select the one you want to review.'],
    [['.sca-main', '.client-head'], 'Review the agreement', 'Use Edit for the retainer, referral rules and payment terms. Upload the agreement under Agreement and files.'],
    ['.client-head .project-menu summary', 'Add another engagement', 'Open the ••• menu and choose New engagement to start another opportunity for this client without creating a second profile.'],
  ]),
  submission: guide('Intake submission', [
    ['.submission-section', 'Read this version', 'Review the answers as they were submitted. The heading gives the version and submission date.'],
    [['.version-changes', '.grid-two'], 'Check what changed', 'When there is an earlier version, the changes section lists revised answers and files.'],
    ['a[download]', 'Export a copy', 'Choose Export PDF to download this version, then use Back to notes and activity to return to the timeline.'],
  ]),
  'settings-team': guide('Team settings', [
    ['[data-action="invite-account"]', 'Invite a teammate', 'Choose Invite people. Enter their name and email, then select their role and workspace access.'],
    ['.admin-list', 'Check their invitation', 'An invited teammate becomes Active after choosing a password. Open their row to resend a pending invitation.'],
    ['.admin-list summary', 'Help someone sign in', 'Open an active account and choose Email password reset. They can also use Forgot password? on the sign-in page.'],
  ]),
  'settings-operations': guide('Workspace settings', [
    ['.ws-detail-grid > :first-child', 'Assign workspace access', 'Expand a team member in Team access to choose the workspaces they can open.'],
    ['[data-action="ws-source"]', 'Create an inquiry link', 'Choose an owner for a new inquiry link. Copy the link from its entry to share it.'],
    ['.ws-detail-grid > :last-child', 'Share inquiry links', 'Each link shows how many inquiries it brought in and how many signed.'],
  ]),
  'settings-email': guide('Email delivery', [
    ['.email-delivery > :first-child', 'Check how email is sent', 'Delivery configuration shows the email service in use. Accounting shows where signed-deal handoffs go.'],
    ['#email-delivery', 'Review email delivery', 'Find a message by recipient and subject. Its status shows whether the provider accepted it or it needs attention.'],
    ['.mail-note', 'Know what Accepted means', 'Accepted means the email service took the message. Check a client’s Emails tab for that client’s history.'],
  ]),
  'settings-audit': guide('Audit log', [
    ['[name="user_id"]', 'Choose a user', 'Select a user to review their activity, or keep All users to see the whole team.'],
    ['[name="module"]', 'Narrow the results', 'Pick a module or date range, type in Action to find one fast (like "Del" for Deleted), or search by name or ID, then choose Apply.'],
    ['.audit-panel', 'Read an event', 'Each row shows what changed, who did it and when. Select a row or the eye icon to open its details. Deleted clients, files, projects and map connections can be restored from there.'],
  ]),
  'settings-deleted': guide('Recently deleted', [
    ['.deleted-items [name="q"]', 'Find a deleted item', 'Search by the item’s name or by its client.'],
    ['.deleted-items [name="type"]', 'Show one type', 'Choose Client, Project, File or Map connection to shorten the list.'],
    ['.deleted-items .audit-panel', 'Restore it', 'Choose Restore to put an item back where it was. If its client is deleted too, restore the client first.'],
  ]),
  'settings-import': guide('Import JSON', [
    ['[name="file"]', 'Select an export', 'Choose the version 1 JSON export you want to import.'],
    ['[data-form="preview-import"] button', 'Preview the changes', 'Choose Preview import to see how many records will be added, skipped or rejected.'],
    [['[data-action="apply-import"]', '[data-form="preview-import"]'], 'Apply the reviewed import', 'Correct any errors and preview again. Choose Apply import when the counts look right.'],
  ]),
  'settings-mcp': guide('MCP access', [
    ['.connector-url', 'Copy the connector URL', 'Add this address as a custom connector in Claude or ChatGPT.'],
    ['.connector-list', 'Sign in once', 'Open Claude or ChatGPT for the setup steps, then sign in with your Branded account. The connection renews automatically.'],
    ['.claude-connect h3', 'Manage access', 'Disconnect a personal or team connection here. For a job limited to selected clients, create a separate credential below.'],
  ]),
  profile: guide('My profile', [
    ['[data-form="sol-profile"]', 'Update your details', 'Edit your name, title, phone number or bio and choose Save profile.'],
    ['[name="onboarding_alerts"]', 'Choose your alerts', 'Use Receive onboarding alerts to change your preference, then save your profile.'],
    ['[data-form="sol-password"]', 'Change your password', 'Enter your current password and your new password twice, then choose Change password.'],
  ]),
  media: pausedWorkspace('Media'),
  capital: pausedWorkspace('Capital'),
  signin: guide('Sign in', [
    ['[name="email"]', 'Use your team email', 'Enter the address your administrator invited to Branded Tools.'],
    ['[name="password"]', 'Sign in to your workspace', 'Enter the password you chose in your invitation and select Sign in.'],
    ['a[href="/forgot-password"]', 'Recover your account', 'Choose Forgot password? to get a reset link. For a first invitation, open the setup email from your administrator.'],
  ]),
  forgot: guide('Password recovery', [
    ['[name="email"]', 'Enter your account email', 'Use the same address you normally use to sign in.'],
    ['[data-form="forgot-password"] button', 'Request the email', 'Choose Send reset email. Check your inbox and spam folder for the Branded Tools message.'],
    ['.back-link', 'Use the private link', 'Open the link within one hour, then choose and confirm a new password.'],
  ]),
  setup: guide('Set your password', [
    ['[name="password"]', 'Choose your password', 'Enter a password of at least 12 characters for the account named on this page.'],
    ['[name="confirmation"]', 'Confirm it', 'Enter the same password again in the confirmation field.'],
    ['[data-form="setup"] button', 'Open your workspace', 'Submit the form to save your password and sign in. This link can only be used once.'],
  ]),
  intake: guide('Client intake form', [
    ['.step-bar', 'Work through the sections', 'Use your existing company information. The progress bar shows which part of the intake you are completing.'],
    [['[data-form="intake"]', '.panel'], 'Add answers and files', 'Enter the information you have. Use the upload section for logos, decks, spreadsheets and other supporting files.'],
    ['.wizard-footer', 'Save or submit', 'Choose Save draft to return later, or Save and continue. On the final section, choose Submit answers.'],
  ]),
  inquiry: guide('Contact the team', [
    ['[name="company"]', 'Introduce yourself', 'Enter your company, name and email so the team knows who to contact.'],
    ['[name="message"]', 'Describe the opportunity', 'Tell the team what you would like to discuss.'],
    ['[data-form="ws-inquiry"] button', 'Send the inquiry', 'Choose Send inquiry and look for confirmation that the team received it.'],
  ]),
  'reset-sent': guide('Reset email requested', [
    ['#main h1', 'Check your inbox', 'Look for Reset your Branded Tools password at the address you entered.'],
    ['#main .form-page', 'Open the email link', 'Use the link within one hour. If the message is missing, check your spam folder and the spelling of your email.'],
    ['.back-link', 'Return to sign in', 'After choosing your new password, use your team email whenever you sign in again.'],
  ]),
  received: guide('Submission received', [
    ['#main h1', 'Check the confirmation', 'Your submission is complete when you see the confirmation on this page.'],
    ['#main .panel', 'Watch for follow-up', 'The team can follow up using the contact details you provided.'],
    ['#main .panel', 'Send later changes', 'Contact your Branded team member if you need to add or correct information after submitting.'],
  ]),
  suggestions: guide('Suggested leads', [
    ['.filter-panel', 'Narrow the suggestions', 'Choose the client or review status you want to work on.'],
    ['#suggestion-list', 'Open a suggestion', 'Select a company or contact to read the supporting research.'],
    ['#suggestion-list', 'Decide the next step', 'On the detail page, approve a suitable contact or dismiss the suggestion.'],
  ]),
  suggestion: guide('Lead research', [
    ['#main h1', 'Identify the contact', 'Check the company and person suggested for this client.'],
    ['#main .panel', 'Review the evidence', 'Read the fit and source information before deciding on an introduction.'],
    [['[data-action="decide"]', '.back-link'], 'Record your decision', 'Approve or dismiss a pending suggestion. Use the link back to the introduction map to continue.'],
  ]),
  contact: guide('Introduction contact', [
    ['.summary-grid', 'Check the next step', 'Review the owner, stage, follow-up date and most recent contact.'],
    ['#edit-card', 'Update the contact', 'Open the editing section to change the next step or move the contact to another stage.'],
    [['#activity-list', '.detail-grid'], 'Keep the history current', 'Log a note, an introduction, a sent email or a reply so the team can see what happened.'],
  ]),
  workspace: guide('Your workspace', [
    ['#main', 'Check your access', 'Your administrator assigns the business lines you can use.'],
    [workspacePicker, 'Open the workspace selector', 'Choose an available workspace under Branded Network.'],
    ['[data-action="account"]', 'Find your profile', 'Use the account menu for your profile and assigned workspaces.'],
  ]),
  unavailable: guide('Page help', [
    ['#main h1', 'Read the message', 'Check whether the page needs a new link or different account access.'],
    ['#main .actions', 'Use the available action', 'Follow the link or button on this page to return or try again.'],
    ['#main', 'Request a fresh link', 'For an expired invitation, ask your team administrator to resend it. Active accounts can request a password reset from sign-in.'],
  ]),
};

export function guideFor(path, query, signedIn) {
  if (path.startsWith('/setup/')) return 'setup';
  if (path.startsWith('/onboard/')) return 'intake';
  if (path.startsWith('/inquire/')) return 'inquiry';
  if (path === '/forgot-password') return 'forgot';
  if (!signedIn) return 'signin';
  const [, area, page, detail] = path.split('/');
  const tab = query.get('tab');
  if (area === 'work') {
    if (page === 'media' || page === 'capital') return page;
    if (!page) return 'workspace';
    return detail ? (tab === 'activity' ? 'deal-activity' : 'deal-overview') : 'pipelines';
  }
  if (area === 'introductions') return 'overview';
  if (area === 'projects') return query.has('client') ? 'project-client' : query.has('board') ? 'project-board' : 'projects';
  if (area === 'clients') {
    if (!page) return 'clients';
    if (detail === 'submissions') return 'submission';
    if (tab === 'history' || tab === 'activity') return 'client-notes';
    return Object.hasOwn(guides, 'client-' + tab) ? 'client-' + tab : 'client-intake';
  }
  if (area === 'admin') return Object.hasOwn(guides, 'settings-' + tab) ? 'settings-' + tab : 'settings-team';
  if (area === 'pipeline') return page === 'cards' ? 'contact' : detail ? 'suggestion' : 'suggestions';
  return area === 'profile' ? 'profile' : 'workspace';
}
