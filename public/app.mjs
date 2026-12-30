import { currentAddress, pipelinesPath } from './addresses.mjs';
import { sections } from './intake-fields.mjs';
import { guideFor } from './tutorial-content.mjs';
import { createTutorials } from './tutorials.mjs';
import { solutionController } from './solution-ui.mjs';
import { introController, introductionsPage } from './intro-tracker.mjs';
import { commandMenu } from './command.mjs';
import { intakeAutosave } from './intake-autosave.mjs';
import { workspaceController, intakeAssets, operations, emailDelivery } from './workspace.mjs';
import { connectBoardScrollbar } from './pipeline-editor.mjs';
import { mapActions } from './map-actions.mjs';
import { clientActions } from './client-actions.mjs';
import { fileActions } from './file-actions.mjs';
import { auditPanel } from './audit-panel.mjs';
import { deletedItems, deletedPage, deletedRows } from './deleted-items.mjs';
import { guardBack, numbered, outsideClose } from './outside-close.mjs';
import { btn, emptyState, h, heading, homePath, icon, link, pathId, shell, stages } from './ui.mjs';
import { brandedEmail, brandedText } from './email-brand.mjs';
import { activityItems, adminPage, claudePanel, consentPage, alertRows, auditRows, boardCard, cardPage, clientForm,
  clientRows, clientsPage, createCardForm, forgotPasswordPage, intakePage, inviteForm, jobTokenForm, setupPage, signInPage,
  submissionPage, submissionRows, suggestionPage, suggestionRows, suggestionsPage } from './views.mjs';

const main = document.querySelector('#main');
const chrome = document.querySelector('#shell');
const dialog = document.querySelector('#dialog');
// Thin bar across the top of the screen while a page you clicked is loading.
const progress = Object.assign(document.createElement('div'), { className: 'nav-progress', hidden: true });
progress.setAttribute('aria-hidden', 'true');
document.body.append(progress);
let progressTimer;
const status = document.querySelector('#toast');
const tutorials = createTutorials(api);
let user = null;
let demo = false;
let zone = 'America/New_York';
let context = null;
let revision = 0;
let shownPath = null;
let stage = 'to_contact';
let wizard = null;
let imported = null;
let seed = null;
let dragged = null;
let dropColumn = null;
let toastTimer;

class RequestError extends Error {
  constructor(code, payload) {
    super(payload.error || 'The request failed. Try again.');
    this.code = code;
    this.details = payload.details;
  }
}

async function api(path, method = 'GET', body) {
  const response = await fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store',
    ...(method === 'GET' ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new RequestError(response.status, data);
  return data;
}

function notify(message) {
  clearTimeout(toastTimer);
  status.innerHTML = `${icon('info')}<span>${h(message)}</span>`;
  status.hidden = false;
  toastTimer = setTimeout(() => { status.hidden = true; }, 4200);
}

function showDialog(title, body, { flush = false, glyph = 'draft' } = {}) {
  const currentBody = dialog.querySelector('.dialog-body');
  if (dialog.open && currentBody && dialog.querySelector('#dialog-title')?.textContent === title) {
    currentBody.classList.toggle('flush', flush);
    currentBody.innerHTML = body;
    return;
  }
  dialog.innerHTML = `<div class="dialog-head"><span class="dialog-icon">${icon(glyph)}</span><h2 id="dialog-title">${h(title)}</h2><button type="button" class="icon-button" data-action="close-dialog" aria-label="Close">${icon('close')}</button></div>
    <div class="dialog-body ${flush ? 'flush' : ''}">${body}</div>`;
  if (!dialog.open) dialog.showModal();
}

dialog.addEventListener('close', () => { if (!dialog.open) dialog.replaceChildren(); });

async function clipboard(value, message) {
  try {
    await navigator.clipboard.writeText(value);
    notify(message);
  } catch {
    showDialog('Copy text', `<label class="field"><span>Select and copy</span><textarea readonly rows="4">${h(value)}</textarea></label>`, { glyph: 'copy' });
    dialog.querySelector('textarea').select();
  }
}

function revealValue(title, value, detail) {
  showDialog(title, `<div class="stack"><p class="muted">${h(detail)}</p><label class="field"><span>${h(title)}</span><textarea rows="3" readonly>${h(value)}</textarea></label>
    <div>${btn('Copy', { kind: 'primary', action: 'copy-dialog-value', glyph: 'copy' })}</div></div>`, { glyph: 'copy' });
}

function showAccountDelivery(result, label, email) {
  if (result.delivery === 'link') {
    revealValue('One-time setup link', new URL(result.setup.path, location.origin).href, 'Share this link with ' + email + '. It expires in 24 hours.');
    return;
  }
  if (dialog.open) dialog.close();
  if (result.delivery === 'accepted') notify(label + ' sent to ' + email + '.');
  else if (['queued', 'sending'].includes(result.delivery)) notify(label + ' queued for ' + email + '.');
  else showDialog('Check email delivery', '<p>Open Settings → Email delivery for the status of the message to ' + h(email) + '.</p>', { glyph: 'mail' });
}

const queryPath = (path, query) => `${path}${query.size ? `?${query}` : ''}`;
const queryHere = () => new URLSearchParams(location.search);
const getContext = async () => ({ ...await api('/api/context'), user });

function suggestionQuery(query) {
  const result = new URLSearchParams(query);
  if (!result.has('status')) result.set('status', 'pending');
  if (result.get('status') === 'all') result.delete('status');
  return result;
}

// Remember which page opened a client profile (directly or via a deal) so its back link can return there.
const clientOf = path => /^\/clients\/([^/]+)/.exec(path)?.[1];
const isDealPath = path => /^\/(?:solutions\/pipelines|work\/(?:media|capital))\/[\w-]+$/.test(path);
const sourcePage = () => /^\/(solutions\/pipelines|overview|projects)$/.test(location.pathname) ? location.pathname + location.search : null;
function clientState(path) {
  const id = clientOf(path);
  if (!id) return null;
  const from = clientOf(location.pathname) === id ? history.state?.clientFrom
    : isDealPath(location.pathname) ? history.state?.clientFrom || history.state?.workBoard || pipelinesPath
    : sourcePage();
  return from ? { clientFrom: from } : null;
}

function navigate(path, { replace = false } = {}) {
  const target = new URL(path, location.origin);
  if (target.origin !== location.origin) return;
  if (dialog.open) dialog.close();
  if (!target.pathname.startsWith('/onboard/')) wizard = null;
  if (target.pathname !== '/settings' || target.searchParams.get('tab') !== 'import') { seed = null; imported = null; }
  const url = `${target.pathname}${target.search}${target.hash}`;
  const isDeal=isDealPath(target.pathname);
  const boardPath=target.pathname.substring(0,target.pathname.lastIndexOf('/'));
  const state=isDeal?{workBoard:location.pathname===boardPath?location.pathname+location.search:history.state?.workBoard,clientFrom:sourcePage()||history.state?.clientFrom}:clientState(target.pathname);
  if (replace) history.replaceState(numbered(state, true), '', url);
  else if (url !== `${location.pathname}${location.search}${location.hash}`) history.pushState(numbered(state), '', url);
  void render({ focus: true });
}

// On phones the Settings and client tabs are one swipeable row, so bring the open tab to the middle.
function centreOpenTab() {
  const tab = main.querySelector(':is(.settings-nav,.client-tabs) [aria-current="page"]'), row = tab?.closest('nav');
  if (row) row.scrollLeft += tab.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - tab.offsetWidth) / 2;
}

