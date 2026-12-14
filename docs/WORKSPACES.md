# Branded sales and delivery

## Staff access and existing data

Use one persistent SQLite volume and a single writable Node process. Back up an existing installation before upgrading. Version 2 maps every existing Solutions client to an active advisory engagement, retains client and contact IDs, and preserves dates, permissions, introduction records and form links. Pre-existing client records have no inferred signature date or recognized monthly revenue. New opportunities can share a company across lines. Terms and ownership belong to each engagement.

Invite staff in **Settings → Team** and choose workspace access and invitation delivery. The email option requires a configured Resend or Microsoft 365 sender. Copy-link invitations also work locally. Use **Settings → Workspace settings** for subsequent access changes. Administrators have access to all three. A member sees the deals they own or have been assigned. Solutions sales and delivery share the client’s access list. A client can have multiple engagements, each with its own terms, sales stage and agreement. Set the named administrators, accounting recipient, podcast owner and public inquiry owners using Branded's confirmed roster.

For a migrated client with an executed contract, use **Record existing agreement** to confirm its original signature date and attach or link the document. The record keeps its delivery stage and client history. Staff choose whether accounting needs a notice for that historical agreement.

## Working an engagement

The workspace switcher sits beneath Branded Network. Solutions opens Pipelines. Media and Capital display **Under construction**.

| Starting point | Staff workflow |
| --- | --- |
| Pipelines | Create a new client or select an existing one. Move the opportunity through Initial Contact, Engagement and Proposal Sent, then choose Signed / Won or Lost. Confirm the signed cash value to start delivery on the same client. Upload the SCA when available. The totals above the board show pipeline, won and lost revenue, and pipeline, won and lost ARR. A signed card can be dragged back to any stage without an agreement. |
| Project management | Signed clients appear in every project, including Onboarding, Introductions, Client follow-ups and Weekly report. A client moved out of Signed / Won leaves the boards. Its milestones, notes and files are kept and come back when it is won again. Intake form sent, Intake received and Intake form reviewed update themselves: in progress once the link exists, the client opens it or a draft is saved, or some sections are reviewed, and done once it is opened, submitted, or fully reviewed. Send the intake from the client’s row, review all nine sections and arrange kickoff. Log each introduction and its next action on the target. The follow-up queue and weekly client report read the same activity. Each reporting week has its own milestones. Use the project menu to manage custom projects and stages, or Export CSV to download progress. |
| Paused and lost opportunities | Drag an opportunity to Lost on the sales board. Use Paused and lost opportunities in Project management to revisit an earlier disposition. |
| Client → Advisory intake | Select Send client intake form to send through the configured workspace mailbox. The local demo opens an addressed email draft. Copy link lets you share the form yourself. The nine sections collect the ICP, customers, priority targets, sales pipeline, partnerships, integrations, assets, growth priorities and key team contacts. Clients can share existing files in any format up to 25 MiB each, including logos. Choose the target, strategic partner or team list purpose to populate the map or client group from a CSV or XLSX with named columns. The reader supports 6 MiB lists and indexes up to 250 rows per file. The submitted version retains its attachments. |
| Client → Introduction map | The map has four branches: Ideal Customer Profile (ICP), Strategic and channel partners, Technology partners and Other introductions. Right-click a node to edit it, log activity or delete it. A deleted node stays off the map until it is added again. Submitted priority targets and channel partners, approved contact activity, research and working notes feed a client-rooted map. Each node shows its sources, introduction status, relationship owner, next action and optional follow-up date. Staff can mark relationship health green, yellow or red. New connections start unrated. |
| Client → Notes and Client group | Add notes for staff and Claude. Existing names link to their cards. The target fields or labeled target and partner lines create new map nodes. Client group collects first and last names, functions, job titles, emails, phone numbers and notes. |
| Client Portal | Right-click a client, or use its three-dot button, to open, edit or delete it. Admins can change everything. An owner can rename or delete their own client. Deleting needs the word DELETE typed out, hides the client everywhere and keeps its records. Admins restore it from Recently deleted. |
| Client Portal → SCA and Weekly updates | Select an engagement to edit its cash retainer, term, billing, equity and fee schedules and upload the agreement. Weekly updates combines client-facing activity across engagements. Choose the dates, preview the update and download the PDF or Excel file. |

