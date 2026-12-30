import { currentAddress, engagementPath, pipelinesPath } from './addresses.mjs';
import { feeRow, readSca, scaEditor, scaSummary } from './sca-ui.mjs';
import { contractValue, dealMoney, hasValue, moneyCard, moneyText, pipelineSummary, salesSummary } from './sales-summary.mjs';
import { brand, btn, emptyState, field, formatDate, h, hero, hidden, icon, initials, link, outboundLink, overdue, pageHead, select, stageClass, stagePill, statCards } from './ui.mjs';
import { billingStates, kinds, labels, lines, money, stages, statuses } from './business-lines.mjs';
import { pipelineEditor } from './pipeline-editor.mjs';
import { applyFilters, applySort, boardFilterController, filterChips, filterDrawer, matchesSearch, searchText, sortMenu, toolButtons } from './board-filters.mjs';
import { sections } from './intake-fields.mjs';
import { blockedFileMessage, blockedFileName, fileLimitMiB, uploadPartBytes } from './solution-model.mjs';
import { bodySections, itemParts, shortDay, shortRange } from './weekly-items.mjs';
import { acceptedInfo, cancelButton, lastSentLine, mailStatus, mailTone, statusChip } from './email-status.mjs';

const choices = (values) => Object.entries(values).map(([id, name]) => ({ id, name }));
const options = (keys) => keys.map((id) => ({ id, name: stages[id] }));
const base = engagementPath;
const submit = (label) => btn(label, { kind: 'primary', type: 'submit' });
const form = (name, contents, id = '') =>
  `<form class="stack" data-form="${h(name)}" data-id="${h(id)}">${contents}</form>`;
const action = (label, name, id = '', glyph = '', kind = '') =>
  btn(label, { action: name, glyph, kind, data: `data-id="${h(id)}"` });
const panel = (title, contents, extra = '') =>
  `<section class="panel stack ${extra}"><h2>${h(title)}</h2>${contents}</section>`;
const grid = (children) => `<div class="form-grid">${children}</div>`;
const fields = (values) =>
  `<dl class="deal-facts">${values.map(([k, v]) => `<div><dt>${h(k)}</dt><dd>${v === '—' ? '<span class="empty-value">—</span>' : v}</dd></div>`).join('')}</dl>`;
const tabs = (items, active, label) =>
  `<nav aria-label="${h(label)}" class="client-tabs">${items.map(([id, name, url]) => `<a href="${h(url)}"${id === active ? ' aria-current="page"' : ''}>${h(name)}</a>`).join('')}</nav>`;