// Wide tables fade at the right edge until they are scrolled to the end, so a phone shows that there is more.
const wideTables = '.project-grid-wrap, .tracking-table';
const markMore = el => el.classList.toggle('more-right', el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
const markWideTables = () => main.querySelectorAll(wideTables).forEach(markMore);
main.addEventListener('scroll', event => { if (event.target.matches(wideTables)) markMore(event.target); }, { capture: true, passive: true });
window.addEventListener('resize', markWideTables);

function show(html, focus, hash, tutorial) {
  const boardScroll=main.querySelector('.sales-board')?.scrollLeft || 0;
  main.innerHTML = html;
  connectBoardScrollbar(boardScroll);
  const selectedStage = main.querySelector('.deal-board > .chosen');
  if (selectedStage) selectedStage.parentElement.scrollLeft = selectedStage.offsetLeft;
  centreOpenTab(); markWideTables();
  // Widths change once the font arrives on a first visit, so check them again then.
  document.fonts?.ready.then(() => { centreOpenTab(); markWideTables(); });
  main.setAttribute('aria-busy', 'false');
  clearTimeout(progressTimer); progress.hidden = true;
  // Switching tabs within the same page (only ?tab= or other query changes) keeps your scroll position.
  const samePage = shownPath === location.pathname;
  shownPath = location.pathname;
  const guide = tutorial || main.querySelector('[data-tutorial-page]')?.dataset.tutorialPage
    || guideFor(location.pathname, queryHere(), Boolean(user));
  const publicPage = /^\/(?:setup|onboard|inquire)\//.test(location.pathname) || location.pathname === '/forgot-password';
  // Keep the OAuth handoff focused on sign-in and the actual permission request.
  tutorials.visit(location.pathname === '/oauth/authorize' ? null : guide, publicPage ? null : user);
  if (hash) {
    let target;
    try { target = document.getElementById(decodeURIComponent(hash.slice(1))); } catch { /* invalid anchor */ }
    if (target) {
      if (target.tagName === 'DETAILS') target.open = true;
      target.classList.add('targeted');
      target.scrollIntoView({ block: 'start' });
      if (target.matches('[tabindex]')) target.focus({ preventScroll: true });
      return;
    }
  }
  if (focus) { if (!samePage) window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
}

function updateDot(data) {
  const dot = document.querySelector('#alert-dot');
  if (dot) dot.hidden = !data.unread;
  showMailAlert(data.mail_problems || 0);
}

// Admin-only red bar at the top of every page while any email has failed or needs a delivery check.
function showMailAlert(count) {
  let bar = main.querySelector(':scope > .mail-alert');
  if (!count) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'mail-alert';
    bar.setAttribute('role', 'alert');
    main.prepend(bar);
  }
  bar.innerHTML = `${icon('mail')}<span><strong>${count} ${count === 1 ? 'email' : 'emails'} failed or need a delivery check.</strong></span>`
    + `<a class="button" href="/settings?tab=email">Review in Email delivery</a>`;
}

function refreshAlertDot() {
  if (!user || document.hidden || !document.querySelector('#alert-dot')) return;
  const accountId = user.id;
  void api('/api/alerts').then(data => { if (user?.id === accountId) updateDot(data); }).catch(() => {});
}

function showError(error, focus = false) {
  if (error.code === 401 && user) {
    user = null;
    if (dialog.open) dialog.close();
    chrome.replaceChildren();
    show(signInPage(demo), true, '', 'signin');
    return;
  }
  const expiredSetup = error.code === 410 && location.pathname.startsWith('/setup/');
  const title = expiredSetup ? 'This link is no longer active' : error.code === 404 ? 'Page not found' : error.code === 403 ? 'Access required' : 'Couldn’t open this page';
  const recovery = expiredSetup ? link('/forgot-password','Request a password reset','lock') + link('/signin','Back to sign in','back')
    : user ? link('/work', 'Back to pipelines', 'back') : btn('Try again', { action: 'reload' });
  show(`<div class="form-page">${heading(title, error.message || 'Please try again.')}<div class="actions">${recovery}</div></div>`, focus, '', 'unavailable');
}

// Saved links to an old address keep working, with their filters and without an extra step for the Back button.
function forwardOldAddress() {
  const path = currentAddress(location.pathname);
  if (path !== location.pathname) history.replaceState(history.state, '', path + location.search + location.hash);
}

async function render({ focus = false } = {}) {
  const current = ++revision;
  forwardOldAddress();
  const path = location.pathname;
  const query = queryHere();
  const hash = location.hash;
  const publicRoute = path === '/oauth/authorize' || path === '/forgot-password' || path.startsWith('/setup/') || path.startsWith('/onboard/') || path.startsWith('/inquire/');
  chrome.innerHTML = publicRoute ? '' : shell(user, path, zone);
  main.setAttribute('aria-busy', 'true');
  // Keep the current page on screen while the next one loads, so switching pages doesn't flash blank.
  // For a page you clicked (not a background refresh), show the top progress bar if loading takes over 150ms.
  if (focus) { clearTimeout(progressTimer); progressTimer = setTimeout(() => { if (current === revision && main.getAttribute('aria-busy') === 'true') progress.hidden = false; }, 150); }
  try {
    let html;
    if (path === '/forgot-password') html = forgotPasswordPage();
    else if (path.startsWith('/setup/')) {
      const key = path.split('/').at(-1);
      html = setupPage(await api(`/api/setup/${pathId(key)}`), key);
    } else if (path.startsWith('/onboard/')) {
      const key = path.split('/').at(-1);
      if (wizard?.key !== key) {
        const info = await api(`/api/onboard/${pathId(key)}`);
        if (current !== revision) return;
        wizard = intake.start(key, info);
      }
      html = intakePage(wizard.info, key, wizard.step, wizard.answers)+intakeAssets(wizard.info,key);
    } else if (path.startsWith('/inquire/')) {
      html=await workspace.page(path,query);
    } else if (!user) html = signInPage(demo);
    else if (path === '/oauth/authorize') html = consentPage(await api('/api/claude/authorize' + location.search),user);
    else if (path==='/' || path==='/signin') {navigate(homePath(user),{replace:true});return;}
    else if (path==='/operations') {navigate('/settings?tab=operations',{replace:true});return;}
    else if (path==='/work'||path.startsWith('/work/')||path===pipelinesPath||path.startsWith(pipelinesPath+'/')) {
      html=await workspace.page(path,query);
    } else if (path==='/today') {navigate('/work',{replace:true});return;}
    else if (path==='/profile' || path==='/projects') {
      html=await solutions.page(path,query);
      if (path==='/profile') html=`<div class="profile-page">${html}${claudePanel(await api('/api/claude/connections'),zone)}</div>`;
    } else if (path==='/pipeline' || path==='/pipeline/metrics') {
      const client=query.get('client_id');
      navigate(client?'/clients/'+pathId(client)+'?tab=map':'/clients',{replace:true});return;
    } else if (path === '/pipeline/suggestions') {
      const [data, ctx] = await Promise.all([api(queryPath('/api/suggestions', suggestionQuery(query))), getContext()]);
      html = suggestionsPage(data, ctx, query);
    } else if (path.startsWith('/pipeline/cards/')) {
      const cardId = path.split('/').at(-1);
      const activity = hash.startsWith('#activity-') ? `?activity_id=${pathId(hash.slice(10))}` : '';
      const data = await api(`/api/cards/${pathId(cardId)}${activity}`);
      const chosen = query.get('stage');
      html = cardPage(data, zone, Object.hasOwn(stages, chosen ?? '') ? chosen : '', hash);
    } else if (path.startsWith('/pipeline/suggestions/')) {
      html = suggestionPage((await api(`/api/suggestions/${pathId(path.split('/').at(-1))}`)).suggestion);
    } else if (path === '/overview') {
      // Deals and project steps feed Today and the projects and deals cards; a viewer who can't read them still gets the introductions.
      const optional = url => api(url).catch(() => null);
      const [intros, board, projects, library] = await Promise.all([api('/api/introductions'), optional('/api/workspaces/solutions'), optional('/api/projects'), optional('/api/project-library')]);
      html = introductionsPage(intros, query, user, zone, { board, projects: projects?.projects, library: library?.projects });
    } else if (path === '/clients') {
      const [data, ctx] = await Promise.all([api(queryPath('/api/clients', query)), getContext()]);
      if (current !== revision) return;
      context = ctx;
      html = clientsPage({ ...data, owners: ctx.owners }, query, user, zone);
    } else if (/^\/clients\/[\w-]+\/submissions\/[\w-]+$/.test(path)) {
      const {submission,previous,file_changes}=await api(`/api${path}?compare=1`);
      html = submissionPage(submission,zone,previous,file_changes);
    } else if (path.startsWith('/clients/')) {
      const [data, ctx] = await Promise.all([api(`/api${path}`), getContext()]);
      if (current !== revision) return;
      context = ctx;
      html = await solutions.client(data,ctx,query,zone);
    } else if (path === '/settings') {
      if (user.role !== 'admin') throw new RequestError(403, { error: 'Ask an admin for access.' });
      const tab = ['audit','deleted','import','mcp','operations','email'].includes(query.get('tab')) ? query.get('tab') : 'accounts';
      const ctxPromise = getContext();
      let data;
      if (tab === 'audit') {
        const [page, accounts] = await Promise.all([api(queryPath('/api/admin/audit', query)), api('/api/admin/accounts')]);
        data = { ...page, users: accounts.items };
      } else data = tab === 'import' ? {} : await api(tab === 'deleted' ? queryPath('/api/admin/recently-deleted', query) : tab === 'mcp' ? '/api/admin/job-tokens' : ['operations','email'].includes(tab) ? '/api/admin/operations' : '/api/admin/accounts');
      const ctx = await ctxPromise;
      if (current !== revision) return;
      context = ctx;
      html = adminPage(tab, data, ctx, query, zone, imported, tab==='operations'?operations(data):tab==='email'?emailDelivery(data,zone):tab==='deleted'?deletedPage(data,query,zone):'');
    } else throw new RequestError(404, { error: 'This page doesn’t exist.' });
    if (current !== revision) return;
    show(html, focus, hash, path.startsWith('/inquire/') && history.state?.inquirySent ? 'received' : undefined);
    if (user && !publicRoute) refreshAlertDot();
  } catch (error) {
    if (current === revision) showError(error, focus);
  }
}

function dateFromInput(value) {
  if (!value) return '';
  const parsed = new Date(value);
  if (!Number.isFinite(+parsed)) throw new Error('Enter a valid date and time.');
  return parsed.toISOString();
}

function readWizard(form) {
  const current = sections[wizard.step];
  const data = new FormData(form);
  for (const def of current.fields) {
    if (def.rows) {
      const rows = [];
      const prefix = `rows|${def.key}|`;
      for (const [name, value] of data) if (name.startsWith(prefix)) {
        const [index, child] = name.slice(prefix.length).split('|');
        (rows[Number(index)] ??= {})[child] = value;
      }
      wizard.answers[def.key] = rows.filter(Boolean);
    } else {
      const value = data.get(def.key);
      if (def.type === 'number' && value !== '') wizard.answers[def.key] = Number(value);
      else if (def.type === 'number') delete wizard.answers[def.key];
      else wizard.answers[def.key] = value;
    }
  }
}

async function advanceWizard(form, how) {
  if(document.querySelector('form[data-form="ws-intake-file"][data-busy]')) throw new Error('Wait for the file upload to finish.');
  readWizard(form);
  if (how === 'next' && wizard.step === sections.length - 1) {
    await intake.save(wizard, 'submit');
    wizard.info = { ...wizard.info, submitted: true };
    wizard.answers = {};
  } else {
    const unfinished = await intake.save(wizard);
    if (unfinished.length) throw new Error(`Not saved yet: finish ${unfinished.join(', ')}.`);
    if (how === 'next') wizard.step++;
    if (how === 'back') wizard.step--;
    if (how === 'save') { intake.saved(); notify('Draft saved.'); return; }
  }
  await render({ focus: true });
}

const forms = {
  filter(form, data) {
    const query = new URLSearchParams([...data].filter(([, value]) => String(value).trim()).map(([key, value]) => [key, String(value).trim()]));
    navigate(queryPath(location.pathname, query));
  },
  async signin(form, data) {
    user = (await api('/api/session', 'POST', Object.fromEntries(data))).user;
    if (['/', '/signin'].includes(location.pathname)) navigate(homePath(user), { replace: true });
    else await render({ focus: true });
  },
  async 'forgot-password'(form, data) {
    await api('/api/password-reset', 'POST', { email: data.get('email') });
    if (location.pathname === '/forgot-password') show(forgotPasswordPage(true), true, '', 'reset-sent');
  },
  async setup(form, data) {
    if (data.get('password') !== data.get('confirmation')) throw new Error('The passwords do not match.');
    user = (await api(`/api/setup/${pathId(form.dataset.id)}`, 'POST', { password: data.get('password') })).user;
    navigate(homePath(user), { replace: true });
  },
  async 'add-card'(form, data) {
    const value = Object.fromEntries(data);
    value.due_at = dateFromInput(value.due_at);
    const { card } = await api('/api/cards', 'POST', value);
    notify('Contact added.');
    navigate(`/pipeline/cards/${pathId(card.id)}`);
  },
  async 'card-edit'(form, data) {
    const value = Object.fromEntries(data);
    value.version = Number(value.version);
    value.due_at = dateFromInput(value.due_at);
    await api(`/api/cards/${pathId(form.dataset.id)}`, 'PATCH', value);
    notify('Card saved.');
    navigate(location.pathname, { replace: true });
  },
  async activity(form, data) {
    const value = Object.fromEntries(data);
    const input = { kind: value.kind, body: value.body };
    if (value.kind !== 'note') {
      input.subject = value.subject;
      if (value.occurred_at) input.occurred_at = dateFromInput(value.occurred_at);
      if (value.mailbox_scope) input.mailbox_scope = value.mailbox_scope;
      if (value.outlook_message_id) input.outlook_message_id = value.outlook_message_id;
      if (value.kind === 'sent' && value.draft_id) input.draft_id = value.draft_id;
    }
    const result = await api(`/api/cards/${pathId(form.dataset.id)}/activity`, 'POST', input);
    notify('Activity added.');
    navigate(`${location.pathname}#activity-${pathId(result.activity.id)}`);
  },
  async 'link-mail'(form, data) {
    const input = Object.fromEntries(data);
    const cardId = input.card_id;
    delete input.card_id;
    await api(`/api/cards/${pathId(cardId)}/activity/${pathId(form.dataset.id)}/source`, 'POST', input);
    notify('Message ID linked.');
    await render();
  },
  async draft(form, data) {
    const input = Object.fromEntries(data);
    if (!input.draft_id) { delete input.draft_id; delete input.updated_at; }
    const { draft } = await api(`/api/cards/${pathId(form.dataset.id)}/drafts`, 'POST', input);
    notify('Draft saved.');
    navigate(`${location.pathname}#draft-${pathId(draft.id)}`, { replace: true });
  },
  async 'add-client'(form, data) {
    const payload={name:data.get('name'),owner_id:data.get('owner_id'),member_ids:data.getAll('member_ids'),contact:data.get('contact'),contact_email:data.get('contact_email')};
    if(data.get('pipeline_stage')) payload.pipeline_stage=data.get('pipeline_stage');
    const { client }=await api('/api/clients','POST',payload);
    notify('Client added.');
    navigate(`/clients/${pathId(client.id)}`);
  },
  async 'client-edit'(form, data) {
    await api(`/api/clients/${pathId(form.dataset.id)}`, 'PATCH', { name: data.get('name'), owner_id: data.get('owner_id'), member_ids: data.getAll('member_ids') });
    if (dialog.open) dialog.close();
    notify('Client settings saved.');
    await render();
  },
  async intake(form) { await advanceWizard(form, 'next'); },
  async 'invite-account'(form, data) {
    const result = await api('/api/admin/accounts', 'POST', {...Object.fromEntries(data),workspaces:data.getAll('workspaces')});
    await render();
    showAccountDelivery(result, 'Invitation', result.user.email);
  },
  async 'edit-account'(form, data) {
    const value = Object.fromEntries(data);
    value.enabled = value.enabled === 'true';
    value.onboarding_alerts = data.has('onboarding_alerts');
    await api(`/api/admin/accounts/${pathId(form.dataset.id)}`, 'PATCH', value);
    notify('Account saved.');
    await render();
  },
  async 'personal-key'(form, data) {
    if (!confirm('Create a key with your full Branded Tools permissions until revoked?')) return;
    const result = await api('/api/claude/personal-key', 'POST', { label: data.get('label'), confirm: true });
    revealValue('Personal API key', result.token, 'Copy this key now. Paste it only into the connector’s API key field. You cannot view it again.');
    await render();
  },
  async 'new-job'(form, data) {
    const result = await api('/api/admin/job-tokens', 'POST', { label: data.get('label'), ...(data.get('days') ? { days: Number(data.get('days')) } : { persistent: true }),
      all_clients: data.has('all_clients'), client_ids: data.getAll('client_ids') });
    await render();
    revealValue('Claude job credential', result.token, 'Copy this value into the team job’s secret store. This is the only time it’s displayed.');
  },
  async 'preview-import'(form, data) {
    const file = data.get('file');
    if (!file?.size || file.size > 5 * 1024 * 1024) throw new Error('Choose a JSON export up to 5 MB.');
    let parsed;
    try { parsed = JSON.parse(await file.text()); } catch { throw new Error('This file is not valid JSON.'); }
    const result = await api('/api/admin/import/preview', 'POST', parsed);
    imported = result;
    seed = result.errors.length ? null : parsed;
    await render();
  },
};

function formError(form, message) {
  let error = form.querySelector('[data-form-error]');
  if (!error) {
    error = document.createElement('p');
    error.className = 'error';
    error.dataset.formError = '';
    error.setAttribute('role', 'alert');
    form.append(error);
  }
  error.textContent = message;
}

document.addEventListener('submit', async event => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  const handler = forms[form.dataset.form];
  if (!handler || form.dataset.busy) return;
  const data = new FormData(form);
  const controls = [...form.querySelectorAll('button')].filter(button => !button.disabled);
  form.dataset.busy = 'true';
  controls.forEach(button => { button.disabled = true; });
  form.querySelector('[data-form-error]')?.remove();
  try { await handler(form, data); }
  catch (error) {
    if (error.code === 401 && form.dataset.form !== 'signin') showError(error);
    else formError(form, error.message);
  } finally {
    delete form.dataset.busy;
    controls.forEach(button => { button.disabled = false; });
  }
});

