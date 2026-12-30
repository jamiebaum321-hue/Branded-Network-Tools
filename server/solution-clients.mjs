import { changesBetween } from './audit-changes.mjs';
import { AppError, actorName, audit, canAccessClient, clientFor, decode, digest, id, iso, requireHuman } from './store.mjs';
import { bool, choice, email, int, object, str, time, validate } from './validation.mjs';
import { day, todayKey } from './engagements.mjs';
import { departments, groups, healthStates, introKinds, introOrigins, relationshipStages } from '../public/solution-model.mjs';

const clean = (value = '') => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const nodeKey = (company, person) => digest(JSON.stringify([clean(company), clean(person)]));
const text = (length) => str(length, 0);
const revision = int(0, 2147483647);
const category = choice(...Object.keys(groups));

export const noteSchema = object({
  client_id: str(80), body: str(8000), source_key: str(420), company: text(180), person: text(150), category, reportable: bool,
}, ['client_id','body','source_key']);

export function saveClientNote(s, a, input) {
  const d = validate(noteSchema, input);
  clientFor(s, a, d.client_id);
  return s.tx(() => {
    const existing = s.get('SELECT id FROM client_notes WHERE client_id=? AND source_key=?', d.client_id, d.source_key);
    if (existing) return existing;
    const key = id();
    s.run('INSERT INTO client_notes(id,client_id,body,author,created_at,company,person,category,source_key,reportable) VALUES(?,?,?,?,?,?,?,?,?,?)', key, d.client_id, d.body, actorName(a), iso(),
      d.company || '', d.person || '', d.category || 'other', d.source_key, Number(d.reportable === true));
    audit(s, a, 'client.note_added', 'client_note', key, d.client_id);
    return {id:key};
  });
}

function mergeConnection(nodes, source, record) {
  const company = record.company?.trim() || '', person = record.person?.trim() || '';
  if (!company && !person) return;
  const key = nodeKey(company, person);
  let node = nodes.get(key);
  if (!node) {
    node = {key,company,person,category:'other',health:'unrated',stage:'identified',next_action:'',due:'',owner_id:null,notes:'',version:0,sources:[]};
    nodes.set(key, node);
  }
  if (record.category && (node.category === 'other' || record.category === 'priority')) node.category = record.category;
  if (source.at && (!node.added_at || source.at<node.added_at)) node.added_at=source.at;
  for(const field of ['title','email']) if(record[field] && !node[field]) node[field]=record[field];
  if (record.stage) node.stage = record.stage;
  for (const field of ['next_action','owner_id','due','card_id','suggestion_id']) if (record[field]) node[field] = record[field];
  if (!node.sources.some((row) => row.type === source.type && row.id === source.id && row.detail === source.detail)) node.sources.push(source);
}

