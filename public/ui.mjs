import { engagementPath, pipelinesPath } from './addresses.mjs';
export const h = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export const stages = {
  to_contact: { label: 'To Contact', tone: 'blue', glyph: 'leads' },
  reached_out: { label: 'Reached Out', tone: 'amber', glyph: 'mail' },
  in_conversation: { label: 'In Conversation', tone: 'violet', glyph: 'reply' },
  closed: { label: 'Closed', tone: 'green', glyph: 'check' },
};

const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  folder: '<path d="M3 7V4h6l2 2h10v13H3V7Zm0 2h18"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  diagonal: '<path d="M6 18 18 6M7 6h11v11"/>',
  ring: '<circle cx="12" cy="12" r="8"/>',
  today: '<rect x="3" y="5" width="18" height="16" rx="3" fill="currentColor" fill-opacity=".07"/><path d="M8 3v4m8-4v4M3 10h18m-13 6 2.5 2 5-4"/>',
  draft: '<path d="M6 22h12a2 2 0 0 0 2-2V8l-6-6H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2Z"/><path d="M14 2v6h6m-12 5h8m-8 4h5"/>',
  reply: '<path d="m9 10-5 5 5 5m-5-5h10a6 6 0 0 0 0-12h-2"/>',
  leads: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m4-11v6m-3-3h6"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  back: '<path d="M19 12H5m7 7-7-7 7-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m-9 0 1 13h8l1-13m-7 4v5m4-5v5"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4 4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  link: '<path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 1 0-6-6l-1.5 1.5m2.5 5.5a4 4 0 0 0-6 0l-3 3a4 4 0 1 0 6 6l1.5-1.5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  logout: '<path d="M10 4H5v16h5m4-4 4-4-4-4m-5 4h9"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>',
  team: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m1-15a3 3 0 0 1 0 6m2 3a4 4 0 0 1 3 4v2"/>',
  building: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 21v-4h6v4M8 8h2m4 0h2m-8 4h2m4 0h2"/>',
  board: '<rect x="3" y="4" width="18" height="16" rx="3" fill="currentColor" fill-opacity=".07"/><path d="M9 4v16m6-16v16M5.5 8h1m5 0h1m5 0h1m-13 4h1m5 3h1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  flag: '<path d="M5 21V4m0 1c4-3 7 3 14 0v9c-7 3-10-3-14 0"/>',
  grip: '<path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M15 5a1 1 0 0 0-1-1H6a2 2 0 0 0-2 2v8a1 1 0 0 0 1 1"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  history: '<path d="M3 8h4V4m-4 4a9 9 0 1 1 0 8m9-9v5l3 2"/>',
  edit: '<path d="M13 20H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h7m3-1 4 4m-9 7-1 .2.2-4L17 4a2 2 0 0 1 3 3l-8 8Z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  stack: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="white"/><circle cx="15" cy="12" r="2" fill="white"/><circle cx="10" cy="18" r="2" fill="white"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  plug: '<path d="M9 3v5m6-5v5M6 8h12v3a6 6 0 0 1-12 0V8Zm6 9v4"/>',
  bell: '<path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8m-8 11a2 2 0 0 0 4 0"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  filter: '<path d="M4 5h16l-6.2 7.4V19l-3.6-1.8v-4.8L4 5Z"/>',
  sort: '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/>',
  clients: '<path d="M15 19H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v2" fill="currentColor" fill-opacity=".07"/><path d="M7 8h7M7 12h4"/><rect x="12" y="11" width="9" height="10" rx="2.4" fill="currentColor" fill-opacity=".1"/><path d="M15 16h3m-1.5-1.5v3"/>',
  shield: '<path d="M12 2.8c2.5 2 5 2.8 8 3.2v5.3c0 5.3-3.1 8.3-8 10-4.9-1.7-8-4.7-8-10V6c3-.4 5.5-1.2 8-3.2Z" fill="currentColor" fill-opacity=".07"/><path d="m8.5 12 2.2 2.3 4.8-5"/>',
  metrics: '<path d="M4 4v14a2 2 0 0 0 2 2h14"/><path d="M8 16v-4m5 4V8m5 8V5" stroke-width="2.2"/>',
  shortlist: '<path d="M12 21H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h7m-5 5h3m-3 4h4"/><path d="M17.6 8.7 19 12l3.3 1.4L19 15l-1.4 3.3L16 15l-3.3-1.6L16 12l1.6-3.3Z" fill="currentColor" fill-opacity=".14"/><path d="M19 4v3m-1.5-1.5h3"/>',
  network: '<path d="M6 17c2.1-.7 3.5-3 6-8 2.4 4.9 3.8 7.3 6 8M6 17a15 15 0 0 0 12 0"/><circle cx="12" cy="7.5" r="2.6" fill="currentColor" fill-opacity=".25"/><circle cx="5" cy="17" r="2.4" fill="currentColor" fill-opacity=".25"/><circle cx="19" cy="17" r="2.4" fill="currentColor" fill-opacity=".25"/>',
  intake: '<path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" fill="currentColor" fill-opacity=".06"/><rect x="8" y="3" width="8" height="4" rx="1.5"/><path d="m8 12 1.4 1.6L12 11m2 2h2m-8 4h8"/>',
};

