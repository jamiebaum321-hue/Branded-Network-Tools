import { sections } from '../public/intake-fields.mjs';
import { primaryEngagement } from './client-links.mjs';
import { AppError, audit, canAccessClient, clientFor, clientScope, iso } from './store.mjs';
import { day, todayKey } from './engagements.mjs';
import { bool, choice, int, list, object, str, validate } from './validation.mjs';
import { milestoneStates } from '../public/solution-model.mjs';

const version = int(0,2147483647);
export function projectMonth(value) {
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(value || '')) throw new AppError(400,'Choose a month.');
  return value;
}

export function projectWeek(value) {
  if(!value) throw new AppError(400,'Choose a week.');
  day(value);
  const date=new Date(value+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  return date.toISOString().slice(0,10);
}

// What the records already show for each client: a step is done, or in progress ("working") once it has visibly started.
function recordedMilestones(s,ids,week) {
  const result=new Map(ids.map(id=>[id,new Map()]));
  if(!ids.length) return result;
  const selected='IN (SELECT value FROM json_each(?))',keys=JSON.stringify(ids);
  function add(id,step,at,status='done') {
    const steps=result.get(id);
    if(at && steps.get(step)?.status!=='done') steps.set(step,{status,at});
  }
  const intakes=s.all(`SELECT client_id,min(submitted_at) at FROM submissions WHERE client_id ${selected} GROUP BY client_id`,keys);
  for(const r of intakes) {add(r.client_id,'intake',r.at);add(r.client_id,'intake_sent',r.at);}
  const sent=s.all(`SELECT f.client_id,min(coalesce(d.attempted_at,d.created_at)) at FROM dispatches d JOIN form_links f ON d.intake_link_id=f.public_id
    WHERE d.status='accepted' AND f.client_id ${selected} GROUP BY f.client_id`,keys);
  for(const r of sent) add(r.client_id,'intake_sent',r.at);
  // A link the client has opened was clearly sent, and means the intake itself is under way.
  const links=s.all(`SELECT client_id,min(created_at) created,min(opened_at) opened,max(CASE WHEN draft<>'{}' THEN created_at END) drafted
    FROM form_links WHERE client_id ${selected} GROUP BY client_id`,keys);
  for(const r of links) {
    add(r.client_id,'intake_sent',r.opened);
    add(r.client_id,'intake_sent',r.created,'working');
    add(r.client_id,'intake',r.opened||r.drafted,'working');
  }
  const queued=s.all(`SELECT f.client_id,min(d.created_at) at FROM dispatches d JOIN form_links f ON d.intake_link_id=f.public_id
    WHERE d.status IN ('queued','sending') AND f.client_id ${selected} GROUP BY f.client_id`,keys);
  for(const r of queued) add(r.client_id,'intake_sent',r.at,'working');
  // The review follows its checklist: every section checked is done, some checked is in progress.
  const reviews=s.all(`SELECT r.client_id,r.checklist FROM intake_reviews r WHERE r.client_id ${selected} AND r.submission_id=
    (SELECT id FROM submissions WHERE client_id=r.client_id ORDER BY version DESC LIMIT 1)`,keys);
  for(const r of reviews) {
    const checks=JSON.parse(r.checklist||'[]'),reviewed=checks.filter(c=>c.reviewed).length;
    if(reviewed) add(r.client_id,'intake_review','checklist',reviewed>=sections.length?'done':'working');
  }
  const intros=s.all(`SELECT e.client_id,min(e.occurred_at) at,min(CASE WHEN n.category='priority' THEN e.occurred_at END) icp
    FROM connection_events e JOIN client_connections n ON e.client_id=n.client_id AND e.node_key=n.node_key
    WHERE e.kind='sent' AND e.client_id ${selected} GROUP BY e.client_id`,keys);
  for(const r of intros) {add(r.client_id,'warm_intro',r.at);add(r.client_id,'icp',r.icp);}
  const historical=s.all(`SELECT client_id,min(occurred_at) at FROM activity WHERE kind='introduction' AND client_id ${selected} GROUP BY client_id`,keys);
  for(const r of historical) if(!result.get(r.client_id).has('warm_intro')) add(r.client_id,'warm_intro',r.at);
  if(week) {
    const last=new Date(Date.parse(week+'T12:00:00Z')+6*86400000).toISOString().slice(0,10);
    const reports=s.all(`SELECT e.client_id,min(r.created_at) draft,min(CASE WHEN r.status='sent' THEN coalesce(r.sent_at,r.created_at) END) sent
      FROM report_versions r JOIN engagements e ON r.engagement_id=e.id WHERE e.client_id ${selected} AND r.end_day BETWEEN ? AND ? GROUP BY e.client_id`,keys,week,last);
    for(const r of reports) {add(r.client_id,'weekly_draft',r.draft);add(r.client_id,'weekly_sent',r.sent);}
  }
  return result;
}

export function projectGrid(s, a, month, clientId, week = '', includeProspects = false) {
  projectMonth(month);
  const [scope,args]=clientScope(a,'c.id');
  if (clientId) clientFor(s,a,clientId);
  const where=`(${scope})${clientId?' AND c.id=?':''}`;
  if (clientId) args.push(clientId);
  const rows=s.all(`SELECT c.id,c.name,c.owner_id,u.name owner,e.id engagement_id,e.stage,e.signed_at,
    e.details, b.goals,b.deliverables,coalesce(b.version,0) version,
    (SELECT count(*) FROM engagements x WHERE x.client_id=c.id AND x.line='solutions' AND json_extract(x.details,'$.unwon_at') IS NOT NULL) unwon,
    (SELECT answers FROM submissions WHERE client_id=c.id ORDER BY version DESC LIMIT 1) intake,
    (SELECT id FROM submissions WHERE client_id=c.id ORDER BY version DESC LIMIT 1) latest_submission
    FROM clients c JOIN users u ON u.id=c.owner_id LEFT JOIN engagements e ON e.id=(${primaryEngagement})
    LEFT JOIN project_briefs b ON b.client_id=c.id WHERE ${where} ORDER BY lower(c.name),c.id`,...args);
  const stored=s.all(`SELECT m.* FROM project_steps m JOIN clients c ON c.id=m.client_id WHERE ${where} AND m.period IN ('',?,?)`,...args,month,week);
  const byClient=new Map(rows.map((row)=>[row.id,{}]));
  for (const step of stored) byClient.get(step.client_id)[step.step]=step;
  const recorded=recordedMilestones(s,rows.map(r=>r.id),week);
  return rows.filter(row=>includeProspects || clientId || row.signed_at || ['active','signed','onboarding','complete'].includes(row.stage)).map((row)=>{
    const intake=JSON.parse(row.intake || '{}'), terms=JSON.parse(row.details || '{}'), steps=byClient.get(row.id);
    for(const [key,{status,at}] of recorded.get(row.id)) {
      if(status==='done') steps[key]={...steps[key],status:'done',evidence:true,completed_at:at,version:steps[key]?.version||0};
      // Started work shows as In progress unless someone has already set the step themselves.
      else if(!steps[key] || steps[key].status==='pending') steps[key]={...steps[key],status:'working',started:true,version:steps[key]?.version||0};
    }
    const ready=Boolean(row.signed_at || ['active','signed','onboarding','complete'].includes(row.stage));
    return {id:row.id,name:row.name,owner:row.owner,owner_id:row.owner_id,engagement_id:row.engagement_id,
      // Moved out of Won: kept off every project board until it is won again.
      paused:!ready && Number(row.unwon)>0,
      latest_submission:row.latest_submission,contact_email:intake.contact_email || terms.contact_email || '',
      goals:row.goals ?? intake.priorities ?? '',deliverables:row.deliverables ?? terms.package ?? '',
      version:row.version,steps,signed_at:row.signed_at,delivery_ready:ready};
  });
}

export function clientProjectCatalog(s,actor,input,config) {
  const month=projectMonth(input.month), today=todayKey(config.timeZone);
  const week=projectWeek(input.week || (today.startsWith(month)?today:month+'-01'));
  const project=projectGrid(s,actor,month,input.client_id,week)[0];
  const stages=s.all(`SELECT p.id project_id,p.name project_name,t.id,t.name,t.cadence,t.phase
    FROM delivery_projects p JOIN delivery_stages t ON t.project_id=p.id WHERE p.deleted_at IS NULL AND t.archived=0 AND ((p.all_clients=1 AND (p.creator IS NOT NULL OR ?=1))
    OR EXISTS (SELECT 1 FROM delivery_project_clients c WHERE c.project_id=p.id AND c.client_id=?))
    ORDER BY p.position,t.position,t.id`,Number(project.delivery_ready),input.client_id);
  const boards=new Map();
  for(const stage of stages) {
    if(!boards.has(stage.project_id)) boards.set(stage.project_id,{id:stage.project_id,name:stage.project_name,stages:[]});
    boards.get(stage.project_id).stages.push({id:stage.id,name:stage.name,phase:stage.phase,cadence:stage.cadence,
      period:stage.cadence==='week'?week:stage.cadence==='month'?month:''});
  }
  return {project,milestones:Object.fromEntries(stages.map(s=>[s.id,s.name])),boards:[...boards.values()]};
}

export const stepSchema=object({
  client_id:str(80), step:str(80), period:str(10,0), status:choice(...Object.keys(milestoneStates)),
  owner_id:str(80,0), due:str(10,0), notes:str(5000,0), version,
  submission_id:str(80), checklist:list(object({section:choice(...sections.map(s=>s.fields[0].key)),reviewed:bool,notes:str(1000,0)}),sections.length),
},['client_id','step','status','version']);
export function saveStep(s,a,input) {
  const d=validate(stepSchema,input);
  clientFor(s,a,d.client_id);
  const stage=s.get('SELECT t.cadence,p.all_clients,p.creator,p.id project FROM delivery_stages t JOIN delivery_projects p ON p.id=t.project_id WHERE t.id=? AND p.deleted_at IS NULL AND t.archived=0',d.step);
  const assignedDelivery=stage?.all_clients && !stage.creator?s.get(`SELECT 1 FROM engagements WHERE client_id=? AND line='solutions'
    AND (signed_at IS NOT NULL OR stage IN ('signed','onboarding','active','complete'))`,d.client_id):true;
  if(!stage || !assignedDelivery || (!stage.all_clients && !s.get('SELECT 1 FROM delivery_project_clients WHERE project_id=? AND client_id=?',stage.project,d.client_id)))
    throw new AppError(404,'This milestone is not assigned to the client.');
  const period=stage.cadence==='month'?projectMonth(d.period):stage.cadence==='week'?projectWeek(d.period):'';
  if (d.due) day(d.due);
  if (d.owner_id && !canAccessClient(s,d.owner_id,d.client_id)) throw new AppError(400,'Choose someone with access to this client.');
  return s.tx(()=>{
    const old=s.get('SELECT * FROM project_steps WHERE client_id=? AND step=? AND period=?',d.client_id,d.step,period);
    if ((old?.version || 0)!==d.version) throw new AppError(409,'This milestone changed. Reopen it before saving.');
    if(d.step==='intake_review') {
      const latest=s.get('SELECT id FROM submissions WHERE client_id=? ORDER BY version DESC LIMIT 1',d.client_id);
      if(!latest || (d.submission_id && latest.id!==d.submission_id)) throw new AppError(409,'Open the latest submitted intake to review its sections.');
      const previous=s.get('SELECT checklist FROM intake_reviews WHERE client_id=? AND submission_id=?',d.client_id,latest.id);
      const checks=d.checklist??JSON.parse(previous?.checklist||'[]');
      if(new Set(checks.map(c=>c.section)).size!==checks.length) throw new AppError(400,'A checklist section may appear only once.');
      if(d.status==='done' && (checks.length!==sections.length || checks.some(c=>!c.reviewed))) throw new AppError(400,'Review every intake section before completing the review.');
      if(d.checklist) {
        // The checklist moves the status along: every section reviewed is Done, a first section reviewed is In progress.
        const reviewed=checks.filter(c=>c.reviewed).length;
        if(reviewed>=sections.length) d.status='done';
        else if(reviewed && d.status==='pending') d.status='working';
      }
      if(d.checklist) {
        if(!d.submission_id) throw new AppError(400,'Identify the intake version being reviewed.');
        s.run(`INSERT INTO intake_reviews VALUES(?,?,?) ON CONFLICT(client_id,submission_id) DO UPDATE SET checklist=excluded.checklist`,d.client_id,latest.id,JSON.stringify(checks));
      }
    } else if(d.checklist || d.submission_id) throw new AppError(400,'This milestone has no intake checklist.');
    if(d.status!=='done' && d.step!=='intake_review' && recordedMilestones(s,[d.client_id],stage.cadence==='week'?period:'').get(d.client_id).get(d.step)?.status==='done')
      throw new AppError(409,'Recorded activity has completed this milestone.');
    s.run(`INSERT INTO project_steps VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(client_id,step,period) DO UPDATE SET
      status=excluded.status,owner_id=excluded.owner_id,due=excluded.due,notes=excluded.notes,updated_at=excluded.updated_at,version=excluded.version`,
      d.client_id,d.step,period,d.status,d.owner_id || null,d.due || '',d.notes || '',iso(),d.version+1);
    audit(s,a,'project.milestone_updated','project',d.client_id,d.client_id,{step:d.step,period,status:d.status});
    return {version:d.version+1,status:d.status};
  });
}
export function saveBrief(s,a,client,input) {
  clientFor(s,a,client);
  const d=validate(object({goals:str(8000,0),deliverables:str(8000,0),version}),input);
  return s.tx(()=>{
    const old=s.get('SELECT version FROM project_briefs WHERE client_id=?',client);
    if ((old?.version || 0)!==d.version) throw new AppError(409,'This project changed. Reopen it before saving.');
    s.run(`INSERT INTO project_briefs VALUES(?,?,?,?) ON CONFLICT(client_id) DO UPDATE SET goals=excluded.goals,deliverables=excluded.deliverables,version=excluded.version`,
      client,d.goals,d.deliverables,d.version+1);
    audit(s,a,'project.brief_updated','project',client,client);
    return {version:d.version+1};
  });
}