async function showAlerts() {
  showDialog('Alerts', '<p class="loading">Loading alerts…</p>', { glyph: 'bell' });
  const data = await api('/api/alerts');
  if (!dialog.open || dialog.querySelector('#dialog-title')?.textContent !== 'Alerts') return;
  const unseen = data.items.filter(item => !item.seen_at).map(item => item.id);
  showDialog('Alerts', `${alertRows(data, zone)}${unseen.length ? `<div class="pagination">${btn('Mark these as read', { action: 'mark-alerts', glyph: 'check', data: `data-ids="${h(unseen.join(','))}"` })}</div>` : ''}`, { flush: true, glyph: 'bell' });
  updateDot(data);
}

function mailDraft(form) {
  const data = new FormData(form);
  const recipient = String(data.get('recipient') || '').trim();
  const subject = String(data.get('subject') || '').replace(/[\r\n]+/g, ' ').trim();
  const body = String(data.get('body') || '').trim();
  if (!subject || !body.trim()) throw new Error('Enter a subject and email body first.');
  if (recipient && !form.elements.recipient.checkValidity()) throw new Error('Check the recipient email.');
  const uri = `mailto:${encodeURIComponent(recipient).replaceAll('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(brandedText(body).replace(/\r?\n/g,'\r\n'))}`;
  if (uri.length > 2000) { notify('This draft is too long for the email app link. Use Copy draft.'); return; }
  location.href = uri;
}