// Load map sources in batches so the portfolio boards also show targets that only exist in intake or CRM research.
export function mapInputs(s,ids) {
  const data=new Map(ids.map(id=>[id,{intakes:[],notes:[],suggestions:[],cards:[],saved:[],events:[]}]));
  if(!ids.length) return data;
  const selected='IN (SELECT value FROM json_each(?))',arg=JSON.stringify(ids);
  function collect(field,sql,convert=row=>row) {
    for(const row of s.all(sql,arg)) data.get(row.client_id)[field].push(convert(row));
  }
  collect('intakes','SELECT client_id,id,version,answers,submitted_at FROM submissions WHERE client_id '+selected+' ORDER BY version DESC',
    row=>({...row,answers:decode(row.answers)}));
  collect('intakes',`SELECT coalesce(e.client_id,f.client_id) client_id,f.id,f.name,f.purpose,f.created_at,l.rows
    FROM attachments f JOIN attachment_lists l ON l.file_id=f.id LEFT JOIN engagements e ON e.id=f.engagement_id
    WHERE (e.client_id IS NOT NULL OR f.submission_id IS NOT NULL) AND f.deleted_at IS NULL AND coalesce(e.client_id,f.client_id) ${selected} ORDER BY f.created_at DESC,f.id`,
    row=>({id:row.id,file:row.name,submitted_at:row.created_at,answers:{[row.purpose]:decode(row.rows)}}));
  collect('notes','SELECT client_id,id,body,author,created_at,company,person,category FROM client_notes WHERE client_id '+selected+' ORDER BY created_at DESC,id');
  collect('suggestions',`SELECT s.*,r.tier,r.next_action FROM suggestions s LEFT JOIN introduction_research r ON r.suggestion_id=s.id
    WHERE s.status<>'dismissed' AND s.client_id ${selected}`);
  collect('cards',`SELECT p.*,EXISTS(SELECT 1 FROM activity x WHERE x.card_id=p.id AND x.kind='introduction') introduced FROM cards p WHERE p.client_id ${selected}`);
  collect('saved','SELECT * FROM client_connections WHERE client_id '+selected);
  collect('events','SELECT * FROM connection_events WHERE client_id '+selected);
  collect('events',`SELECT a.id,a.client_id,a.kind,a.occurred_at,a.logged_at recorded_at,a.actor author,a.body notes,p.company,p.person
    FROM activity a JOIN cards p ON p.id=a.card_id WHERE a.kind IN ('sent','reply','introduction') AND a.client_id ${selected}`,
    row=>({...row,node_key:nodeKey(row.company,row.person),kind:row.kind==='introduction'?'sent':row.kind,legacy:true}));
  return data;
}
export function relationshipMap({intakes,notes,suggestions,cards,saved:overrides,events}) {
  const nodes = new Map();
  for (const intake of intakes) {
    for (const [field, group] of [['priority_targets','priority'],['partnerships','strategic']]) {
      for (const item of intake.answers[field] || []) {
        mergeConnection(nodes, {type:intake.file?'file':'intake', id:intake.id, at:intake.submitted_at, label:intake.file || 'Intake '+intake.version,
          detail:[item.relationship,item.notes].filter(Boolean).join(' · '), link:item.link || ''},
        {company:item.company,person:item.contact,title:item.title,email:item.email,category:group});
      }
    }
  }
  for (const item of suggestions) {
    const evidence = decode(item.evidence).map((row) => row.detail).filter(Boolean).join(' · ');
    mergeConnection(nodes, {type:'research',id:item.id,at:item.created_at,label:item.source || 'Research',detail:[item.reason,evidence].filter(Boolean).join(' · ')},
      {...item, suggestion_id:item.id});
  }
  const progress = {to_contact:'planning',reached_out:'contacted',in_conversation:'followup',closed:'closed'};
  for (const card of cards) {
    mergeConnection(nodes, {type:'card',id:card.id,at:card.created_at,label:'Introduction activity',detail:card.outcome || card.fit_reason},
      {...card,stage:card.introduced && card.stage!=='closed'?'introduced':progress[card.stage],next_action:card.next_step,due:card.due_at?.slice(0,10),card_id:card.id});
  }
for (const note of notes) {
    const source={type:'note',id:note.id,at:note.created_at,label:note.author+' · Note',detail:note.body};
    if (note.company || note.person) mergeConnection(nodes,source,note);
    for (const line of note.body.split(/\r?\n/)) {
      const match=/^\s*(?:[-*]\s*)?(target|partner|channel|introduction)\s*:\s*([^|]+?)(?:\s*\|\s*(.+))?\s*$/i.exec(line);
      if (!match || match[2].length>180 || (match[3]?.length||0)>150) continue;
      const type=match[1].toLowerCase();
      mergeConnection(nodes,source,{company:match[2],person:match[3],category:type==='target'?'priority':type==='introduction'?'other':'strategic'});
    }
  }
  const removed=new Set(overrides.filter(saved=>saved.removed_at).map(saved=>saved.node_key));
  for (const saved of overrides) {
    const node = nodes.get(saved.node_key) || {key:saved.node_key,sources:[]};
    const added=[node.added_at,saved.added_at].filter(Boolean).sort()[0] || '';
    Object.assign(node,saved,{added_at:added});
    nodes.set(node.key,node);
  }
  const histories=new Map();
  for(const event of events.sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at)||b.recorded_at.localeCompare(a.recorded_at)||b.id.localeCompare(a.id))) {
    if(!histories.has(event.node_key)) histories.set(event.node_key,[]);
    histories.get(event.node_key).push(event);
  }
  for(const n of nodes.values()) {
    n.events=histories.get(n.key)||[];
    const sent=n.events.find(e=>['sent','followup'].includes(e.kind));
    const response=n.events.find(e=>['reply','handoff','scheduled','meeting','outcome'].includes(e.kind));
    const lastDecision=n.events.find(e=>['sent','followup','no_reply','reply','handoff','scheduled','missed','meeting','outcome','bcc'].includes(e.kind));
    n.unanswered=n.stage!=='closed' && Boolean(lastDecision && ['sent','followup','no_reply'].includes(lastDecision.kind));
    const openSignal=n.events.find(e=>['opened','unopened'].includes(e.kind) && (!sent || e.occurred_at>=sent.occurred_at));
    n.open_signal=openSignal?.kind||'unknown';n.open_confirmed=n.open_signal==='opened';
    n.last_sent=sent?.occurred_at||'';n.last_response=response?.occurred_at||'';
    // Branded was dropped to BCC and nobody has checked in since: someone should follow up.
    n.bcc=n.stage!=='closed' && lastDecision?.kind==='bcc';
    n.needs_followup=n.stage!=='closed' && (n.unanswered || n.bcc || lastDecision?.kind==='missed' || Boolean(n.next_action || n.due));
  }
  const byCompany=new Map();
  for (const node of nodes.values()) {
    if (!node.company || !node.person) continue;
    const key=clean(node.company);
    const people=byCompany.get(key) || [];
    people.push(node);
    byCompany.set(key,people);
  }
  for (const node of nodes.values()) {
    if (node.person || node.version || node.card_id || node.suggestion_id) continue;
    const matches=byCompany.get(clean(node.company));
    if (matches?.length!==1) continue;
    const person=matches[0];
    for (const source of node.sources) mergeConnection(nodes,source,{company:person.company,person:person.person,category:person.version?person.category:node.category});
    nodes.delete(node.key);
  }
  const words = (v) => ' '+clean(v).replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
  for (const note of notes) {
    const body = words(note.body);
    for (const node of nodes.values()) {
      if (node.sources.some((x) => x.type==='note' && x.id===note.id)) continue;
      if ([node.company,node.person].some((v) => v && v.trim().length>=3 && body.includes(words(v))))
        node.sources.push({type:'note',id:note.id,at:note.created_at,label:note.author+' · Note',detail:note.body});
    }
  }
  // A connection someone removed stays hidden even while its intake, note or research source still names it.
  for (const key of removed) nodes.delete(key);
  return [...nodes.values()].sort((a,b) => (a.company || a.person).localeCompare(b.company || b.person) || a.person.localeCompare(b.person));
}

