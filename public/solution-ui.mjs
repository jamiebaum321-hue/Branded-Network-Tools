import { currentAddress, engagementPath, pipelinesPath } from './addresses.mjs';
import { projectController } from './project-views.mjs';
import { btn, emptyState, field, formatDate, h, hidden, icon, initials, link, moreMenu, outboundLink, pageHead, select, stageDot } from './ui.mjs';
import { lines, stages, statuses as workStatuses } from './business-lines.mjs';
import { clientForm } from './views.mjs';
import { overview, profileView, reportsView, workView } from './workspace.mjs';
import { intakeDraft } from './email-brand.mjs';
import { intakePreview, wireIntakePreview } from './intake-preview.mjs';
import { emailsView, lastSentLine } from './email-status.mjs';
import { departments, groupInfo, groups, healthStates, introKinds, introOrigins, relationshipStages, reportChoices } from './solution-model.mjs';

const choices = (values) => Object.entries(values).map(([id,name])=>({id,name}));
const primary = (label) => btn(label,{type:'submit',kind:'primary'});
const action = (label,name,attrs='',glyph='') => btn(label,{action:name,data:attrs,glyph});
const form = (name,body) => '<form class="stack" data-form="'+name+'">'+body+'</form>';
const panel = (name,body) => '<section class="panel stack"><h2>'+h(name)+'</h2>'+body+'</section>';
const clientUrl = (id,tab) => '/clients/'+encodeURIComponent(id)+(tab?'?tab='+tab:'');
// The open tab already names the page, so its heading is only for screen readers.
const tabTitle = (title) => `<h2 class="visually-hidden">${h(title)}</h2>`;
const backPages = {[pipelinesPath]:'Back to Pipelines','/overview':'Back to Overview','/projects':'Back to Project management'};
const backLink = () => {
  const from = history.state?.clientFrom, label = typeof from === 'string' && backPages[currentAddress(from.split('?')[0])];
  return label ? link(from,label,'back','back-link') : link('/clients','Client Portal','back','back-link');
};
const sourceLink = (client,source) => {
  if (source.type==='file') return `<a class="text-link" href="/api/files/${encodeURIComponent(source.id)}" target="_blank" rel="noopener">${h(source.label)}</a>`;
  if (source.type==='intake') return link(clientUrl(client)+'/submissions/'+encodeURIComponent(source.id),source.label,'intake');
  if (source.type==='research') return link('/pipeline/suggestions/'+encodeURIComponent(source.id),source.label,'shortlist');
  if (source.type==='card') return link('/pipeline/cards/'+encodeURIComponent(source.id),source.label,'network');
  return h(source.label);
};
// Map zoom is kept for the browser tab, so it stays put while moving between clients and tabs.
export const zoomSteps=[0.5,0.67,0.8,0.9,1,1.1,1.25,1.5];
export function mapZoom() { const value=Number(sessionStorage.getItem('map-zoom')); return zoomSteps.includes(value)?value:1; }
// A category shows its first few connections. Which ones are opened is remembered until the page is reloaded, so saving a
// connection doesn't close them again.
const mapLimit=5, openedBranches=new Set();
const moreLabel=(open,extra)=>open?'Show fewer':'Show '+extra+' more';
export function toggleBranch(button) {
  const key=button.dataset.branch, open=!openedBranches.has(key);
  if(open) openedBranches.add(key); else openedBranches.delete(key);
  const items=[...button.closest('.map-branch').querySelectorAll('.map-item:not(.map-toggle)')].slice(mapLimit);
  for(const item of items) item.hidden=!open;
  button.setAttribute('aria-expanded',String(open));
  button.textContent=moreLabel(open,items.length);
}
export function mapView(data,query,canDelete) {
  const id=data.client.id,health=query.get('health')||'',sort=query.get('sort')||'latest',since=query.get('since')||'',until=query.get('until')||'';
  const visible=data.connections.filter(n=>{
    const date=n.added_at?.slice(0,10)||'';
    return (!health||n.health===health)&&(!since||date>=since)&&(!until||(date && date<=until));
  }).sort((a,b)=>sort==='name'?(a.company||a.person).localeCompare(b.company||b.person):
    (sort==='oldest'?1:-1)*(a.added_at||'').localeCompare(b.added_at||'')||a.key.localeCompare(b.key));
  const filtered=health||since||until||sort!=='latest';
  if(!data.connections.length) return `${tabTitle('Introduction map')}<section class="panel tab-empty">${emptyState('No connections yet','Add the companies and people this client should meet. They will show here as a map.')}
    ${btn('Add connection',{action:'sol-connection',glyph:'plus',kind:'primary'})}</section>`;
  return `${tabTitle('Introduction map')}<div class="tab-bar map-toolbar"><details class="map-filter"><summary>${icon('settings')}Filter${filtered?' · Active':''}</summary>
    <form class="stack" data-form="filter">${hidden('tab','map')}${select('Relationship health','health',choices(healthStates),health,'All connections')}
    ${select('Sort by','sort',[{id:'latest',name:'Latest added'},{id:'oldest',name:'Oldest added'},{id:'name',name:'Name A–Z'}],sort)}
    ${field('Added from','since',since,{type:'date'})}${field('Added through','until',until,{type:'date'})}<div class="actions">${primary('Apply filters')}${link(clientUrl(id,'map'),'Reset')}</div></form></details>${btn('Add connection',{action:'sol-connection',glyph:'plus',kind:'primary'})}</div>
    <section class="relationship-map" aria-label="Client introduction map">
      <div class="map-zoom" role="group" aria-label="Map zoom">${btn('',{action:'map-zoom',data:'data-step="-1" aria-label="Zoom out" title="Zoom out"',glyph:'minus'})}
        <button type="button" class="button map-zoom-level" data-action="map-zoom" data-step="0" title="Reset zoom">${Math.round(mapZoom()*100)}%</button>${btn('',{action:'map-zoom',data:'data-step="1" aria-label="Zoom in" title="Zoom in"',glyph:'plus'})}</div>
      <div class="map-viewport"><div class="map-canvas" data-zoom="${mapZoom()}"><div class="map-root">${icon('network')}<strong>${h(data.client.name)}</strong><span>${data.connections.length} ${data.connections.length===1?'connection':'connections'}</span></div>
      <div class="map-branches">${Object.entries(groups).map(([key,label])=>{
        const children=visible.filter((node)=>node.category===key), tip='map-tip-'+key, branch=id+':'+key, open=openedBranches.has(branch), extra=children.length-mapLimit;
        return `<section class="map-branch"><header><h2>${h(label)}</h2>
          <span class="map-info"><button type="button" class="map-info-button" aria-label="About ${h(label)}" aria-describedby="${tip}">${icon('info')}</button><span class="map-tooltip" role="tooltip" id="${tip}">${h(groupInfo[key])}</span></span>
          <span class="map-count">${children.length}</span></header>
          ${children.map((node,i)=>{const name=node.company || node.person;
            return `<div class="map-item"${i>=mapLimit&&!open?' hidden':''}><button type="button" class="map-node" data-action="sol-connection" data-key="${h(node.key)}" data-menu="connection" data-name="${h(name)}"${canDelete?' data-can-delete="1"':''}
            title="Open ${h(name)}. Right-click for more options."><span class="node-title">${h(name)}${icon('chevron')}</span>
          ${node.company && (node.contact_name||node.person)?`<span>${h(node.contact_name||node.person)}${node.title?' · '+h(node.title):''}</span>`:''}<span class="node-state"><i class="health-dot health-${h(node.health)}"></i>${h(healthStates[node.health])} · ${h(relationshipStages[node.stage])}</span>
          ${node.unanswered?'<small>Awaiting reply</small>':''}${node.next_action?`<small>${h(node.next_action)}</small>`:''}</button>
          <button type="button" class="map-more" data-action="map-item-menu" aria-label="More actions for ${h(name)}">${icon('more')}</button></div>`;}).join('') || '<p class="map-empty">No matching connections</p>'}${extra>0?`<div class="map-item map-toggle"><button type="button" class="button" data-action="map-branch-more" data-branch="${h(branch)}" aria-expanded="${open}">${moreLabel(open,extra)}</button></div>`:''}</section>`;
      }).join('')}</div></div></div></section>`;
}