async function moreRows(button, type) {
  const q = queryHere();
  const next = button.dataset.next;
  let result, target, html, cursor;
  if (type === 'cards') {
    q.set('offset', next);
    q.set('stage', button.dataset.stage);
    result = await api(queryPath('/api/cards', q));
    target = button.closest('.board-column').querySelector('.column-list');
    html = result.items.map(row => boardCard(row, zone)).join('');
    cursor = result.next_offset;
  } else if (type === 'suggestions') {
    q.set('offset', next);
    result = await api(queryPath('/api/suggestions', suggestionQuery(q)));
    target = document.querySelector('#suggestion-list');
    html = suggestionRows(result.items);
    cursor = result.next_offset;
  } else if (type === 'clients') {
    q.set('offset', next);
    result = await api(queryPath('/api/clients', q));
    target = document.querySelector('#client-list');
    html = clientRows(result.items, zone, user);
    cursor = result.next_offset;
  } else if (type === 'deleted') {
    q.set('offset', next);
    result = await api(queryPath('/api/admin/recently-deleted', q));
    target = document.querySelector('#deleted-list');
    html = deletedRows(result.items, zone);
    cursor = result.next;
  } else if (type === 'submissions') {
    result = await api(`/api/clients/${pathId(button.dataset.id)}/submissions?before=${pathId(next)}`);
    target = document.querySelector('#submission-list');
    html = submissionRows(result.items, button.dataset.id, zone);
    cursor = result.next_cursor;
  } else if (type === 'activity') {
    result = await api(`/api/cards/${pathId(button.dataset.id)}/activity?before=${pathId(next)}`);
    target = document.querySelector('#activity-list');
    html = activityItems(result.items.filter(row => !document.getElementById(`activity-${row.id}`)), zone);
    cursor = result.next_cursor;
  } else {
    // A chosen sort pages by position; the default newest-first order pages by the last event shown.
    q.set(q.get('sort') ? 'offset' : 'after', next);
    result = await api(queryPath('/api/admin/audit', q));
    target = document.querySelector('#audit-list');
    html = auditRows(result.items, zone);
    cursor = result.next;
  }
  if (!button.isConnected || !target) return;
  target.insertAdjacentHTML('beforeend', html);
  if (cursor === null) button.closest('.pagination').remove();
  else button.dataset.next = String(cursor);
}

