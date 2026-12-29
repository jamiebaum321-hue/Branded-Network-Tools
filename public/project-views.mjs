import { badge, btn, emptyState, field, h, hero, hidden, icon, initials, link, metricStrip, select } from './ui.mjs';
import { submittedAnswer } from './views.mjs';
import { sections } from './intake-fields.mjs';
import { introKinds, relationshipStages } from './solution-model.mjs';
import { shortDay } from './weekly-items.mjs';
import { lines } from './business-lines.mjs';
import { lastSentLine } from './email-status.mjs';
import { milestoneStates, projectIcons } from './solution-model.mjs';

const frequencies={once:'One-time',week:'Weekly',month:'Monthly'};
const choices=names=>Object.entries(names).map(([id,name])=>({id,name}));
const button=(label,action,glyph,kind='')=>btn(label,{action,glyph,kind});
const form=(key,body)=>`<form class="stack" data-form="${key}">${body}</form>`;
const submit=label=>btn(label,{type:'submit',kind:'primary'});
const boardUrl=(id,date,client)=>'/projects?'+new URLSearchParams({board:id,...date&&{date},...client&&{client}});
const percent=(value,label)=>`<span class="progress-value"><progress max="100" value="${value}" aria-label="${h(label)}"></progress><b>${value}%</b></span>`;
const exportLink=(key,date)=>`<a class="button" href="/api/project-library${key?'/'+h(key):''}/export?date=${h(date)}" download>${icon('download')}Export CSV</a>`;
function projectArt(key) {
  const illustrations={'desk-bell':'bell','field-notes':'intake','room-key':'lock',correspondence:'mail'};
  return `<span class="project-glyph">${icon(illustrations[key] || (Object.hasOwn(projectIcons,key)?key:'board'))}</span>`;
}
function projectMenu(p) {
  if(!p.manage) return '';
  return `<details class="project-menu"><summary aria-label="More options for ${h(p.name)}" title="Project options"><span aria-hidden="true">•••</span></summary>
    <div><button type="button" data-action="project-edit" data-id="${h(p.id)}">${icon('edit')}Edit project</button>
    <button type="button" data-action="project-delete" data-id="${h(p.id)}">${icon('close')}Delete project</button></div></details>`;
}
function libraryView(result,sales) {
  const total=result.projects.reduce((v,p)=>v+p.total,0),done=result.projects.reduce((v,p)=>v+p.done,0);
  const share=count=>(total?Math.round(100*count/total):0)+'%';
  const open=sales.deals.filter(d=>d.stage!=='unassigned' && !d.signed_at && !lines.solutions.delivery.includes(d.stage)),paused=open.filter(d=>['cold','dead'].includes(d.stage));
  return `${hero('Project management','Track client delivery, milestones and recurring work.')}
    ${metricStrip([['Clients',result.totals.clients,'',result.projects.length+(result.projects.length===1?' project':' projects')],['Milestones done',done+' / '+total,'',share(done)+' complete'],['In progress',share(result.totals.working),'',result.totals.working+' of '+total+' milestones'],['Waiting',share(result.totals.waiting),'',result.totals.waiting+' of '+total+' milestones']],'Portfolio totals','project-metrics')}
    <div class="board-heading library-heading"><div><h2>Projects</h2>${percent(total?Math.round(100*done/total):0,'Overall project completion')}</div>
    <div class="actions">${exportLink('',result.date)}${button('New project','project-new','plus','primary')}</div></div>
    <div class="project-library">${result.projects.map(p=>`<article class="project-wrap"><a class="project-tile tile-${Math.max(0,Object.keys(projectIcons).indexOf(p.icon))%4}" href="${boardUrl(p.id)}">
      <div class="tile-cover">${projectArt(p.icon)}</div>
      <div class="tile-body"><div class="tile-title"><h2>${h(p.name)}</h2>${icon('arrow')}</div>${p.description?`<p>${h(p.description)}</p>`:''}
      <small>${p.count} client${p.count===1?'':'s'} · ${p.stage_count} stages · ${frequencies[p.cadence]}</small>${p.looks_done?`<span class="ld-tag">${icon('check')}${p.looks_done} look${p.looks_done===1?'s':''} done</span>`:''}${percent(p.percent,p.name+' completion')}</div></a>${projectMenu(p)}</article>`).join('')}</div>
    ${paused.length?`<details class="panel project-dispositions"><summary>Paused and lost opportunities</summary>${paused.map(d=>`<p>${h(d.company)} · ${d.stage==='cold'?'Nurture':'Closed lost'} · ${h(d.details.due||d.details.outcome||'')}</p>`).join('')}${button('Update opportunity status','sol-disposition','edit')}</details>`:''}`;
}
function shift(result,p,cadence,delta) {
  const date=new Date((cadence==='week'?result.week:result.month+'-01')+'T12:00:00Z');
  if(cadence==='week') date.setUTCDate(date.getUTCDate()+7*delta);
  else date.setUTCMonth(date.getUTCMonth()+delta);
  return boardUrl(p.id,date.toISOString().slice(0,10));
}
// Empty table: a short title and one line saying what would show here, in a soft box like the rest of the page.
function trackingEmpty(mode,total) {
  const [glyph,title,text]=!total?['network','No introduction targets yet','Add connections on a client’s Introduction map and they show here.']
    :mode==='followup'?['check','Nothing needs a follow-up','Targets past their follow-up date, with no newer activity, show here.']
    :mode==='unanswered'?['mail','No one is waiting on a reply','Introductions sent without a reply show here.']
    :['network','No introduction targets yet','Add connections on a client’s Introduction map and they show here.'];
  return `<div class="tracking-empty" role="status"><span class="tracking-empty-icon">${icon(glyph)}</span><div><b>${h(title)}</b><p>${h(text)}</p></div></div>`;
}
function targetList(result,query) {
  if(!result.targets) return '';
  const follow=result.projects[0].id==='follow-ups',mode=query.get('targets') || (follow?'followup':'all');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:result.time_zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const yesterday=new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
  const localDay=at=>new Intl.DateTimeFormat('en-CA',{timeZone:result.time_zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
  const sent=result.targets.flatMap(n=>n.sent.filter(e=>localDay(e.at)===yesterday).map(e=>({...e,target:n.company||n.person,client:n.client})));
  const filters={all:'All targets',followup:'Needs follow-up',unanswered:'Awaiting reply'};
  const nodes=result.targets.filter(n=>mode==='unanswered'?n.unanswered:mode==='followup'?n.needs_followup:true);
  const counts={all:result.targets.length,followup:result.targets.filter(n=>n.needs_followup).length,unanswered:result.targets.filter(n=>n.unanswered).length};
  const header=follow?'Follow-up queue':'Introduction targets';
  return `<section class="panel tracking-panel"><div class="section-toolbar"><h2>${header}</h2><nav class="tracking-filters" aria-label="Target filters">${Object.entries(filters).map(([k,v])=>`<a class="tf-${k}" href="${boardUrl(result.projects[0].id,result.date)}&amp;targets=${k}" ${mode===k?'aria-current="page"':''}><b>${counts[k]}</b>${v}</a>`).join('')}</nav></div>
    ${sent.length?`<details class="tracking-sent"><summary>Introductions sent yesterday: ${sent.length}</summary><ul>${sent.map(e=>'<li>'+h(e.author+' · '+e.client+' → '+e.target+(e.copied?' · Solutions copied':''))+'</li>').join('')}</ul></details>`:'<p class="tracking-sent quiet">No introductions sent yesterday.</p>'}
    ${nodes.length?`<div class="tracking-table"><table><thead><tr><th>Client</th><th>Target</th><th>Relationship owner</th><th>Latest activity</th><th>Next action</th><th></th></tr></thead><tbody>${nodes.map(n=>`<tr><td>${link('/clients/'+n.client_id+'?tab=map',n.client)}</td><td><strong>${h(n.company||n.person)}</strong><small>${h(n.company?n.person:'')}</small></td><td${n.owner?'':' class="tracking-none"'}>${h(n.owner||'Unassigned')}</td><td>${h(introKinds[n.last_event]||relationshipStages[n.stage])}${n.unanswered?'<span class="tracking-pill">Awaiting reply</span>':n.last_at?`<small>${h(shortDay(localDay(n.last_at)))}</small>`:''}</td><td>${h(n.next_action||'—')}${n.due?(late=>`<small${late?' class="tracking-late"':''}>${late?'Overdue · ':'Due '}${h(shortDay(n.due))}</small>`)(n.due<today&&n.stage!=='closed'):''}</td><td>${btn('Log activity',{action:'intro-log',data:`data-client="${h(n.client_id)}" data-key="${h(n.key)}"`})}</td></tr>`).join('')}</tbody></table></div>`:trackingEmpty(mode,result.targets.length)}</section>`;
}
function reviewControls(data,client) {
  if(!data?.submission) return '<p>Awaiting a submitted intake. The review checklist will appear here when the client submits.</p>';
  const sub=data.submission;
  const reviewLink=(path,title)=>`<a class="text-link" href="${h(path)}" target="_blank" rel="noopener">${h(title)}</a>`;
  return hidden('submission_id',sub.id)+`<div class="section-toolbar"><h3>Intake review · Version ${sub.version}</h3>${reviewLink('/clients/'+client+'/submissions/'+sub.id,'Open submission and files')}</div>`+
    sections.map(section=>{
      const key=section.fields[0].key,entry=data.checklist.find(r=>r.section===key);
      const supplied=section.fields.filter(f=>Array.isArray(sub.answers[f.key])?sub.answers[f.key].length:sub.answers[f.key]);
      return `<fieldset class="review-section" data-review="${h(key)}"><legend>${h(section.title)}</legend>${supplied.length?`<details><summary>View supplied answers (${supplied.length})</summary><dl>${supplied.map(f=>`<dt>${h(f.label)}</dt><dd>${submittedAnswer(f,sub.answers[f.key])}</dd>`).join('')}</dl></details>`:'<small>No answers supplied in this section.</small>'}
        ${key==='billing_name'?reviewLink('/clients/'+client+'?tab=account','Review SCA and billing terms'):''}<label class="check"><input type="checkbox" name="reviewed" ${entry?.reviewed?'checked':''}>Reviewed</label>${field('Missing items or follow-up','section_notes',entry?.notes,{max:1000})}</fieldset>`;
    }).join('');
}
function boardView(result,query) {
  const p=result.projects[0],active=p.rows.find(c=>c.id===query.get('client'));
  const cadence=p.stages.some(t=>t.cadence==='week')?'week':p.stages.some(t=>t.cadence==='month')?'month':p.cadence;
  const counts={done:0,working:0,waiting:0};
  for (const client of p.rows) for (const stage of p.stages) {
    const state=client.steps[stage.id]?.status;
    if (Object.hasOwn(counts,state)) counts[state]++;
  }
  const onboarding=p.id==='onboarding' && p.name==='Onboarding';
  const description=onboarding && p.description==='From signed agreement to an approved delivery plan.'?'Track each client from intake through kickoff.':p.description;
  const cell=(c,t)=>{
    const v=c.steps[t.id]||{},state=v.status||'pending',entries=c.activity?.[t.id],hint=state!=='done'&&v.hint;
    const step=`<button class="step-cell state-${h(state)}" data-action="project-step" data-client="${h(c.id)}" data-step="${h(t.id)}" aria-label="${h([c.name,t.name,milestoneStates[state],hint&&'Looks done: '+hint.why,v.notes].filter(Boolean).join(', '))}">
      <span class="status-pill">${icon(state==='done'?'check':state==='pending'?'ring':'clock')}${milestoneStates[state]}</span>${v.notes?`<span class="cell-note" title="${h(v.notes)}">${h(v.notes)}</span>`:''}${v.due?`<small>Due ${h(v.due)}</small>`:''}${hint?`<span class="ld-tag">${icon('check')}Looks done</span><small class="ld-why">${h(hint.why)}</small>`:entries?.length?`<small>${entries.length} recorded</small>`:''}</button>`;
    // A hint never ticks the box. Mark done saves the milestone the same way the dialog does.
    const send=`${t.id==='intake_sent'?btn('Send intake form',{action:'sol-intake-send',kind:'quiet',glyph:'mail',data:`data-id="${h(c.id)}" data-company="${h(c.name)}" data-recipient="${h(c.contact_email)}" data-ready="${result.intake_email_ready?1:0}"`})+lastSentLine(c.last_intake,result.time_zone,{compact:true}):''}`;
    // Intake sent keeps its Send button under a hint, so the form can still be re-sent.
    if(hint) return `<div class="ld-box">${step}${btn('Mark done',{action:'project-confirm',kind:'primary ld-confirm',data:`data-client="${h(c.id)}" data-step="${h(t.id)}"`})}</div>`+send;
    return step+send;
  };
  return `${link('/projects','All projects','back','back-link')}${hero(onboarding?'Client onboarding':p.name,description,{eyebrow:'Project management',parent:'/projects'})}
    ${metricStrip([['Clients',p.rows.length,'',p.stages.length+(p.stages.length===1?' stage each':' stages each')],['Milestones done',counts.done+' / '+p.rows.length*p.stages.length,'',(p.rows.length*p.stages.length?Math.round(100*counts.done/(p.rows.length*p.stages.length)):0)+'% complete'],['In progress',(p.total?Math.round(100*counts.working/p.total):0)+'%','',counts.working+' of '+p.total+' milestones'],['Waiting',(p.total?Math.round(100*counts.waiting/p.total):0)+'%','',counts.waiting+' of '+p.total+' milestones']],'Project totals','project-metrics')}
    ${p.looks_done?`<p class="ld-banner" role="status">${icon('check')}<span><b>${p.looks_done} ${p.looks_done===1?'milestone looks':'milestones look'} done.</b> The app found matching activity. Check and confirm each one.</span></p>`:''}
    <div class="board-heading"><div><h2>Client milestones</h2><small>${p.stages.length} stages</small></div>
    <div class="actions">${p.manage&&!p.all_clients?button('Add clients','project-enroll','team'):''}${exportLink(p.id,result.date)}${p.manage?button('Add stage','project-stage','plus','primary'):''}${projectMenu(p)}</div></div>
    <div class="project-lead"><div><strong>Overall completion</strong>${percent(p.percent,p.name+' completion')}</div><span>${frequencies[cadence]} project</span></div>
    ${cadence!=='once'?`<nav class="period-nav" aria-label="Project period"><a href="${shift(result,p,cadence,-1)}" aria-label="Previous period">${icon('back')}</a>
      <span>${cadence==='week'?'Week of '+h(result.week):h(new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(result.month+'-01T12:00:00Z')))}</span>
      <a href="${shift(result,p,cadence,1)}" aria-label="Next period">${icon('arrow')}</a></nav>`:''}
    <div class="project-layout${active?' with-sheet':''}"><section class="project-grid-wrap" tabindex="0" aria-label="Project milestones"><table class="project-grid">
    <thead><tr><th class="pinned">Client</th>${p.stages.map(t=>`<th class="phase-label" scope="col"><small>${h(t.phase)}</small>${h(t.name)}</th>`).join('')}</tr></thead><tbody>
    ${p.rows.map(c=>`<tr><th scope="row" class="pinned"><div class="project-client"><span aria-hidden="true" class="bp-initials">${h(initials(c.name))}</span><div>${link(boardUrl(p.id,result.date,c.id),c.name)}<small>${h(c.owner)}</small>${!p.all_clients && !c.delivery_ready?badge('Not currently won','amber','clock'):''}${percent(c.percent,c.name+' progress')}${['introductions','follow-ups'].includes(p.id)?link('/clients/'+c.id+'?tab=map','Introduction map'):p.id==='weekly-report'?link('/clients/'+c.id+'?tab=reports&start_day='+result.week,'Weekly update'):''}</div></div></th>
      ${p.stages.map(t=>`<td>${cell(c,t)}</td>`).join('')}</tr>`).join('')}</tbody></table>${p.rows.length?'':emptyState('No clients in this project yet.')}</section>
    ${active?`<aside class="project-sheet panel stack"><div class="section-toolbar"><h2>${h(active.name)}</h2>${link(boardUrl(p.id,result.date),'Close','close')}</div>${percent(active.percent,'Client completion')}
      <h3>Growth goals</h3><p class="multiline">${h(active.goals||'Awaiting goals')}</p><h3>Agreed deliverables</h3><p class="multiline">${h(active.deliverables||'Awaiting deliverables')}</p>
      <div class="actions">${btn('Edit project brief',{action:'sol-brief',data:`data-client="${h(active.id)}"`})}${link('/clients/'+active.id,'Open client','clients')}</div></aside>`:''}</div>${targetList(result,query)}${result.archived?.length?`<details class="panel"><summary>Previous workflow milestones</summary><ul>${result.archived.map(m=>`<li><b>${h(m.client)}</b> · ${h(m.name)} · ${h(milestoneStates[m.status])}${m.notes?' · '+h(m.notes):''}</li>`).join('')}</ul></details>`:''}`;
}
const picker=(clients,selected=[])=>`<fieldset class="client-picks"><legend>Clients</legend>${clients.map(c=>`<label class="check"><input type="checkbox" name="clients" value="${h(c.id)}"${selected.includes(c.id)?' checked':''}>${h(c.name)}</label>`).join('')||'<p>No available clients.</p>'}</fieldset>`;
const icons=selected=>`<fieldset class="project-icons"><legend>Project icon</legend><div>${Object.entries(projectIcons).map(([key,name])=>
  `<label title="${h(name)}"><input type="radio" name="icon" value="${key}"${key===selected?' checked':''}>${projectArt(key)}<span>${h(name)}</span></label>`).join('')}</div></fieldset>`;
const stageRow=(stage,index)=>`<div class="project-stage-row" data-stage-id="${h(stage.id||'')}"><label class="field"><span>Stage ${index+1}</span>
  <input name="stage_name" value="${h(stage.name||'')}" required maxlength="90"></label><button type="button" class="icon-button" data-action="project-remove-row" aria-label="Remove stage ${index+1}">${icon('close')}</button></div>`;
function numberStages(list) {
  const rows=[...list.children];
  rows.forEach((row,i)=>{
    row.querySelector('label span').textContent='Stage '+(i+1);
    const remove=row.querySelector('button');remove.disabled=rows.length===1;remove.setAttribute('aria-label','Remove stage '+(i+1));
  });
}
export function projectController({api,getUser,showDialog,render,navigate,notify}) {
  let current;
  const board=()=>current.projects[0];
  const close=()=>document.querySelector('#dialog').close();
  const saved=async message=>{close();await render();notify(message);};
  function editProject(result,p) {
    const existing=Boolean(p),stages=p?.stages||[{}];
    const allClients=p?.all_clients?true:false;
    showDialog(existing?'Edit project':'New project',form('project-save',(existing?hidden('id',p.id)+hidden('version',p.version):'')+
      field('Project name','name',p?.name,{required:true,max:100})+icons(p?.icon||'field-notes')+
      field('Description','description',p?.description,{max:500})+select(existing?'Schedule for new stages':'Schedule','cadence',choices(frequencies),p?.cadence||'once')+
      `<fieldset class="project-stages"><legend>Stages</legend><div class="stage-inputs">${stages.map(stageRow).join('')}</div>${button('Add another stage','project-row','plus')}</fieldset>`+
      (getUser().role==='admin'?`<label class="check"><input type="checkbox" name="all_clients"${allClients?' checked':''}> Include all current and future clients</label>`:allClients?hidden('all_clients','on'):'')+
      picker(result.clients,allClients?[]:(p?.rows||[]).map(c=>c.id))+submit(existing?'Save project':'Create project')));
    numberStages(document.querySelector('.stage-inputs'));
  }
  const actions={
    'project-new':()=>editProject(current,null),
    'project-edit':async b=>{
      const result=await api('/api/project-library/'+encodeURIComponent(b.dataset.id));
      editProject(result,result.projects[0]);
    },
    'project-delete':async b=>{
      const result=await api('/api/project-library/'+encodeURIComponent(b.dataset.id)),p=result.projects[0];
      showDialog('Delete project',form('project-delete',hidden('id',p.id)+hidden('version',p.version)+
        `<p>Remove <strong>${h(p.name)}</strong> from project management? Its clients will stay in the client directory.</p>`+submit('Delete project')));
    },
    'project-row':b=>{
      const list=b.closest('fieldset').querySelector('.stage-inputs');
      list.insertAdjacentHTML('beforeend',stageRow({},list.children.length));numberStages(list);list.lastElementChild.querySelector('input').focus();
    },
    'project-remove-row':b=>{
      const row=b.closest('.project-stage-row'),list=row.parentElement,focus=row.nextElementSibling||row.previousElementSibling;
      if(list.children.length<2) return;
      row.remove();numberStages(list);focus.querySelector('input').focus();
    },
    'project-stage':()=>showDialog('Add project stage',form('project-stage',field('Stage name','name','',{required:true,max:90})+
      field('Phase','phase','Milestones',{required:true,max:60})+select('Schedule','cadence',choices(frequencies),board().cadence)+submit('Add stage'))),
    'project-enroll':()=>showDialog('Add clients',form('project-enroll',picker(current.clients.filter(c=>!board().rows.some(r=>r.id===c.id)))+submit('Add clients'))),
    'project-confirm':async b=>{
      const c=board().rows.find(r=>r.id===b.dataset.client),t=board().stages.find(s=>s.id===b.dataset.step),step=c.steps[t.id]||{};
      b.disabled=true;
      try {
        await api('/api/clients/'+encodeURIComponent(c.id)+'/milestones','PUT',{step:t.id,period:t.period,status:'done',version:step.version||0});
        await saved(t.name+' marked done for '+c.name+'.');
      } finally {b.disabled=false;}
    },
    'project-step':async b=>{
      const c=board().rows.find(r=>r.id===b.dataset.client),t=board().stages.find(s=>s.id===b.dataset.step);
      const step=c.steps[t.id]||{}, owners=(await api('/api/clients/'+c.id)).owners;
      const review=t.id==='intake_review'?await api('/api/clients/'+c.id+'/intake-review'):null;
      const entries=c.activity?.[t.id];
      showDialog(t.name,form('sol-step',hidden('client',c.id)+hidden('step',t.id)+hidden('period',t.period)+hidden('version',step.version||0)+
        `<p>${h(c.name)}${t.period?' · '+h(t.period):''}</p>`+(step.hint&&step.status!=='done'?`<p class="ld-banner">${icon('check')}<span><b>Looks done.</b> ${h(step.hint.why)}</span></p>`:'')+
        (step.started&&!step.hint?'<p class="quiet">Shown as In progress because this step has started. Saving a status here replaces it.</p>':'')+select('Status','status',choices(step.evidence?{done:'Done'}:milestoneStates),step.status||'pending')+
        select('Owner','owner_id',owners,step.owner_id||c.owner_id,'Unassigned')+field('Due date','due',step.due,{type:'date'})+
        (review?reviewControls(review,c.id):'')+
        (entries?`<div><h3>Recorded this week</h3>${entries.length?'<ul>'+entries.map(e=>'<li>'+h(e)+'</li>').join('')+'</ul>':'<p>No activity recorded for this week.</p>'}
          ${t.id==='weekly_intros'?link('/clients/'+c.id+'?tab=map','Log an introduction','network'):btn('Record activity',{action:'weekly-log',data:`data-client="${h(c.id)}" data-deal="${h(c.engagement_id)}" data-step="${h(t.id)}" data-week="${h(t.period)}"`})}</div>`:'')+
        field('Milestone notes','notes',step.notes,{type:'textarea',max:5000,hint:'Internal. Not included in the client’s weekly update.'})+submit('Save milestone')));
    },
  };
  const forms={
    'project-save':async(f,v)=>{
      const key=v.get('id'),rows=[...f.querySelectorAll('.project-stage-row')].map(row=>({
        ...(row.dataset.stageId?{id:row.dataset.stageId}:{}),name:row.querySelector('input').value.trim()}));
      const payload={name:v.get('name'),description:v.get('description'),cadence:v.get('cadence'),icon:v.get('icon'),
        stages:key?rows:rows.map(t=>t.name),all_clients:v.has('all_clients'),clients:v.getAll('clients')};
      if(key) payload.version=Number(v.get('version'));
      const result=await api('/api/project-library'+(key?'/'+encodeURIComponent(key):''),key?'PATCH':'POST',payload);
      close();
      if(key) await render();else navigate(boardUrl(result.id));
      notify(key?'Project updated.':'Project created.');
    },
    'project-delete':async(f,v)=>{
      const key=v.get('id');
      await api('/api/project-library/'+encodeURIComponent(key),'DELETE',{version:Number(v.get('version'))});
      close();if(new URLSearchParams(location.search).get('board')===key) navigate('/projects');else await render();
      notify('Project deleted.');
    },
    'project-stage':async(f,v)=>{await api('/api/project-library/'+board().id+'/stages','POST',Object.fromEntries(v));await saved('Stage added.');},
    'project-enroll':async(f,v)=>{await api('/api/project-library/'+board().id+'/clients','POST',{clients:v.getAll('clients')});await saved('Client list updated.');},
  };
  async function page(query,sales) {
    const id=query.get('board')||(query.get('client')?'onboarding':''), date=query.get('date');
    current=await api('/api/project-library'+(id?'/'+encodeURIComponent(id):'')+(date?'?date='+encodeURIComponent(date):''));
    return id?boardView(current,query):libraryView(current,sales);
  }
  return {page,actions,forms};
}