Earlier delivery records and custom stages retain their history. Previous workflow milestones with recorded work remain available on their project board.

Weekly updates include introductions, social media, press and outstanding actions. Enter a client-facing outcome when logging a target activity. Internal call notes and transcripts stay in the team’s introduction history. Mark Report delivered on the weekly board after the update reaches the client.

## Microsoft 365 delivery

When a Resend sender is configured, invitations, client intake and other transactional messages use Resend. Microsoft 365 still handles mailbox synchronization and replies in the original podcast thread. For an uncertain Resend delivery, check the email in the Resend dashboard before retrying. Its receipt ID appears in Workspace settings when Resend acknowledges the message.

Set `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` and `MAIL_SENDER` in the service environment. Set `ACCOUNTING_EMAIL` to Adrian's confirmed address, `MEDIA_MAILBOX` to the designated campaign mailbox, `PODCAST_MAILBOX` to the monitored podcast mailbox, and `PODCAST_OWNER_EMAIL` to Julie's enabled Media account. The demo uses synthetic recipients and never starts the mail worker.

Branded's Microsoft 365 administrator must grant mailbox read access for the selected inputs and send access for the designated sender and podcast mailbox. Restrict the application's mailbox access within Exchange. The worker authenticates with client credentials, reads per-folder deltas and replies to eligible guest pitches in their original message thread. [Microsoft client credentials](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-client-creds-grant-flow) · [Folder delta synchronization](https://learn.microsoft.com/en-us/graph/delta-query-messages) · [Message replies](https://learn.microsoft.com/en-us/graph/api/message-reply?view=graph-rest-1.0)

Mailbox tracking begins at activation. Cursors survive restarts. Duplicate messages or repeated guest threads reuse their existing records. When a tracked correspondent belongs to multiple campaigns, an administrator chooses the correct engagement under **Media messages to match**. The open indicator defaults to Unknown. Staff can enter an observed open when the sending platform supplies evidence.

Signed agreements small enough for the mail packet accompany the accounting message as attachments. Larger agreements receive a 14-day, single-file download URL. An entered external agreement link retains its original access settings. Previously saved reports remain available. Weekly updates on the client profile is a read-only export. Delivery states distinguish queued, sending, accepted, failed and uncertain. For uncertain deliveries, check the sender's Sent Items before confirming or retrying in Workspace settings. Microsoft acceptance is a handoff to the mail service. [Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0)

## Release and operations

1. Set the real internal hostname, TLS, persistent volume, account roster, distribution owners and mailboxes. Run an online backup and verify that a restored copy opens. Keep the stable link secret with the protected deployment configuration.
2. Use an isolated test tenant or approved test recipients for the first live packet, guest reply and weekly report. Verify who received them and what each contained. Confirm an unassigned account cannot open the same engagement or download its files.
3. Confirm the Claude identities, workspace permissions and data sources. Run an introduction search using a pilot client. Verify the sources, save its findings, and have the owner review the proposed weekly update.
4. Start the service under the host's process supervisor, check `/api/health`, check the worker logs for mailbox errors and inspect email delivery in Workspace operations. Back up the database and its stored files with `npm run db:backup`. For a rollback to version 1, restore the version 1 backup into a separate clean volume.

The 7 a.m. personal email briefing is scheduled inside Branded's Claude workspace. Its roster, approved distributions, calendars and personal source permissions belong to that separate event. A connected personal identity can read its assigned Branded work and outstanding podcast pitches if those sources are included in its brief.