function pickStage(value) {
  if (!Object.hasOwn(stages, value)) return;
  stage = value;
  document.querySelectorAll('[data-action="pick-stage"]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.stage === stage)));
  document.querySelectorAll('[data-column]').forEach(column => column.classList.toggle('active', column.dataset.column === stage));
}

function changeRepeater(button, remove) {
  const form = button.closest('form');
  readWizard(form);
  const rows = wizard.answers[button.dataset.key] ??= [];
  if (remove) rows.splice(Number(button.dataset.index), 1);
  else {
    if (rows.length >= 40) throw new Error('Use a list link for more than 40 entries.');
    rows.push({});
  }
  redrawIntake(wizard);
  if (remove) intake.touched();
  const entry = remove ? null : main.querySelector(`[name^="rows|${button.dataset.key}|${rows.length - 1}|"]`);
  (entry ?? main.querySelector(`[data-action="add-row"][data-key="${button.dataset.key}"]`))?.focus();
}

const redrawIntake = w => show(intakePage(w.info, w.key, w.step, w.answers)+intakeAssets(w.info,w.key));
const intake = intakeAutosave({ api, getWizard: () => wizard, read: readWizard, redraw: redrawIntake });

const actions = {
  ...intake.actions,
  'copy-connector': button => clipboard(button.closest('.connector-url').querySelector('code').textContent, 'Connector URL copied.'),
  'authorize-claude': async button => {
    const result = await api('/api/claude/authorize','POST',{ query: location.search, user_id: user.id, approved: button.dataset.allow === 'yes' });
    location.replace(result.redirect);
  },
  'disconnect-claude': async button => {
    if (!confirm('Disconnect this Claude connection now?')) return;
    await api('/api/claude/connections/' + pathId(button.dataset.id) + '/revoke','POST');
    notify('Claude disconnected.');
    await render();
  },
  reload: () => render({ focus:true }),
  alerts: showAlerts,
  'mark-alerts': async button => { await api('/api/alerts/seen', 'POST', { ids: button.dataset.ids.split(',') }); await showAlerts(); },
  account: () => showDialog('Account', `<div class="stack"><div><strong>${h(user.name)}</strong><p class="muted">${h(user.email)}</p></div>
    <div class="actions">${link('/profile','My profile','user')}${user.role==='admin'?link('/settings','Settings','settings'):''}${btn('Sign out', { action: 'logout', glyph: 'logout' })}</div></div>`, { glyph: 'user' }),
  logout: async () => { await api('/api/session/logout', 'POST'); user = null; context = null; navigate('/signin', { replace: true }); },
  'close-dialog': () => dialog.close(),
  'clear-filters': () => navigate(location.pathname),
  'pick-stage': button => pickStage(button.dataset.stage),
  'add-card': () => showDialog('Add contact', createCardForm(context), { glyph: 'leads' }),
  'add-client': async () => { const board=await api('/api/workspaces/solutions');showDialog('Add client',clientForm(context,null,board.stages),{glyph:'building'}); },
  'invite-account': button => showDialog('Invite user', inviteForm(button.dataset.emailReady === '1'), { glyph: 'team' }),
  'email-account': async button => {
    const result = await api('/api/admin/accounts/' + pathId(button.dataset.id) + '/setup', 'POST', { delivery: 'email' });
    showAccountDelivery(result, button.dataset.kind, button.dataset.email);
  },
  'new-job': () => showDialog('Create Claude job credential', jobTokenForm(context), { glyph: 'lock' }),
  'copy-dialog-value': () => clipboard(dialog.querySelector('textarea').value, 'Copied.'),
  'copy-draft': async button => {
    const data = new FormData(button.closest('form'));
    const subject = String(data.get('subject') || '').trim();
    const body = String(data.get('body') || '').trim();
    if (!subject && !body) throw new Error('Add draft content first.');
    const message=brandedEmail({kind:'outreach_draft',subject,body},location.origin);
    const plain=(subject ? 'Subject: '+subject+'\n\n' : '')+message.text;
    if (typeof ClipboardItem==='function' && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain':new Blob([plain],{type:'text/plain'}),'text/html':new Blob([message.html],{type:'text/html'})
        })]);
        notify('Draft copied.');
        return;
      } catch { /* Some email apps and browsers only accept plain text. */ }
    }
    return clipboard(plain,'Draft copied.');
  },
  'mail-draft': button => mailDraft(button.closest('form')),
  'complete-followup': async button => {
    await api(`/api/cards/${pathId(button.dataset.card)}/followups/${pathId(button.dataset.id)}/complete`, 'POST');
    notify('Follow-up completed.'); await render();
  },
  'review-draft': async button => {
    await api(`/api/cards/${pathId(button.dataset.card)}/drafts/${pathId(button.dataset.id)}/review`, 'POST', { updated_at: button.dataset.version });
    notify('Draft marked reviewed.'); await render();
  },
  decide: async button => {
    const data = await api(`/api/suggestions/${pathId(button.dataset.id)}/decision`, 'POST', { decision: button.dataset.decision });
    notify(data.suggestion.card_id ? 'Added to To Contact.' : 'Suggestion dismissed.');
    if (data.suggestion.card_id) navigate(`/pipeline/cards/${pathId(data.suggestion.card_id)}`);
    else navigate('/clients/'+pathId(data.suggestion.client_id)+'?tab=map');
  },
  'form-link': async button => {
    const value = await api(`/api/clients/${pathId(button.dataset.id)}/form-link`, 'POST');
    await render();
    await clipboard(new URL(value.path, location.origin).href, 'Form link copied.');
  },
  'revoke-form': async button => {
    if (!confirm('Revoke the active link and discard its unfinished draft?')) return;
    await api(`/api/clients/${pathId(button.dataset.id)}/form-link/revoke`, 'POST');
    notify('Form link revoked.'); await render();
  },
  'setup-link': async button => {
    const result = await api(`/api/admin/accounts/${pathId(button.dataset.id)}/setup`, 'POST');
    revealValue('One-time setup link', new URL(result.setup.path, location.origin).href, 'Share this link with the user. It expires in 24 hours.');
  },
  'revoke-job': async button => {
    if (!confirm('Revoke this Claude job credential?')) return;
    await api(`/api/admin/job-tokens/${pathId(button.dataset.id)}/revoke`, 'POST');
    notify('Credential revoked.'); await render();
  },
  'apply-import': async () => {
    if (!seed) throw new Error('Preview a valid export first.');
    const result = await api('/api/admin/import/apply', 'POST', seed);
    seed = null;
    imported = { ...result, applied: true };
    await render();
  },
  'intake-back': button => advanceWizard(button.closest('form'), 'back'),
  'intake-save': button => advanceWizard(button.closest('form'), 'save'),
  'add-row': button => changeRepeater(button, false),
  'remove-row': button => changeRepeater(button, true),
  'more-cards': button => moreRows(button, 'cards'),
  'more-suggestions': button => moreRows(button, 'suggestions'),
  'more-clients': button => moreRows(button, 'clients'),
  'more-submissions': button => moreRows(button, 'submissions'),
  'more-activity': button => moreRows(button, 'activity'),
  'more-deleted': button => moreRows(button, 'deleted'),
  'more-audit': button => moreRows(button, 'audit'),
};

