import { badge, brand, btn, emptyState, field, formatDate, h, heading, icon, select } from './ui.mjs';
import { signInPage } from './views.mjs';

// The Connect page (connector address, set-up steps, connections and personal tokens) and the consent screen
// that AI apps open during sign-in. Approval uses fetch and then location.assign, which the CSP allows.
const claudeSettings = 'https://claude.ai/customize/connectors';
const claudeInstall = (url, admin = false) => `https://claude.ai/${admin ? 'admin-settings' : 'customize'}/connectors?`
  + new URLSearchParams({ modal: 'add-custom-connector', connectorName: 'Branded Tools', connectorUrl: url });
const chatgptPlugins = 'https://chatgpt.com/plugins';
const prompts = [
  'Which of my clients have follow-ups due this week? Draft a short note for each.',
  'Summarize where every Solutions deal stands and what the next step is.',
  'Read the latest intake for one of my clients and suggest five introductions from our network.',
];
const never = value => !value || value >= 253402300799000;
const external = (href, label, kind = '') => `<a class="button ${h(kind)}" href="${h(href)}" target="_blank" rel="noopener noreferrer">${h(label)}${icon('diagonal')}</a>`;
const steps = items => `<ol class="connect-steps">${items.map(item => `<li>${item}</li>`).join('')}</ol>`;

function connectionRows(rows, zone, team = false) {
  if (!rows.length) return emptyState(team ? 'No one on the team is connected yet.' : 'Nothing connected yet.', team ? '' : 'Follow the steps above, then come back here to see it.');
  return rows.map(row => `<div class="connect-row"><div class="row-main"><strong>${h(row.label)}</strong>
    <small>${team ? h(row.user_name) + ' · ' : ''}${row.kind === 'personal' ? 'Personal token' : 'Signed in' + (row.client_host || row.redirect_host ? ' from ' + h(row.client_host || row.redirect_host) : '')}
    · Connected ${h(formatDate(row.created_at, zone, { year: 'numeric' }))} · ${row.last_used_at ? 'Last used ' + h(formatDate(row.last_used_at, zone, { hour: 'numeric', minute: '2-digit' })) : 'Not used yet'}
    ${row.kind === 'personal' && !never(row.expires_at) ? ' · Stops working ' + h(formatDate(row.expires_at, zone, { year: 'numeric' })) : ''}</small></div>
    ${btn('Disconnect', { action: 'connect-disconnect', kind: 'quiet', glyph: 'close', data: `data-id="${h(row.id)}" data-label="${h(row.label)}"` })}</div>`).join('');
}

function jobRows(rows, zone) {
  if (!rows.length) return emptyState('No job credentials.');
  return rows.map(row => `<div class="connect-row"><div class="row-main"><strong>${h(row.label)}</strong><small>${row.all_clients ? 'All clients' : row.client_ids.length + ' client' + (row.client_ids.length === 1 ? '' : 's')}
    · ${row.revoked_at ? 'Revoked' : never(row.expires_at) ? 'Never expires' : 'Expires ' + h(formatDate(row.expires_at, zone, { year: 'numeric' }))}</small></div>
    ${row.revoked_at ? '' : btn('Revoke', { action: 'revoke-job', kind: 'quiet', data: `data-id="${h(row.id)}"` })}</div>`).join('');
}