export function icon(name) {
  return `<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name] ?? ''}</svg>`;
}

export const badge = (label, tone = 'neutral', glyph) => `<span class="badge ${h(tone)}">${glyph ? icon(glyph) : ''}${h(label)}</span>`;
export const stageBadge = key => badge(stages[key]?.label ?? key, stages[key]?.tone, stages[key]?.glyph);
export const pathId = value => encodeURIComponent(String(value));
// "Orchard & Vine" gives OV: words without a letter or number don't count.
export const initials = name => String(name ?? '').trim().split(/\s+/).filter((word, i, all) => /[\p{L}\p{N}]/u.test(word) || all.length === 1).slice(0, 2).map(part => part[0]).join('').toUpperCase();
export const formatDate = (value, zone, options = {}) => value ? new Intl.DateTimeFormat(undefined,
  { timeZone: zone, month: 'short', day: 'numeric', ...options }).format(new Date(value)) : '—';
export const timeLabel = (value, zone) => formatDate(value, zone, { hour: 'numeric', minute: '2-digit' });
// One wording for a late date everywhere: "4d overdue". Both dates are YYYY-MM-DD.
export const overdue = (due, today) => Math.round((Date.parse(today) - Date.parse(due)) / 864e5) + 'd overdue';
// The workspace time zone in a word, from the setting itself: America/New_York is "NY", Asia/Manila is "Manila".
export const zoneCity = zone => zone.split('/').at(-1).replaceAll('_', ' ');
export const zoneLabel = zone => { const words = zoneCity(zone).split(' '); return words.length > 1 ? words.map(word => word[0]).join('') : words[0]; };
export const currentDate = zone => new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());