const personFields = {
  first_name:text(100), last_name:text(100), email:text(254), phone:text(70), title:text(150),
  department:choice(...departments), notes:text(2500),
};

function directory(s, client, intakes) {
  const people = new Map(), byName = new Map(), byEmail = new Map();
  function add(person, source, explicitKey) {
    const address = clean(person.email), name = clean([person.first_name,person.last_name].filter(Boolean).join(' '));
    if (!address && !name) return;
    const matched = byName.get(name);
    const sameName = matched && (!address || !people.get(matched)?.email || clean(people.get(matched).email)===address);
    const natural = digest(address || name);
    const key = explicitKey || byEmail.get(address) || (people.has(natural) && natural) || (sameName && matched) || natural;
    const previous = people.get(key) || {key,version:0,first_name:'',last_name:'',email:'',phone:'',title:'',department:'',notes:'',source};
    for (const field of Object.keys(personFields)) if (explicitKey || (!previous.version && !previous[field] && person[field])) previous[field] = person[field] || '';
    if (previous.department) previous.department=departments.find((d)=>clean(d)===clean(previous.department)) || 'Other';
    if (explicitKey) {previous.version = person.version; previous.source = source;}
    if (address) byEmail.set(address,key);
    if (name) byName.set(name,key);
    people.set(key,previous);
  }
  // Curated identities take precedence, including when a later intake changes the email.
  for (const row of s.all('SELECT * FROM client_people WHERE client_id=?',client)) add(row,'Client group',row.person_key);
  for (const intake of intakes) {
    for (const row of intake.answers.team || []) add(row,intake.file || 'Intake '+intake.version);
    const a=intake.answers;
    if (a.contact_name || a.contact_email) {
      const [first_name='',...tail]=(a.contact_name || '').trim().split(/\s+/);
      add({first_name,last_name:tail.join(' '),email:a.contact_email,phone:a.phone},'Intake '+intake.version);
    }
  }
  // The contact typed in Add client or on an engagement. Added last, so a saved contact or an intake answer wins.
  for (const row of s.all("SELECT details FROM engagements WHERE client_id=? AND line='solutions' ORDER BY created_at DESC,id",client)) {
    const {contact='',contact_email=''}=decode(row.details), [first_name='',...tail]=contact.trim().split(/\s+/);
    add({first_name,last_name:tail.join(' '),email:contact_email},'Engagement');
  }
  return [...people.values()].sort((a,b) => (a.last_name+' '+a.first_name).localeCompare(b.last_name+' '+b.first_name));
}