export function connectPage(data, user, zone, jobs) {
  const url = data.endpoint;
  const admin = user.role === 'admin';
  const tokenForm = `<form class="connect-token stack" data-form="connect-token">${field('Name it after where you’ll use it', 'label', '', { required: true, max: 100, placeholder: 'Claude Code on my laptop' })}
    ${select('Stops working', 'days', [{ id: '', name: 'Never (until you disconnect it)' }, { id: '30', name: 'After 30 days' }, { id: '90', name: 'After 90 days' }, { id: '365', name: 'After a year' }], '')}
    <div>${btn('Create personal token', { type: 'submit', kind: 'primary', glyph: 'lock' })}</div></form>`;
  return `<div data-tutorial-page="connect">${heading('Connect your AI', 'Let Claude, ChatGPT or another assistant work in Branded Tools as you, with your access.', '', { art: 'workspace-controls' })}
    <section class="panel stack connect-address"><div><h2>Your connector address</h2><p class="muted">Paste this into your AI app when it asks for a server or connector URL.</p></div>
      <div class="connect-copy"><code id="connector-url">${h(url)}</code>${btn('Copy', { action: 'connect-copy', kind: 'primary', glyph: 'copy', data: `data-value="${h(url)}"` })}</div></section>
    <div class="connect-grid">
      <section class="panel stack" id="connect-claude"><h2>Claude</h2><p class="muted">Web, desktop and mobile. Add it once and it works everywhere you use Claude.</p>
        ${steps(['Choose <strong>Add to Claude</strong>. Claude opens with the address filled in.', 'Choose <strong>Add</strong>, then <strong>Connect</strong>.',
          'Sign in here if asked and choose <strong>Approve</strong>. That’s it.'])}
        <div class="actions">${external(claudeInstall(url), 'Add to Claude', 'primary')}${external(claudeSettings, 'Open Claude connectors')}</div>
        <p class="muted small">On a Claude Team or Enterprise plan, an owner can ${`<a href="${h(claudeInstall(url, true))}" target="_blank" rel="noopener noreferrer">add it for the whole organization</a>`}. Everyone then chooses Connect.</p></section>
      <section class="panel stack" id="connect-chatgpt"><h2>ChatGPT</h2><p class="muted">Available where your ChatGPT plan and workspace allow custom connectors.</p>
        ${steps(['Open <strong>Plugins</strong> in ChatGPT and choose <strong>+</strong>, then <strong>Add custom MCP server</strong>.',
          'Name it Branded Tools, paste the address above and choose <strong>OAuth</strong> sign-in.', 'Sign in here if asked and choose <strong>Approve</strong>.'])}
        <div class="actions">${external(chatgptPlugins, 'Open ChatGPT plugins')}</div></section>
      <section class="panel stack" id="connect-other"><h2>Claude Code and other tools</h2><p class="muted">For tools that can’t open a sign-in window, use a personal token.</p>
        ${steps(['Create a personal token below and copy it.', 'In Claude Code, run:<br><code class="connect-command">claude mcp add --transport http branded ' + h(url) + ' --header "Authorization: Bearer YOUR_TOKEN"</code>',
          'In other tools, use the address above and send the token as a Bearer token.'])}
        <p class="muted small">Claude Code can also sign in without a token: run the command without the header, then type <code>/mcp</code> and choose Authenticate.</p></section>
    </div>
    <section class="panel stack" id="connect-mine"><div class="section-head"><h2>Your connections</h2></div>
      <div class="connect-list">${connectionRows(data.mine, zone)}</div>
      <details class="connect-new"><summary>${icon('plus')}Create a personal token</summary>${tokenForm}</details></section>
    <section class="panel stack" id="connect-prompts"><h2>Things to try</h2><ul class="connect-prompts">${prompts.map(text => `<li><span>${h(text)}</span>${btn('Copy', { action: 'connect-copy', kind: 'quiet', glyph: 'copy', data: `data-value="${h(text)}"` })}</li>`).join('')}</ul></section>
    ${admin ? `<section class="panel stack" id="connect-team"><div class="section-head"><h2>Team connections</h2>${badge('Admins only')}</div>
      <div class="connect-list">${connectionRows(data.team || [], zone, true)}</div></section>
      <section class="panel stack" id="connect-jobs"><div class="section-head"><h2>Claude job credentials</h2>${btn('Create credential', { action: 'new-job', kind: 'primary', glyph: 'plus' })}</div>
      <p class="muted">For scheduled Claude jobs that work across chosen clients without a person signed in. They never expire unless you set a date.</p>
      <div class="connect-list">${jobRows(jobs || [], zone)}</div></section>` : ''}</div>`;
}

