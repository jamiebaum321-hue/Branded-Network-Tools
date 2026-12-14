# Branded Network Tools

Branded Network Tools manages advisory sales and delivery for Branded Hospitality Solutions. Sign in, then choose a workspace beneath Branded Network. Media and Capital currently show an under-construction page.

| Screen | Workflow |
| --- | --- |
| Pipelines | Move opportunities from Outreach to Signed. Choose an existing client or create their profile with the engagement. Admins can add, rename, reorder and remove stages. The totals show revenue and ARR three ways: in the pipeline, won and lost. Revenue is total contract value, or the fee plus the retainer over the recorded term. ARR is the monthly retainer multiplied by 12. Signing keeps the engagement on the same client profile, adds the client to every project and queues the accounting handoff. Drag a card out of Signed / Won to reopen it: the client leaves the project boards, and its milestones, files and intake return if it is won again. |
| Project management | Open Onboarding, Weekly report, Introductions or Client follow-ups, or create a project with its own icon, stages, schedule and clients. Creators and admins can edit or delete projects from the three-dot menu. Track completed milestones as a percentage and export progress, dates and notes to CSV. Onboarding marks the intake as sent, received and reviewed, in progress or done, from what the client and team have actually done. |
| Clients | Right-click a client (or use its three-dot button) to edit or delete it. Deleting asks you to type DELETE, and an admin can restore it from Recently deleted. Start with intake and uploaded files. Send the intake through the connected workspace mailbox, open a draft in your email app, or copy its link. Add an engagement from the client header, a connection on the introduction map, or a note in Notes & activity. Right-click a connection on the map to edit it, log activity or delete it. Weekly updates previews the client’s activity across engagements for the selected dates and exports that same content to PDF or Excel. |
| Settings | Open Team to email an invitation, resend a pending invitation or email a password reset to an active teammate. Workspace settings shows delivery status. |
| My profile | From the account menu, edit your name, job title, phone, bio, notification preference or password. |
| Connect AI | Add Branded Tools to Claude, ChatGPT or Claude Code. You sign in with your normal account and approve. The assistant then works as you, with your access, until you disconnect it. [Details](docs/MCP.md) |

Staff can record work manually or connect their own Claude or ChatGPT from **Connect AI**. Branded’s 7 a.m. briefing lives in its Claude workspace. [Business workflows and activation](docs/WORKSPACES.md)

Each tab opens a short tutorial on the first visit. Use the circular question mark in the bottom-right corner to replay it. Signed-in users keep their tutorial history across devices. Use **Forgot password?** on the sign-in page to request a one-hour reset link.

## Try the local demo

Install Node.js 24.15 or later in the Node 24 series and Python 3.11 or later. Install the PDF and Excel export dependencies and start the demo.

```sh
python -m pip install -r requirements.txt
npm run demo
```

Open the loopback address shown in the terminal. The sign-in form is prefilled for a fictional admin. The demo binds to `127.0.0.1` and its records reset on restart. Use the `PDF_PYTHON` environment variable to point to a specific Python executable when needed. On Unix, the default executable is `python3`.

## Configure production

The hosted Branded Tools workspace runs on Vercel with a dedicated Neon Postgres database in the same region. Connect the database to Production and set `APP_ORIGIN=https://brandedprojecttools.store`, a stable random `LINK_SECRET` and a separate `CRON_SECRET`. The container includes Node, Python and the export fonts. Workspace updates trigger Resend delivery. A scheduled request retries queued mail and runs cleanup every 30 minutes. Local development can still use SQLite.

For transactional email, verify the sending domain in Resend and set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` in Vercel Production. A domain-scoped sending key is sufficient. Microsoft 365 can continue to synchronize mailboxes and reply in existing podcast threads.

### Self-hosted SQLite

1. Choose a host for one Node process and provision a private, persistent filesystem volume. The app initializes its SQLite database at `DATABASE_PATH`. The database and its WAL files must share the volume. Use a service account with access to that directory.
2. Install Node and Python as above. Install the Python requirements into the runtime that `PDF_PYTHON` points to. Set `PDF_FONT_PATH` to a TrueType font covering the languages used in intake responses and weekly updates if your host lacks a suitable default font.
3. Use [.env.example](.env.example) as the configuration template. Set `NODE_ENV=production`, the real HTTPS `APP_ORIGIN`, the absolute `DATABASE_PATH`, and a persistent, random `LINK_SECRET`. A command to generate the secret is shown below. Keep these settings in the service environment or an untracked `.env` with restricted access.
4. Terminate TLS at a reverse proxy, preserve the public `Host` header and route to the configured `HOST` and `PORT`. Allow 34 MiB request bodies for base64 file uploads. Exclude authorization headers, cookies, signed file URLs and token-bearing onboarding and setup URLs from proxy logs. Start the service with `npm start` and check `/api/health`.
5. Run the bootstrap command below once. Open the one-time setup link to set the first admin’s password. From **Settings → Team**, invite another admin and the partner managers as members. With a sender configured, Branded Tools emails the invitation by default. A new teammate has 24 hours to choose a password. From **Clients**, set the client owner and grant access to the teammates who manage that account.
6. For the existing records, review [the import format](docs/IMPORT.md), load the team’s JSON and reconcile the preview counts. In **Admin → Accounts**, turn on **Receive onboarding alerts** for the designated team members with client access.
7. Assign business lines and engagement owners through **Admin → Workspace operations**. Configure the production mailboxes and staff identities. Verify signing, one submission, one matched thread and a reviewed report using designated test recipients. [Microsoft 365 and go-live checks](docs/WORKSPACES.md) · [Claude access](docs/MCP.md)

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm run admin:create -- "First Admin" admin@example.com
npm start
```

Admins manage accounts, clients, AI connections, job credentials and the audit log. Members work in their assigned clients. Staff activity records the named user. The audit log also records account changes, sign-ins, card and lead actions, intake views and exports, imports, and AI connections and actions. Assistants connected by a person act as that person; Claude job writes carry the `claude` actor and its credential ID.

Run `npm run db:backup -- /path/to/new-backup.sqlite` for an online SQLite backup. Schedule protected, off-host backups and test restoration on a separate volume. Retain the configured `LINK_SECRET` for existing intake links. For restore, stop the app and restore the backup as the configured database on a clean volume before starting it. This deployment model uses one writable Node instance with persistent local storage.

## Verify

```sh
npm test
```

The integration tests use temporary loopback servers and isolated SQLite data. They cover legacy database upgrades and sales-to-client linking, staff profiles, invitation delivery, project milestones, client map and roster imports, account and workspace isolation, contract signing, accounting, intake and PDF, campaign routing, mailbox replay, introductions, weekly reporting and Claude permissions. CI also runs `npm run test:browser` through a complete desktop and mobile pilot using Playwright and Chrome. For a local browser test, make `playwright-core` available to Node and set `BNT_SMOKE_CHROMIUM` to the Chrome executable.