export function clientWorkspace(s, a, client) {
  const customer = clientFor(s,a,client);
  const inputs=mapInputs(s,[client]).get(client);
  return {client:customer,notes:inputs.notes,connections:relationshipMap(inputs),people:directory(s,client,inputs.intakes)};
}

const sentKinds = ['sent', 'followup', 'no_reply'];
const responseKinds = ['reply', 'handoff', 'scheduled', 'meeting', 'outcome'];
const decisionKinds = [...sentKinds, ...responseKinds, 'missed', 'bcc'];

// One status per introduction, most urgent first:
// closed > moved to BCC > needs follow-up (the follow-up date passed with no activity since) >
// not started (nothing sent yet) > waiting (sent, no response) > replied.
export function trackerStatus(n, { today, zone }) {
  if (n.stage === 'closed') return 'closed';
  if (n.bcc) return 'bcc';
  const latest = n.events[0];
  if (n.due && n.due < today && (!latest || todayKey(zone, new Date(latest.occurred_at)) < n.due)) return 'followup';
  const decision = n.events.find(e => decisionKinds.includes(e.kind));
  if (!decision) return 'notstarted';
  return responseKinds.includes(decision.kind) ? 'replied' : 'waiting';
}

// The project boards use the same follow-up rule as Overview, so both pages show the same count.
export function projectConnections(s,clients,today,zone) {
  const inputs=mapInputs(s,clients.map(c=>c.id));
  return clients.flatMap(c=>relationshipMap(inputs.get(c.id)).map(n=>({
    client_id:c.id,client:c.name,key:n.key,company:n.company,person:n.contact_name||n.person,category:n.category,stage:n.stage,
    owner_id:n.owner_id,unanswered:n.unanswered,needs_followup:trackerStatus(n,{today,zone})==='followup',due:n.due,next_action:n.next_action,
    last_event:n.events[0]?.kind||'',last_at:n.events[0]?.occurred_at||'',sent:n.events.filter(e=>e.kind==='sent').map(e=>({at:e.occurred_at,author:e.author,copied:Boolean(e.solutions_copied)}))
  })));
}

export const connectionSchema = object({
  client_id:str(80), key:text(64), version:revision, company:text(180), person:text(150), category,
  health:choice(...Object.keys(healthStates)), stage:choice(...Object.keys(relationshipStages)), next_action:text(400),
  due:text(10), owner_id:text(80), notes:text(4000), contact_name:text(150), title:text(150), email:text(254), origin:choice('',...Object.keys(introOrigins)), reportable:bool,
}, ['client_id','version','company','person','category','health','stage']);