export function stageDuration(start, end = Date.now()) {
  const hours = Math.max(0, Math.floor((new Date(end) - new Date(start)) / 3600000));
  if (hours < 1) return 'Under 1 hour';
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export function localInput(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function field(label, key, value = '', { type = 'text', required = false, max = 300, placeholder = '', min, hint, autocomplete, glyph } = {}) {
  const input = type === 'textarea'
    ? `<textarea aria-label="${h(label)}" name="${h(key)}" rows="4" maxlength="${max}" ${required ? 'required' : ''} placeholder="${h(placeholder)}">${h(value)}</textarea>`
    : `<input aria-label="${h(label)}" name="${h(key)}" type="${h(type)}" value="${h(value)}" maxlength="${max}" ${required ? 'required' : ''}
      ${min !== undefined ? `min="${min}"` : ''} ${autocomplete ? `autocomplete="${h(autocomplete)}"` : ''} placeholder="${h(placeholder)}">`;
  return `<label class="field"><span>${h(label)}${required ? '<span class="required" aria-hidden="true"> *</span>' : ''}</span>
    ${glyph ? `<span class="field-control">${icon(glyph)}${input}</span>` : input}${hint ? `<small>${h(hint)}</small>` : ''}</label>`;
}

export function select(label, key, rows, selected = '', emptyLabel, required = false) {
  const choices = [...(emptyLabel ? [{ id: '', name: emptyLabel }] : []), ...rows];
  return `<label class="field"><span>${h(label)}${required ? '<span class="required" aria-hidden="true"> *</span>' : ''}</span><select aria-label="${h(label)}" name="${h(key)}"${required ? ' required' : ''}>${choices.map(row =>
    `<option value="${h(row.id)}"${String(row.id) === String(selected ?? '') ? ' selected' : ''}>${h(row.name)}</option>`).join('')}</select></label>`;
}

export const stageOptions = Object.entries(stages).map(([id, info]) => ({ id, name: info.label }));
export const hidden = (name, value) => `<input type="hidden" name="${h(name)}" value="${h(value)}">`;
export const btn = (label, { kind = '', action, data = '', glyph, endGlyph, type = 'button' } = {}) =>
  `<button type="${type}" class="button ${h(kind)}"${action ? ` data-action="${h(action)}"` : ''}${data ? ` ${data}` : ''}>${glyph ? icon(glyph) : ''}${h(label)}${endGlyph ? `<span class="button-end">${icon(endGlyph)}</span>` : ''}</button>`;
export const link = (href, label, glyph, extra = '') => `<a href="${h(href)}" class="text-link ${h(extra)}">${glyph ? icon(glyph) : ''}${h(label)}</a>`;
export const emptyState = (title, detail = '') => `<div class="empty"><strong>${h(title)}</strong>${detail ? `<p>${h(detail)}</p>` : ''}</div>`;
// A ••• button that opens a short menu. `items` are buttons or links. outside-close.mjs closes it.
export const moreMenu = (label, items) => `<details class="project-menu"><summary aria-label="${h(label)}" title="More options"><span aria-hidden="true">•••</span></summary><div>${items}</div></details>`;
export const orbitArt = () => `<div class="orbitart" aria-hidden="true"><i class="crossh"></i><i class="crossv"></i>
  <i class="orb o1"></i><i class="orb o2"></i><i class="orb o3"></i><i class="axis a1"></i><i class="axis a2"></i><i class="axis a3"></i>
  <img src="/assets/brand/monogram.png" width="111" height="112" alt=""></div>`;
// Each pipeline stage keeps one colour everywhere (calm.css, .stage-is-*). Colour follows the stage itself, so renaming or
// reordering stages never changes it. Stages a team adds share a neutral grey, so none can be mistaken for Won or Lost.
const colouredStages = ['outreach', 'first_engagement', 'agreement_sent', 'signed', 'dead'];
export const stageClass = id => 'stage-is-' + (colouredStages.includes(id) ? id : 'other');
export const stageDot = id => `<i class="stage-dot ${stageClass(id)}" aria-hidden="true"></i>`;
export const stagePill = (id, name) => `<span class="stage-pill">${stageDot(id)}${h(name)}</span>`;
export function hero(title, detail = '', { eyebrow = 'Solutions workspace', parent, actions = '', identity = '', extra = '', stage = '' } = {}) {
  const label=parent?`<a class="eyebrow" href="${h(parent)}">${h(eyebrow)}</a>`:`<span class="eyebrow">${h(eyebrow)}</span>`;
  return `<header class="bluehero ${h(extra)}"><div class="heroText">${label}
    <div class="hero-title">${identity}<h1>${h(title)}<span aria-hidden="true" class="hero-period">.</span></h1></div>${detail || stage ? `<p>${h(detail)}${stage}</p>` : ''}
    ${actions ? `<div class="hero-actions">${actions}</div>` : ''}</div>${orbitArt()}</header>`;
}
export function heading(title, detail = '', action = '', { art, date } = {}) {
  if (art) return hero(title, detail, { eyebrow: date || (title === 'Settings' ? 'Workspace administration' : 'Branded Network'), actions: action });
  return `<div class="heading"><div><h1>${h(title)}</h1>${detail ? `<p>${h(detail)}</p>` : ''}</div>${action}</div>`;
}
// The calm page header and stat cards (styles in calm.css). Pages move from hero() to these one at a time.
// `identity` is a logo or initials tile that sits left of the title; `stage` is a stagePill() after the detail line.
export const pageHead = (title, detail, actions = '', { identity = '', extra = '', stage = '' } = {}) => `<header class="page-head ${h(extra)}">${identity}<div class="page-title"><h1>${h(title)}</h1><p>${h(detail)}${stage}</p></div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}</header>`;
// Each item: { label, value, help, note, zero, lost }. `zero` greys the number; `lost` makes it red.
export const statCards = (items, label) => `<dl class="stat-cards" aria-label="${h(label)}">${items.map(i =>
  `<div${i.help ? ` title="${h(i.help)}"` : ''}><dt>${h(i.label)}</dt><dd${i.zero ? ' class="is-zero"' : i.lost ? ' class="is-lost"' : ''}>${h(i.value)}</dd>${i.note ? `<small>${h(i.note)}</small>` : ''}</div>`).join('')}</dl>`;
export const brand = () => '<a class="brand" href="/work" aria-label="Branded Network"><img width="141" height="40" src="/assets/brand/wordmark.png" alt="Branded"></a>';

export function outboundLink(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return h(value);
    return `<a class="text-link external" href="${h(url.href)}" target="_blank" rel="noopener noreferrer">${h(value)}</a>`;
  } catch { return h(value); }
}

// The search and actions menu's shortcut, as this computer names it (public/command.mjs).
const shortcut = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || globalThis.navigator?.userAgent || '') ? '⌘K' : 'Ctrl K';