const urlWith = (path, query, change) => {
  const q = new URLSearchParams(query);
  for (const [k, v] of Object.entries(change))
    if (v) q.set(k, v);
    else q.delete(k);
  return path + (q.size ? '?' + q : '');
};
const date = (at, zone) => (at ? h(formatDate(at, zone)) : '—');
const followupDate = (row) => row.details.due || row.reply_followup?.due || '';
const localDay = (zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
// A due date in words: "2d overdue" in red (the date shows on hover), "Today", or "Jan 3, 2027".
const dueLabel = (due, zone) => {
  const today = localDay(zone), late = due < today, text = formatDate(due + 'T12:00:00Z', 'UTC', { year: 'numeric' });
  return `<time datetime="${h(due)}"${late ? ` class="is-late" title="Due ${h(text)}"` : ''}>${late ? overdue(due, today) : due === today ? 'Today' : h(text)}</time>`;
};
const stamp = (row, zone) => followupDate(row) && dueLabel(followupDate(row), zone);
const currencyKeys = ['monthly', 'project_fee', 'deal_value', 'target', 'raised'];
const workspaceKeys = {
  solutions: ['monthly', 'term', 'project_fee', 'deal_value', 'fee_percent', 'fee_terms', 'package'],
  media: [
    'campaign',
    'research_sources',
    'agency',
    'parent_agency',
    'advertiser',
    'open_signal',
    'project_fee',
    'package',
    'term',
  ],
  capital: ['target', 'raised', 'monthly', 'term', 'fee_percent', 'fee_terms'],
};
const billingKeys = [
  'billing_name',
  'billing_email',
  'billing_contacts',
  'billing_terms',
  'billing_state',
  'invoice_ref',
  'agreement_url',
];
const emailKeys = ['contact_email', 'billing_email', 'report_email'];
const longKeys = ['pipeline_note','package', 'billing_terms', 'fee_terms', 'research_sources'];
const formField = (key, d = {}) => {
  if (key === 'direction') return select(labels.direction,key,choices({inbound:'Inbound',outbound:'Outbound'}),d[key]||'','Unspecified');
  if (key === 'billing_state')
    return select(
      labels[key],
      key,
      choices(billingStates),
      d[key] || 'pending'
    );
  if (key === 'open_signal')
    return select(
      labels[key],
      key,
      choices({ unknown: 'Unknown', observed: 'Observed in sending platform' }),
      d[key] || 'unknown'
    );
  if (currencyKeys.includes(key) || key === 'fee_percent')
    return `<label class="field"><span>${h(labels[key])}${currencyKeys.includes(key) ? ' (USD)' : ''}</span><input type="number" step="0.01" min="0" ${key === 'fee_percent' ? 'max="100"' : ''} name="${key}" value="${d[key] == null ? '' : h(currencyKeys.includes(key) ? d[key] / 100 : d[key])}"></label>`;
  return field(labels[key], key, d[key] || '', {
    type: emailKeys.includes(key)
      ? 'email'
      : key === 'due' || key === 'first_meeting_day'
        ? 'date'
        : key.endsWith('_url')
          ? 'url'
          : longKeys.includes(key)
            ? 'textarea'
            : 'text',
    max:
      {
        package: 4000,
        billing_terms: 1500,
        fee_terms: 2500,
        research_sources: 3000,
        agreement_url: 1200,
        source_url: 1200,
      }[key] || 300,
  });
};
function detailValue(key, value) {
  if (key === 'open_signal') return value === 'observed' ? 'Observed' : 'Unknown';
  if (key === 'billing_state') return h(billingStates[value || 'pending']);
  if (value === undefined || value === '') return '—';
  if (currencyKeys.includes(key)) return h(money(value));
  if (key === 'fee_percent') return h(value) + '%';
  if (key.endsWith('_url')) return outboundLink(value);
  return h(value);
}
// Quick actions along the bottom of each board card. Only actions Branded uses: no calls or chat.
function cardIcons(row, today) {
  const d=row.details, due=followupDate(row), late=due && today && due<today, intros=Number(row.intro_count)||0, files=Number(row.file_count)||0;
  const name=h(row.company), client=row.client_id?'/clients/'+encodeURIComponent(row.client_id):'';
  const count=n=>n?`<b class="card-count">${n>99?'99+':n}</b>`:'';
  const tool=(glyph,label,body,attrs)=>`<${attrs.href?'a':'button type="button"'} class="card-icon" draggable="false" aria-label="${h(label)}" title="${h(label)}" ${attrs.href?`href="${h(attrs.href)}"`:''}${attrs.extra||''}>${icon(glyph)}${body}</${attrs.href?'a':'button'}>`;
  const off=(glyph,label)=>`<span class="card-icon is-off" title="${h(label)}" aria-label="${h(label)}" role="img">${icon(glyph)}</span>`;
  return `<footer class="card-icons">
    ${tool('plus','Add activity for '+row.company,'',{extra:` data-action="ws-log" data-id="${h(row.id)}"`})}
    ${tool('calendar',due?`Follow-up date ${due}${late?' (overdue)':''}. Change it`:'Set follow-up date',due?`<time class="card-due${late?' is-late':''}" datetime="${h(due)}">${h(formatDate(due+'T12:00:00Z','UTC'))}</time>`:'',{extra:` data-action="ws-followup" data-id="${h(row.id)}"`})}
    ${client?tool('network',intros+' active introduction'+(intros===1?'':'s')+' · open Introduction map',count(intros),{href:client+'?tab=map'}):off('network','No client yet, so no Introduction map')}
    ${client?tool('folder',files+' file'+(files===1?'':'s')+' · open Client intake',count(files),{href:client+'?tab=intake'}):off('folder','No files')}
    ${d.contact_email?tool('mail','Email '+(d.contact||row.company),'',{href:'mailto:'+d.contact_email}):off('mail','No contact email')}
  </footer>`.replace(/\n\s*/g,'');
}
// Cards ticked for bulk actions. Kept across re-renders of the board, dropped when an engagement leaves it.
const picked=new Set();
function boardCard(row, extra='', today='') {
  const d=row.details, contact=d.contact || row.intake_contact || '', pays=hasValue(d)?moneyText(dealMoney(d)):'No value yet', note=d.pipeline_note || row.card_note || d.next_action || '';
  const on=picked.has(row.id);
  return `<article class="deal-card${on?' is-picked':''}" draggable="true"${extra} data-deal="${h(row.id)}" data-version="${row.version}" data-stage="${h(row.signed_at?'signed':row.stage)}" data-company="${h(row.company)}" data-client="${h(row.client_id||'')}" data-client-owner="${h(row.client_owner_id||'')}">
    <label class="card-pick" title="Select"><input type="checkbox" data-pick value="${h(row.id)}" aria-label="Select ${h(row.company)}"${on?' checked':''}></label>
    <span class="card-top" aria-hidden="true"><span class="bp-initials">${h(initials(row.company))}</span>${icon('diagonal')}</span>
    <button type="button" class="deal-card-open" draggable="false" data-action="ws-preview" data-id="${h(row.id)}" aria-label="Preview ${h(row.company)}" title="${h([row.title,contact,note].filter(Boolean).join(' · '))}"></button>
    <strong>${h(row.company)}</strong>${contact?`<span class="lead-contact">${h(contact)}</span>`:''}<span class="lead-money${hasValue(d)?'':' is-unset'}">${h(pays)}</span>${note?`<span class="lead-note">${h(note)}</span>`:''}${cardIcons(row,today)}</article>`;
}
// Card popup: the money, stage and SCA at a glance, with a way into the full page.
function previewView(record, stageName, today) {
  const e=record.deal, d=e.details, due=d.due||'', late=due && today && due<today;
  const value=key=>d[key]==null?'<span class="empty-value">Not set</span>':h(money(d[key]));
  const sca=scaSummary(d), worked=d.deal_value==null && contractValue(d)>0;
  const total=d.deal_value!=null || worked?h(money(contractValue(d))):'<span class="empty-value">Not set</span>';
  return `<div class="deal-preview">
    <div class="preview-money"><div><small>${h(labels.deal_value)} (USD)</small><strong>${total}</strong>${worked?'<small>Worked out from the retainer, project fee and term, the same way the Won total counts it.</small>':''}</div><div><small>${h(labels.monthly)} (USD)</small><strong>${value('monthly')}</strong></div></div>
    ${fields([['Stage',stagePill(e.signed_at?'signed':e.stage,stageName||stages[e.stage]||e.stage)],['Owner',h(e.owner||'—')],
      [labels.due,due?`<span class="${late?'is-late':''}">${h(formatDate(due+'T12:00:00Z','UTC',{year:'numeric'}))}${late?' · overdue':''}</span>`:'—'],
      ['Contact',h([d.contact,d.contact_email].filter(Boolean).join(' · ')||'—')],[labels.source,h(d.source||'—')],['Next action',h(d.next_action||'—')]])}
    <section class="preview-sca"><h3>SCA</h3>${sca||'<p class="quiet">No SCA details yet.</p>'}</section>
    <div class="actions">${`<a class="button primary" href="${base(e.line,e.id)}">${icon('diagonal')}Open in full</a>`}${btn('Notes & activity',{action:'ws-activity',glyph:'history',data:`data-id="${h(e.id)}" data-client="${h(e.client_id||'')}"`})}</div></div>`;
}
// Bulk actions bar: appears once a card is ticked. Delete is the existing Delete client (admins and client owners).
const bulkBar=(admin)=>`<div class="bulk-bar" data-bulk-bar role="region" aria-label="Selected engagements"${picked.size?'':' hidden'}>
  <span class="bulk-count" data-bulk-count aria-live="polite">${picked.size} selected</span>
  ${btn('Edit',{action:'ws-bulk-edit',glyph:'edit',kind:'quiet'})}${btn('Delete',{action:'ws-bulk-delete',glyph:'trash',kind:'quiet',data:'data-bulk-delete'+(admin?'':' hidden')})}
  <button type="button" class="icon-button bulk-clear" data-action="ws-bulk-clear" aria-label="Clear selection" title="Clear selection">${icon('close')}</button></div>`;
// Bulk edit side panel: pick a field, set its new value; fields left alone don't change.
function bulkDrawer(data, admin) {
  const keep='No change', stagesForBulk=data.stages.filter(stage=>stage.id!=='signed');
  const rows=[
    ['Stage',select('Stage','stage',stagesForBulk,'',keep)+'<p class="quiet">To move to Signed / Won, drag each card so its contract value can be entered.</p>'],
    ...(admin?[['Owner',select('Owner','owner_id',data.owners,'',keep)]]:[]),
    [labels.source,field(labels.source,'source','',{max:300,placeholder:'Leave empty for no change'})],
    [labels.direction,select(labels.direction,'direction',choices({inbound:'Inbound',outbound:'Outbound',none:'Unspecified'}),'',keep)],
    [labels.due,field(labels.due,'due','',{type:'date'})+'<label class="check"><input type="checkbox" name="clear_due"> Clear the follow-up date</label>'],
  ];
  return `<dialog class="filter-drawer bulk-drawer" id="bulk-edit" aria-labelledby="bulk-edit-title">
    <form data-form="ws-bulk-edit" class="filter-drawer-form">
      <div class="drawer-head"><div><h2 id="bulk-edit-title">Bulk edit <span class="bulk-count" data-bulk-count>${picked.size} selected</span></h2><p class="quiet">Select a field to edit</p></div><button type="button" class="icon-button" data-action="ws-bulk-close" aria-label="Close">${icon('close')}</button></div>
      <div class="drawer-search"><label class="field"><span class="visually-hidden">Search fields</span><span class="field-control">${icon('search')}<input type="search" data-field-search placeholder="Search fields" aria-label="Search fields" autocomplete="off"></span></label></div>
      <div class="drawer-body"><details class="filter-group" open><summary>${icon('down')}Engagement details</summary>${rows.map(([label,control])=>
        `<details class="filter-field" data-label="${h(label.toLowerCase())}"><summary><span>${h(label)}</span>${icon('chevron')}</summary><div class="filter-control">${control}</div></details>`).join('')}</details>
        <p class="quiet drawer-empty" hidden>No fields match.</p></div>
      <div class="drawer-foot">${btn('Cancel',{action:'ws-bulk-close',kind:'quiet'})}${btn('Apply changes',{type:'submit',kind:'primary'})}</div>
    </form></dialog>`;
}
// Stage columns opened or closed by hand are remembered in this browser, by stage id. A stage with no deals is
// closed by itself, unless it was opened by hand, and opens again when a card arrives.
const foldKey='branded-folded-stages', openKey='branded-open-stages';
function savedStages(key) {
  try { const list=JSON.parse(localStorage.getItem(key)||'[]'); return new Set(Array.isArray(list)?list.map(String):[]); }
  catch { return new Set(); }
}
// Counts every deal, not the filtered ones, so searching never moves the columns. An empty board stays open.
export function slimStages(stages, deals, folded=new Set(), opened=new Set()) {
  const used=new Set(deals.map(row=>row.signed_at?'signed':row.stage));
  return new Set(stages.map(stage=>stage.id).filter(id=>folded.has(id) || (used.size && !used.has(id) && !opened.has(id))));
}
function boardView(data, query, admin) {
  const owner=query.get('owner') || '', search=query.get('q') || '';
  // Advanced filters and sort come from the address; search hides cards in place so typing never reloads the board.
  const filtered=applySort(applyFilters(data.deals,query),query), visible=filtered.filter(row=>matchesSearch(row,search));
  for(const id of [...picked]) if(!data.deals.some(row=>row.id===id)) picked.delete(id);
  const totals=salesSummary(data.deals,data.today), compact=localStorage.getItem('branded-card-density')==='compact', slims=slimStages(data.stages,data.deals,savedStages(foldKey),savedStages(openKey));
  const definitions={won:'Total contract value of signed engagements',lost:'Total contract value of closed-lost opportunities',
    mrr:'Monthly recurring revenue from active signed retainers',arr:'Annual recurring revenue equals monthly recurring revenue multiplied by 12'};
  const liveStages=new Set(data.stages.filter(stage=>!['signed','dead'].includes(stage.id)).map(stage=>stage.id));
  const extra=pipelineSummary(data.deals,[...liveStages]), usd=value=>money(value).replace(/\.00$/,''), deals=(count,word)=>count+' '+word;
  const notes={won:deals(extra.won.count,'won'),lost:deals(extra.lost.count,'lost')+(extra.lost.arr?' · '+usd(extra.lost.arr)+' ARR':''),
    arr:extra.open.arr?'+'+usd(extra.open.arr)+' if all open deals win':'Monthly retainers x 12',mrr:'Active retainers'};
  const openMoney=moneyCard(extra.open);
  const open=visible.filter(row=>!row.signed_at && liveStages.has(row.stage)).length;
  return `<section class="sales-screen">${pageHead('Pipelines','Manage advisory opportunities from initial contact through a win or loss.',action('New engagement','ws-new','solutions','plus','primary'))}
    ${statCards([...Object.entries({won:'Won',lost:'Lost',arr:'ARR',mrr:'MRR'}).map(([key,label])=>({label,value:usd(totals[key]),help:definitions[key],note:notes[key],zero:!totals[key],lost:key==='lost'})),
      {label:'Pipeline',value:openMoney.value,help:'What open engagements (not yet won or lost) would pay: monthly retainers, and one-time fees counted separately',note:[openMoney.note,deals(extra.open.count,'open')].filter(Boolean).join(' · '),zero:!extra.open.monthly&&!extra.open.once}],'Sales totals')}
    <div class="board-heading"><div><h2>Engagement board</h2><small data-open-count>${open} open engagement${open===1?'':'s'}</small></div></div>
    <div class="sales-toolbar"><form class="filter-bar" data-form="board-search" role="search">${field('Search pipeline','q',search,{type:'search',placeholder:'Company or contact',glyph:'search'})}${select('Owner','owner',data.owners,owner,'All owners')}${toolButtons(query,data)}</form>
    <div class="actions"><button type="button" class="density-switch" role="switch" aria-checked="${compact}" aria-label="Compact cards" data-action="ws-density"><i aria-hidden="true"></i>Compact cards</button>${admin?action('Edit stages','ws-columns','','settings'):''}</div></div>
    ${filterChips(query,data,base('solutions'))}${filterDrawer(query,data)}${sortMenu(query)}
    ${bulkBar(admin)}${bulkDrawer(data,admin)}
    <div class="board-scrollbar" hidden tabindex="0" role="region" aria-label="Scroll pipeline stages horizontally"><div></div></div>
    <div class="deal-board sales-board${compact?' compact-cards':''}${picked.size?' is-picking':''}" aria-label="Solutions sales stages">${data.stages.map(({id,name})=>{
      const rows=filtered.filter(row=>(row.signed_at?'signed':row.stage)===id), shown=rows.filter(row=>matchesSearch(row,search)).length, slim=slims.has(id), none=!data.deals.some(row=>(row.signed_at?'signed':row.stage)===id);
      return `<section class="deal-column ${stageClass(id)}${slim?' is-folded':''}" data-ws-stage="${h(id)}"><header><h2>${h(name)}</h2><span>${shown}</span>
        <button type="button" class="column-fold" data-action="ws-fold" data-id="${h(id)}"${none?' data-none':''} aria-expanded="${!slim}" aria-label="${slim?'Expand':'Collapse'} ${h(name)}" title="${slim?'Expand':'Collapse'} stage">${icon('chevron')}</button></header>
        ${rows.map(r=>boardCard(r,` data-search="${h(searchText(r))}" data-open="${!r.signed_at && liveStages.has(r.stage)?1:0}"${matchesSearch(r,search)?'':' hidden'}`,data.today)).join('')}<p class="quiet empty-stage"${shown?' hidden':''}>No engagements</p></section>`;
    }).join('')}</div></section>`;
}

function unavailable(line) {
  return hero(lines[line].name,'Under construction',{eyebrow:lines[line].name+' workspace',extra:'construction-panel'});
}
const listTypes={priority_targets:'ICP target list',partnerships:'Strategic partner list',team:'Key team list'};
const purposeLabels={agreement:'SCA / agreement',collateral:'Collateral',asset:'Supporting asset',logo:'Logo',...listTypes};
const fileTone=(name)=>{const ext=(String(name).split('.').pop()||'').toLowerCase();
  return [ext.slice(0,4).toUpperCase()||'FILE', ext==='pdf'?'pdf':/^(xlsx?|csv|numbers)$/.test(ext)?'sheet':/^(png|jpe?g|gif|svg|webp|heic)$/.test(ext)?'image':'doc'];};
// File rows: type tile, name, purpose tag and size, download icon. Purpose also sits in the small line for narrow boxes.
function fileList(files, download = true) {
  if (!files.length) return `<p class="file-empty">${icon('intake')}No files yet.</p>`;
  return `<ul class="ws-files file-rows">${files.map((f) => {
    const [ext,tone]=fileTone(f.name), purpose=purposeLabels[f.purpose] || f.purpose, url='/api/files/'+encodeURIComponent(f.id);
    const meta=[f.list_note, f.size ? Math.ceil(f.size / 1024) + ' KB' : ''].filter(Boolean).map(h).join(' · ');
    return `<li${download ? ` data-menu="file" data-id="${h(f.id)}" data-name="${h(f.name)}"` : ''}><span class="file-type ${tone}" aria-hidden="true">${h(ext)}</span><span class="file-meta">${download ? `<a href="${url}" target="_blank" rel="noopener">${h(f.name)}</a>` : `<strong>${h(f.name)}</strong>`}<small><span class="file-purpose-inline">${h(purpose)}${meta?' · ':''}</span>${meta}</small></span><span class="file-purpose">${h(purpose)}</span>${download ? `<a class="file-download" href="${url}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true" title="Download">${icon('download')}</a><button type="button" class="file-more" data-action="file-menu" aria-label="Rename or delete ${h(f.name)}" title="Rename or delete">${icon('more')}</button>` : ''}</li>`;
  }).join('')}</ul>`;
}
// Recently deleted files for a client, loaded when opened (file-actions.mjs). Admins use Settings > Recently deleted instead.
const deletedFiles=(clientId,user)=>clientId&&user?.role!=='admin'?`<details class="deleted-files" data-deleted-files data-client="${h(clientId)}"><summary>Recently deleted</summary><div class="deleted-list"><p class="quiet">Loading…</p></div></details>`:'';
const fileCount=(files)=>`<span class="file-count">${files.length} ${files.length===1?'file':'files'}</span>`;
// One file box: header with count, then the list and the uploader side by side when there is room.
const filesBox=(title, files, list, upload, note='', extra='')=>
  `<section class="panel file-box ${extra}"><div class="file-head"><h2>${h(title)}</h2>${fileCount(files)}</div>${note}<div class="file-body"><div class="file-list-wrap">${list}</div>${upload}</div></section>`;
function uploadForm(id, external = false, purpose = external ? 'asset' : 'agreement') {
  return form(
    external ? 'ws-intake-file' : 'ws-file',
    `<label class="file-drop">${icon('upload')}<b>Drop files here or <u>browse</u></b><small data-file-chosen>Documents, images, video · up to ${fileLimitMiB} MB each</small>
      <input required multiple type="file" name="file" aria-label="Files, up to ${fileLimitMiB} MB each"></label>
    <div class="file-actions">${
      select(
        'File purpose',
        'purpose',
        choices(
          external
            ? { asset: 'Supporting asset', logo: 'Logo', ...listTypes }
            : {
                agreement: 'SCA / agreement document',
                collateral: 'Collateral',
                asset: 'Supporting asset',
                logo: 'Logo', ...listTypes,
              }
        ),purpose
      )}${submit('Upload file')}</div>`,
    id
  );
}
export function intakeAssets(info, token) {
  if (info.submitted) return '';
  const files = info.files || [];
  return `<div class="form-page">${filesBox('Logos and supporting files', files, `<div id="intake-files">${fileList(files, false)}</div>`, uploadForm(token, true),
    '<p class="quiet file-note">Upload existing files, including brand guidelines, decks, CRM exports and videos. Programs, scripts and web pages aren’t accepted. Choose a target, partner or team list to add entries from a CSV or Excel workbook with column headers.</p>')}</div>`;
}
// Card on the engagement page and SCA tab: filled fields show as label-above-value; empty ones fold into one "Not set yet" line.
const factCard = (title, rows, extra = '') => {
  const filled = rows.filter(([, v]) => v && v !== '—'), empty = rows.filter(([, v]) => !v || v === '—');
  return `<section class="panel stack fact-card"><h2>${h(title)}<span class="fact-count">${filled.length} of ${rows.length} set</span></h2>` +
    (filled.length ? fields(filled) : '') + extra +
    (empty.length ? `<div class="fact-empty"><p><b>Not set yet:</b> ${empty.map(([k]) => h(k)).join(', ')}</p><button type="button" class="text-link fact-fill" data-action="ws-edit" aria-label="Fill in ${h(title)}">Fill in</button></div>` : '') + '</section>';
};
// Grey pill with a status dot: amber waiting, blue in progress, green done, grey not started.
const billingTone = { pending: 'amber', set_up: 'blue', invoiced: 'blue', paid: 'green' };
const workTone = { waiting: 'amber', done: 'green' };
const pill = (text, tone) => `<span class="fact-pill ${tone}">${h(text)}</span>`;
export function overview(data, owners, user, zone) {
  const e = data.deal,
    d = e.details;
  // The contract value is already in the summary strip on a Solutions engagement, so its card leaves it out.
  const business = workspaceKeys[e.line].filter((k) => e.line !== 'solutions' || k !== 'deal_value').map((k) => [labels[k], detailValue(k, d[k])]);
  if (e.line === 'capital' && d.raised != null && d.fee_percent != null)
    business.push(['Indicative fee on capital raised', h(money(Math.round((d.raised * d.fee_percent) / 100)))]);
  const billingState = d.billing_state || 'pending';
  // Owner, signed status and invoice setup live in the summary strip, so the cards below don't repeat them.
  const summary = `<div class="fact-summary">
    <div><small>Owner</small><strong>${e.owner_id === user.id ? 'You' : h(e.owner || '—')}</strong></div>
    <div><small>Agreement</small>${e.signed_at ? pill('Signed ' + formatDate(e.signed_at, zone), 'green') : pill('Not signed', 'gray')}</div>
    <div><small>${h(labels.billing_state)}</small>${pill(billingStates[billingState] || billingState, billingTone[billingState] || 'gray')}</div>
    ${e.line === 'solutions' ? `<div><small>${h(labels.deal_value)}</small><strong${d.deal_value == null ? ' class="empty-value"' : ''}>${d.deal_value == null ? 'Not set' : h(money(d.deal_value))}</strong></div>` : ''}
    <div><small>Team</small><strong${data.team.length ? '' : ' class="empty-value"'}>${data.team.length} ${data.team.length === 1 ? 'member' : 'members'}</strong></div></div>`;
  const engagement = factCard('Engagement', [
    ['Contact', h([d.contact, d.contact_email].filter(Boolean).join(' · ') || '—')],
    ['Next action', h(d.next_action || '—')],
    ['Follow-up date', stamp(e, zone) || '—'],
    ...(d.first_meeting_day ? [[labels.first_meeting_day, h(d.first_meeting_day)]] : []),
    ...(e.line==='solutions' && d.direction ? [['Contact direction',h(d.direction)]]:[]),
    ['Source', h(d.source || '—')],
    ['Source link', detailValue('source_url', d.source_url)],
    ['Outcome', h(d.outcome || '—')],
  ]);
  const terms = factCard(e.line==='solutions'?'Strategic Collaboration Agreement':'Commercial terms', business, e.line==='solutions'?scaSummary(d):'');
  const dispatches = data.dispatches
    .filter((x) => x.kind !== 'weekly_report')
    .map((x) => `<p class="fact-note">${icon('mail')}<span>${h(x.subject)} · ${h(x.recipient || 'Accounting recipient pending')}</span>${statusChip(x.status)}</p>`)
    .join('');
  const accounting = factCard('Accounting handoff', billingKeys.filter((k) => k !== 'billing_state').map((k) => [labels[k], detailValue(k, d[k])]), dispatches);
  const team = user.role === 'admin'
    ? panel(
        'Engagement team',
        form(
          'ws-team',
          `<div class="check-list">${owners
            .filter((u) => u.id !== e.owner_id)
            .map(
              (u) =>
                `<label class="check"><input type="checkbox" name="users" value="${h(u.id)}" ${data.team.includes(u.id) ? 'checked' : ''}>${h(u.name)}</label>`
            )
            .join('')}</div>` + submit('Save team'),
          e.id
        )
      )
    : '';
  return `<div class="sca-layout"><div class="sca-main">${summary}${engagement}${terms}${accounting}</div>
    <div class="sca-side">${filesBox('Agreement and files', data.files, fileList(data.files)+deletedFiles(e.client_id,user), uploadForm(e.id))}${team}</div></div>`;
}
export function workView(data, owners, zone, formOnly=false, user) {
  const e = data.deal;
  // The form opens in a popup (ws-log).
  const people = owners.filter((u) => u.id === e.owner_id || data.team.includes(u.id) || u.admin);
  if (formOnly) return form(
    'ws-work',
    grid(
      select('Activity', 'kind', choices(kinds), 'task') +
        select('Status', 'status', choices(statuses), 'planned') +
        field('Action, introduction or outcome', 'title', '', { required: true, max: 400 }) +
        select('Responsible owner', 'owner_id', people, e.owner_id) +
        field('Activity date', 'occurred_day', '', { type: 'date' }) +
        field('Due date', 'due', '', { type: 'date' }) +
        field('Source link', 'external_ref', '', { type: 'url', max: 1200 }) +
        (e.client_id
          ? select(
              'Weekly client report',
              'audience',
              choices({ client: 'Include in draft', internal: 'Internal only' }),
              'internal'
            )
          : '')
    ) +
      field('Details', 'notes', '', { type: 'textarea', max: 5000 }) +
      submit('Add activity'),
    e.id
  );
  return `<section class="panel stack activity-log"><header><h2>Activity and next actions</h2>${btn('Add activity',{action:'ws-log',glyph:'plus',kind:'primary',data:`data-id="${h(e.id)}"`})}</header>${
    data.work.length
      ? data.work
          .map(
            (w) => `<article class="ws-entry">
    <h3>${h(w.title)}</h3>${pill(statuses[w.status], workTone[w.status] || 'gray')}
    ${w.notes ? `<p class="multiline">${h(w.notes)}</p>` : ''}${w.external_ref ? outboundLink(w.external_ref) : ''}
    <small>${h(kinds[w.kind])} · ${date(w.recorded_at, zone)} · ${(w.owner_id || e.owner_id) === user?.id ? 'You' : h(owners.find((u) => u.id === (w.owner_id || e.owner_id))?.name || e.owner)}${w.due && w.status !== 'done' ? ' · ' + (w.due < localDay(zone) ? '' : 'Due ') + dueLabel(w.due, zone) : ''}</small>
    ${action('Update outcome', 'ws-item', w.id)}</article>`
          )
          .join('')
      : '<p class="quiet">No activity yet.</p>'
  }</section>`;
}
const profileGroups = {
  'Ideal customer': [
    'icp',
    'segment',
    'geography',
    'minimum_locations',
    'ideal_locations',
    'footprint',
    'exclusions',
  ],
  'Current customers': ['current_customers'],
  'ICP targets': ['priority_targets'],
  'Current sales pipeline': ['sales_pipeline'],
  'Channel and strategic partners': ['partnerships'],
  'Technology and integrations': ['current_integrations', 'desired_integrations'],
  'Sales, marketing and media assets': ['assets', 'linkedin', 'x'],
  'Engagement priorities': ['priorities', 'kpis'],
  'Key team members': ['contact_name', 'contact_email', 'phone', 'team'],
};
const fieldDefs = Object.fromEntries(sections.flatMap((s) => s.fields).map((f) => [f.key, f]));
function profileValue(key, v) {
  if (Array.isArray(v))
    return v
      .map(
        (row) =>
          `<div>${Object.entries(row)
            .filter(([, v]) => v !== '' && v != null)
            .map(([k, v]) => (/^https?:\/\//i.test(v) ? outboundLink(v) : h(v)))
            .join(' · ')}</div>`
      )
      .join('');
  return typeof v === 'string' && /^https?:\/\//i.test(v) ? outboundLink(v) : h(v);
}
export function profileView(data,user) {
  const e=data.deal,submission=data.latest;
  const files=[...new Map([...(submission?.files || []),...data.files].map(f=>[f.id,f])).values()];
  const supplied=k=>submission.answers[k]!==undefined && submission.answers[k]!=='' && (!Array.isArray(submission.answers[k])||submission.answers[k].length);
  const groups=submission?Object.entries(profileGroups).map(([name,keys])=>[name,keys.filter(supplied)]):[];
  const missing=groups.filter(([,keys])=>!keys.length).map(([name])=>name);
  // An answer whose question repeats the section's name shows without it.
  const label=(name,k)=>{const text=fieldDefs[k]?.label||k;return `<dt${text.toLowerCase()===name.toLowerCase()?' class="visually-hidden"':''}>${h(text)}</dt>`;};
  const answers=groups.filter(([,keys])=>keys.length).map(([name,keys])=>`<section><h3>${h(name)}</h3><dl>${keys.map(k=>`<div>${label(name,k)}<dd>${profileValue(k,submission.answers[k])}</dd></div>`).join('')}</dl></section>`).join('');
  return `<div class="sca-layout"><div class="sca-main">${submission?`<div class="panel intake-answers">${answers}${missing.length?`<p class="intake-missing"><b>Not supplied:</b> ${missing.map(h).join(', ')}</p>`:''}</div>`
    :`<div class="panel">${emptyState('No answers yet','They show here once the client submits the form.')}</div>`}</div>
    <div class="sca-side">${filesBox('Uploaded files', files, fileList(files)+deletedFiles(e.client_id,user), uploadForm(e.id,false,'asset'), '', 'intake-files')}</div></div>`;
}


// Weekly update (screen only): one row per item with the date, the name in bold, then status tags.
function weeklyRows(items) {
  const rows = items.map(itemParts), dated = rows.some((r) => r.date);
  return `<ul class="weekly-rows${dated ? '' : ' no-date'}">${rows.map((r) => `<li>${dated ? `<span class="weekly-date">${r.date ? `<time datetime="${h(r.date)}">${h(shortDay(r.date))}</time>` : ''}</span>` : ''}
    <span class="weekly-main multiline"><b>${h(r.title)}</b>${r.rest.map((p) => `<span>${h(p)}</span>`).join('')}</span>
    <span class="weekly-tags">${r.tags.map((t) => `<span class="fact-pill ${h(t.tone)}">${h(t.label)}</span>`).join('')}${r.due ? `<span class="weekly-due">Due ${h(shortDay(r.due))}</span>` : ''}</span></li>`).join('')}</ul>`;
}

// The weekly update card, used for the live preview and for the sample (marked "Sample").
const nothingThisWeek = (sections) => sections.length ? `<p class="weekly-empty"><b>Nothing this week:</b> ${sections.map((s) => h(s.title)).join(', ')}</p>` : '';
function weeklyArticle(report, sample = false) {
  const full = report.sections.filter((s) => s.items.length), empty = report.sections.filter((s) => !s.items.length);
  return `<article class="panel weekly-preview" aria-label="${sample ? 'Sample weekly update' : 'Weekly update preview'}"><header class="weekly-head"><h3>${h(report.client)}${sample ? '<span class="fact-pill">Sample</span>' : ''}</h3><p class="weekly-range"><time datetime="${h(report.start_day)}">${h(shortRange(report.start_day, report.end_day))}</time></p></header>
    ${full.map((s) => `<section><h4>${h(s.title)}</h4>${weeklyRows(s.items)}</section>`).join('')}${nothingThisWeek(empty)}</article>`;
}
// Made-up content for "View a sample weekly update", written in the same item format the real update uses.
const sampleSections = [
  { title: 'Introductions', items: [
    '2026-12-15 · Coastal Eats Group · Dana Ruiz, VP of Operations · Introduction email sent · Introduced the client by email.',
    '2026-12-16 · Coastal Eats Group · Dana Ruiz · Reply received · Referred the team to procurement.',
    '2026-12-18 · Coastal Eats Group · Procurement · Call scheduled · Discovery call booked for Thursday. · Due 2026-12-24'] },
  { title: 'Social media activity', items: ['2026-12-17 · LinkedIn · Product demo post · 1,240 impressions and 18 clicks'] },
  { title: 'Press activity', items: ['2026-12-16 · Hospitality newsletter · Client featured in the weekly issue', '2026-12-19 · Restaurant Tech Summit · Conference panel confirmed for next month · Done'] },
  { title: 'Goals and deliverables', items: [] },
  { title: 'Completed and outcomes', items: [] },
  { title: 'Outstanding work', items: ['Follow up with two operators · No reply yet', 'Send procurement the pilot one-pager'] },
  { title: 'Connection updates', items: [] },
  { title: 'Project milestones', items: [] },
  { title: 'Client notes', items: [] },
  { title: 'Intake and files', items: [] },
];
// A saved version: one line with week, revision, who it went to and the email status; opens to the same rows as the preview.
function savedUpdate(r, zone, downloads) {
  const sections = bodySections(r.body), full = sections.filter((s) => s.items.length), empty = sections.filter((s) => !s.items.length);
  const status = mailStatus(r.status) ? statusChip(r.status) : r.status ? `<span class="mail-status">${h(r.status[0].toUpperCase() + r.status.slice(1))}</span>` : '';
  const content = sections.length
    ? full.map((s) => `<div class="weekly-saved-section"><h5>${h(s.title)}</h5>${weeklyRows(s.items)}</div>`).join('') + nothingThisWeek(empty)
    : `<p class="multiline">${h(r.body)}</p>`;
  return `<details class="weekly-saved-item"><summary class="disclosure"><span class="weekly-chevron">${icon('chevron')}</span><span class="weekly-saved-range">${h(shortRange(r.start_day, r.end_day))}</span>
    <span class="weekly-saved-rev">Revision ${h(r.version)}</span><span class="weekly-saved-to">${r.recipient ? `Sent ${h(formatDate(r.created_at, zone))} to ${h(r.recipient)}` : `Saved ${h(formatDate(r.created_at, zone))}`}</span>${status}</summary>
    <div class="weekly-saved-body">${content}<div class="actions">${downloads('/api/engagements/' + encodeURIComponent(r.engagement_id) + '/reports/' + encodeURIComponent(r.id) + '/', '?version=' + r.version)}</div></div></details>`;
}

export function reportsView(report,clientId,zone) {
  const period=new URLSearchParams({start_day:report.start_day,end_day:report.end_day,revision:report.revision});
  const downloads=(base,suffix='')=>[['pdf','Export PDF'],['xlsx','Export workbook']].map(([fmt,label])=>
    `<a class="button" href="${h(base+fmt+suffix)}" download>${icon('download')}${label}</a>`).join('');
  return `<section class="weekly-update"><h2 class="visually-hidden">Weekly update</h2><div class="weekly-bar"><form class="report-period" data-form="filter">${hidden('tab','reports')}${field('Period starts','start_day',report.start_day,{type:'date',required:true})}
      ${field('Period ends','end_day',report.end_day,{type:'date',required:true})}${btn('Update preview',{type:'submit'})}</form>
      <div class="actions">${downloads('/api/clients/'+encodeURIComponent(clientId)+'/weekly-update/','?'+period)}${report.send?btn('Send to client',{action:'sol-weekly-send',kind:'primary',glyph:'mail',data:`data-client="${h(clientId)}" data-start="${h(report.start_day)}" data-end="${h(report.end_day)}"`}):''}</div></div>
    ${report.send?lastSentLine(report.last_sent,zone):''}
    <details class="panel weekly-example"><summary class="disclosure"><span><b>New to weekly updates?</b> See what a finished one looks like.</span><span class="button"><span class="when-closed">Show sample</span><span class="when-open">Hide sample</span></span></summary>
      <p class="quiet">Made-up example. None of this is your client’s data.</p>
      ${weeklyArticle({client:'Harbor Kitchen',start_day:'2026-12-14',end_day:'2026-12-20',sections:sampleSections},true)}</details>
    ${weeklyArticle(report)}
    ${report.saved.length?`<details class="panel weekly-saved"><summary>Previously saved updates<span class="weekly-saved-count">${report.saved.length}</span></summary><div class="weekly-saved-list">${report.saved.map(r=>savedUpdate(r,zone,downloads)).join('')}</div></details>`:''}</section>`;
}
function detailView(columns, data, owners, user, query, zone) {
  const e = data.deal,
    path = base(e.line, e.id);
  const names = {
    overview: 'Overview',
    activity: 'Activity',
  };
  const selected = Object.hasOwn(names, query.get('tab')) ? query.get('tab') : 'overview';
  // Back goes to the page that opened this deal: Overview or Project management when it came from there, otherwise the board.
  const board = history.state?.workBoard, from = history.state?.clientFrom;
  const origin = typeof from === 'string' && { '/overview': 'Back to Overview', '/projects': 'Back to Project management' }[currentAddress(from.split('?')[0])];
  const destination = origin ? from : typeof board === 'string' && currentAddress(board.split('?')[0]) === base(e.line) ? board : base(e.line);
  // One blue button per tab: on Activity it is "Add activity".
  return `<div class="engagement-page">${link(destination, origin || 'Back to pipelines', 'back', 'back-link')}
    ${pageHead(e.company,(e.title===e.company?lines[e.line].noun:e.title),
      (e.client_id?`<a class="button" href="/clients/${h(e.client_id)}">Client profile</a>`:'')+action('Move stage','ws-stage',e.id)+action('Edit engagement','ws-edit',e.id,'',selected==='overview'?'primary':''),
      {stage:stagePill(e.stage,columns.find(c=>c.id===e.stage)?.name || stages[e.stage])})}
    ${tabs(
      Object.entries(names).map(([key, name]) => [key, name, urlWith(path, query, { tab: key })]),
      selected,
      'Engagement sections'
    )}
    ${{ overview: () => overview(data, owners, user, zone), activity: () => workView(data, owners, zone, false, user) }[selected]()}</div>`;
}

export function operations(data) {
  const names = Object.keys(lines);
  const userAccess = data.users
    .map(
      (u) =>
        `<details><summary><strong>${h(u.name)}</strong><span class="person-role">${u.role === 'admin' ? 'Admin' : 'Member'}</span><small>${u.role === 'admin' ? 'All workspaces' : h(names.filter((k) => u.workspaces.includes(k)).map((k) => lines[k].name).join(', ')) || 'No workspaces'}</small></summary>${
          u.role === 'admin'
            ? '<p>Admins can open every workspace.</p>'
            : form(
                'ws-access',
                `<div class="check-list">${names.map((k) => `<label class="check"><input type="checkbox" name="workspaces" value="${k}" ${u.workspaces.includes(k) ? 'checked' : ''}>${lines[k].name}</label>`).join('')}</div>` +
                  submit('Update access'),
                u.id
              )
        }</details>`
    )
    .join('');
  const sources = data.sources.filter((source)=>source.line==='solutions')
    .map(
      (s) =>
        `<article class="ws-entry"><strong>${h(s.label)}</strong><small>${h(lines[s.line].name)} · ${h(s.owner)} · ${s.active ? 'Active' : 'Disabled'}</small><small>${s.inquiries} inquiries · ${s.in_discussion} in active sales discussions · ${s.signed} signed</small>${s.active ? `<div class="actions">${action('Copy inquiry link', 'ws-source-link', s.id, 'link')}${action('Disable link', 'ws-source-disable', s.id)}</div>` : ''}</article>`
    )
    .join('');
  return `<div class="settings-head"><div><h2>Workspace access</h2><p>Choose which workspaces each person can open.</p></div></div>
    <section class="panel flush admin-list access-list">${userAccess}</section>
    <section class="panel stack inquiry-links"><div class="settings-head"><div><h2>Inbound inquiry links</h2><p>Share a link, and each inquiry becomes a new engagement for its owner.</p></div>${action('Create inquiry link', 'ws-source', '', 'plus')}</div>${sources || '<p class="connection-empty muted">No active inquiry links.</p>'}</section>`;
}
// Settings > Email delivery: how email is sent, then every message with its status.
export function emailDelivery(data, zone) {
  // One line per message with a status chip. Provider IDs move to the hover title; problems keep their detail and form.
  const mailRow = (m) => {
    const problem = ['failed', 'check_delivery'].includes(m.status);
    return `<article class="mail-row"${m.detail && !problem ? ` title="${h(m.detail)}"` : ''}><strong>${h(m.subject)}</strong><small>${h(m.recipient || (m.status === 'cancelled' ? 'No recipient' : 'Waiting for accounting address'))} · <time datetime="${h(m.created_at)}">${h(formatDate(m.created_at, zone, { hour: 'numeric', minute: '2-digit' }))}</time></small><span class="mail-status ${mailTone[m.status] || ''}">${h(mailStatus(m.status))}</span>${cancelButton(m, true)}${
      problem ? `${m.detail ? `<p>${h(m.detail)}</p>` : ''}${form('ws-reconcile', select('After checking delivery', 'decision', choices({ confirmed_sent: 'Confirm sent', retry: 'Retry delivery' })) + submit('Record decision'), m.id)}` : ''}</article>`;
  };
  const shownMail = 20;
  const dispatches = data.mail.length
    ? `<div class="mail-list">${data.mail.slice(0, shownMail).map(mailRow).join('')}</div>${
        data.mail.length > shownMail ? `<details class="mail-more"><summary>Show all ${data.mail.length} messages</summary><div class="mail-list">${data.mail.slice(shownMail).map(mailRow).join('')}</div></details>` : ''}`
    : '';
  const connection = data.demo ? ['Local demo', ''] : data.delivery_provider ? ['Connected', 'green'] : ['Not connected', 'amber'];
  return `<div class="settings-head"><div><h2>Email delivery</h2><p>How the app sends email, and what happened to each message.</p></div></div>
    <section class="panel email-setup"><dl><div><dt>Email sending</dt><dd><span class="fact-pill ${connection[1]}">${connection[0]}</span></dd></div>
      <div><dt>Accounting emails go to</dt><dd>${data.accounting ? h(data.accounting) : '<span class="empty-value">Unassigned</span>'}</dd></div>
      <div><dt>Error alerts</dt><dd><span class="fact-pill ${data.error_alerts ? 'green' : ''}">${data.error_alerts ? 'On' : 'Off'}</span></dd></div></dl>
      ${data.error_alerts
        ? `<div class="test-alert">${btn('Send test alert', { action: 'mail-test-alert' })}<p id="test-alert-result" role="status">Sends one email to the address set in Vercel.</p></div>`
        : '<p class="test-alert-off">Error alerts are off. Set ERROR_ALERT_EMAIL in Vercel, then redeploy.</p>'}</section>
    <section class="panel sent-messages" id="email-delivery"><h3>Sent messages${acceptedInfo}</h3>${dispatches || '<p class="connection-empty muted">No messages yet.</p>'}</section>`;
}
function editForm(e, users, user, context={}) {
  const key = e.id ? 'ws-save' : 'ws-create',
    d = e.details || {};
  return form(
    key,
    hidden('line', e.line) +
      (e.id ? hidden('version', e.version) : hidden('request_id',crypto.randomUUID())+hidden('client_mode',context.client?'existing':'new')) +
      grid(
        (e.id ? '' : context.client?hidden('client_id',context.client.id)+`<div class="chosen-client"><small>Existing client</small><strong>${h(context.client.name)}</strong></div>`:field('Client name', 'company', '', { required: true, max: 180 })) +
          field('Engagement name', 'title', e.title || '', { required: Boolean(e.id), max: 240 }) +
          (user.role === 'admin' ? select(!e.id&&!context.client?'Client owner':'Engagement owner', 'owner_id', users, e.owner_id || context.client?.owner_id || user.id) : '') +
          (!e.id && context.stages?select('Pipeline stage','stage',context.stages.filter(c=>!['signed','dead'].includes(c.id)),'outreach'):'')+
          ['contact', 'contact_email', 'next_action', 'due', ...(e.line==='solutions'?['direction']:[]), 'source', 'source_url', 'pipeline_note']
            .map((k) => formField(k, d))
            .join('')
      ) +
      (!e.id&&!context.client&&user.role==='admin'?'<details class="ws-fold"><summary>Additional client access</summary>'+users.map(u=>`<label class="check"><input type="checkbox" name="member_ids" value="${h(u.id)}">${h(u.name)}</label>`).join('')+'</details>':'')+
      `<details class="ws-fold"${e.line === 'media' ? ' open' : ''}><summary>Commercial terms${e.line === 'media' ? ' and campaign' : ''}</summary>${grid(workspaceKeys[e.line].map((k) => formField(k, d)).join(''))}</details>
    ${e.line==='solutions'?scaEditor(d):''}<details class="ws-fold"><summary>Agreement and billing</summary>${grid(billingKeys.map((k) => formField(k, d)).join(''))}</details>` +
      submit(e.id ? 'Save changes' : 'Create engagement'),
    e.id
  );
}
function stageForm(e, selected = e.stage, columns) {
  if(e.line==='solutions') {
    return form('ws-stage',hidden('version',e.version)+select('Stage','stage',columns,selected)+
      '<div data-stage-terms="signed"'+(selected==='signed'?'':' hidden')+'>'+formField('deal_value',{deal_value:e.details.deal_value??(contractValue(e.details)||undefined)})+
      '<small>Signing adds this client to the delivery boards and emails accounting.</small></div>'+
      '<div data-stage-terms="dead"'+(selected==='dead'?'':' hidden')+'>'+field('Reason for loss (optional)','outcome',e.details.outcome,{max:300})+'</div>'+
      submit('Save stage'),e.id);
  }
  const def=lines[e.line],keys=e.signed_at || def.delivery.includes(e.stage)?def.delivery:[...def.live,'signed','cold','dead'];
  return form(
    'ws-stage',
    hidden('version', e.version) +
      select('Stage', 'stage', options(keys), selected) +
      grid(['first_meeting_day', 'due', 'outcome', 'agreement_url'].map((k) => formField(k, e.details)).join('')) +
      '<small class="quiet">Signing starts accounting handoff. Attach the executed copy under Overview or include its link here.</small>' +
      submit('Save stage'),
    e.id
  );
}
function fileData(file) {
  if (!file || !file.size || file.size > 25 * 1024 * 1024) throw new Error('Choose a file up to 25 MiB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('This file could not be read.'));
    reader.readAsDataURL(file);
  });
}
const splitDetails = (data) => {
  const details = {};
  for (const [k, v] of data)
    if (Object.hasOwn(labels, k)) {
      if (currencyKeys.includes(k) || k === 'fee_percent') {
        if (v !== '') details[k] = currencyKeys.includes(k) ? Math.round(Number(v) * 100) : Number(v);
      } else details[k] = String(v).trim();
    }
  return details;
};
export function workspaceController({
  api,
  navigate,
  render,
  showDialog,
  notify,
  clipboard,
  getUser,
  getZone,
  onIntakeUpload,
}) {
  document.addEventListener('change',event=>{
    const control=event.target;
    // Show which files were picked inside the drop zone.
    if(control.matches('.file-drop input[type=file]')) {
      const note=control.closest('.file-drop').querySelector('[data-file-chosen]'), names=[...control.files].map(f=>f.name);
      note.textContent=names.length?names.join(', '):note.dataset.empty||'Documents, images, video · up to '+fileLimitMiB+' MB each';
      control.closest('.file-drop').classList.toggle('has-files',names.length>0);
      return;
    }
    if(!control.matches('[data-form="ws-stage"] [name="stage"]')) return;
    for(const group of control.form.querySelectorAll('[data-stage-terms]')) group.hidden=group.dataset.stageTerms!==control.value;
  });
  // Ticking a card updates the bulk bar in place, so the board doesn't redraw while choosing.
  const syncBulk=()=>{
    const bar=document.querySelector('[data-bulk-bar]'), board=document.querySelector('.sales-board');
    if(!bar) return;
    bar.hidden=!picked.size;
    board?.classList.toggle('is-picking',picked.size>0);
    for(const label of document.querySelectorAll('[data-bulk-count]')) label.textContent=picked.size+' selected';
    const user=getUser(), cards=[...document.querySelectorAll('.deal-card')].filter(card=>picked.has(card.dataset.deal));
    const canDelete=user?.role==='admin' || (cards.length>0 && cards.every(card=>card.dataset.client && card.dataset.clientOwner===user?.id));
    bar.querySelector('[data-bulk-delete]').hidden=!canDelete;
  };
  document.addEventListener('change',event=>{
    const box=event.target;
    if(!box.matches('[data-pick]')) return;
    if(box.checked) picked.add(box.value); else picked.delete(box.value);
    box.closest('.deal-card')?.classList.toggle('is-picked',box.checked);
    syncBulk();
  });
  // Notes & activity side panel, opened from a card's name. It lives outside the page so a board refresh keeps it open.
  const todayKey=()=>new Intl.DateTimeFormat('en-CA',{timeZone:getZone()}).format(new Date());
  async function openActivity(id, clientId, refresh=false) {
    let drawer=document.getElementById('activity-panel');
    if(refresh && !drawer?.open) return;
    const record=await api('/api/engagements/'+encodeURIComponent(id)), client=clientId||record.deal.client_id;
    const feed=client?await api('/api/clients/'+encodeURIComponent(client)+'/timeline'):{items:[]};
    const {clientFeed}=await import('./solution-ui.mjs');
    if(!drawer) {
      drawer=document.createElement('dialog');
      drawer.className='filter-drawer activity-drawer'; drawer.id='activity-panel'; drawer.setAttribute('aria-labelledby','activity-title');
      document.body.append(drawer);
    }
    const full=client?'/clients/'+encodeURIComponent(client)+'?tab=notes':base(record.deal.line,record.deal.id)+'?tab=activity';
    drawer.dataset.id=id; drawer.dataset.client=client||'';
    drawer.innerHTML=`<div class="filter-drawer-form"><div class="drawer-head"><div class="activity-who"><span class="bp-initials" aria-hidden="true">${h(initials(record.deal.company))}</span><h2 id="activity-title">${h(record.deal.company)}</h2></div>
      <div class="activity-tools"><a class="icon-button" href="${h(full)}" aria-label="Open Notes &amp; activity in full" title="Open in full">${icon('diagonal')}</a><button type="button" class="icon-button" data-action="ws-activity-close" aria-label="Close">${icon('close')}</button></div></div>
      <div class="activity-bar"><h3>Notes &amp; activity</h3>${btn('Add activity',{action:'ws-log',glyph:'plus',kind:'quiet',data:`data-id="${h(id)}"`})}</div>
      <div class="drawer-body">${clientFeed(feed,client,getZone())}${feed.next?`<a class="text-link" href="${h(full)}">${icon('down')}Older activity</a>`:''}</div></div>`;
    // The preview popup closes first, so forms opened from the panel stack above it.
    if(!refresh) document.getElementById('dialog')?.close();
    if(!drawer.open) drawer.showModal();
  }
  document.addEventListener('click',event=>{
    if(event.target.matches?.('dialog.activity-drawer')) event.target.close();
    if(event.target.closest?.('dialog.activity-drawer a[href]')) document.getElementById('activity-panel')?.close();
    if(event.target.closest?.('.deal-preview a[href]')) document.getElementById('dialog')?.close();
  });
  const pickedCards=()=>[...document.querySelectorAll('.deal-card')].filter(card=>picked.has(card.dataset.deal));
  const stageEditor=pipelineEditor({api,showDialog,render,notify});
  const currentKey = () => document.querySelector('[data-engagement-context]')?.dataset.engagementContext || location.pathname.split('/').at(-1);
  const currentDeal = () => api('/api/engagements/' + encodeURIComponent(currentKey()));
  const eligible = async (line) => (await api('/api/workspaces/' + line)).owners;
  const close = () => document.querySelector('#dialog').close();
  const saved = async (message) => {
    close();
    await render();
    notify(message);
  };
async function uploadFiles(f,values,external) {
    const files=values.getAll('file'), key=f.dataset.id, input=f.querySelector('input[type=file]');
    const endpoint='/api/'+(external?'onboard':'engagements')+'/'+encodeURIComponent(key)+'/files';
    const refused=files.find(file=>blockedFileName(file.name));
    if(refused) throw new Error(refused.name+' · '+blockedFileMessage);
    for(let index=0;index<files.length;index++) {
      const file=files[index];
      try {
        if (!file.size || file.size>fileLimitMiB*1024*1024) throw new Error('Choose a file up to '+fileLimitMiB+' MiB.');
        const meta={purpose:values.get('purpose'),name:file.name};
        let result;
        if (file.size<=uploadPartBytes) result=await api(endpoint,'POST',{...meta,data:await fileData(file)});
        else {
          const upload_id=crypto.randomUUID();
          for (let offset=0; offset<file.size; offset+=uploadPartBytes) {
            result=await api(endpoint,'POST',{...meta,upload_id,part:offset/uploadPartBytes,size:file.size,
              data:await fileData(file.slice(offset,offset+uploadPartBytes))});
          }
        }
        if(external) {
          const list=onIntakeUpload(key,result);
          const container=document.getElementById('intake-files');
          if(container && list) { container.innerHTML=fileList(list,false); container.closest('.file-box')?.querySelector('.file-count')?.replaceWith(document.createRange().createContextualFragment(fileCount(list))); }
        }
      } catch(error) {
        const remaining=new DataTransfer();
        for(const next of files.slice(index)) remaining.items.add(next);
        input.files=remaining.files;
        throw new Error((index?index+' file(s) uploaded. ':'')+file.name+' · '+error.message);
      }
    }
    f.reset();
    const message=files.length===1?'File uploaded.':files.length+' files uploaded.';
    if(external) notify(message); else await saved(message);
  }
  const targetForm = () =>
    form(
      'ws-target-list',
      field('Campaign', 'campaign', '', { required: true, max: 180 }) +
        field('Research source', 'source', '', { required: true, max: 180 }) +
        field('Target companies', 'companies', '', {
          type: 'textarea',
          required: true,
          max: 18000,
          hint: 'Enter one company per line, up to 100.',
        }) +
        submit('Add campaign targets')
    );
  async function engagementForm(clientId) {
    const [board,info]=await Promise.all([api('/api/workspaces/solutions'),clientId?api('/api/clients/'+encodeURIComponent(clientId)):null]);
    const owners=info?info.owners:board.owners;
    const previous=info?.engagement_id?await api('/api/engagements/'+encodeURIComponent(info.engagement_id)):null;
    const details={contact:previous?.latest?.answers?.contact_name || previous?.deal.details.contact || '',
      contact_email:previous?.latest?.answers?.contact_email || previous?.deal.details.contact_email || ''};
    showDialog(info?'New engagement for '+info.client.name:'New client and engagement',editForm({line:'solutions',details},owners,getUser(),{client:info?.client,stages:board.stages}));
  }
  let clientSearch=0;
  async function clientMatches(query,list) {
    if(!list) return;
    const sequence=++clientSearch;
    const data=await api('/api/clients?limit=20&q='+encodeURIComponent(query));
    if(sequence!==clientSearch||!list.isConnected) return;
    list.innerHTML=data.items.map(c=>`<button type="button" data-action="ws-use-client" data-id="${h(c.id)}"><strong>${h(c.name)}</strong><small>${h(c.owner_name)}</small>${icon('chevron')}</button>`).join('')||'<p>No matching clients.</p>';
    if(data.next_offset!=null) list.insertAdjacentHTML('beforeend','<small>Type more of the client name to narrow these results.</small>');
  }
  let searchTimer;
  document.addEventListener('input',e=>{
    if(!e.target.matches('[data-form="ws-client-search"] [name="q"]')) return;
    const field=e.target,list=field.form.querySelector('.client-match-list');clientSearch++;
    clearTimeout(searchTimer);searchTimer=setTimeout(()=>clientMatches(field.value.trim(),list).catch(err=>notify(err.message)),140);
  });
  async function page(path, q) {
    if (path.startsWith('/inquire/')) {
      const key = path.split('/').at(-1),
        info = await api('/api/inquire/' + encodeURIComponent(key));
      const request = history.state?.inquiryKey || crypto.randomUUID();
      history.replaceState({ ...history.state, inquiryKey: request }, '');
      return `<div class="form-page narrow">${brand()}${hero(info.label,"",{eyebrow:"Branded "+lines[info.line].name})}${history.state?.inquirySent ? panel('Inquiry received', '<p>The team will follow up using the email you provided.</p>') : panel('Contact the team', form('ws-inquiry', hidden('request_id', request) + field('Company', 'company', '', { required: true, max: 180 }) + field('Your name', 'name', '', { required: true, max: 150 }) + field('Email', 'email', '', { type: 'email', required: true, max: 254 }) + field('What would you like to discuss?', 'message', '', { type: 'textarea', required: true, max: 2500 }) + submit('Send inquiry'), key))}</div>`;
    }
    const allowed = (await api('/api/workspaces')).lines;
    const onBoard = path === pipelinesPath || path.startsWith(pipelinesPath + '/');
    const [line, key] = onBoard ? ['solutions', path.slice(pipelinesPath.length + 1)] : path.split('/').slice(2);
    if (line==='media' || line==='capital') return unavailable(line);
    if (!allowed.length)
      return panel(
        'Business workspaces',
        emptyState(
          'No workspace assigned.',
          'An admin can give you access in Settings.'
        )
      );
    if (!line) {
      navigate(base(allowed.includes('solutions') ? 'solutions' : allowed[0]), { replace: true });
      return '';
    }
    if (line!=='solutions') throw new Error('Workspace not found.');
    const [board, detail] = await Promise.all([
      api('/api/workspaces/solutions'), key ? api('/api/engagements/'+encodeURIComponent(key)) : null,
    ]);
    if (detail && detail.deal.line !== line) throw new Error('This engagement belongs to another workspace.');
    if (detail?.deal.client_id && (detail.deal.signed_at || lines.solutions.delivery.includes(detail.deal.stage))) {
      const tab = {overview:'account',profile:'intake',research:'map',reports:'reports',activity:'notes'}[q.get('tab')] || 'intake';
      navigate('/clients/'+detail.deal.client_id+'?tab='+tab+'&engagement='+detail.deal.id,{replace:true});
      return '';
    }
    return detail ? detailView(board.stages, detail, board.owners, getUser(), q, getZone()) : boardView(board,q,getUser()?.role==='admin');
  }
  const boardTools = boardFilterController({ navigate });
  const actions = {
    ...stageEditor.actions,
    ...boardTools.actions,
    'sca-add-rule':b=>{const list=b.closest('details').querySelector('.sca-fees');list.insertAdjacentHTML('beforeend',feeRow());list.lastElementChild.querySelector('select').focus();},
    'sca-remove-rule':b=>b.closest('.sca-fee-row').remove(),
    'ws-remove-column':async b=>{
      const {stages:columns,deals}=await api('/api/workspaces/solutions');
      const key=b.dataset.id,stage=columns.find(c=>c.id===key),remaining=deals.filter(d=>d.stage===key).length;
      if(!stage) throw new Error('Reopen the stage editor.');
      showDialog('Delete '+stage.name,form('ws-delete-column',`<p>${remaining?`${remaining} engagement${remaining===1?'':'s'} will move to the stage you select.`:'This stage is empty.'}</p>`+
        (remaining?select('Move engagements to','destination',columns.filter(c=>c.id!==key && !['signed','dead'].includes(c.id))):'')+submit('Delete stage'),key));
    },
    'ws-preview': async b=>{
      const card=b.closest('.deal-card'), stageName=card?.closest('[data-ws-stage]')?.querySelector('h2')?.textContent;
      const record=await api('/api/engagements/'+encodeURIComponent(b.dataset.id));
      showDialog(record.deal.company,previewView(record,stageName,todayKey()),{glyph:'building'});
    },
    'ws-activity': async b=>openActivity(b.dataset.id,b.dataset.client),
    'ws-activity-close': ()=>document.getElementById('activity-panel')?.close(),
    'ws-bulk-clear': ()=>{
      picked.clear();
      for(const box of document.querySelectorAll('[data-pick]:checked')) { box.checked=false; box.closest('.deal-card')?.classList.remove('is-picked'); }
      syncBulk();
    },
    'ws-bulk-edit': ()=>{
      const drawer=document.getElementById('bulk-edit');
      if(!drawer || !picked.size) return;
      drawer.querySelector('form').reset();
      drawer.showModal();
      drawer.querySelector('[data-field-search]')?.focus();
    },
    'ws-bulk-close': ()=>document.getElementById('bulk-edit')?.close(),
    'ws-bulk-delete': ()=>{
      const clients=new Map(pickedCards().filter(card=>card.dataset.client).map(card=>[card.dataset.client,card.dataset.company]));
      if(!clients.size) throw new Error('These engagements have no client to delete.');
      const names=[...clients.values()];
      showDialog(clients.size===1?'Delete client':'Delete '+clients.size+' clients',form('ws-bulk-delete',
        `<div class="delete-warning"><strong>Delete ${clients.size===1?h(names[0]):clients.size+' clients'}?</strong>
        ${clients.size>1?`<ul class="bulk-delete-list">${names.map(name=>`<li>${h(name)}</li>`).join('')}</ul>`:''}
        <p>This removes ${clients.size===1?'the client':'each client'} from the Client Portal, the pipeline and every project board, and turns off their intake link. Use it for clients created by mistake.</p>
        <p>Their records are kept, so an admin can restore ${clients.size===1?'it':'them'} from Settings, under Recently deleted.</p></div>`
        +hidden('clients',[...clients.keys()].join(','))
        +field('Type DELETE to confirm','confirm','',{required:true,max:10,autocomplete:'off',placeholder:'DELETE'})
        +`<div class="actions">${btn(clients.size===1?'Delete client':'Delete '+clients.size+' clients',{kind:'danger',type:'submit'})}${btn('Cancel',{action:'close-dialog'})}</div>`));
    },
    'ws-fold': async b=>{
      const folded=savedStages(foldKey), opened=savedStages(openKey), key=b.dataset.id, keyboard=b.matches(':focus-visible');
      if(b.getAttribute('aria-expanded')==='false') { folded.delete(key); if('none' in b.dataset) opened.add(key); }
      else { opened.delete(key); if(!('none' in b.dataset)) folded.add(key); }
      localStorage.setItem(foldKey,JSON.stringify([...folded]));
      localStorage.setItem(openKey,JSON.stringify([...opened]));
      await render();
      if(keyboard) document.querySelector(`[data-ws-stage="${CSS.escape(key)}"] .column-fold`)?.focus();
    },
    'ws-log': async b=>{
      const record=await api('/api/engagements/'+encodeURIComponent(b.dataset.id));
      showDialog('Add activity · '+record.deal.company,workView(record,await eligible(record.deal.line),getZone(),true));
    },
    'ws-followup': async b=>{
      const {deal}=await api('/api/engagements/'+encodeURIComponent(b.dataset.id));
      showDialog('Follow-up date · '+deal.company,form('ws-followup',hidden('version',deal.version)+
        field(labels.due,'due',deal.details.due||'',{type:'date'})+'<p class="quiet">Leave it empty to clear the date.</p>'+submit('Save date'),deal.id));
    },
    'ws-density': async () => { localStorage.setItem('branded-card-density',localStorage.getItem('branded-card-density')==='compact'?'comfortable':'compact'); await render(); },
    'ws-history': async () => {
      const { deal } = await currentDeal();
      showDialog(
        'Record existing agreement',
        form(
          'ws-history',
          hidden('version', deal.version) +
            field('Original signature date', 'signed_day', '', { type: 'date', required: true }) +
            formField('agreement_url', deal.details) +
            '<label class="check"><input type="checkbox" name="notify_accounting"> Send this existing agreement to accounting</label>' +
            submit('Record agreement'),
          deal.id
        )
      );
    },
    'ws-new': async b=>{
      if(b.dataset.client) return engagementForm(b.dataset.client);
      showDialog('New engagement',`<div class="engagement-choices"><h3>Who is this engagement for?</h3>
        ${action('Existing client','ws-existing-client','','clients')}${action('New client','ws-new-client','','plus')}</div>`);
    },
    'ws-new-client':()=>engagementForm(),
    'ws-existing-client':async()=>{
      showDialog('Choose an existing client',form('ws-client-search',field('Search clients','q','',{type:'search',placeholder:'Client name',max:180})+'<div class="client-match-list" aria-live="polite"></div>'+submit('Search')));
      await clientMatches('',document.querySelector('.client-match-list'));
    },
    'ws-use-client':b=>engagementForm(b.dataset.id),
    // The Overview's "Add next step" passes the deal and the field to start in; the deal page passes neither.
    'ws-edit': async b => {
      const { deal } = await (b.dataset.focus?api('/api/engagements/'+encodeURIComponent(b.dataset.id)):currentDeal());
      const account=location.pathname.startsWith('/clients/');
      showDialog(account?'Edit agreement and billing':'Edit engagement',editForm(deal,await eligible(deal.line),getUser()));
      if(account) for(const group of document.querySelectorAll('#dialog .ws-fold')) group.open=true;
      if(b.dataset.focus) document.querySelector(`#dialog [name="${CSS.escape(b.dataset.focus)}"]`)?.focus();
    },
    'ws-stage': async () => {const [record,board]=await Promise.all([currentDeal(),api('/api/workspaces/solutions')]);showDialog('Move stage',stageForm(record.deal,record.deal.stage,board.stages));},
    'ws-targets': () => showDialog('Add campaign targets', targetForm()),
    'ws-item': async (b) => {
      const record=b.dataset.engagement?await api('/api/engagements/'+encodeURIComponent(b.dataset.engagement)):await currentDeal(),
        w = record.work.find((x) => x.id === b.dataset.id);
      if (!w) throw new Error('Refresh to see the latest activity.');
      showDialog(
        'Update outcome',
        form(
          'ws-outcome',
          hidden('engagement_id',record.deal.id)+hidden('previous_at', w.recorded_at) +
            select('Status', 'status', choices(statuses), w.status) +
            select(
              'Responsible owner',
              'owner_id',
              (await eligible(record.deal.line)).filter(
                (u) => u.admin || u.id === record.deal.owner_id || record.team.includes(u.id)
              ),
              w.owner_id || record.deal.owner_id
            ) +
            field('Due date', 'due', w.due, { type: 'date' }) +
            field('Details or outcome', 'notes', w.notes, { type: 'textarea', max: 5000 }) +
            submit('Save outcome'),
          w.id
        )
      );
    },
    'ws-source': async () => {
      const { users } = await api('/api/admin/operations');
      showDialog(
        'Create inquiry link',
        form(
          'ws-source',
          select(
            'Business line',
            'line',
            [{id:'solutions', name:'Solutions'}]
          ) +
            field('Public form title / source', 'label', '', { required: true, max: 180 }) +
            select(
              'Assigned owner',
              'owner_id',
              users.filter((u) => u.enabled)
            ) +
            submit('Create link')
        )
      );
    },
    'mail-test-alert': async () => {
      let message;
      try {
        const { status } = await api('/api/admin/test-alert', 'POST', {});
        message = status === 'accepted' ? 'Accepted for sending. Check the inbox, and spam if it isn’t there.'
          : status === 'queued' ? 'Queued. It goes out with the next email run.' : 'Not sent. See the message below for the reason.';
        await render();
      } catch (error) {
        if (error.code === 401) throw error;
        message = error.message;
      }
      const line = document.querySelector('#test-alert-result');
      if (line) line.textContent = message; else notify(message);
    },
    'mail-cancel': (b) =>
      showDialog(
        'Cancel this email?',
        form(
          'mail-cancel',
          `<p><strong>${h(b.dataset.subject)}</strong></p><p>It will never be sent, even if the address is set later. The Audit log records that you cancelled it.</p>` +
            submit('Cancel email'),
          b.dataset.id
        )
      ),
    'ws-source-link': (b) => clipboard(location.origin + '/inquire/' + b.dataset.id, 'Inquiry link copied.'),
    'ws-source-disable': (b) =>
      showDialog(
        'Disable inquiry link',
        form(
          'ws-disable-source',
          '<p>Visitors using this link will see that it is unavailable.</p>' + submit('Disable link'),
          b.dataset.id
        )
      ),
  };
  const forms = {
    ...stageEditor.forms,
    ...boardTools.forms,
    async 'ws-delete-column'(f,v) {await api('/api/workspaces/solutions/stages/'+f.dataset.id,'DELETE',Object.fromEntries(v));await saved('Stage deleted.');},
    async 'ws-history'(f, v) {
      await api('/api/engagements/' + f.dataset.id + '/existing-agreement', 'POST', {
        version: Number(v.get('version')),
        signed_day: v.get('signed_day'),
        agreement_url: v.get('agreement_url'),
        notify_accounting: v.has('notify_accounting'),
      });
      await saved('Existing agreement recorded.');
    },
    async 'ws-client-search'(f,v){await clientMatches(v.get('q').trim(),f.querySelector('.client-match-list'));},
    async 'ws-create'(f, v) {
      const d = { details:{...splitDetails(v),sca:readSca(f)},client_mode:v.get('client_mode'),request_id:v.get('request_id'),stage:v.get('stage')||'outreach' };
      if(v.get('client_id')) d.client_id=v.get('client_id'); else {d.company=v.get('company');d.member_ids=v.getAll('member_ids');}
      for (const k of ['title', 'owner_id']) if (v.get(k)) d[k] = v.get(k);
      const line = v.get('line'),
        r = await api('/api/workspaces/' + line + '/engagements', 'POST', d);
      navigate(base(line, r.id));
      notify('Engagement created.');
    },
    async 'ws-save'(f, v) {
      const data = {
        title: v.get('title'),
        version: Number(v.get('version')),
        details: {...splitDetails(v),...(v.has('sca_status')?{sca:readSca(f)}:{})},
        clear: [...currencyKeys, 'fee_percent'].filter((k) => v.has(k) && v.get(k) === ''),
      };
      if (v.has('owner_id')) data.owner_id = v.get('owner_id');
      await api('/api/engagements/' + f.dataset.id, 'PATCH', data);
      await saved('Engagement saved.');
    },
    async 'ws-stage'(f, v) {
      if(f.querySelector('[data-stage-terms]')) {
        if(v.get('stage')!=='signed') v.delete('deal_value');
        else if(!v.get('deal_value')) throw new Error('Enter the signed contract value in USD. Enter 0 for an agreement without a guaranteed cash fee.');
        if(v.get('stage')!=='dead') v.delete('outcome');
      }
      await api('/api/engagements/' + f.dataset.id, 'PATCH', {
        stage: v.get('stage'),
        version: Number(v.get('version')),
        details: splitDetails(v),
      });
      await saved('Stage updated.');
    },
    // Each engagement saves on its own, so one that changed meanwhile or isn't allowed doesn't stop the rest.
    async 'ws-bulk-edit'(f, v) {
      const change={}, details={};
      if(v.get('stage')) change.stage=v.get('stage');
      if(v.get('owner_id')) change.owner_id=v.get('owner_id');
      if(String(v.get('source')||'').trim()) details.source=String(v.get('source')).trim();
      if(v.get('direction')) details.direction=v.get('direction')==='none'?'':v.get('direction');
      if(v.has('clear_due')) details.due=''; else if(v.get('due')) details.due=v.get('due');
      if(Object.keys(details).length) change.details=details;
      if(!Object.keys(change).length) throw new Error('Choose at least one field to change.');
      const cards=pickedCards(), failed=[];
      for(const card of cards) {
        try {
          const body={version:Number(card.dataset.version),...change};
          if(body.stage===card.dataset.stage) delete body.stage;
          if(Object.keys(body).length>1) await api('/api/engagements/'+encodeURIComponent(card.dataset.deal),'PATCH',body);
          picked.delete(card.dataset.deal);
        } catch(error) { failed.push(card.dataset.company+': '+error.message); }
      }
      document.getElementById('bulk-edit')?.close();
      await render();
      const done=cards.length-failed.length;
      notify(failed.length?`${done} of ${cards.length} saved. Not saved: ${failed.join(' · ')}`:done===1?'1 engagement updated.':done+' engagements updated.');
    },
    async 'ws-bulk-delete'(f, v) {
      if(String(v.get('confirm')).trim()!=='DELETE') throw new Error('Type DELETE in capital letters to confirm.');
      const ids=String(v.get('clients')).split(',').filter(Boolean), failed=[];
      for(const key of ids) {
        try { await api('/api/clients/'+encodeURIComponent(key),'DELETE',{confirm:'DELETE'}); }
        catch(error) { failed.push(error.message); }
      }
      picked.clear();
      await saved(failed.length?`${ids.length-failed.length} of ${ids.length} deleted. ${failed[0]}`:ids.length===1?'Client deleted.':ids.length+' clients deleted.');
    },
    async 'ws-followup'(f, v) {
      const due=v.get('due');
      await api('/api/engagements/'+encodeURIComponent(f.dataset.id),'PATCH',{version:Number(v.get('version')),details:{due:due||''}});
      await saved(due?'Follow-up date saved.':'Follow-up date cleared.');
    },
    async 'ws-team'(f, v) {
      await api('/api/engagements/' + f.dataset.id + '/team', 'PUT', { users: v.getAll('users') });
      await saved('Team updated.');
    },
    async 'ws-work'(f, v) {
      const d = Object.fromEntries([...v].filter(([, v]) => v !== ''));
      await api('/api/engagements/' + f.dataset.id + '/work', 'POST', d);
      await saved('Activity added.');
      const panel=document.getElementById('activity-panel');
      if(panel?.open) await openActivity(panel.dataset.id,panel.dataset.client,true);
    },
    async 'ws-outcome'(f, v) {
      const {engagement_id,...changes}=Object.fromEntries(v);
      await api('/api/engagements/'+encodeURIComponent(engagement_id)+'/work/'+f.dataset.id,'PATCH',changes);
      await saved('Outcome recorded.');
      const panel=document.getElementById('activity-panel');
      if(panel?.open) await openActivity(panel.dataset.id,panel.dataset.client,true);
    },
    'ws-file': (f,v)=>uploadFiles(f,v,false),
    'ws-intake-file': (f,v)=>uploadFiles(f,v,true),
    async 'ws-target-list'(f, v) {
      const r = await api('/api/workspaces/media/targets', 'POST', {
        campaign: v.get('campaign'),
        source: v.get('source'),
        targets: String(v.get('companies'))
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((company) => ({ company })),
      });
      await saved(`${r.added} targets added. ${r.skipped} already in this campaign.`);
    },
    async 'ws-pitch'(f, v) {
      await api('/api/podcast/' + f.dataset.id, 'PATCH', Object.fromEntries(v));
      await saved('Pitch updated.');
    },
    async 'ws-inquiry'(f, v) {
      await api('/api/inquire/' + f.dataset.id, 'POST', Object.fromEntries(v));
      history.replaceState({ ...history.state, inquirySent: true }, '');
      await render();
    },
    async 'ws-source'(f, v) {
      const result = await api('/api/admin/inquiry-sources', 'POST', Object.fromEntries(v));
      await saved('Inquiry link created.');
      await clipboard(location.origin + result.path, 'Inquiry link copied.');
    },
    async 'ws-disable-source'(f) {
      await api('/api/admin/inquiry-sources/' + f.dataset.id + '/disable', 'POST');
      await saved('Inquiry link disabled.');
    },
    async 'ws-access'(f, v) {
      await api('/api/admin/accounts/' + f.dataset.id + '/workspaces', 'PUT', {
        workspaces: v.getAll('workspaces'),
      });
      await saved('Workspace assignments updated.');
    },
    async 'mail-cancel'(f) {
      await api('/api/admin/dispatches/' + encodeURIComponent(f.dataset.id) + '/cancel', 'POST', {});
      await saved('Email cancelled. It won’t be sent.');
    },
    async 'ws-reconcile'(f, v) {
      await api('/api/admin/dispatches/' + f.dataset.id, 'POST', Object.fromEntries(v));
      await saved('Delivery decision saved.');
    },
    async 'ws-match'(f, v) {
      await api('/api/admin/media-matches/' + f.dataset.id, 'POST', Object.fromEntries(v));
      await saved('Mail match resolved.');
    },
  };
  let dragged, dropTarget;
  function clearTarget() { dropTarget?.classList.remove('drop-ready'); dropTarget=null; }
  document.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.deal-card');
    if (card) {
      dragged = card;
      card.classList.add('is-lifted');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.dataset.deal);
    }
  });
  document.addEventListener('dragover', (e) => {
    const column=e.target.closest('[data-ws-stage]');
    if (column!==dropTarget) clearTarget();
    if (dragged && column && column.dataset.wsStage!==dragged.dataset.stage) {
      e.preventDefault(); dropTarget=column; column.classList.add('drop-ready');
    }
  });
  document.addEventListener('dragend', () => {
    document.querySelector('.deal-card.is-lifted')?.classList.remove('is-lifted');
    dragged = null;
    clearTarget();
  });
  async function dropCard(card,stage) {
    card?.classList.remove('is-lifted');
    dragged = null;
    clearTarget();
    if (!card || !stage) return;
    if (stage === card.dataset.stage) return;
    try {
      if (stage === 'signed' || stage === 'dead' || stage === 'first_meeting_scheduled') {
        const { deal } = await api('/api/engagements/' + card.dataset.deal);
        showDialog(stage === 'signed' ? 'Record signed agreement' : stage==='dead'?'Record loss':'Schedule first meeting', stageForm(deal, stage,(await api('/api/workspaces/solutions')).stages));
        return;
      }
      const leavingWon = card.dataset.stage === 'signed';
      await api('/api/engagements/' + card.dataset.deal, 'PATCH', {
        stage,
        version: Number(card.dataset.version),
      });
      await render();
      notify(leavingWon ? card.dataset.company + ' moved out of Won and off the project boards. Their milestones, files and intake are kept.' : 'Stage updated.');
    } catch (err) {
      notify(err.message);
    }
}
  document.addEventListener('drop',e=>{
    if(!dragged) return;
    e.preventDefault();
    dropCard(dragged,e.target.closest('[data-ws-stage]')?.dataset.wsStage);
  });
  let touch, timer, suppressClick=false;
  const cancelTouch=()=>{clearTimeout(timer);touch?.card.classList.remove('is-lifted');touch=null;clearTarget();};
  document.addEventListener('touchstart',e=>{
    cancelTouch();
    const card=e.target.closest('.deal-card');
    if(!card || e.touches.length!==1) return;
    const pt=e.touches[0];
    touch={card,x:pt.clientX,y:pt.clientY,active:false};
    timer=setTimeout(()=>{if(touch){touch.active=true;card.classList.add('is-lifted');}},320);
  },{passive:true});
  document.addEventListener('touchmove',e=>{
    if(!touch) return;
    const pt=e.touches[0];
    if(!touch.active){if(Math.hypot(pt.clientX-touch.x,pt.clientY-touch.y)>9) cancelTouch();return;}
    e.preventDefault();
    const board=touch.card.closest('.deal-board'),box=board.getBoundingClientRect();
    if(pt.clientX<box.left+50) board.scrollLeft-=32;
    if(pt.clientX>box.right-50) board.scrollLeft+=32;
    const column=document.elementFromPoint(pt.clientX,pt.clientY)?.closest('[data-ws-stage]');
    clearTarget();
    if(column && column.dataset.wsStage!==touch.card.dataset.stage){dropTarget=column;column.classList.add('drop-ready');}
  },{passive:false});
  document.addEventListener('touchend',e=>{
    if(touch?.active){
      e.preventDefault();suppressClick=true;setTimeout(()=>{suppressClick=false;},350);
      const pt=e.changedTouches[0],stage=document.elementFromPoint(pt.clientX,pt.clientY)?.closest('[data-ws-stage]')?.dataset.wsStage;
      dropCard(touch.card,stage);
    }
    cancelTouch();
  },{passive:false});
  document.addEventListener('touchcancel',cancelTouch);
  document.addEventListener('contextmenu',e=>{if(touch?.active && touch.card.contains(e.target)) e.preventDefault();});
  document.addEventListener('click',e=>{if(suppressClick && e.target.closest('.deal-card')){e.preventDefault();e.stopImmediatePropagation();}},true);
  return { actions, forms, page };
}