async function downloadFile(anchor) {
  const response = await fetch(anchor.href, { credentials: 'same-origin' });
  if (!response.ok) throw new RequestError(response.status, await response.json().catch(() => ({})));
  const objectUrl = URL.createObjectURL(await response.blob());
  const download = document.createElement('a');
  download.href = objectUrl;
  const disposition = response.headers.get('content-disposition') || '';
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  download.download = encoded ? decodeURIComponent(encoded) : disposition.match(/filename="([^"]+)"/)?.[1] || anchor.download || 'onboarding.pdf';
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (button) {
    const action = actions[button.dataset.action];
    if (!action || button.disabled) return;
    button.disabled = true;
    try { await action(button); }
    catch (error) { if (error.code === 401) showError(error); else notify(error.message); }
    finally { button.disabled = false; }
    return;
  }
  const anchor = event.target.closest('a[href]');
  if (!anchor || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || anchor.target) return;
  if (anchor.hasAttribute('download') && anchor.origin === location.origin && anchor.pathname.startsWith('/api/')) {
    event.preventDefault();
    try { await downloadFile(anchor); } catch (error) { notify(error.message); }
    return;
  }
  if (!['http:', 'https:'].includes(anchor.protocol) || anchor.origin !== location.origin || anchor.getAttribute('href').startsWith('#')) return;
  event.preventDefault();
  if (anchor.dataset.eventId) void api('/api/alerts/seen', 'POST', { ids: [anchor.dataset.eventId] }).catch(() => {});
  navigate(anchor.href);
});