function peopleView(data) {
  const add=btn('Add contact',{action:'sol-person',glyph:'plus',kind:'primary'});
  if(!data.people.length) return `${tabTitle('Contacts')}<section class="panel tab-empty">${emptyState('No contacts yet','Add a contact, or send the intake form and the client fills in their team.')}${add}</section>`;
  return `${tabTitle('Contacts')}<div class="tab-bar">${add}</div>
    <div class="people-grid">${[...departments,'Unassigned'].map((dep)=>{
      const people=data.people.filter((p)=>(p.department || 'Unassigned')===dep);
      if(!people.length) return '';
      return panel(dep,people.map((p)=>`<article class="person-row"><span class="avatar" aria-hidden="true">${h(initials(p.first_name+' '+p.last_name) || '–')}</span>
        <div><strong>${h([p.first_name,p.last_name].filter(Boolean).join(' ') || p.email)}</strong>${p.title?`<small>${h(p.title)}</small>`:''}
        ${p.email?`<a href="mailto:${h(p.email)}">${h(p.email)}</a>`:''}${p.phone?`<small>${h(p.phone)}</small>`:''}${p.notes?`<p class="multiline">${h(p.notes)}</p>`:''}</div>
        ${action('Edit','sol-person',`data-key="${h(p.key)}" aria-label="Edit ${h([p.first_name,p.last_name].filter(Boolean).join(' ') || p.email)}"`)}</article>`).join(''));
    }).join('')}</div>`;
}

