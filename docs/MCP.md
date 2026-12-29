# Connect Claude to Branded Tools

1. Open **My profile** or **Settings → AI connections**. Copy the connector URL. Production uses `https://brandedprojecttools.store/mcp`.
2. In [Claude Connectors](https://claude.ai/customize/connectors) choose **+ Add → Add custom connector**. Paste the URL and continue. Use the name **Branded Tools**, **OAuth** and **Automatic registration (DCR)**. Leave client credentials blank.
3. Add and connect. Sign in with your Branded Tools account. Check the account, permissions and callback host before selecting **Allow access**. For hosted Claude the host is `claude.ai`. Only approve a localhost callback if you started a Claude Code connection on this computer.
4. Ask Claude “Check my Branded Tools connection and list my workspaces. Read only.” The `get_connection_status` tool returns the account, role, write access and whether it stays connected until revoked.

If an older connector used a job credential, add the OAuth connection above to get your full account permissions. Existing jobs retain their client scope and expiration. On a managed Claude plan the organization owner may need to add the connector first. [Claude setup guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

## Access and renewal

Each person signs in with their own account. Members retain their client and workspace assignments. Administrators can manage the full workspace and team. The app checks permissions on every request. Viewed documents and notes are data. Ask before sending emails, changing roles, recording signed agreements, updating billing or removing records.

Branded Tools handles OAuth registration and approval directly. The one-time authorization code uses S256 PKCE and lasts five minutes. Access tokens last one hour. Claude requests `offline_access` and renews access with rotating refresh tokens that have no scheduled expiration. Signing out of the website does not disconnect Claude. Disconnect from **My profile** or manage all team connections in **Settings → AI connections**. Password changes, password resets, disabling an account and detected refresh-token reuse revoke access. Reconnect if Claude loses its saved credential. [Claude authentication](https://claude.com/docs/connectors/building/authentication)

An optional personal API key has your account's full permissions until revoked. Create one in **My profile → Use a personal API key instead**. In Claude select **API key** and **Authorization Bearer**. Paste only the key into that credential field. Never put it in a conversation or URL. Passwords and creation of credentials remain in the signed-in web app. Invitations and setup links go directly to the user's email.

## Working with the connector

Use `tools/list` for the current role’s exact tools and fields. The server records the user and connection in the audit log. Use the latest version when saving. A conflict requires reading the record again. Reuse source keys and request IDs on retries.

| Area | Starting points |
| --- | --- |
| Clients and notes | `find_clients`, `search_notes`, `get_client_timeline`, `get_client_workspace`, `get_client`. Read intake versions and files, manage people and introductions, add or correct notes, archive and restore clients. |
| Sales | `get_workspace`, `create_engagement`, `update_engagement`. Use USD cents for amounts. Read current terms before replacing SCA rules. Signing can trigger accounting notifications. Admins can change pipeline stages. |
| Projects | `list_projects`, `get_project`, `get_client_project`, `update_project_milestone`. Manage schedules, stages, participation, notes, checklists and briefs. |
| Reports and files | `get_weekly_update`, `get_client_asset`, `upload_engagement_file`. Download links require sign-in. Report delivery requires an explicit recipient. |
| Operations | `get_operations`, `list_team`, `get_audit_log`, `list_mcp_connections`. Manage staff, workspace permissions, inquiries, delivery issues, imports and revocations. |

Follow list cursors until the next cursor is null. When a large read returns `json_chunk`, repeat the same call with `result_offset` set to `next_result_offset`, concatenate the chunks and parse once. Keep filters unchanged. If records changed, restart the read.

## Configure the scheduled job

In **Settings → AI connections**, leave expiration blank for access until revoked or choose 1–365 days. Create a credential with access to the clients the job manages. Save the displayed token in the job’s secret store. It is shown once. Send it as `Authorization: Bearer <token>` on each MCP request. For time-limited jobs, create a new credential before expiration and revoke the old one when the replacement works. MCP writes identify the credential as `claude` in audit records.

For optional introduction discovery and follow-up collection, keep that job’s timing, mailbox cursor, event cursor and receipts in its own storage. The separate personal morning briefing is configured in Branded’s Claude.

1. Read relevant cards and activity. Match confirmed Outlook sends and replies to an authorized card. Send each unambiguous match to `log_sent_email` or `log_reply` with the actual mail timestamp and stable message ID. Queue ambiguous matches for staff. A `409` with an activity ID can indicate a possible manual duplicate. The manager can link the stable message ID on the existing activity entry.
2. Read due follow-ups, then prepare drafts from the card and authorized mail history. Call `save_draft` with the follow-up ID. The app creates a fallback when a follow-up first comes due. Claude can replace an untouched fallback. Staff-edited or reviewed drafts stay in place. The manager reviews and sends from the prefilled email composer or copies the draft.
3. Read saved onboarding versions for discovery. Use the team’s existing HubSpot, Outlook and Apollo workflow with its existing credit rules. Exclude named companies and people and respect the form’s exclusions. A linked list is a reference that the job can inspect with its own access. Publish each qualified result with its evidence, relationship, fit and score using `add_suggested_lead`. The manager makes the decision in the app.
4. Read `list_events` starting at the job’s last saved `next_cursor`. Page through results using `has_more`. Use `audience` and `url` for notifications. Deduplicate delivery by `event.id` and recipient in the job. Skip a due event when `actionable` is false. Persist the cursor after handling the page. A failed run can replay the page without duplicating an email if its delivery receipt is already recorded.

### Read tools

| Tool | Result |
| --- | --- |
| `list_pipeline_cards`, `get_pipeline_card` | Card state, owner, stage and entry time, last touch, next step, open follow-up, fit reason and draft status. |
| `list_due_followups` | Due or overdue occurrences with a follow-up ID and available draft ID and status. |
| `list_card_activity` | Recorded sends, replies, notes, introductions, drafts and stage changes. Includes occurrence time, logged time, actor and source references where available. |
| `list_suggested_leads` | Searchable proposals with status, source, fit, evidence, relationship and score. |
| `find_clients` | Client IDs in the caller’s scope. |
| `list_onboarding_submissions`, `get_onboarding_submission` | Archived versions and structured answers with source references. Omit `submission_id` to fetch the latest submission by submission date. |
| `get_onboarding_pdf_link` | A PDF URL that staff can open with app sign-in and access to the client. |
| `list_events` | Cursor-based feed of `follow_up_due`, `reply_logged`, `stage_changed` and `onboarding_submitted`. Job credentials also receive the authorized audience. |

### Write tools

| Tool | Required values | Optional values |
| --- | --- | --- |
| `log_reply` | `card_id`, `mailbox_scope`, `outlook_message_id`, `received_at` | `subject`, `body` excerpt, `message_reference` |
| `log_sent_email` | `card_id`, `mailbox_scope`, `outlook_message_id`, `sent_at` | `subject`, `body` excerpt, `message_reference`, `draft_id` when verified as the draft actually sent |
| `save_draft` | `card_id`, one of `followup_id` or `draft_slot`, `subject`, `body` | `recipient`, `mailbox_scope` and `outlook_message_id` for a mail-derived draft |
| `add_suggested_lead` | `client_id`, `company`, `reason`, `source`, `fit`, `evidence`, `branded_relationship`, `score`, `candidate_key` | `person`, `title`, verified `email`, `mailbox_scope` and `outlook_message_id` for a mail-derived lead |

Use RFC 3339 timestamps with an offset or `Z`. `evidence` is an array of objects with `source`, `detail` and optional `reference`. Reuse a canonical mailbox scope and immutable Outlook message ID across polls and imports. The app returns the original saved result for a replay. One stable draft slot identifies one draft on a card. One stable candidate key identifies one lead for a client and preserves its review status across rediscovery. A lead is created as pending review. Approval, dismissal and stage moves require a staff account in the app.

### Protocol check

```sh
curl --request POST "$APP_ORIGIN/mcp" \
  --header "Authorization: Bearer $BNT_JOB_TOKEN" \
  --header 'Content-Type: application/json' \
  --header 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"branded-job","version":"1.0"}}}'
```

Use the negotiated `MCP-Protocol-Version` header on subsequent requests. Send the `notifications/initialized` notification and then use `tools/list` for input schemas and `tools/call` to invoke a tool. Inspect the returned `isError` and status as well as the HTTP response. This endpoint returns JSON responses and works without a persistent transport session.

## Optional external OAuth provider for existing integrations

The built-in Claude connection needs no external identity provider. Only follow these steps to maintain a separate provider.

1. Register this MCP resource with a team-owned OAuth authorization server that provides client registration or pre-registration supported by the chosen Claude or ChatGPT client, authorization-code flow with PKCE, and token introspection. Configure `MCP_ISSUER`, `MCP_INTROSPECTION_URL`, `MCP_INTROSPECTION_CLIENT_ID` and `MCP_INTROSPECTION_CLIENT_SECRET` in the app. The authorization server must issue `pipeline:read` tokens with the exact MCP resource URL as their audience and a stable `sub`.
2. In **Settings → Team → External OAuth provider**, bind the person's stable OAuth subject to their active account. `pipeline:read` grants scoped reads. The issuer can also grant `pipeline:write` for research, activity, sales-stage and follow-up updates, campaign targets and report drafts. Account and workspace permissions are evaluated on every call. Staff approve introductions, sign contracts and release client communications in the app.
3. Add the deployed HTTPS `/mcp` URL in the chosen client and authorize the approved reader. Verify `tools/list`, one permitted card, and denial of access to an unassigned client. If the client sends an `Origin` header, allow its exact trusted origin in `MCP_ALLOWED_ORIGINS`.

The application exposes OAuth protected resource metadata at `/.well-known/oauth-protected-resource/mcp`. Configure authorization and registration on the OAuth server. Connector rollout and available authentication settings depend on the workspace. [Claude custom connector setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) · [OpenAI custom MCP guide](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

## Business tools

| Tools | Purpose and access |
| --- | --- |
| `list_workspaces`, `list_engagements`, `list_guest_pitches` | Staff see their assigned workspaces and deals. Pitches follow the assigned Media owner or an administrator. |
| `get_engagement`, `get_onboarding_submission`, `get_client_asset` | Read authorized account context and versioned documents. The asset tool returns 32 KiB base64 chunks. Decode each before concatenation. A job can open engagements linked to a client in its grant. |
| `save_introduction_research`, `record_engagement_work` | Save sourced research and dated work. Client-scoped jobs and staff writers use stable keys. Setting the work audience to `client` makes it eligible for a report. |
| `update_engagement_followup`, `move_sales_stage` | Record dated next actions. Staff writers may move prospects between pre-signature stages. Changing an existing record requires its current version. |
| `add_media_campaign_targets` | Staff writers can import up to 100 sourced companies into their Media campaign. The campaign and company determine duplicates. |
| `get_weekly_evidence`, `save_weekly_report_draft` | Read client-reportable work for the period and save a draft for the owner. Reusing the draft source key preserves staff edits. |

Find the three installable skills in the **Introductions**, **Weekly updates** and **Media → Conversations** screens. An owner can also install the corresponding folders from the repository. HubSpot, Outlook and Teams access comes from the connectors available to that person's Claude account. [Skill sources](../skills/) · [Claude custom skills](https://support.claude.com/en/articles/12512198-how-to-create-custom-skills)