// Saving a connection is internal. `reportable` puts this save under "Connection updates" in the client's weekly update.
export function saveConnection(s,a,input) {
  const d=validate(connectionSchema,input);
  clientFor(s,a,d.client_id);
  if (!d.company && !d.person) throw new AppError(400,'Enter a company or a person.');
  const key=nodeKey(d.company,d.person);
  if(d.email) d.email=email(d.email);
  if (d.key && d.key!==key) throw new AppError(400,'Use the original connection name.');
  if (d.due) day(d.due);
  if (d.owner_id && !canAccessClient(s,d.owner_id,d.client_id)) throw new AppError(400,'Choose a client team member.');
  return s.tx(() => {
    const old=s.get('SELECT * FROM client_connections WHERE client_id=? AND node_key=?',d.client_id,key);
    // Adding a removed connection again brings it back with its history.
    if ((old?.removed_at ? 0 : old?.version || 0)!==d.version) throw new AppError(409,'This connection changed. Reopen it to see the latest version.');
    const next=(old?.version || 0)+1;
    s.run(`INSERT INTO client_connections(client_id,node_key,company,person,category,health,stage,next_action,due,owner_id,notes,version,added_at,title,email,origin,contact_name)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(client_id,node_key) DO UPDATE SET
      category=excluded.category,health=excluded.health,stage=excluded.stage,next_action=excluded.next_action,due=excluded.due,removed_at=NULL,
      owner_id=excluded.owner_id,notes=excluded.notes,version=excluded.version,title=excluded.title,email=excluded.email,origin=excluded.origin,contact_name=excluded.contact_name`,
      d.client_id,key,d.company,d.person,d.category,d.health,d.stage,d.next_action ?? old?.next_action ?? '',d.due ?? old?.due ?? '',(d.owner_id ?? old?.owner_id) || null,d.notes ?? old?.notes ?? '',next,iso(),d.title??old?.title??'',d.email??old?.email??'',d.origin??old?.origin??'',d.contact_name??old?.contact_name??'');
    audit(s,a,'connection.saved','connection',key,d.client_id,{company:d.company,person:d.contact_name??d.person,health:d.health,stage:d.stage,next_action:d.next_action||'',due:d.due ?? old?.due ?? '',...(d.reportable?{reportable:true}:{}),
      ...(old?changesBetween(old,s.get('SELECT category,health,stage,next_action,due,owner_id,notes,title,email,origin,contact_name FROM client_connections WHERE client_id=? AND node_key=?',d.client_id,key)):{})});
    return {key,version:next};
  });
}

export const removeConnectionSchema = object({client_id:str(80), key:str(64)});
// Takes a connection off the map. Its history is kept, and adding the same name again restores it.
export function removeConnection(s,a,input) {
  const d=validate(removeConnectionSchema,input);
  const customer=clientFor(s,a,d.client_id);
  requireHuman(a);
  if(a.role!=='admin' && customer.owner_id!==a.id) throw new AppError(403,'Only the client owner or an administrator can delete from the map.');
  return s.tx(() => {
    const node=clientWorkspace(s,a,d.client_id).connections.find(n=>n.key===d.key);
    if(!node) throw new AppError(404,'This connection is no longer on the map.');
    const at=iso();
    s.run(`INSERT INTO client_connections(client_id,node_key,company,person,category,health,stage,next_action,due,owner_id,notes,version,added_at,title,email,removed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?) ON CONFLICT(client_id,node_key) DO UPDATE SET removed_at=excluded.removed_at,version=client_connections.version+1`,
      d.client_id,d.key,node.company||'',node.person||'',node.category,node.health,node.stage,node.next_action||'',node.due||'',node.owner_id||null,node.notes||'',
      node.added_at||at,node.title||'',node.email||'',at);
    audit(s,a,'connection.removed','connection',d.key,d.client_id,{company:node.company,person:node.contact_name||node.person});
    return {ok:true};
  });
}

export const introEventSchema=object({
  client_id:str(80),key:str(64),kind:choice(...Object.keys(introKinds)),occurred_at:str(40),
  notes:text(8000),internal_notes:text(8000),reportable:bool,meeting_at:text(40),recipient:text(150),recipient_title:text(150),recipient_email:text(254),
  next_action:text(400),due:text(10),solutions_copied:bool,source_key:str(420)
},['client_id','key','kind','occurred_at','source_key']);

// The stage each kind of update moves an introduction to, and the newest update that counts.
const eventStage={sent:'introduced',followup:'followup',no_reply:'followup',reply:'followup',handoff:'followup',scheduled:'followup',missed:'followup',meeting:'followup',bcc:'followup'};
const latestState=events=>events.find(e=>Object.hasOwn(eventStage,e.kind) || e.kind==='outcome');