function notesView(feed,client,zone,engagement) {
  return `${tabTitle('Notes & activity')}<div class="tab-bar">${engagement?action('Add activity','ws-log',`data-id="${h(engagement)}"`):''}${btn('Add note',{action:'sol-note',glyph:'plus',kind:'primary'})}</div>
    ${clientFeed(feed,client,zone)}
    ${feed.next?link(clientUrl(client,'notes')+'&before='+encodeURIComponent(feed.next),'Older activity','down'):''}`;
}
const capital=text=>text?text[0].toUpperCase()+text.slice(1):'';
// What one timeline entry says: its title, and the short parts of the grey line under it.
function feedWords(item) {
  if(item.kind==='submission') return ['Intake submitted'+(item.version>1?' · Version '+item.version:''),[]];
  if(item.kind==='introduction') {
    // The server sends "Company · kind · recipient · next step", with the kind as a short code such as "reply".
    const parts=String(item.detail||'').split(' · '), at=parts.findIndex((p,i)=>i && Object.hasOwn(introKinds,p));
    if(at>0) return [introKinds[parts[at]]+' · '+parts.slice(0,at).join(' · '),parts.slice(at+1)];
  }
  const detail=item.kind==='work'||item.detail===item.title?'':item.detail;
  return [capital(item.title),[item.kind==='activity'?capital(detail):detail]];
}
// The Notes & activity timeline, shared by the client page and the Pipelines activity side panel. Grouped by day.
export function clientFeed(feed,client,zone) {
  const days=new Map(), today=formatDate(new Date(),zone,{year:'numeric'});
  for(const item of feed.items) { const day=formatDate(item.at,zone,{year:'numeric'}); days.set(day,[...(days.get(day)||[]),item]); }
  return `<div class="client-feed">${[...days].map(([day,items])=>`<section class="feed-day"><h3>${day===today?'Today':h(day.endsWith(today.slice(-4))?formatDate(items[0].at,zone,{weekday:'short'}):day)}</h3>${items.map(item=>{
      const glyph={submission:'intake',note:'draft',work:'flag',activity:'mail',milestone:'check',intake:'intake',introduction:'network'}[item.kind], [title,parts]=feedWords(item);
      const status=item.kind==='work'&&item.detail?`<span class="fact-pill ${{done:'green',waiting:'amber'}[item.detail]||''}">${h(workStatuses[item.detail]||item.detail)}</span>`:'';
      return `<article class="feed-entry">${icon(glyph)}<div><h4>${h(title)}</h4>${item.body?`<p class="multiline">${h(item.body)}</p>`:''}
        <small>${[...parts,item.author].filter(Boolean).map(h).join(' · ')}<time class="visually-hidden" datetime="${h(item.at)}"> ${h(formatDate(item.at,zone))}</time></small>
        ${item.kind==='submission'?link('/clients/'+client+'/submissions/'+item.id,item.version>1?'View submission and changes':'View submission'):''}</div>${status}
        ${item.kind==='work'?moreMenu('More options for '+item.title,`<button type="button" data-action="ws-item" data-id="${h(item.id)}" data-engagement="${h(item.engagement_id)}">${icon('edit')}Update outcome</button>`):''}</article>`;
    }).join('')}</section>`).join('')||emptyState('No notes or activity yet.')}</div>`;
}

function profilePage(p,user) {
  return `${pageHead('My profile',p.email+' · '+(p.role==='admin'?'Admin':'Member'))}
    <div class="profile-layout">${panel('Profile',form('sol-profile',hidden('version',p.profile_version)+field('Full name','name',p.name,{required:true,max:100})+
    field('Job title','job_title',p.job_title,{max:150})+field('Phone number','phone',p.phone,{type:'tel',max:70})+field('About','bio',p.bio,{type:'textarea',max:1500})+
    '<label class="check"><input type="checkbox" name="onboarding_alerts" '+(p.onboarding_alerts?'checked':'')+'> Receive onboarding alerts</label>'+primary('Save profile')))}
    <div class="stack">${panel('Workspace access','<p>'+h((user.workspaces || []).map((v)=>v[0].toUpperCase()+v.slice(1)).join(' · ') || 'No workspaces assigned')+'</p>')}
    ${panel('Password',form('sol-password',field('Current password','current','',{type:'password',autocomplete:'current-password',required:true,max:256})+
      field('New password','password','',{type:'password',autocomplete:'new-password',hint:'At least 12 characters',required:true,max:256})+
      field('Confirm new password','confirm','',{type:'password',autocomplete:'new-password',required:true,max:256})+btn('Change password',{type:'submit'})))}</div></div>`;
}

