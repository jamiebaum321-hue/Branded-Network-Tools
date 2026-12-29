import { btn, emptyState, field, h, hidden, icon, link, overdue, pageHead, select, statCards } from './ui.mjs';
import { weekRange } from './week-range.mjs';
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
const plural=(count,one)=>count+' '+one+(count===1?'':'s');
const localDate=(zone,at=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
// "4d overdue" in red with the date on hover, otherwise "Due Jan 4".
const dueText=(due,today)=>due<today?`<small class="is-late" title="Due ${h(shortDay(due))}">${overdue(due,today)}</small>`:`<small>Due ${due===today?'today':h(shortDay(due))}</small>`;
const started=counts=>[{label:'In progress',value:counts.working,note:'steps started, not finished',zero:!counts.working},{label:'Waiting',value:counts.waiting,note:'steps on hold',zero:!counts.waiting}];
// What a project's count covers: "this week", "this month", or "incl. this month" when only some of its steps repeat.
function periodNote(p) {
  const repeats=[p.weekly&&'this week',p.monthly&&'this month'].filter(Boolean);
  if(!repeats.length) return '';
  return p.weekly===p.total||p.monthly===p.total?' '+repeats[0]:', incl. '+repeats.join(' and ');
}
const schedule=p=>[p.weekly+p.monthly<p.total&&frequencies.once,p.weekly&&frequencies.week,p.monthly&&frequencies.month].filter(Boolean).join(' + ').replace(/ \+ (\w)/g,(_,c)=>' + '+c.toLowerCase())||frequencies[p.cadence];
const exportLink=(key,date)=>`<a class="button" href="/api/project-library${key?'/'+h(key):''}/export?date=${h(date)}" download>${icon('download')}Export CSV</a>`;
const projectGlyph=key=>icon({'desk-bell':'bell','field-notes':'intake','room-key':'lock',correspondence:'mail'}[key] || (Object.hasOwn(projectIcons,key)?key:'board'));
const projectArt=key=>`<span class="project-glyph">${projectGlyph(key)}</span>`;
// On a project's own page the menu also holds Add step and Add clients.
function projectMenu(p,extra='') {
  if(!p.manage) return '';
  return `<details class="project-menu"><summary aria-label="More options for ${h(p.name)}" title="Project options"><span aria-hidden="true">•••</span></summary>
    <div>${extra}<button type="button" data-action="project-edit" data-id="${h(p.id)}">${icon('edit')}Edit project</button>
    <button type="button" data-action="project-delete" data-id="${h(p.id)}">${icon('trash')}Delete project</button></div></details>`;
}
function libraryView(result,sales) {
  const open=sales.deals.filter(d=>d.stage!=='unassigned' && !d.signed_at && !lines.solutions.delivery.includes(d.stage)),paused=open.filter(d=>['cold','dead'].includes(d.stage));
  return `<div class="projects-page">${pageHead('Project management','Track client delivery and recurring work.',exportLink('',result.date)+button('New project','project-new','plus','primary'))}
    ${statCards([{label:'Clients',value:result.totals.clients,note:'in '+plural(result.projects.length,'project'),zero:!result.totals.clients},
      {label:'Overdue steps',value:result.totals.overdue,note:'past their due date, not done',zero:!result.totals.overdue,lost:true},...started(result.totals)],'Totals across all projects')}
    <div class="project-library">${result.projects.map(p=>`<article class="project-wrap"><a class="project-tile" href="${boardUrl(p.id)}">
      <span class="tile-band">${projectGlyph(p.icon)}</span>
      <h2>${h(p.name)}</h2>${p.description?`<p>${h(p.description)}</p>`:''}
      <span class="tile-foot">${p.overdue||p.looks_done?`<span class="tile-flags">${p.overdue?`<span class="is-late">${p.overdue} overdue</span>`:''}${p.looks_done?`<span class="step-pill state-done">${p.looks_done} look${p.looks_done===1?'s':''} done, to confirm</span>`:''}</span>`:''}
      <small class="tile-meta">${schedule(p)} · ${plural(p.count,'client')} · ${plural(p.stage_count,'step')} each</small>
      <progress max="100" value="${p.percent}" aria-label="${h(p.name)} progress"></progress>
      <span class="tile-count"><span>${p.done} of ${p.total} done${periodNote(p)}</span><b${p.done?'':' class="is-zero"'}>${p.percent}%</b></span></span></a>${projectMenu(p)}</article>`).join('')}</div>
    ${paused.length?`<details class="panel project-dispositions"><summary>Paused and lost opportunities</summary>${paused.map(d=>`<p>${h(d.company)} · ${d.stage==='cold'?'Nurture':'Closed lost'} · ${h(d.details.due||d.details.outcome||'')}</p>`).join('')}${button('Update opportunity status','sol-disposition','edit')}</details>`:''}</div>`;
}
function shift(result,p,cadence,delta) {
  const date=new Date((cadence==='week'?result.week:result.month+'-01')+'T12:00:00Z');
  if(cadence==='week') date.setUTCDate(date.getUTCDate()+7*delta);
  else date.setUTCMonth(date.getUTCMonth()+delta);
  return boardUrl(p.id,date.toISOString().slice(0,10));
}
// Empty table: a short title and one line saying what would show here, in a soft box like the rest of the page.
function trackingEmpty(mode,total) {
  const [title,text]=!total?['No introduction targets yet','Add connections on a client’s Introduction map and they show here.']
    :mode==='followup'?['Nothing needs a follow-up','Targets past their follow-up date, with no newer activity, show here.']
    :mode==='unanswered'?['No one is waiting on a reply','Introductions sent without a reply show here.']
    :['No introduction targets yet','Add connections on a client’s Introduction map and they show here.'];
  return `<div class="tracking-empty" role="status"><b>${h(title)}</b><p>${h(text)}</p></div>`;
}
function targetList(result,query,user) {
  if(!result.targets) return '';
  const follow=result.projects[0].id==='follow-ups',mode=query.get('targets') || (follow?'followup':'all');
  const today=localDate(result.time_zone);
  const yesterday=new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
  const localDay=at=>localDate(result.time_zone,new Date(at));
  const sent=result.targets.flatMap(n=>n.sent.filter(e=>localDay(e.at)===yesterday).map(e=>({...e,target:n.company||n.person,client:n.client})));
  const filters={all:'All targets',followup:'Needs follow-up',unanswered:'Awaiting reply'};
  const nodes=result.targets.filter(n=>mode==='unanswered'?n.unanswered:mode==='followup'?n.needs_followup:true);
  const counts={all:result.targets.length,followup:result.targets.filter(n=>n.needs_followup).length,unanswered:result.targets.filter(n=>n.unanswered).length};
  const header=follow?'Follow-up queue':'Introduction targets';
  return `<section class="panel tracking-panel"><div class="section-toolbar"><h2>${header}</h2><nav class="tracking-filters" aria-label="Target filters">${Object.entries(filters).map(([k,v])=>`<a class="tf-${k}${counts[k]?'':' is-zero'}" href="${boardUrl(result.projects[0].id,result.date)}&amp;targets=${k}" ${mode===k?'aria-current="page"':''}><b>${counts[k]}</b>${v}</a>`).join('')}</nav></div>
    ${sent.length?`<details class="tracking-sent"><summary>Introductions sent yesterday: ${sent.length}</summary><ul>${sent.map(e=>'<li>'+h(e.author+' · '+e.client+' → '+e.target+(e.copied?' · Solutions copied':''))+'</li>').join('')}</ul></details>`:''}
    ${nodes.length?`<div class="tracking-table"><table><thead><tr><th>Client</th><th>Target</th><th>Relationship owner</th><th>Latest activity</th><th>Next action</th><th></th></tr></thead><tbody>${nodes.map(n=>`<tr><td>${link('/clients/'+n.client_id+'?tab=map',n.client)}</td><td><strong>${h(n.company||n.person)}</strong><small>${h(n.company?n.person:'')}</small></td><td${n.owner?'':' class="tracking-none"'}>${h(!n.owner?'Unassigned':n.owner_id===user?.id?'You':n.owner)}</td><td>${h(introKinds[n.last_event]||relationshipStages[n.stage])}${n.unanswered?'<span class="step-pill state-waiting">Awaiting reply</span>':n.last_at?`<small>${h(shortDay(localDay(n.last_at)))}</small>`:''}</td><td>${n.next_action?h(n.next_action):n.due?'':'<span class="tracking-none">—</span>'}${n.due&&n.stage!=='closed'?dueText(n.due,today):''}</td><td>${btn('Log activity',{action:'intro-log',data:`data-client="${h(n.client_id)}" data-key="${h(n.key)}"`})}</td></tr>`).join('')}</tbody></table></div>`:trackingEmpty(mode,result.targets.length)}</section>`;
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
// "Dec 28 – Jan 3" for a week, with years once neither end is in the current one, and "December 2026" for a month.
function periodLabel(result,cadence) {
  if(cadence==='month') return new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(result.month+'-01T12:00:00Z'));
  const end=new Date(Date.parse(result.week+'T12:00:00Z')+6*86400000).toISOString().slice(0,10),year=localDate(result.time_zone).slice(0,4);
  return [result.week,end].some(d=>d.startsWith(year))?shortDay(result.week)+' – '+shortDay(end):weekRange(result.week,end);
}
function periodNav(result,p,cadence) {
  if(cadence==='once') return '';
  return `<nav class="period-nav" aria-label="Project period"><a href="${shift(result,p,cadence,-1)}" aria-label="Previous period">${icon('back')}</a>
    <span>${h(periodLabel(result,cadence))}</span><a href="${shift(result,p,cadence,1)}" aria-label="Next period">${icon('arrow')}</a></nav>`;
}
// Neighbouring steps in the same phase share one heading above their columns.
function phaseGroups(stages) {
  const groups=[];
  for(const t of stages) groups.at(-1)?.name===t.phase?groups.at(-1).span++:groups.push({name:t.phase,span:1});
  return groups;
}
// Steps whose activity suggests they are done, client by client. A person confirms each one.
const hinted=p=>p.rows.flatMap(c=>p.stages.filter(t=>c.steps[t.id]?.hint&&c.steps[t.id].status!=='done').map(t=>({c,t,why:c.steps[t.id].hint.why})));
function boardView(result,query,user) {
  const p=result.projects[0],active=p.rows.find(c=>c.id===query.get('client')),today=localDate(result.time_zone);
  const cadence=p.stages.some(t=>t.cadence==='week')?'week':p.stages.some(t=>t.cadence==='month')?'month':p.cadence;
  const counts={done:0,working:0,waiting:0};
  for (const client of p.rows) for (const stage of p.stages) {
    const state=client.steps[stage.id]?.status;
    if (Object.hasOwn(counts,state)) counts[state]++;
  }
  const onboarding=p.id==='onboarding' && p.name==='Onboarding';
  const description=onboarding && p.description==='From signed agreement to an approved delivery plan.'?'Track each client from intake through kickoff.':p.description;
  // One button per step; its popup holds the status, notes, due date and any extra actions.
  // Not started is only a small grey circle. "Looks done" never ticks the box: the popup asks a person to mark it done.
  const cell=(c,t)=>{
    const v=c.steps[t.id]||{},state=v.status||'pending',entries=c.activity?.[t.id],hint=state!=='done'&&v.hint;
    const mark=hint?'<span class="step-pill state-done">Looks done · <b>Confirm</b></span>'
      :state==='pending'?'<i class="step-ring" aria-hidden="true"></i>':`<span class="step-pill state-${h(state)}">${milestoneStates[state]}</span>`;
    return `<button type="button" class="step-cell" data-action="project-step" data-client="${h(c.id)}" data-step="${h(t.id)}" title="${h(hint?hint.why:milestoneStates[state])}" aria-label="${h([c.name,t.name,milestoneStates[state],hint&&'Looks done: '+hint.why,v.notes].filter(Boolean).join(', '))}">
      ${mark}${v.due&&state!=='done'?dueText(v.due,today):''}${v.notes?`<span class="cell-note" title="${h(v.notes)}">${h(v.notes)}</span>`:''}${!hint&&entries?.length?`<small>${entries.length} recorded</small>`:''}</button>`;
  };
  const tool=(label,action,glyph)=>`<button type="button" data-action="${action}">${icon(glyph)}${label}</button>`;
  const repeats=p.weekly+p.monthly;
  const note=`${plural(p.rows.length,'client')}, ${plural(p.stages.length,'step')} each${!repeats||repeats===p.total?'':`. ${p.weekly?'Weekly':'Monthly'} steps count for the ${p.weekly?'week':'month'} shown.`}`;
  const groups=phaseGroups(p.stages),mapped=['introductions','follow-ups'].includes(p.id);
  return `<div class="projects-page">${link('/projects','All projects','back','back-link')}
    ${pageHead(onboarding?'Client onboarding':p.name,description,exportLink(p.id,result.date)+(p.id==='introductions'?button('Add introduction','intro-add','plus','primary'):'')+
      projectMenu(p,tool('Add step','project-stage','plus')+(p.all_clients?'':tool('Add clients','project-enroll','team'))))}
    ${statCards([{label:'Done',value:counts.done,note,zero:!counts.done},...started(counts)],'Steps in this project')}
    ${p.looks_done?`<div class="ld-banner" role="status">${icon('check')}<span><b>${p.looks_done} ${p.looks_done===1?'step looks':'steps look'} done.</b> The app found matching activity.</span>${button('Review all','project-review')}</div>`:''}
    <div class="board-heading"><h2>Steps by client</h2>${periodNav(result,p,cadence)}</div>
    <div class="project-layout${active?' with-sheet':''}"><section class="project-grid-wrap" tabindex="0" aria-label="Project steps">${p.rows.length?`<table class="project-grid">
    <thead><tr><th class="pinned" rowspan="2" scope="col">Client</th>${groups.map(g=>`<th class="phase-group" colspan="${g.span}" scope="colgroup">${h(g.name)}</th>`).join('')}</tr>
    <tr>${p.stages.map(t=>`<th class="phase-label" scope="col">${h(t.name)}</th>`).join('')}</tr></thead><tbody>
    ${p.rows.map(c=>`<tr><th scope="row" class="pinned"><div class="project-client"><div class="client-line">${link(boardUrl(p.id,result.date,c.id),c.name)}<span class="client-share${c.percent?'':' is-zero'}" title="${c.complete} of ${plural(p.stages.length,'step')} done">${c.percent}%</span></div>
      <small>${c.owner_id===user?.id?'You':h(c.owner)}${!p.all_clients && !c.delivery_ready?' · Not currently won':''}</small>${mapped?link('/clients/'+c.id+'?tab=map','Introduction map'):p.id==='weekly-report'?link('/clients/'+c.id+'?tab=reports&start_day='+result.week,'Weekly update'):''}</div></th>
      ${p.stages.map(t=>`<td>${cell(c,t)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:emptyState('No clients in this project yet.')}</section>
    ${active?`<aside class="project-sheet panel stack"><div class="section-toolbar"><h2>${h(active.name)}</h2>${link(boardUrl(p.id,result.date),'Close','close')}</div>
      <h3>Growth goals</h3><p class="multiline">${h(active.goals||'Awaiting goals')}</p><h3>Agreed deliverables</h3><p class="multiline">${h(active.deliverables||'Awaiting deliverables')}</p>
      <div class="actions">${btn('Edit project brief',{action:'sol-brief',data:`data-client="${h(active.id)}"`})}${link('/clients/'+active.id,'Open client','clients')}</div></aside>`:''}</div>${targetList(result,query,user)}${result.archived?.length?`<details class="panel project-history"><summary>History</summary><p class="quiet">Steps from earlier versions of this project.</p><ul>${result.archived.map(m=>`<li><b>${h(m.client)}</b> · ${h(m.name)} · ${h(milestoneStates[m.status])}${m.notes?' · '+h(m.notes):''}</li>`).join('')}</ul></details>`:''}</div>`;
}
const picker=(clients,selected=[])=>`<fieldset class="client-picks"><legend>Clients</legend>${clients.map(c=>`<label class="check"><input type="checkbox" name="clients" value="${h(c.id)}"${selected.includes(c.id)?' checked':''}>${h(c.name)}</label>`).join('')||'<p>No available clients.</p>'}</fieldset>`;
const icons=selected=>`<fieldset class="project-icons"><legend>Project icon</legend><div>${Object.entries(projectIcons).map(([key,name])=>
  `<label title="${h(name)}"><input type="radio" name="icon" value="${key}"${key===selected?' checked':''}>${projectArt(key)}<span>${h(name)}</span></label>`).join('')}</div></fieldset>`;
const stageRow=(stage,index)=>`<div class="project-stage-row" data-stage-id="${h(stage.id||'')}"><label class="field"><span>Step ${index+1}</span>
  <input name="stage_name" value="${h(stage.name||'')}" required maxlength="90"></label><button type="button" class="icon-button" data-action="project-remove-row" aria-label="Remove step ${index+1}">${icon('close')}</button></div>`;
function numberStages(list) {
  const rows=[...list.children];
  rows.forEach((row,i)=>{
    row.querySelector('label span').textContent='Step '+(i+1);
    const remove=row.querySelector('button');remove.disabled=rows.length===1;remove.setAttribute('aria-label','Remove step '+(i+1));
  });
}
export function projectController({api,getUser,showDialog,render,navigate,notify}) {
  let current;
  const board=()=>current.projects[0];
  const close=()=>document.querySelector('#dialog').close();
  const saved=async message=>{close();await render();notify(message);};
  const confirmButton=(c,t,kind='')=>btn('Mark done',{action:'project-confirm',kind:kind+' ld-confirm',data:`data-client="${h(c.id)}" data-step="${h(t.id)}" aria-label="${h('Mark '+t.name+' done for '+c.name)}"`});
  // Intake form sent keeps its Send button whatever the status, so the form can be sent again.
  const intakeSend=(c,t)=>t.id!=='intake_sent'?'':`<div class="step-send">${btn('Send intake form',{action:'sol-intake-send',glyph:'mail',data:`data-id="${h(c.id)}" data-company="${h(c.name)}" data-recipient="${h(c.contact_email)}" data-ready="${current.intake_email_ready?1:0}"`})}${lastSentLine(c.last_intake,current.time_zone)}</div>`;
  const review=()=>showDialog('Steps that look done',`<p class="quiet">The app found matching activity. Mark a step done only if you agree.</p><ul class="ld-review">${hinted(board()).map(({c,t,why})=>
    `<li><div><b>${h(c.name)}</b><span>${h(t.name)}</span><small>${h(why)}</small></div>${confirmButton(c,t)}</li>`).join('')}</ul>`);
  function editProject(result,p) {
    const existing=Boolean(p),stages=p?.stages||[{}];
    const allClients=p?.all_clients?true:false;
    showDialog(existing?'Edit project':'New project',form('project-save',(existing?hidden('id',p.id)+hidden('version',p.version):'')+
      field('Project name','name',p?.name,{required:true,max:100})+icons(p?.icon||'field-notes')+
      field('Description','description',p?.description,{max:500})+select(existing?'Schedule for new steps':'Schedule','cadence',choices(frequencies),p?.cadence||'once')+
      `<fieldset class="project-stages"><legend>Steps</legend><div class="stage-inputs">${stages.map(stageRow).join('')}</div>${button('Add another step','project-row','plus')}</fieldset>`+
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
    'project-stage':()=>showDialog('Add project step',form('project-stage',field('Step name','name','',{required:true,max:90})+
      field('Phase','phase','Milestones',{required:true,max:60})+select('Schedule','cadence',choices(frequencies),board().cadence)+submit('Add step'))),
    'project-enroll':()=>showDialog('Add clients',form('project-enroll',picker(current.clients.filter(c=>!board().rows.some(r=>r.id===c.id)))+submit('Add clients'))),
    'project-review':review,
    'project-confirm':async b=>{
      const c=board().rows.find(r=>r.id===b.dataset.client),t=board().stages.find(s=>s.id===b.dataset.step),step=c.steps[t.id]||{};
      b.disabled=true;
      try {
        await api('/api/clients/'+encodeURIComponent(c.id)+'/milestones','PUT',{step:t.id,period:t.period,status:'done',version:step.version||0});
        // From Review all, the list comes back with what is left.
        const reviewing=Boolean(b.closest('.ld-review'));
        await saved(t.name+' marked done for '+c.name+'.');
        if(reviewing && hinted(board()).length) review();
      } finally {b.disabled=false;}
    },
    'project-step':async b=>{
      const c=board().rows.find(r=>r.id===b.dataset.client),t=board().stages.find(s=>s.id===b.dataset.step);
      const step=c.steps[t.id]||{}, hint=step.hint&&step.status!=='done', owners=(await api('/api/clients/'+c.id)).owners;
      const review=t.id==='intake_review'?await api('/api/clients/'+c.id+'/intake-review'):null;
      const entries=c.activity?.[t.id];
      showDialog(t.name,form('sol-step',hidden('client',c.id)+hidden('step',t.id)+hidden('period',t.period)+hidden('version',step.version||0)+
        `<p>${h(c.name)}${t.period?' · '+h(periodLabel(current,t.cadence)):''}</p>`+(hint?`<div class="ld-banner">${icon('check')}<span><b>Looks done.</b> ${h(step.hint.why)}</span>${confirmButton(c,t,'primary')}</div>`:'')+intakeSend(c,t)+
        (step.started&&!step.hint?'<p class="quiet">Shown as In progress because this step has started. Saving a status here replaces it.</p>':'')+select('Status','status',choices(step.evidence?{done:'Done'}:milestoneStates),step.status||'pending')+
        select('Owner','owner_id',owners,step.owner_id||c.owner_id,'Unassigned')+field('Due date','due',step.due,{type:'date'})+
        (review?reviewControls(review,c.id):'')+
        (entries?`<div><h3>Recorded this week</h3>${entries.length?'<ul>'+entries.map(e=>'<li>'+h(e.replace(/\b\d{4}-\d\d-\d\d\b/g,shortDay))+'</li>').join('')+'</ul>':'<p>No activity recorded for this week.</p>'}
          ${t.id==='weekly_intros'?link('/clients/'+c.id+'?tab=map','Log an introduction','network'):btn('Record activity',{action:'weekly-log',data:`data-client="${h(c.id)}" data-deal="${h(c.engagement_id)}" data-step="${h(t.id)}" data-week="${h(t.period)}"`})}</div>`:'')+
        field('Step notes','notes',step.notes,{type:'textarea',max:5000,hint:'Internal. Not included in the client’s weekly update.'})+btn('Save step',{type:'submit',kind:hint?'':'primary'})));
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
    'project-stage':async(f,v)=>{await api('/api/project-library/'+board().id+'/stages','POST',Object.fromEntries(v));await saved('Step added.');},
    'project-enroll':async(f,v)=>{await api('/api/project-library/'+board().id+'/clients','POST',{clients:v.getAll('clients')});await saved('Client list updated.');},
  };
  async function page(query,sales) {
    const id=query.get('board')||(query.get('client')?'onboarding':''), date=query.get('date');
    current=await api('/api/project-library'+(id?'/'+encodeURIComponent(id):'')+(date?'?date='+encodeURIComponent(date):''));
    return id?boardView(current,query,getUser()):libraryView(current,sales);
  }
  return {page,actions,forms};
}