// Who can open the Solutions pages: Overview, Pipelines, Project management and Client Portal.
const seesSolutions = user => (user.workspaces || []).includes('solutions') || user.role==='admin';
// Where signing in lands: Overview lists what needs attention. Someone without Solutions gets their own workspace.
export const homePath = user => seesSolutions(user) ? '/overview' : '/work';

export function shell(user, location, zone) {
  if (!user) return '';
  const allowed=user.workspaces || [];
  const routeLine=/^\/work\/(media|capital)(?:\/|$)/.exec(location)?.[1] || (location.startsWith(pipelinesPath) ? 'solutions' : '');
  const line=routeLine || (location.startsWith('/clients') || location.startsWith('/projects') || location.startsWith('/pipeline') || location==='/overview' ? 'solutions' : sessionStorage.getItem('branded-line-'+user.id)) || allowed[0] || 'solutions';
  sessionStorage.setItem('branded-line-'+user.id,line);
  const names={solutions:'Solutions',media:'Media',capital:'Capital'};
  const switcher=`<details class="workspace-switch"><summary aria-label="Switch workspace, ${h(names[line])}"><span class="workspace-monogram">${icon('grid')}</span><strong>${h(names[line])}</strong>${icon('down')}</summary>
    <div class="workspace-menu">${Object.entries(names).filter(([id])=>id!=='solutions' || allowed.includes(id) || user.role==='admin').map(([id,name])=>`<a href="${engagementPath(id)}" ${line===id?'aria-current="true"':''}><span class="ws-dot dot-${id}"></span>${name}${line===id?icon('check'):''}</a>`).join('')}</div></details>`;
  const sections = line==='solutions' && seesSolutions(user) ? [
    ['/overview','Overview','network',location==='/overview'],
    [pipelinesPath,'Pipelines','board',location==='/' || location.startsWith(pipelinesPath) || location.startsWith('/work')],
    ['/projects','Project management','folder',location==='/projects'],
    ['/clients','Client Portal','team',location.startsWith('/clients') || location.startsWith('/pipeline')],
  ] : [];
  if (user.role==='admin') sections.push(['/settings','Settings','settings',location==='/settings'||location==='/operations']);
  const current = sections.find(section => section[3]);
  const nav = sections.map(([url, label, glyph, active]) => `<a href="${url}"${active ? ' aria-current="page"' : ''}><span class="nav-icon">${icon(glyph)}</span><span>${label}</span></a>`).join('');
  const date = formatDate(new Date(), zone, { weekday:'short', year:'numeric' });
  return `<header class="bp-shell"><div class="bp-rail"><div class="railhead">${brand()}</div>${switcher}
    <span class="navlabel">Workspace</span><nav class="main-nav" aria-label="Main">${nav}</nav>
    <button class="account-button" data-action="account" aria-label="Account menu for ${h(user.name)}"><span class="avatar">${h(initials(user.name))}</span>
    <span class="account-label"><b>${h(user.name)}</b><small>${user.role==='admin'?'Workspace admin':'Team member'}</small></span></button></div>
    <div class="bp-top"><div class="crumb" aria-label="Breadcrumb"><span>Workspace</span>${icon('chevron')}<span>${h(names[line])}</span>${icon('chevron')}
    <strong>${h(current?.[1] || (location==='/profile'?'My profile':names[line]))}</strong></div>
    <div class="toptools"><button type="button" class="command-open" data-command-open aria-label="Search or jump to (${shortcut()})" aria-haspopup="dialog">${icon('search')}<span>Search or jump to…</span><kbd>${shortcut()}</kbd></button><span class="top-date" title="The app’s dates use ${h(zoneCity(zone))} time">${icon('calendar')}${h(date)} · ${h(zoneLabel(zone))}</span><button class="icon-button" data-action="alerts" aria-label="Alerts" title="Alerts">${icon('bell')}<span id="alert-dot" class="alert-dot" hidden></span></button><button type="button" class="icon-button top-help" data-tour="replay" aria-label="Replay page tutorial" aria-controls="tutorial-panel" aria-expanded="false" title="Replay page tutorial">?</button></div></div></header>`;
}

export function pipelineTabs(selected) {
  return `<nav class="subnav" aria-label="Pipeline">${[
    ['/pipeline', 'Board', 'board', 'board'],
    ['/pipeline/metrics', 'Metrics', 'metrics', 'metrics'],
    ['/pipeline/suggestions', 'Suggested leads', 'suggestions', 'shortlist'],
  ].map(([url, title, key, glyph]) => `<a href="${url}"${key === selected ? ' aria-current="page"' : ''}>${icon(glyph)}${title}</a>`).join('')}</nav>`;
}