document.addEventListener('change', event => {
  const fold = event.target.closest('details.access-fold');
  if (fold) fold.querySelector('[data-access-count]').textContent = fold.querySelectorAll('input:checked').length + ' selected';
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  if (form.dataset.form === 'card-edit' && event.target.name === 'stage') form.querySelector('[data-outcome]').hidden = event.target.value !== 'closed';
  if (form.dataset.form === 'activity' && event.target.name === 'kind') {
    form.querySelector('[data-mail-fields]').hidden = event.target.value === 'note';
    form.querySelector('[data-sent-field]').hidden = event.target.value !== 'sent';
  }
  if (form.dataset.form === 'preview-import' && event.target.name === 'file') {
    imported = null;
    seed = null;
    document.querySelector('[data-action="apply-import"]')?.remove();
  }
  if (form.dataset.form === 'new-job' && event.target.name === 'all_clients') {
    form.querySelectorAll('[name="client_ids"]').forEach(input => { input.disabled = event.target.checked; });
  }
});

function highlightDrop(column = null) {
  if (dropColumn === column) return;
  dropColumn?.classList.remove('drag-over');
  dropColumn = column;
  dropColumn?.classList.add('drag-over');
}

function finishDrag() {
  dragged?.element.classList.remove('is-dragging');
  dragged = null;
  highlightDrop();
}

