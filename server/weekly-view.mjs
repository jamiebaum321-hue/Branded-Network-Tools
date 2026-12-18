import { AppError, audit, clientFor, decode, digest, id, iso, requireHuman } from './store.mjs';
import { midnight } from './dashboard.mjs';
import { primaryEngagement } from './client-links.mjs';
import { reportEvidence } from './delivery.mjs';
import { todayKey, day, queueMail } from './engagements.mjs';
import { email, object, str, validate } from './validation.mjs';
import { projectWeek } from './solution-projects.mjs';
import { sendFile } from './files.mjs';
import { weeklyReportFile } from './pdf.mjs';
import { weekRange, weeklyTitle } from '../public/week-range.mjs';
import { milestoneStates, relationshipStages, healthStates } from '../public/solution-model.mjs';
import { lastSent } from './client-emails.mjs';

function weeklyPreview(s,actor,client,query,zone) {
  const c=clientFor(s,actor,client);
  const selectedEnd=query.get('end_day');
  const start=day(query.get('start_day')||(selectedEnd?new Date(Date.parse(day(selectedEnd))-6*86400000).toISOString().slice(0,10):projectWeek(todayKey(zone))));
  const end=day(selectedEnd||new Date(Date.parse(start)+6*86400000).toISOString().slice(0,10));
  const engagement=s.get(`SELECT (${primaryEngagement}) id FROM clients c WHERE c.id=?`,client).id;
  const evidence=reportEvidence(s,actor,engagement,{start_day:start,end_day:end},zone,true);
  const from=new Date(midnight(start,zone)).toISOString(),until=new Date(midnight(end,zone,1)).toISOString();
  const window=[client,from,until];
  const notes=s.all('SELECT author,body FROM client_notes WHERE client_id=? AND created_at>=? AND created_at<? ORDER BY created_at,id',...window)
    .map(r=>r.author+' · '+r.body);
  const milestones=s.all(`SELECT p.name project,t.name,m.status,m.notes,m.due FROM project_steps m JOIN delivery_stages t ON t.id=m.step
    JOIN delivery_projects p ON p.id=t.project_id WHERE m.client_id=? AND ((t.cadence='week' AND m.period BETWEEN ? AND ?) OR (t.cadence<>'week' AND m.updated_at>=? AND m.updated_at<?)) AND m.step NOT IN ('weekly_intros','weekly_social','weekly_press') ORDER BY m.updated_at,t.id`,client,projectWeek(start),end,from,until)
    .map(r=>[r.project,r.name,milestoneStates[r.status],r.notes,r.due && 'Due '+r.due].filter(Boolean).join(' · '));
  const changes=s.all(`SELECT e.title deal,w.title FROM work_items w JOIN engagements e ON e.id=w.engagement_id
    WHERE e.client_id=? AND w.recorded_at>=? AND w.recorded_at<? AND w.kind='note' AND instr(w.title,' → ')>0 ORDER BY w.recorded_at,w.id`,...window)
    .map(r=>r.deal+' · '+r.title);
  const intake=s.all('SELECT version FROM submissions WHERE client_id=? AND submitted_at>=? AND submitted_at<? ORDER BY version',...window)
    .map(r=>'Client intake submitted · Version '+r.version);
  const files=s.all(`SELECT f.name,f.purpose FROM attachments f LEFT JOIN engagements e ON e.id=f.engagement_id
    WHERE (e.client_id=? OR (f.client_id=? AND f.submission_id IS NOT NULL)) AND f.deleted_at IS NULL AND f.created_at>=? AND f.created_at<? ORDER BY f.created_at,f.id`,client,...window)
    .map(r=>r.name+' · '+r.purpose);
  const connections=new Map();
  for(const entry of s.all(`SELECT a.entity_id,a.details,n.company,n.person FROM audit_log a JOIN client_connections n ON n.client_id=a.client_id AND n.node_key=a.entity_id
    WHERE a.action='connection.saved' AND a.client_id=? AND a.at>=? AND a.at<? ORDER BY a.at,a.seq`,...window)) {
    const d=JSON.parse(entry.details),label=[d.company||entry.company,d.person??entry.person].filter(Boolean).join(' · ');
    connections.set(entry.entity_id,[label,d.health?healthStates[d.health]:'Connection updated',relationshipStages[d.stage],d.next_action].filter(Boolean).join(' · '));
  }
  const brief=s.get(`SELECT b.goals,b.deliverables,(SELECT json_extract(answers,'$.priorities') FROM submissions WHERE client_id=c.id
    AND submitted_at<? ORDER BY version DESC LIMIT 1) priorities FROM clients c LEFT JOIN project_briefs b ON b.client_id=c.id WHERE c.id=?`,until,client);
  const priorities=[brief.goals || brief.priorities,brief.deliverables && 'Deliverables · '+brief.deliverables].filter(Boolean);
  const contactNotes=s.all(`SELECT a.body,p.company,p.person FROM activity a JOIN cards p ON p.id=a.card_id
    WHERE a.client_id=? AND a.occurred_at>=? AND a.occurred_at<? AND a.kind='note' ORDER BY a.occurred_at,a.seq`,...window)
    .map(r=>[r.company,r.person,r.body].filter(Boolean).join(' · '));
  const focus=[['Introductions','weekly_intros'],['Social media activity','weekly_social'],['Press activity','weekly_press']];
  const weekNotes=s.all(`SELECT step,period,notes FROM project_steps WHERE client_id=? AND period BETWEEN ? AND ? AND notes<>'' AND step IN ('weekly_intros','weekly_social','weekly_press') ORDER BY period`,
    client,projectWeek(start),end);
  const sections=[...focus.map(([label,key])=>[label,[...evidence.activity[key],...weekNotes.filter(n=>n.step===key).map(n=>'Week of '+n.period+' · '+n.notes)]]),
    ['Goals and deliverables',priorities],['Completed and outcomes',evidence.otherCompleted],['Outstanding work',evidence.outstanding],
    ['Introductions and next steps',evidence.introductions],['Connection updates',[...connections.values()]],['Project milestones',milestones],
    ['Client notes',[...notes,...contactNotes]],['Intake and files',[...intake,...files]],['Pipeline changes',changes]];
  const body=[weeklyTitle(c.name),weekRange(start,end),...sections.map(([title,rows])=>title+'\n'+(rows.length?rows.map(v=>'• '+v).join('\n'):'No items recorded.'))].join('\n\n');
  return {client:c.name,engagement_id:engagement,owner_id:c.owner_id,start_day:start,end_day:end,sections:sections.map(([title,items])=>({title,items})),body,revision:digest(body)};
}
// Only the client's owner and admins can email the weekly update to the client.
const canSend=(actor,report)=>actor.kind==='user' && (actor.role==='admin' || actor.id===report.owner_id);