function consentPage(view, user) {
  return `<div class="form-page narrow connect-consent" data-tutorial-page="connect-approve">${brand()}
    ${heading('Connect ' + view.name + '?', 'to Branded Tools')}
    <section class="panel stack"><p><strong>${h(view.name)}</strong> will be able to see and change everything you can in Branded Tools, acting as you. It never sees your password.</p>
      <dl class="connect-facts"><div><dt>Signed in as</dt><dd>${h(user.name)} · ${h(user.email)}</dd></div>
        ${view.client_host ? `<div><dt>App address</dt><dd>${h(view.client_host)}</dd></div>` : ''}
        <div><dt>Sends you back to</dt><dd>${h(view.redirect_host)}</dd></div></dl>
      ${view.loopback ? `<p class="connect-warning" role="note">${icon('info')}<span>This app runs on a computer, not a website. Only approve if you just started this connection yourself.</span></p>` : ''}
      <div class="actions">${btn('Approve', { action: 'connect-decide', kind: 'primary', glyph: 'check', data: 'data-decision="approve"' })}
        ${btn('Cancel', { action: 'connect-decide', data: 'data-decision="deny"' })}</div>
      <p class="muted small">You can disconnect it any time from Connect in Branded Tools. ${btn('Use a different account', { action: 'connect-switch', kind: 'quiet' })}</p></section></div>`;
}

export function connectController({ api, render, showDialog, notify, clipboard, getUser, setUser, getZone, isDemo }) {
  const leave = redirect => {
    main().innerHTML = '<div class="form-page narrow"><p class="loading" role="status">Returning to your AI app…</p></div>';
    location.assign(redirect);
  };
  const main = () => document.querySelector('#main');
  return {
    async page() {
      const user = getUser();
      const [data, jobs] = await Promise.all([api('/api/mcp/connections'), user.role === 'admin' ? api('/api/admin/job-tokens') : null]);
      return connectPage(data, user, getZone(), jobs?.items);
    },
    async consent() {
      const view = await api('/api/oauth/authorize' + location.search);
      if (view.redirect) { leave(view.redirect); return null; }
      if (!getUser()) return `<div data-tutorial-page="signin">${signInPage(isDemo()).replace('Use your Branded Network account.',
        'Sign in to connect ' + h(view.name) + ' to Branded Tools.')}</div>`;
      return consentPage(view, getUser());
    },
    forms: {
      async 'connect-token'(form, data) {
        const days = data.get('days');
        const result = await api('/api/mcp/tokens', 'POST', { label: data.get('label'), ...(days ? { days: Number(days) } : {}) });
        await render();
        showDialog('Your personal token', `<div class="stack"><p class="muted">Copy it now. It’s shown only once. Anyone with it can act as you, so keep it private.</p>
          <label class="field"><span>Personal token</span><textarea rows="3" readonly>${h(result.token)}</textarea></label>
          <div>${btn('Copy', { kind: 'primary', action: 'copy-dialog-value', glyph: 'copy' })}</div></div>`, { glyph: 'lock' });
      },
    },
    actions: {
      'connect-copy': button => clipboard(button.dataset.value, 'Copied.'),
      'connect-disconnect': async button => {
        if (!confirm('Disconnect ' + button.dataset.label + '? It will stop working right away.')) return;
        await api(`/api/mcp/connections/${encodeURIComponent(button.dataset.id)}/disconnect`, 'POST');
        notify('Disconnected.');
        await render();
      },
      'connect-decide': async button => {
        document.querySelectorAll('[data-action="connect-decide"]').forEach(control => { control.disabled = true; });
        try {
          const result = await api('/api/oauth/authorize', 'POST', { query: location.search.slice(1), decision: button.dataset.decision });
          leave(result.redirect);
        } finally { document.querySelectorAll('[data-action="connect-decide"]').forEach(control => { control.disabled = false; }); }
      },
      'connect-switch': async () => { await api('/api/session/logout', 'POST'); setUser(null); await render({ focus: true }); },
    },
  };
}
