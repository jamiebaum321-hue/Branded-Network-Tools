# Connecting Claude, ChatGPT and other AI apps

Branded Tools is an MCP server at `https://<app-host>/mcp` and its own OAuth sign-in. A person connects their AI app with their normal Branded Tools account, and the app then works as that person, with the same role and client access as the web app. Everyone can find the steps under **Connect AI** in the navigation.

## Connect

| App | Steps |
| --- | --- |
| Claude (web, desktop, mobile) | On **Connect AI**, choose **Add to Claude**. Claude opens its Add custom connector dialog with the address filled in. Choose **Add**, then **Connect**, sign in to Branded Tools if asked and choose **Approve**. Team and Enterprise owners can use the organization link on the same page. |
| ChatGPT | In ChatGPT, open Plugins, choose **+**, then **Add custom MCP server**. Paste the address, choose OAuth and approve in Branded Tools. Availability depends on the ChatGPT plan and workspace settings. |
| Claude Code | `claude mcp add --transport http branded https://<app-host>/mcp`, then `/mcp` and Authenticate. Or create a personal token and add `--header "Authorization: Bearer <token>"`. |
| Other tools and scripts | Use the address and a personal token as a Bearer token. |

A connection lasts until the person chooses **Disconnect** or an admin disables their account. Admins see every connection on **Connect AI** and can disconnect any of them.

## What a connection can do

Connected people get every tool, including:

- the named tools for common work (`list_engagements`, `get_client_workspace`, `save_client_note`, `record_introduction_activity`, `update_project_milestone`, `get_weekly_evidence`, `log_reply`, `save_draft` and the rest; see `tools/list`), and
- `list_app_actions` and `run_app_action`, which cover every action the web app offers. `run_app_action` runs the app's own handler for a method and path with the same checks as the browser: admin-only actions under `/api/admin/` need an admin, members only reach their assigned clients, and body size limits apply. Files and exports (PDF, CSV, Excel, uploads) return as `name`, `mime` and base64 `data` up to 4 MB. Larger files return an error that says to download them in the app.

Assistants cannot sign in or out, set or reset passwords, issue setup links, approve connections, create personal tokens or job credentials, use the public intake and inquiry forms, or record tutorial visits. Every action is written to the audit log as `mcp.action` along with the record changes it makes.

## Sign-in details

- Discovery: `/.well-known/oauth-protected-resource/mcp` (and the root path) and `/.well-known/oauth-authorization-server`. An unauthenticated `/mcp` request returns `401` with `resource_metadata` and `scope="mcp"`.
- Client registration: Client ID Metadata Documents (Claude, Claude Code and ChatGPT use these) and Dynamic Client Registration at `/oauth/register`. All clients are public clients (`token_endpoint_auth_method: none`).
- Authorization code with PKCE S256 only, the `resource` indicator (`https://<app-host>/mcp`), RFC 9207 `iss` on every authorization response and exact redirect URI matching. Loopback redirects match on any port.
- Access tokens last one hour. Refresh tokens have no expiry and rotate on every use. A replaced refresh token is accepted for two minutes to cover a lost response; later reuse disconnects the connection. Codes last two minutes and work once; reusing a code disconnects what it issued.
- Revocation at `/oauth/revoke`. Tokens, codes and personal tokens are stored as SHA-256 hashes. Discovery, registration, token and revocation endpoints allow cross-origin requests.

## Claude job credentials

For a scheduled job that works across chosen clients without a person, an admin creates a job credential on **Connect AI** or **Settings → MCP access**. It is shown once, never expires unless the admin sets a number of days, and acts as the `claude` actor with the named tools only. Writes identify the credential in the audit log.

1. Match confirmed Outlook sends and replies to a card with `log_sent_email` or `log_reply`, using the mail timestamp and stable message ID. A `409` with an activity ID can indicate a manual duplicate.
2. Read due follow-ups and call `save_draft` with the follow-up ID. Staff-edited or reviewed drafts stay in place.
3. Publish qualified discoveries with evidence using `add_suggested_lead` and a stable candidate key. Staff approve leads in the app.
4. Read `list_events` from the job's saved `next_cursor`, page with `has_more`, deduplicate by `event.id` and recipient, and save the cursor after each page.

Use RFC 3339 timestamps. Reuse mailbox scopes, message IDs, draft slots and source keys so retries return the original result.

## External identity provider (optional)

`MCP_ISSUER`, `MCP_INTROSPECTION_URL`, `MCP_INTROSPECTION_CLIENT_ID` and `MCP_INTROSPECTION_CLIENT_SECRET` still accept tokens from a team-run OAuth server through introspection. Those identities are bound under **Settings → Team** and stay read-only unless the issuer grants `pipeline:write`. Most teams don't need this.

## Protocol check

```sh
curl --request POST "$APP_ORIGIN/mcp" \
  --header "Authorization: Bearer $BNT_TOKEN" \
  --header 'Content-Type: application/json' \
  --header 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"check","version":"1.0"}}}'
```

The endpoint returns JSON responses without a persistent session. If a browser-based client sends an `Origin` header, add that origin to `MCP_ALLOWED_ORIGINS`.

## Adding a new app route

Every route registered with `route()` needs one line in `server/mcp-catalog.mjs`: `'METHOD /api/path/{thing_id}': [area, description, input]` in `actions`, or a reason in `excluded`. The path uses each capture group named after the segment before it. `npm test` fails and names any route without an entry.

[MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) · [Claude connector authentication](https://claude.com/docs/connectors/building/authentication) · [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) · [ChatGPT MCP authentication](https://developers.openai.com/plugins/build/auth)