export function solutionController({api,navigate,render,showDialog,notify,getUser,getZone,setUser}) {
  let board;
  const projects=projectController({api,getUser,showDialog,render,navigate,notify});
  const currentClient=()=>location.pathname.split('/')[2];
  const close=()=>document.querySelector('#dialog').close();
  const latest=async(client=currentClient())=>api('/api/clients/'+encodeURIComponent(client)+'/workspace');
  const saved=async(message)=>{close();await render();notify(message);};
  const members=async(client)=>(await api('/api/clients/'+client)).owners;
  const readProject=(client,month)=>api('/api/clients/'+encodeURIComponent(client)+'/project'+(month?'?month='+encodeURIComponent(month):''));
  async function page(path,query) {
    if(path==='/profile') return profilePage(await api('/api/profile'),getUser());
    board=await api('/api/workspaces/solutions');
    return projects.page(query,board);
  }
  async function client(info,ctx,query,zone) {
    const c=info.client;
    const tabs={intake:'Client intake',map:'Introduction map',people:'Contacts',notes:'Notes & activity',reports:'Weekly updates',emails:'Emails',account:'Agreement & billing'};
    const requested=query.get('tab'),tab=['activity','history'].includes(requested)?'notes':Object.hasOwn(tabs,requested)?requested:'intake';
    const selected=info.engagements.find(e=>e.id===query.get('engagement'))?.id || info.engagement_id;
    const range=new URLSearchParams();
    for(const key of ['start_day','end_day']) if(query.get(key)) range.set(key,query.get(key));
    const [data,detail,feed,weekly,pipeline,emails]=await Promise.all([
      ['map','people'].includes(tab)?api('/api/clients/'+c.id+'/workspace'):null,
      selected?api('/api/engagements/'+selected):null,
      tab==='notes'?api('/api/clients/'+c.id+'/timeline'+(query.get('before')?'?before='+encodeURIComponent(query.get('before')):'')):null,
      tab==='reports'?api('/api/clients/'+c.id+'/weekly-update?'+range):null,
      tab==='account'?api('/api/workspaces/solutions'):null,
      tab==='emails'?api('/api/clients/'+c.id+'/emails'):null,
    ]);
    const owners=info.owners || ctx.owners, files=info.files || detail?.files || [];
    const logo=files.find(file=>file.purpose==='logo' && file.mime?.startsWith('image/'));
    const complete=Boolean(detail?.latest || info.submissions?.items?.length);
    const recipient=detail?.latest?.answers?.contact_email || detail?.deal.details.contact_email || '';
    const latest=detail?.latest;
    const intakeActions=`<section class="${complete?'intake-share':'intake-share awaiting-intake'}">
      <div><h3>${complete?'Intake received'+(latest?.submitted_at?' '+h(formatDate(latest.submitted_at,zone)):''):'Awaiting client intake'}</h3>
      ${complete?(latest?link(clientUrl(c.id)+'/submissions/'+latest.id,'View submission '+latest.version):''):'<p>Send the form to collect this client’s goals, team contacts and files.</p>'}${complete&&!info.last_intake?'':lastSentLine(info.last_intake,zone)}</div>
      <div class="actions">${action('Copy link','form-link',`data-id="${h(c.id)}"`,'link')}
      ${btn('Send client intake form',{action:'sol-intake-send',kind:'primary',glyph:'mail',data:`data-id="${h(c.id)}" data-company="${h(c.name)}" data-ready="${info.intake_email_ready?1:0}" data-recipient="${h(recipient)}"`})}</div></section>`;
    const stageName=key=>pipeline?.stages.find(s=>s.id===key)?.name || stages[key] || key;
    const engagements=info.engagements.length>1?`<nav class="engagement-list" aria-label="Client engagements">${info.engagements.map(e=>
      `<a href="${clientUrl(c.id,'account')}&amp;engagement=${h(e.id)}" ${selected===e.id?'aria-current="page"':''}><strong>${h(e.title)}</strong><small>${stageDot(e.stage)}${h(stageName(e.stage))} · ${h(formatDate(e.created_at,zone))}</small></a>`).join('')}</nav>`:'';
    const views={
      map:()=>mapView(data,query,getUser()?.role==='admin'||data.client.owner_id===getUser()?.id),people:()=>peopleView(data),notes:()=>notesView(feed,c.id,zone,selected),
      intake:()=>`${tabTitle('Client intake')}${intakeActions}${detail?profileView({...detail,files},getUser()):''}`,
      reports:()=>reportsView(weekly,c.id,zone),
      emails:()=>emailsView(emails,zone,getUser()?.role==='admin'),
      account:()=>`${tabTitle('Agreement & billing')}${detail?`<div class="tab-bar">${detail.deal.stage==='unassigned'?action('Record existing agreement','ws-history'):
        !lines.solutions.delivery.includes(detail.deal.stage)?`<a class="button" href="${engagementPath('solutions',detail.deal.id)}">Open in pipeline</a>`:!detail.deal.signed_at?action('Record existing agreement','ws-history'):''}
        ${btn('Edit',{action:'ws-edit',kind:'primary',glyph:'edit',data:'aria-label="Edit agreement and billing"'})}</div>`:''}${engagements}${detail?overview(detail,owners,getUser(),zone):''}
        ${getUser().role==='admin'?`<section class="panel stack client-access"><h2>Client access</h2>${clientForm(ctx,info)}</section>`:''}`,
    };
    return `<section data-engagement-context="${h(selected||'')}">${backLink()}
      ${pageHead(c.name,'Solutions client · '+(c.owner_id===getUser()?.id?'You':c.owner_name),
        btn('New engagement',{action:'ws-new',glyph:'plus',data:`data-client="${h(c.id)}"`})+
        // The same Edit and Delete menu as the client's card, for the same people: the owner and admins.
        (getUser()?.role==='admin'||c.owner_id===getUser()?.id?`<button type="button" class="icon-button" data-action="client-menu" data-menu="client" data-id="${h(c.id)}" data-name="${h(c.name)}" data-owner="${h(c.owner_id)}" aria-label="More options for ${h(c.name)}" title="Edit or delete">${icon('more')}</button>`:''),
        {extra:'client-head',identity:logo?`<img class="client-logo" src="/api/files/${h(logo.id)}?preview=1" alt="${h(c.name)} logo">`:`<span class="client-logo is-initials" aria-hidden="true">${h(initials(c.name))}</span>`})}
      <nav class="client-tabs" aria-label="Client sections">${Object.entries(tabs).map(([id,label])=>`<a href="${clientUrl(c.id,id)}"${id===tab?' aria-current="page"':''}>${label}</a>`).join('')}</nav>${views[tab]()}</section>`;
  }

  const dayFromNow=n=>new Date(Date.parse(new Intl.DateTimeFormat('en-CA',{timeZone:getZone(),year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()))+n*86400000).toISOString().slice(0,10);
  // Says what an empty follow-up date will do, because the server clears a date that has been reached.
  const dueHint=due=>!due?'':(due<=dayFromNow(0)?'Was due ':'Now set to ')+formatDate(due+'T12:00:00Z','UTC')+(due<=dayFromNow(0)?'. Leave empty to clear it.':'. Leave empty to keep it.');
  const localTime=at=>{const t=new Date(at);return new Date(t.getTime()-t.getTimezoneOffset()*60000).toISOString().slice(0,16);};
  // The same questions for a new update and for correcting a saved one. `plan` is what goes between the notes and the weekly update question.
  const eventFields=(n,e,plan)=>'<h3>'+h([n.company,n.contact_name||n.person].filter(Boolean).join(' · '))+'</h3>'+
    select('What happened?','kind',choices(introKinds),e.kind,'Choose one',true)+field('Activity time (your local time)','occurred_at',localTime(e.occurred_at),{type:'datetime-local',required:true})+
    `<label class="check" data-event-field="mail"><input type="checkbox" name="solutions_copied"${e.solutions_copied?' checked':''}> Shared Solutions mailbox was copied</label>`+
    '<fieldset class="review-section" data-event-field="handoff"><legend>Referred contact</legend>'+field('Name','recipient',e.recipient,{max:150})+
    field('Title','recipient_title',e.recipient_title,{max:150})+field('Email','recipient_email',e.recipient_email,{type:'email',max:254})+'</fieldset>'+
    '<div data-event-field="meeting">'+field('Meeting time (your local time)','meeting_at',e.meeting_at?localTime(e.meeting_at):'',{type:'datetime-local'})+'</div>'+
    field('Update or outcome','notes',e.notes,{type:'textarea',max:8000})+plan+
    select('Show in the client’s weekly update?','reportable',reportChoices,e.reportable,'Choose one',true)+
    `<details class="ws-fold"${e.internal_notes?' open':''}><summary>Internal notes or call transcript</summary>`+field('Internal notes','internal_notes',e.internal_notes,{type:'textarea',max:8000})+'</details>';
  // Shows only the questions that fit what happened.
  const eventGroups=f=>{
    const kind=f.elements.kind.value;
    for(const [key,show] of Object.entries({mail:['sent','followup'].includes(kind),handoff:kind==='handoff',meeting:['scheduled','missed','meeting'].includes(kind)})) {
      const group=f.querySelector('[data-event-field="'+key+'"]');group.hidden=!show;
      for(const input of group.querySelectorAll('input')) input.disabled=!show;
    }
  };
  const eventData=(v)=>{
    const {client,...d}=Object.fromEntries(v);d.occurred_at=new Date(d.occurred_at).toISOString();
    if(d.meeting_at) d.meeting_at=new Date(d.meeting_at).toISOString();
    d.solutions_copied=v.has('solutions_copied');d.reportable=d.reportable==='yes';
    return [client,d];
  };
  const actions={
    ...projects.actions,
    'sol-intake-send':async b=>{
      const {id,company,recipient,ready}=b.dataset;
      // The send button sits below the preview, outside the form, because the previewed intake page has a form of its own.
      showDialog('Send client intake form',form('sol-intake-draft',hidden('client',id)+hidden('request_id',crypto.randomUUID())+hidden('ready',ready)+hidden('company',company)+
        field('Recipient email','email',recipient,{type:'email',required:true,max:254})+
        `<p>${ready==='1'?'Your workspace will email the intake link to this recipient.':'Your email app will open a draft with the intake link for '+h(company)+'.'}</p>`)+
        intakePreview()+`<div class="intake-preview-send">${btn(ready==='1'?'Send intake email':'Open email draft',{type:'submit',kind:'primary',data:'form="intake-send"'})}</div>`);
      const popup=document.querySelector('#dialog'), sendForm=popup.querySelector('[data-form="sol-intake-draft"]');
      sendForm.id='intake-send';
      wireIntakePreview(popup.querySelector('.intake-preview'),{company,ready:ready==='1',recipient:sendForm.elements.email});
    },
    'intro-log':async b=>{
      const c=b.dataset.client||currentClient(), n=(await latest(c)).connections.find(r=>r.key===b.dataset.key);
      if(!n) throw new Error('Reopen the target to log activity.');
      showDialog('Log introduction activity',form('intro-log',hidden('client',c)+hidden('key',n.key)+hidden('source_key',crypto.randomUUID())+
        eventFields(n,{occurred_at:new Date().toISOString()},field('Next action','next_action','',{max:400})+field('Follow-up due','due','',{type:'date',hint:dueHint(n.due)}))+primary('Save activity')));
      eventGroups(document.querySelector('#dialog [data-form="intro-log"]'));
    },
    'intro-edit':async b=>{
      const c=b.dataset.client||currentClient(), n=(await latest(c)).connections.find(r=>r.key===b.dataset.key), e=n?.events.find(v=>v.id===b.dataset.event);
      if(!e) throw new Error('This update is no longer available. Refresh the page.');
      showDialog('Edit introduction activity',form('intro-edit',hidden('client',c)+hidden('key',n.key)+hidden('event',e.id)+hidden('version',n.version)+
        eventFields(n,{...e,reportable:e.reportable?'yes':'no'},'<p class="quiet">This corrects the saved update only. Change the next action or follow-up date on the person.</p>')+primary('Save changes')));
      eventGroups(document.querySelector('#dialog [data-form="intro-edit"]'));
    },
    'weekly-log':b=>{
      const {client,deal,step,week}=b.dataset;
      const now=new Intl.DateTimeFormat('en-CA',{timeZone:getZone(),year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const end=new Date(Date.parse(week)+6*86400000).toISOString().slice(0,10);
      showDialog(step==='weekly_social'?'Add social media activity':'Add press activity',form('weekly-log',hidden('deal',deal)+hidden('client',client)+hidden('source_key',crypto.randomUUID())+
        select('Activity type','kind',choices(step==='weekly_social'?{social:'Social media post or video'}:{newsletter:'Newsletter mention',press:'Press coverage or release',conference:'Conference'}))+
        '<label class="field"><span>Activity date</span><input required type="date" name="occurred_day" min="'+week+'" max="'+end+'" value="'+(now>=week&&now<=end?now:week)+'"></label>'+
        field('Title or placement','title','',{required:true,max:400})+field('Results, impressions or views','notes','',{type:'textarea',max:5000})+
        field('Source link','external_ref','',{type:'url',max:1200})+primary('Add activity')));
    },
    'sol-connection':async(b)=>{
      // The Overview's "Add next step" passes the client and the field to start in; the map passes neither.
      const data=await latest(b.dataset.client||undefined), c=data.client.id, n=b.dataset.key?data.connections.find((v)=>v.key===b.dataset.key):{};
      if(!n) throw new Error('This connection has changed. Refresh the map.');
      const who=await members(c);
      const identity=n.key?hidden('key',n.key)+hidden('company',n.company)+hidden('person',n.person)+`<h3>${h([n.company,n.person].filter(Boolean).join(' · '))}</h3>${n.added_at?`<small>Added ${h(formatDate(n.added_at,getZone()))}</small>`:''}`:
        field('Company','company','',{max:180})+field('Person','person','',{max:150});
      const evidence=(n.sources||[]).map((v)=>`<li>${sourceLink(c,v)}${v.detail?`<p>${h(v.detail)}</p>`:''}${v.link?outboundLink(v.link):''}</li>`).join('');
      showDialog(n.key?'Connection details':'Add connection',form('sol-connection',hidden('client',c)+hidden('version',n.version||0)+identity+
        (n.key?field('Contact name','contact_name',n.contact_name||n.person,{max:150}):'')+
        field('Contact title','title',n.title,{max:150})+field('Contact email','email',n.email,{type:'email',max:254})+
        select('Connection source','origin',choices(introOrigins),n.origin||(!n.key?'network':''),'From linked sources')+
        select('Map branch','category',choices(groups),n.category||'priority')+select('Relationship health','health',choices(healthStates),n.health||'unrated')+
        select('Introduction status','stage',choices(relationshipStages),n.stage||'identified')+select('Relationship owner','owner_id',who,n.owner_id,'Unassigned')+
        field('Next action','next_action',n.next_action,{max:400})+field('Follow-up date','due',n.due,{type:'date'})+
        field('Connection notes','notes',n.notes,{type:'textarea',max:4000})+
        '<label class="check"><input type="checkbox" name="reportable"> Include in weekly update</label><p class="muted">Leave unticked to keep this change internal. If ticked, the client sees the name, status and next action.</p>'+primary('Save connection'))+
        (n.key?`<section class="panel intro-history"><div class="section-toolbar"><h3>Introduction history</h3>${action('Log activity','intro-log',`data-key="${h(n.key)}" data-client="${h(c)}"`,'plus')}</div>
          <small>${n.open_confirmed?'Email open confirmed':n.open_signal==='unopened'?'No open observed':'Email open unknown'}${n.unanswered?' · Awaiting reply':''}</small>
          ${(n.events||[]).map(e=>`<article class="ws-entry"><strong>${h(introKinds[e.kind]||e.kind)}</strong><small>${h(formatDate(e.occurred_at,getZone()))} · ${h(e.author)}${e.solutions_copied?' · Solutions copied':''}${e.reportable===0?' · Internal':''}</small>
          ${[e.recipient,e.recipient_title,e.recipient_email].some(Boolean)?'<p>Referred to '+h([e.recipient,e.recipient_title,e.recipient_email].filter(Boolean).join(' · '))+'</p>':''}
          ${e.meeting_at?'<p>Call '+h(formatDate(e.meeting_at,getZone()))+'</p>':''}${e.notes?'<p class="multiline">'+h(e.notes)+'</p>':''}
          ${e.internal_notes?'<details><summary>Internal notes</summary><p class="multiline">'+h(e.internal_notes)+'</p></details>':''}
          ${e.next_action||e.due?'<small>'+h([e.next_action,e.due].filter(Boolean).join(' · '))+'</small>':''}
          ${e.legacy?'':action('Edit','intro-edit',`data-key="${h(n.key)}" data-client="${h(c)}" data-event="${h(e.id)}"`,'edit')}</article>`).join('')||'<p>No activity recorded yet.</p>'}</section>`:'')+
        (evidence?`<section class="evidence"><h3>Sources</h3><ul>${evidence}</ul></section>`:''));
      if(b.dataset.focus) document.querySelector(`#dialog [name="${CSS.escape(b.dataset.focus)}"]`)?.focus();
    },
    'sol-person':async(b)=>{
      const data=await latest(),p=b.dataset.key?data.people.find((v)=>v.key===b.dataset.key):{};
      if(!p) throw new Error('This contact has changed. Reopen the client group.');
      showDialog(p.key?'Edit client contact':'Add client contact',form('sol-person',hidden('version',p.version||0)+hidden('key',p.key||'')+
        field('First name','first_name',p.first_name,{max:100})+field('Last name','last_name',p.last_name,{max:100})+
        field('Email','email',p.email,{type:'email',max:254})+field('Phone number','phone',p.phone,{type:'tel',max:70})+
        field('Title','title',p.title,{max:150})+select('Function','department',departments.map((id)=>({id,name:id})),p.department||'Other')+
        field('Contact notes','notes',p.notes,{type:'textarea',max:2500})+primary('Save contact')));
    },
    // Weekly update email: re-reads the preview so the dialog shows exactly what will be sent, and nothing goes out until "Send now".
    'sol-weekly-send':async(b)=>{
      const c=b.dataset.client, range=new URLSearchParams({start_day:b.dataset.start,end_day:b.dataset.end});
      const r=await api('/api/clients/'+encodeURIComponent(c)+'/weekly-update?'+range);
      if(!r.send) throw new Error('Only the client owner or an admin can send the weekly update.');
      const earlier=r.saved.filter(x=>x.start_day===r.start_day && x.end_day===r.end_day && ['queued','sending','accepted','sent'].includes(x.status));
      showDialog('Send weekly update',form('sol-weekly-send',hidden('client',c)+hidden('start_day',r.start_day)+hidden('end_day',r.end_day)+
        hidden('revision',r.revision)+hidden('source_key',crypto.randomUUID())+
        (earlier.length?`<p class="weekly-send-warn">${icon('info')}Already sent for this period${earlier[0].recipient?' to '+h(earlier[0].recipient):''} on ${h(formatDate(earlier[0].created_at,getZone()))}.</p>`:'')+
        field('Send to','to',r.send.to,{type:'email',required:true,max:254})+
        `<div class="weekly-send-preview" aria-label="Email preview"><small>Email text</small><pre>${h(r.body)}</pre></div>`+
        `<p class="muted">Sends right away and can’t be unsent.</p>`+
        primary('Send now')),{glyph:'mail'});
    },
    'sol-note':()=>showDialog('Add client note',form('sol-note',hidden('source_key',crypto.randomUUID())+field('Working note','body','',{type:'textarea',required:true,max:8000})+
      '<label class="check"><input type="checkbox" name="reportable"> Include in weekly update</label><p class="muted">Leave unticked to keep this note internal.</p>'+
      '<p class="muted">Existing names link to their map cards. For new connections, use a line like <b>Target: Harbor Kitchens | Morgan Lee</b> or <b>Partner: Channel Collective</b>, or enter a name below.</p><details class="ws-fold"><summary>Link or create an introduction target</summary>'+field('Target company','company','',{max:180})+field('Target person','person','',{max:150})+
      select('Map branch','category',choices(groups),'priority')+'</details>'+primary('Save note'))),
    'sol-brief':async(b)=>{
      const p=await readProject(b.dataset.client);
      showDialog('Project brief',form('sol-brief',hidden('client',p.id)+hidden('version',p.version)+field('Growth goals','goals',p.goals,{type:'textarea',max:8000})+
        field('Agreed deliverables','deliverables',p.deliverables,{type:'textarea',max:8000})+primary('Save project brief')));
    },
    'sol-disposition':()=>{
      const available=board.deals.filter((d)=>d.stage!=='unassigned' && !d.signed_at && !lines.solutions.delivery.includes(d.stage));
      showDialog('Update opportunity status',form('sol-disposition',select('Opportunity','deal',available.map((d)=>({id:d.id,name:d.company+' · '+d.title})))+
        select('Opportunity status','stage',[{id:'cold',name:'Nurture'},{id:'dead',name:'Closed lost'},{id:'outreach',name:'Resume initial contact'}])+
        field('Revisit date','due','',{type:'date'})+field('Outcome','outcome','',{max:300})+primary('Save disposition')));
    },
  };
  document.addEventListener('change',e=>{
    if(!e.target.matches(':is([data-form="intro-log"],[data-form="intro-edit"]) [name="kind"]')) return;
    const kind=e.target.value, f=e.target.form;
    eventGroups(f);
    if(f.dataset.form==='intro-edit') return;
    // A follow-up suggests the next date two days out, as a new introduction does. A date someone typed is left alone.
    const due=f.elements.due;
    if(kind==='followup' && !due.value) due.value=due.dataset.suggested=dayFromNow(2);
    else if(kind!=='followup' && due.dataset.suggested && due.value===due.dataset.suggested) due.value='';
    // A BCC check-in reminder is internal, so No is filled in for it. An answer someone chose is left alone.
    const report=f.elements.reportable;
    if(kind==='bcc' && !report.value) report.value=report.dataset.suggested='no';
    else if(kind!=='bcc' && report.dataset.suggested) {
      if(report.value===report.dataset.suggested) report.value='';
      delete report.dataset.suggested;
    }
  });
  const forms={...projects.forms,
    'intro-log':async(f,v)=>{
      const [client,d]=eventData(v);
      await api('/api/clients/'+encodeURIComponent(client)+'/introductions/activity','POST',d);await saved('Introduction activity recorded.');
    },
    'intro-edit':async(f,v)=>{
      const [client,d]=eventData(v);d.version=Number(d.version);
      await api('/api/clients/'+encodeURIComponent(client)+'/introductions/activity','PUT',d);await saved('Update corrected.');
    },
    'weekly-log':async(f,v)=>{
      const {deal,client,...d}=Object.fromEntries(v);
      await api('/api/engagements/'+encodeURIComponent(deal)+'/work','POST',{...d,status:'done',audience:'client'});await saved('Weekly activity added.');
    },
    'sol-intake-draft':async(f,v)=>{
      const path='/api/clients/'+encodeURIComponent(v.get('client'))+'/form-link';
      if(v.get('ready')==='1'){
        const send=document.querySelector('.intake-preview-send button');
        send.disabled=true;
        let result;
        try { result=await api(path+'/email','POST',{recipient:v.get('email'),request_id:v.get('request_id')}); } finally { send.disabled=false; }
        await saved(result.status==='accepted'?'Intake email sent.':result.status==='queued'?'Intake email queued.':'Intake email status: '+result.status);
        return;
      }
      const {path:intake}=await api(path,'POST');
      const url=new URL(intake,location.origin).href;
      const {subject,body}=intakeDraft(v.get('company'),url);
      close(); // First, so the browser doesn't ask about unsaved changes when the email app opens.
      location.href='mailto:'+encodeURIComponent(v.get('email'))+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);
    },
  };
  for(const [name,resource,method] of [['sol-connection','connections','PUT'],['sol-person','people','PUT'],['sol-note','notes','POST'],['sol-step','milestones','PUT'],['sol-brief','project','PUT']]){
    forms[name]=async(f,values)=>{
      const d=Object.fromEntries(values), client=d.client || currentClient();
      delete d.client;
      if(name==='sol-note' || name==='sol-connection') d.reportable=values.has('reportable');
      if(name==='sol-step' && d.submission_id) {
        d.checklist=[...f.querySelectorAll('[data-review]')].map(row=>({section:row.dataset.review,reviewed:row.querySelector('[name="reviewed"]').checked,notes:row.querySelector('[name="section_notes"]').value}));
        delete d.reviewed;delete d.section_notes;
      }
      if('version' in d) d.version=Number(d.version);
      await api('/api/clients/'+client+'/'+resource,method,d);
      await saved({connections:'Connection saved.',people:'Contact saved.',notes:'Note saved.',milestones:'Step saved.',project:'Project brief saved.'}[resource]);
    };
  }
  forms['sol-weekly-send']=async(f,values)=>{
    const d=Object.fromEntries(values), client=d.client;
    delete d.client;
    await api('/api/clients/'+encodeURIComponent(client)+'/weekly-update/send','POST',d);
    await saved('Weekly update queued for '+d.to+'.');
  };
  forms['sol-profile']=async(f,values)=>{
    const d=Object.fromEntries(values);d.version=Number(d.version);d.onboarding_alerts=values.has('onboarding_alerts');
    await api('/api/profile','PATCH',d);setUser((await api('/api/session')).user);await render();notify('Profile saved.');
  };
  forms['sol-password']=async(f,v)=>{
    if(v.get('password')!==v.get('confirm')) throw new Error('The new passwords do not match.');
    await api('/api/profile/password','POST',{current:v.get('current'),password:v.get('password')});f.reset();notify('Password changed.');
  };
  forms['sol-disposition']=async(f,v)=>{
    const d=board.deals.find((r)=>r.id===v.get('deal'));
    await api('/api/engagements/'+d.id,'PATCH',{version:d.version,stage:v.get('stage'),details:{due:v.get('due'),outcome:v.get('outcome')}});
    await saved('Opportunity updated.');
  };
  return {actions,forms,page,client};
}