document.addEventListener('dragstart', event => {
  const card = event.target.closest('.board-card');
  if (!card || !matchMedia('(min-width: 900px) and (pointer: fine)').matches) { if (card) event.preventDefault(); return; }
  dragged = { id: card.dataset.card, version: Number(card.dataset.version), stage: card.dataset.stage, element: card };
  event.dataTransfer.setData('text/plain', card.dataset.card);
  event.dataTransfer.effectAllowed = 'move';
  card.classList.add('is-dragging');
});
document.addEventListener('dragover', event => {
  if (!dragged) return;
  const column = event.target.closest('[data-column]');
  if (!column || column.dataset.column === dragged.stage) { highlightDrop(); return; }
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  highlightDrop(column);
});
document.addEventListener('dragend', finishDrag);
document.addEventListener('drop', async event => {
  const column = event.target.closest('[data-column]');
  const card = dragged;
  if (!card || !column) return;
  event.preventDefault();
  const target = column.dataset.column;
  finishDrag();
  if (card.stage === target) return;
  if (target === 'closed') { navigate(`/pipeline/cards/${pathId(card.id)}?stage=closed#edit-card`); return; }
  try {
    await api(`/api/cards/${pathId(card.id)}`, 'PATCH', { stage: target, version: card.version });
    notify(`Moved to ${stages[target].label}.`);
    await render();
  } catch (error) { notify(error.message); }
});

const workspace=workspaceController({api,navigate,render,showDialog,notify,clipboard,getUser:()=>user,getZone:()=>zone,
  onIntakeUpload:(key,file)=>{if(wizard?.key!==key)return;if(!wizard.info.files.some((f)=>f.id===file.id))wizard.info.files.push(file);return wizard.info.files;}});
const solutions=solutionController({api,navigate,render,showDialog,notify,getUser:()=>user,getZone:()=>zone,setUser:(value)=>{user=value;}});
const map=mapActions({api,render,showDialog,notify});
const clientMenu=clientActions({api,navigate,render,showDialog,notify,getUser:()=>user,getContext});
const fileMenu=fileActions({api,render,showDialog,notify,getUser:()=>user,getZone:()=>zone});
const auditDrawer=auditPanel({api,render,notify,clipboard,getZone:()=>zone,
  loadMore:()=>{const more=document.querySelector('[data-action="more-audit"]');return more?moreRows(more,'audit'):null;}});
const deleted=deletedItems({api,render,notify});
const intros=introController({api,render,showDialog,notify,getZone:()=>zone});
Object.assign(forms,workspace.forms,solutions.forms,map.forms,clientMenu.forms,fileMenu.forms,intros.forms);
Object.assign(actions,workspace.actions,solutions.actions,map.actions,clientMenu.actions,fileMenu.actions,intros.actions,auditDrawer.actions,deleted.actions);
outsideClose();
commandMenu({api,navigate,getUser:()=>user});
guardBack(() => { if (dialog.open) dialog.close(); void render({ focus: true }); });
document.addEventListener('visibilitychange', refreshAlertDot);
setInterval(refreshAlertDot, 60000);

try {
  const session = await api('/api/session');
  user = session.user;
  zone = session.time_zone;
  demo = session.demo;
  await render();
} catch (error) { showError(error, true); }