export function recordIntroduction(s,a,input,config={}) {
  const d=validate(introEventSchema,input);
  clientFor(s,a,d.client_id);
  const occurred=time(d.occurred_at),at=iso();
  // A new introduction gets a follow-up two days later unless a date was given, counted in days on the workspace's calendar.
  if(d.kind==='sent' && !d.due) d.due=new Date(Date.parse(todayKey(config.timeZone,new Date(occurred)))+2*86400000).toISOString().slice(0,10);
  if(d.recipient_email) d.recipient_email=email(d.recipient_email);
  if(d.meeting_at) d.meeting_at=time(d.meeting_at);
  if(d.due) day(d.due);
  if(d.kind==='handoff' && ![d.recipient,d.recipient_title,d.recipient_email].some(Boolean)) throw new AppError(400,'Enter the person, role or email for the handoff.');
  if(['note','outcome'].includes(d.kind) && !d.notes && !d.internal_notes) throw new AppError(400,'Describe the note or outcome.');
  return s.tx(()=>{
    const duplicate=s.get('SELECT id,node_key,kind FROM connection_events WHERE client_id=? AND source_key=?',d.client_id,d.source_key);
    if(duplicate) {
      if(duplicate.node_key!==d.key || duplicate.kind!==d.kind) throw new AppError(409,'This activity reference has already been used.');
      return {id:duplicate.id};
    }
    const node=clientWorkspace(s,a,d.client_id).connections.find(n=>n.key===d.key);
    if(!node) throw new AppError(404,'Introduction target not found.');
    if(!node.version) {
      s.run(`INSERT INTO client_connections(client_id,node_key,company,person,category,health,stage,next_action,due,owner_id,notes,version,added_at,title,email)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`,d.client_id,d.key,node.company,node.person,node.category,node.health,node.stage,node.next_action||'',node.due||'',
        node.owner_id||null,node.notes||'',node.added_at||at,node.title||'',node.email||'');
    }
    const idValue=id();
    s.run(`INSERT INTO connection_events(id,client_id,node_key,kind,occurred_at,recorded_at,author,notes,recipient,recipient_title,recipient_email,next_action,due,solutions_copied,source_key,meeting_at,internal_notes,reportable)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,idValue,d.client_id,d.key,d.kind,occurred,at,actorName(a),d.notes||'',d.recipient||'',d.recipient_title||'',d.recipient_email||'',
      d.next_action||'',d.due||'',Number(Boolean(d.solutions_copied)),d.source_key,d.meeting_at||'',d.internal_notes||'',Number(d.reportable!==false));
    // Backfilled history must not overwrite more recent relationship state.
    const stage=eventStage, lastState=latestState(node.events);
    const latest=!lastState || occurred>=lastState.occurred_at;
    const newestAction=node.events.find(e=>e.next_action || e.due);
    const applyAction=!newestAction || occurred>=newestAction.occurred_at;
    // Activity on or after the follow-up date means that follow-up happened: clear the date unless a new one was given.
    const followedUp=Boolean(node.due) && todayKey(config.timeZone,new Date(occurred))>=node.due;
    s.run('UPDATE client_connections SET stage=?,next_action=?,due=?,version=version+1 WHERE client_id=? AND node_key=?',
      latest && node.stage!=='closed'?(stage[d.kind]||node.stage):node.stage,
      applyAction && d.next_action?d.next_action:node.next_action||'',applyAction && d.due?d.due:followedUp?'':node.due||'',d.client_id,d.key);
    audit(s,a,'introduction.activity','connection',d.key,d.client_id,{kind:d.kind,event:idValue,
      ...changesBetween(node,s.get('SELECT stage,next_action,due FROM client_connections WHERE client_id=? AND node_key=?',d.client_id,d.key))});
    return {id:idValue};
  });
}

export const introEditSchema=object({
  client_id:str(80),key:str(64),event:str(80),version:revision,kind:choice(...Object.keys(introKinds)),occurred_at:str(40),
  notes:text(8000),internal_notes:text(8000),reportable:bool,meeting_at:text(40),recipient:text(150),recipient_title:text(150),recipient_email:text(254),solutions_copied:bool,
},['client_id','key','event','version','kind','occurred_at','reportable']);

// Corrects a saved update. The person's next action and follow-up date are their current plan, so they are changed on the person, not here.
export function editIntroduction(s,a,input) {
  requireHuman(a);
  const d=validate(introEditSchema,input);
  clientFor(s,a,d.client_id);
  const occurred=time(d.occurred_at), meeting=d.meeting_at?time(d.meeting_at):'', address=d.recipient_email?email(d.recipient_email):'';
  if(d.kind==='handoff' && ![d.recipient,d.recipient_title,address].some(Boolean)) throw new AppError(400,'Enter the person, role or email for the handoff.');
  if(['note','outcome'].includes(d.kind) && !d.notes && !d.internal_notes) throw new AppError(400,'Describe the note or outcome.');
  return s.tx(()=>{
    const find=()=>clientWorkspace(s,a,d.client_id).connections.find(n=>n.key===d.key), node=find();
    const old=s.get('SELECT * FROM connection_events WHERE id=? AND client_id=? AND node_key=?',d.event,d.client_id,d.key);
    if(!node || !old) throw new AppError(404,'This update is no longer available. Refresh the page.');
    if(node.version!==d.version) throw new AppError(409,'This introduction changed. Reopen the update to see the latest version.');
    s.run(`UPDATE connection_events SET kind=?,occurred_at=?,notes=?,internal_notes=?,reportable=?,meeting_at=?,recipient=?,recipient_title=?,recipient_email=?,solutions_copied=? WHERE id=?`,
      d.kind,occurred,d.notes||'',d.internal_notes||'',Number(d.reportable),meeting,d.recipient||'',d.recipient_title||'',address,Number(Boolean(d.solutions_copied)),d.event);
    // The stage follows a corrected update only while the updates set it. A stage someone chose by hand stays.
    const before=eventStage[latestState(node.events)?.kind], after=eventStage[latestState(find().events)?.kind];
    s.run('UPDATE client_connections SET stage=?,version=version+1 WHERE client_id=? AND node_key=?',after && before===node.stage?after:node.stage,d.client_id,d.key);
    audit(s,a,'introduction.activity_edited','connection',d.key,d.client_id,{event:d.event,...changesBetween(old,s.get(`SELECT kind,occurred_at,notes,internal_notes,reportable,
      meeting_at,recipient,recipient_title,recipient_email,solutions_copied FROM connection_events WHERE id=?`,d.event))});
    return {id:d.event};
  });
}

export const contactSchema = object({client_id:str(80),key:text(64),version:revision,...personFields}, ['client_id','version','first_name','last_name']);
export function savePerson(s,a,input) {
  const d=validate(contactSchema,input);
  clientFor(s,a,d.client_id);
  if (!d.first_name && !d.last_name && !d.email) throw new AppError(400,'Enter a name or an email address.');
  if (d.email) d.email=email(d.email);
  return s.tx(() => {
    const people=directory(s,d.client_id,mapInputs(s,[d.client_id]).get(d.client_id).intakes);
    const existing=d.key ? people.find((row)=>row.key===d.key) : null;
    if (d.key && !existing) throw new AppError(404,'Contact not found.');
    const duplicate = d.email && people.find((row)=>row.email && clean(row.email)===clean(d.email) && row.key!==d.key);
    if (duplicate) throw new AppError(409,'This email already belongs to a contact in this client group.');
    const key=d.key || digest(clean(d.email || [d.first_name,d.last_name].filter(Boolean).join(' ')));
    if ((!d.key && people.some((row)=>row.key===key)) || (existing?.version || 0)!==d.version)
      throw new AppError(409,'Reopen the existing contact before saving changes.');
    s.run(`INSERT INTO client_people VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(client_id,person_key) DO UPDATE SET
      first_name=excluded.first_name,last_name=excluded.last_name,email=excluded.email,phone=excluded.phone,title=excluded.title,
      department=excluded.department,notes=excluded.notes,version=excluded.version`,
      d.client_id,key,d.first_name,d.last_name,d.email ?? existing?.email ?? '',d.phone ?? existing?.phone ?? '',d.title ?? existing?.title ?? '',
      (d.department ?? existing?.department) || 'Other',d.notes ?? existing?.notes ?? '',d.version+1);
    const saved=s.get('SELECT first_name,last_name,email,phone,title,department,notes FROM client_people WHERE client_id=? AND person_key=?',d.client_id,key);
    audit(s,a,'client.contact_saved','client_person',key,d.client_id,{name:[saved.first_name,saved.last_name].filter(Boolean).join(' ') || saved.email,
      ...(existing?changesBetween(existing,saved):{})});
    return {key,version:d.version+1};
  });
}