// Suggested recipient: the contact on the latest intake, else the deal's contact email.
function clientContact(s,clientId,engagementId) {
  const intake=s.get('SELECT answers FROM submissions WHERE client_id=? ORDER BY version DESC LIMIT 1',clientId);
  const deal=s.get('SELECT details FROM engagements WHERE id=?',engagementId);
  return (intake?decode(intake.answers):{}).contact_email || (deal?decode(deal.details):{}).contact_email || '';
}

const sendSchema=object({start_day:str(10),end_day:str(10),revision:str(128),to:str(254),source_key:str(420)},['start_day','end_day','revision','to','source_key']);

// Saves the previewed update as a report version and queues it to one recipient.
// The revision must match the preview the person read, so what they saw is exactly what is sent.
export function sendWeeklyUpdate(s,actor,clientId,input,zone) {
  requireHuman(actor);
  const d=validate(sendSchema,input),to=email(d.to);
  return s.tx(()=>{
    const report=weeklyPreview(s,actor,clientId,new URLSearchParams({start_day:d.start_day,end_day:d.end_day}),zone);
    if(!canSend(actor,report)) throw new AppError(403,'Only the client owner or an admin can send the weekly update.');
    const sourceKey='send:'+d.source_key;
    const existing=s.get('SELECT id,status FROM report_versions WHERE engagement_id=? AND source_key=?',report.engagement_id,sourceKey);
    if(existing) return {...existing,existing:true};
    if(d.revision!==report.revision) throw new AppError(409,'The weekly update changed. Refresh the preview before sending.');
    const rid=id();
    s.run("INSERT INTO report_versions(id,engagement_id,start_day,end_day,body,source_key,status,created_at) VALUES(?,?,?,?,?,?,'queued',?)",
      rid,report.engagement_id,report.start_day,report.end_day,report.body,sourceKey,iso());
    // Subject = the update's own title and date lines, so it always matches the text.
    queueMail(s,{key:'report:'+rid,deal:report.engagement_id,report:rid,kind:'weekly_report',to,
      subject:report.body.split('\n\n').slice(0,2).join(' · '),body:report.body});
    const dispatch=s.get('SELECT id FROM dispatches WHERE dedupe_key=?','report:'+rid);
    audit(s,actor,'report.queued','report',rid,clientId,{to});
    return {id:rid,status:'queued',dispatch_id:dispatch.id};
  });
}

export function registerWeeklyView(route,s,config,root) {
  const path=root+'/weekly-update';
  route('GET',path,({actor,ids,url})=>{
    const {engagement_id,owner_id,...preview}=weeklyPreview(s,actor,ids[0],url.searchParams,config.timeZone);
    const saved=s.all(`SELECT r.id,r.start_day,r.end_day,r.body,r.version,r.engagement_id,r.status,r.created_at,
      (SELECT d.recipient FROM dispatches d WHERE d.report_id=r.id ORDER BY d.created_at DESC LIMIT 1) recipient FROM report_versions r
      JOIN engagements e ON r.engagement_id=e.id WHERE e.client_id=? ORDER BY r.end_day DESC,r.created_at DESC,r.id`,ids[0]);
    const send=canSend(actor,{owner_id})?{to:clientContact(s,ids[0],engagement_id)}:null;
    return {...preview,saved,send,last_sent:lastSent(s,[ids[0]],'weekly_report')[ids[0]]||null};
  });
  route('POST',path+'/send',({actor,ids,data})=>sendWeeklyUpdate(s,actor,ids[0],data,config.timeZone));
  route('GET',path+'/(pdf|xlsx)',async({actor,ids,url,res})=>{
    const report=weeklyPreview(s,actor,ids[0],url.searchParams,config.timeZone);
    if(url.searchParams.get('revision')!==report.revision) throw new AppError(409,'The weekly update changed. Refresh the preview before exporting.');
    const format=ids[1],bytes=await weeklyReportFile(report,report.client,format,config);
    const name=report.client.replace(/[^a-z0-9]+/gi,'-').slice(0,70)||'Client';
    sendFile(res,{name:name+'-weekly-update-'+report.end_day+'.'+format,
      mime:format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',bytes});
  });
}
