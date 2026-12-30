import { dealMoney, hasValue, moneyCard, moneyText, pipelineSummary, salesSummary, sumMoney, firstYearValue } from '../public/sales-summary.mjs';
import { guides, guideFor } from '../public/tutorial-content.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { randomUUID, createHash } from 'node:crypto';
import pg from 'pg';
import { uploadPartBytes } from '../public/solution-model.mjs';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { bootstrap } from '../server/accounts.mjs';
import { createApp } from '../server/app.mjs';
import { openStore } from '../server/store.mjs';
import { classifyMessage, drainMail, mailSettings, pollFolder } from '../server/mail.mjs';
import { accountingFileUrl } from '../server/files.mjs';
import { todayKey } from '../server/engagements.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const adminEmail = 'admin@example.test';
const password = 'Example-Test-Password-24';
const past = () => new Date(Date.now() - 86400000).toISOString();
const future = () => new Date(Date.now() + 86400000).toISOString();

async function fixture(t) {
  let database = ':memory:';
  let cleanupDatabase;
  if (process.env.BRANDED_TEST_DATABASE_URL) {
    const url = new URL(process.env.BRANDED_TEST_DATABASE_URL);
    if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname)) throw new Error('Use a local disposable Postgres for tests.');
    const control = new pg.Client({connectionString: url.href});
    await control.connect();
    const schema = 'qa_' + randomUUID().replaceAll('-', '');
    await control.query('CREATE SCHEMA ' + schema);
    url.searchParams.set('options', '-c search_path=' + schema + ',public');
    database = url.href;
    cleanupDatabase = async () => {
      await control.query('DROP SCHEMA ' + schema + ' CASCADE');
      await control.end();
    };
  }
  const store = openStore(database);
  const config = { production: false, demo: false, origin: new URL('http://127.0.0.1:1'), timeZone: 'America/New_York', mediaFollowupDays: 3,
    linkSecret: 'disposable-test-link-secret-0123456789', oauth: null, mcpOrigins: new Set(),
    pdfPython: process.env.PDF_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), pdfFont: process.env.PDF_FONT_PATH };
  const server = createApp(store, config);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  config.origin = new URL(`http://127.0.0.1:${server.address().port}`);
  config.mcpOrigins.add(config.origin.origin);
  t.after(async () => {
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
    store.db.close();
    if (cleanupDatabase) await cleanupDatabase();
  });
  const request = (path, { method = 'GET', body, cookie, headers = {} } = {}) => fetch(new URL(path, config.origin), {
    method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json', Origin: config.origin.origin } : {}), ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const check = async (path, options, expected = 200) => {
    const res = await request(path, options);
    const result = await res.json();
    assert.equal(res.status, expected, `${path}: ${JSON.stringify(result)}`);
    return { result, res };
  };
  const setup = bootstrap(store, 'First Admin', adminEmail);
  const activate = async (link) => {
    const { result, res } = await check(`/api${link}`, { method: 'POST', body: { password } });
    return { user: result.user, cookie: res.headers.get('set-cookie').split(';')[0] };
  };
  const owner = await activate(setup.path);
  const as = (cookie = owner.cookie) => async (path, body, method, status) => (await check(path, {
    cookie, method: method || (body === undefined ? 'GET' : 'POST'), ...(body === undefined ? {} : { body }),
  }, status)).result;
  const admin = as();
  const addClient = async (name = 'Sample Client', other = {}) => (await admin('/api/clients', { name, ...other })).client;
  const addCard = async (client, other = {}) => (await admin('/api/cards', { client_id: client.id, company: 'Sample Restaurant', person: 'Alex Example', ...other })).card;
  const tokenFor = async (client) => (await admin('/api/admin/job-tokens', {
    label: 'Test job', all_clients: false, client_ids: [client.id], days: 1,
  })).token;
  let rpcId = 0;
  const rpc = async (token, method, params = {}, status = 200, headers = {}) => {
    const response = await request('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: ++rpcId, method, params },
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', ...headers } });
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    return json.result ?? json.error;
  };
  const call = async (token, name, args) => (await rpc(token, 'tools/call', { name, arguments: args })).structuredContent;
  return { store, config, request, check, activate, owner, as, admin, addClient, addCard, tokenFor, rpc, call };
}

test('new and existing engagements share one client profile and separate agreement handoffs',async t=>{
  const f=await fixture(t),root='/api/workspaces/solutions/engagements';
  const request={client_mode:'new',company:'Summit Dining',request_id:'summit-first',details:{contact:'Kai Stone',pipeline_note:'Expansion in May'}};
  const first=await f.admin(root,request);
  assert.deepEqual(await f.admin(root,request),first);
  await f.admin(root,{...request,request_id:'different'},'POST',409);
  const path='/api/clients/'+first.client_id;
  assert.deepEqual((await f.admin('/api/clients?q=summit')).items.map(c=>c.id),[first.client_id]);
  const next=await f.admin(root,{client_mode:'existing',client_id:first.client_id,title:'New region',stage:'first_engagement'});
  await f.admin('/api/engagements/'+next.id,{version:1,stage:'signed'},'PATCH',400);
  await f.admin('/api/engagements/'+next.id,{version:1,stage:'signed',details:{deal_value:1250000}},'PATCH');
  const client=await f.admin(path);
  assert.equal(client.engagement_id,next.id);
  assert.deepEqual(new Set(client.engagements.map(d=>d.id)),new Set([first.id,next.id]));
  assert.equal(f.store.get("SELECT count(*) n FROM dispatches WHERE kind='agreement_signed' AND engagement_id=?",next.id).n,1);
  const direct=await f.addClient('Bay Dining',{pipeline_stage:'first_engagement',contact:'Mara',contact_email:'mara@example.test'});
  const list=(await f.admin('/api/workspaces/solutions')).deals.filter(d=>d.client_id===direct.id);
  assert.equal(list.length,1);assert.equal(list[0].stage,'first_engagement');assert.equal(list[0].details.contact,'Mara');
  await f.admin(root,{client_mode:'new',company:'Broken stage',stage:'signed'},'POST',400);
  assert.equal((await f.admin('/api/clients?q=Broken%20stage')).items.length,0);
  // Client Portal filters and sort: Stage and Signed follow the client's main engagement, empty values sort last.
  const ids=async q=>(await f.admin('/api/clients?'+q)).items.map(c=>c.id);
  const listed=await f.admin('/api/clients');
  assert(listed.stages.some(s=>s.id==='signed'));
  assert.deepEqual(await ids('stage=signed'),[first.client_id]);
  assert.deepEqual(await ids('stage=first_engagement'),[direct.id]);
  assert.deepEqual(await ids('stage=signed&stage=first_engagement&sort=name&dir=desc'),[first.client_id,direct.id]);
  const day=new Date().toISOString().slice(0,10);
  assert.deepEqual(await ids('signed_from='+day),[first.client_id]);
  assert.deepEqual(await ids('signed_to=2000-01-01'),[]);
  assert.equal((await ids('sort=signed'))[0],first.client_id);
  assert.equal((await ids('sort=signed&dir=desc'))[0],first.client_id);
  assert.equal((await ids('owner='+listed.items[0].owner_id)).length,listed.items.length);
  assert.deepEqual(await ids('owner=nobody'),[]);
  await f.admin('/api/clients?sort=nonsense',undefined,'GET',400);
  const member=await f.admin('/api/admin/accounts',{name:'New member',email:'member-only@example.test',role:'member',workspaces:['solutions']});
  const as=f.as((await f.activate(member.setup.path)).cookie);
  await as(root,{client_mode:'existing',client_id:first.client_id},'POST',404);
  await as(path,undefined,'GET',404);
});

test('intake email queues once through the configured sender and honors link revocation',async t=>{
  const f=await fixture(t),c=await f.addClient('Sage House'),path='/api/clients/'+c.id+'/form-link';
  const input={recipient:'sage@example.test',request_id:'send-12'};
  await f.admin(path+'/email',input,'POST',409);
  f.config.mail={tenant:'test',app:'test',secret:'test',sender:'staff@example.test'};
  assert.equal((await f.admin('/api/clients/'+c.id)).intake_email_ready,true);
  for(let i=0;i<2;i++) assert.equal((await f.admin(path+'/email',input)).status,'queued');
  const d=f.store.get("SELECT count(*) count,body,recipient FROM dispatches WHERE kind='client_intake' GROUP BY body,recipient");
  assert.equal(d.count,1);assert.equal(d.recipient,input.recipient);assert(!d.body.includes('/onboard/'));
  const link=(await f.admin(path,{})).path,deliveries=[];
  await drainMail(f.store,f.config,'fixture',async(url,options)=>{
    deliveries.push(JSON.parse(options.body).message);return new Response(null,{status:202});
  });
  assert.equal(deliveries.length,1);assert(deliveries[0].body.content.includes(link));
  // The send popup previews the email with these same functions, so it must match what was delivered exactly.
  const {brandedEmail,intakeMessage}=await import('../public/email-brand.mjs'),message=intakeMessage('Sage House');
  assert.equal(deliveries[0].subject,message.subject);
  assert.equal(deliveries[0].body.content,brandedEmail({kind:'client_intake',...message},f.config.origin,new URL(link,f.config.origin).href).html);
  await f.admin(path+'/email',{...input,request_id:'send-13'});await f.admin(path+'/revoke',{});
  await drainMail(f.store,f.config,'fixture',async()=>{throw Error('Revoked form reached the mail transport');});
  assert.equal(f.store.get("SELECT count(*) n FROM dispatches WHERE kind='client_intake' AND status='cancelled'").n,1);
});

test('a registered deployment hostname has its own same-origin session boundary', async t => {
  const f = await fixture(t);
  const publicOrigin = f.config.origin.origin;
  const serviceHost = 'assigned-alias.vercel.app';
  f.config.appHosts = new Set([serviceHost]);
  function status(host, origin) {
    return new Promise((resolve, reject) => {
      const headers = { Host: host };
      if (origin) Object.assign(headers, { Origin: origin, 'Content-Type': 'application/json' });
      const req = httpRequest(new URL('/api/session', publicOrigin), { method: origin ? 'POST' : 'GET', headers }, res => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end(origin ? JSON.stringify({ email: adminEmail, password }) : undefined);
    });
  }
  assert.equal(await status(serviceHost), 200);
  assert.equal(await status('unknown.example.test'), 421);
  assert.equal(await status(serviceHost, publicOrigin), 403);
  assert.equal(await status(serviceHost, 'http://' + serviceHost), 200);
});

test('large client files survive separate requests, a replay and a streamed download', async t => {
  const f = await fixture(t);
  const deal = await f.addClient('Large-file test');
  const route = '/api/engagements/'+deal.id+'/files';
  const input = Buffer.alloc(uploadPartBytes*2+17, 122);
  const file = { name:'menu.bin',purpose:'asset',upload_id:randomUUID(),size:input.length };
  const send = part => f.admin(route,{ ...file,part,data:input.subarray(part*uploadPartBytes,(part+1)*uploadPartBytes).toString('base64') });
  assert.deepEqual(await send(0),{pending:true});
  assert.deepEqual(await send(0),{pending:true});
  assert.deepEqual(await send(1),{pending:true});
  const uploaded=await send(2);
  assert.equal((await send(2)).id,uploaded.id);
  assert.equal(f.store.get('SELECT count(*) n FROM staged_upload_parts WHERE upload_id=?',file.upload_id).n,0);
  const download=await f.request('/api/files/'+uploaded.id,{cookie:f.owner.cookie});
  assert.equal(download.status,200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), input);
});

test('Resend delivers workspace mail without Graph and preserves the original invitation on retry', async t => {
  const f = await fixture(t);
  const sender = 'notifications@example.test';
  f.config.mail = mailSettings({ RESEND_FROM_EMAIL: sender, RESEND_API_KEY: 'test-resend-key' }, false);
  const invite = await f.admin('/api/admin/accounts', {
    name: 'New advisor', email: 'invitee@example.test', role: 'member', delivery: 'email',
  });
  assert.equal((await f.admin('/api/admin/operations')).delivery_provider, 'Resend');
  const attempts = [];
  const request = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.headers.Authorization, 'Bearer test-resend-key');
    attempts.push({ packet: JSON.parse(options.body), key: options.headers['Idempotency-Key'] });
    return attempts.length === 1 ? new Response(null, { status: 429, headers: { 'Retry-After': '0' } })
      : Response.json({ id: 'test-receipt' });
  };
  for (let i = 0; i < 3; i++) await drainMail(f.store, f.config, undefined, request);
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0], attempts[1]);
  const { packet, key } = attempts[0];
  assert.deepEqual(packet.to, ['invitee@example.test']);
  assert.equal(packet.from, `Branded Network Tools <${sender}>`);
  assert(packet.text.includes(new URL(invite.setup.path, f.config.origin).href));
  const delivery = f.store.get("SELECT id,status,detail FROM dispatches WHERE kind='team_invite'");
  assert.equal(key, 'branded-tools/' + delivery.id);
  assert.equal(delivery.status, 'accepted');
  assert.match(delivery.detail, /test-receipt/);
});

test('stage colors and identifiers survive renaming and reordering every stage',async t=>{
  const f=await fixture(t),root='/api/workspaces/solutions',initial=(await f.admin(root)).stages;
  const signed=initial.find(s=>s.id==='signed'),keys=initial.map(s=>s.id),order=keys.toReversed();
  await f.admin(root+'/stages/signed',{name:'Contract signed',previous:'Signed / Won'},'PATCH');
  await f.admin(root+'/stages/signed',{name:'Invalid stale change',previous:'Signed / Won'},'PATCH',409);
  await f.admin(root+'/stages/order',{order,previous:keys},'PUT');
  await f.admin(root+'/stages/order',{order:keys,previous:keys},'PUT',409);
  const reordered=(await f.admin(root)).stages;
  assert.deepEqual(reordered.map(s=>s.id),order);
  assert.deepEqual(reordered.find(c=>c.id==='signed'),{id:'signed',name:'Contract signed',color:signed.color});
  assert.deepEqual(Object.fromEntries(initial.map(s=>[s.id,s.color])),Object.fromEntries(reordered.map(s=>[s.id,s.color])));
});

test('project edits preserve milestone identity, respect revisions and delete only the project',async t=>{
  const f=await fixture(t),c=await f.addClient('Oak Restaurant'),root='/api/project-library';
  const p=await f.admin(root,{name:'Launch',icon:'flag',cadence:'once',stages:['Brief','Review'],clients:[c.id]});
  const path=root+'/'+p.id,initial=(await f.admin(path)).projects[0],first=initial.stages[0];
  await f.admin('/api/clients/'+c.id+'/milestones',{step:first.id,status:'done',notes:'Board approved',period:'',version:0},'PUT');
  const edit={name:'Launch plan',icon:'target',description:'Market rollout',cadence:'week',all_clients:false,clients:[c.id],
    stages:[{id:first.id,name:'Brief approved'},{name:'Introduce partners'}],version:initial.version};
  await f.admin(path,edit,'PATCH');
  const updated=(await f.admin(path)).projects[0];
  assert.equal(updated.icon,'target');assert.equal(updated.stages[0].id,first.id);assert.equal(updated.rows[0].steps[first.id].notes,'Board approved');
  assert.deepEqual(updated.stages.map(t=>t.name),['Brief approved','Introduce partners']);assert.equal(updated.rows[0].percent,50);
  await f.admin(path,edit,'PATCH',409);await f.admin(path,{version:initial.version},'DELETE',409);
  await f.admin(path,{version:updated.version},'DELETE');await f.admin(path,undefined,'GET',404);
  assert.equal((await f.admin('/api/clients/'+c.id)).client.name,'Oak Restaurant');
  assert(!((await f.admin(root)).projects.some(x=>x.id===p.id)));
});

test('overdue steps are late, not done and counted alike for each project and the whole library',async t=>{
  const f=await fixture(t),c=await f.addClient('Oak Restaurant'),root='/api/project-library';
  const p=await f.admin(root,{name:'Launch',cadence:'once',stages:['Late','Late but done','No date','Later'],clients:[c.id]});
  const [late,done,undated,later]=(await f.admin(root+'/'+p.id)).projects[0].stages;
  const save=(step,body)=>f.admin('/api/clients/'+c.id+'/milestones',{step:step.id,period:'',version:0,...body},'PUT');
  await save(late,{status:'waiting',due:'2020-01-02'});await save(done,{status:'done',due:'2020-01-02'});
  await save(undated,{status:'working'});await save(later,{status:'working',due:'2099-01-02'});
  const result=await f.admin(root);
  assert.equal(result.projects.find(x=>x.id===p.id).overdue,1);assert.equal(result.totals.overdue,1);
  assert.equal(result.projects.find(x=>x.id===p.id).weekly,0);
});

test('weekly preview and exports use one revision across engagements without sending mail',async t=>{
  const f=await fixture(t),c=await f.addClient('Juniper Group'),root='/api/clients/'+c.id;
  const extra=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'existing',client_id:c.id,title:'Renewal'});
  await f.admin('/api/engagements/'+extra.id+'/work',{kind:'meeting',title:'Reviewed the launch dates',status:'done',audience:'client'});
  await f.admin('/api/engagements/'+c.id+'/work',{kind:'note',title:'Internal only memo',status:'done',audience:'internal'});
  await f.admin(root+'/notes',{source_key:'brief',body:'Warm introduction from the owner',reportable:true});
  const preview=await f.admin(root+'/weekly-update');
  // Same title and date style as the on-screen header, e.g. "Dec 7 – Dec 13, 2026".
  assert.match(preview.body,/^Weekly update · Juniper Group\n\n[A-Z][a-z]{2} \d{1,2}(?:, \d{4})? – [A-Z][a-z]{2} \d{1,2}, \d{4}\n\n/);
  assert.match(preview.body,/Reviewed the launch dates/);assert.match(preview.body,/Warm introduction/);assert.doesNotMatch(preview.body,/Internal only memo/);
  const downloads=f.store.get('SELECT count(*) n FROM dispatches').n;
  const range=new URLSearchParams({start_day:preview.start_day,end_day:preview.end_day,revision:preview.revision});
  const file=fmt=>f.request(root+'/weekly-update/'+fmt+'?'+range,{cookie:f.owner.cookie});
  const pdf=await file('pdf');assert.equal(pdf.status,200);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  const book=await file('xlsx');assert.equal(book.status,200);
  const content=execFileSync(f.config.pdfPython,['-c','import io,sys,zipfile; from xml.etree import ElementTree as E; root=E.fromstring(zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).read("xl/sharedStrings.xml")); sys.stdout.buffer.write("\\n".join(t.text or "" for t in root.iter() if t.tag.endswith("}t")).encode("utf-8"))'],
    {input:Buffer.from(await book.arrayBuffer()),encoding:'utf8',windowsHide:true});
  for(const line of preview.body.split('\n').filter(Boolean)) assert(content.includes(line),line);
  await f.admin(root+'/notes',{source_key:'changed',body:'Second note',reportable:true});
  assert.equal((await file('pdf')).status,409);
  assert.equal(f.store.get('SELECT count(*) n FROM dispatches').n,downloads);
  assert.equal(f.store.get('SELECT count(*) n FROM report_versions').n,0);
});

test('version 4 links existing prospects once without crossing different client rosters',()=>{
  const dir=mkdtempSync(join(tmpdir(),'branded-client-sales-')),file=join(dir,'workspace.sqlite');
  let db;
  try {
    db=new DatabaseSync(file);
    for(const schema of ['schema','workspaces','solutions','project-library']) db.exec(readFileSync(new URL('../server/'+schema+'.sql',import.meta.url),'utf8'));
    db.exec(`PRAGMA user_version=4;
      INSERT INTO users(id,name,email,role,created_at) VALUES('o','Owner','o@example.test','member','2026-01-01'),('m','Member','m@example.test','member','2026-01-01');
      INSERT INTO clients VALUES('original','Example','o','2026-01-01');
      INSERT INTO companies VALUES('co','Example','example');
      INSERT INTO engagements(id,company_id,line,owner_id,title,stage,created_at,updated_at) VALUES
      ('public-team','co','solutions','o','Shared','outreach','2026-01-01','2026-11-10'),('owner-only','co','solutions','o','Private','discovery','2026-01-01','2026-11-10');
      INSERT INTO engagement_members VALUES('public-team','m');`);
    db.close();db=null;
    for(let n=0;n<2;n++) {
      const store=openStore(file);db=store.db;
      assert.equal(store.get("SELECT client_id FROM engagements WHERE id='owner-only'").client_id,'original');
      const other=store.get("SELECT client_id FROM engagements WHERE id='public-team'").client_id;
      assert.notEqual(other,'original');assert.equal(store.get('SELECT user_id FROM client_members WHERE client_id=?',other).user_id,'m');
      assert.equal(store.get('SELECT count(*) n FROM clients').n,2);
      db.close();db=null;
    }
  } finally {db?.close();rmSync(dir,{recursive:true,force:true});}
});

test('version 7 upgrade preserves custom sales stages, original deal IDs and historical milestone notes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'branded-delivery-upgrade-')),file=join(dir,'workspace.sqlite');
  let db;
  try {
    db=new DatabaseSync(file);
    for(const schema of ['schema','workspaces','solutions','project-library','client-sales','upload-parts','tutorial-visits'])
      db.exec(readFileSync(new URL('../server/'+schema+'.sql',import.meta.url),'utf8'));
    db.exec(`PRAGMA user_version=7;
      INSERT INTO users(id,name,email,role,created_at) VALUES('o','Owner','owner@example.test','member','2026-01-01');
      INSERT INTO clients(id,name,owner_id,created_at) VALUES('c','Example','o','2026-01-01');
      INSERT INTO companies VALUES('co','Example','example');
      INSERT INTO solution_sales_stages(id,name,position,color) VALUES('special','Engagement',6,4);
      INSERT INTO engagements(id,company_id,client_id,line,owner_id,title,stage,created_at,updated_at) VALUES
      ('open','co','c','solutions','o','First deal','discovery','2026-01-01','2026-11-10'),
      ('custom','co','c','solutions','o','Other deal','special','2026-01-01','2026-11-10');
      INSERT INTO project_steps(client_id,step,period,status,notes,updated_at,version)
      VALUES('c','weekly_metrics','2026-11-09','done','970 views','2026-11-12',2);`);
    db.close();db=null;
    for(let launch=0;launch<2;launch++) {
      const store=openStore(file);db=store.db;
      assert.equal(store.get("SELECT stage FROM engagements WHERE id='open'").stage,'first_engagement');
      assert.equal(store.get("SELECT stage FROM engagements WHERE id='custom'").stage,'special');
      assert.deepEqual(store.all('SELECT name FROM solution_sales_stages ORDER BY position').map(row=>row.name),
        ['Initial Contact','Engagement','Proposal Sent','Engagement (custom)','Signed / Won','Lost']);
      assert.equal(store.get("SELECT count(*) n FROM work_items WHERE engagement_id='open' AND title='Discovery → Engagement'").n,1);
      assert.equal(store.get("SELECT archived FROM delivery_stages WHERE id='weekly_metrics'").archived,1);
      assert.equal(store.get("SELECT notes FROM project_steps WHERE client_id='c' AND step='weekly_metrics'").notes,'970 views');
      db.close();db=null;
    }
  } finally {db?.close();rmSync(dir,{recursive:true,force:true});}
});

test('custom sales stages move occupied deals atomically and revenue separates contract value from MRR',async t=>{
  const f=await fixture(t),root='/api/workspaces/solutions';
  const col=await f.admin(root+'/stages',{name:'Partner review',after:'first_engagement'});
  assert.equal((await f.admin(root)).stages[2].id,col.id);
  const lead=await f.admin(root+'/engagements',{company:'Example',details:{monthly:120050,term:'Six months',project_fee:30000}});
  await f.admin('/api/engagements/'+lead.id,{version:1,stage:col.id},'PATCH');
  await f.admin(root+'/stages/'+col.id,{},'DELETE',409);
  assert.equal((await f.admin('/api/engagements/'+lead.id)).deal.stage,col.id);
  assert.equal((await f.admin(root+'/stages/'+col.id,{destination:'first_engagement'},'DELETE')).moved,1);
  const e=(await f.admin('/api/engagements/'+lead.id)).deal;
  assert.equal(e.stage,'first_engagement'); assert.equal(e.version,3);
  await f.admin('/api/engagements/'+lead.id,{stage:col.id,version:3},'PATCH',400);
  await f.admin('/api/engagements/'+lead.id,{stage:'signed',version:3,details:{agreement_url:'https://example.test/agreement'}},'PATCH');
  const lost=await f.admin(root+'/engagements',{company:'Lost',details:{monthly:50000,term:'1 year',deal_value:525000}});
  await f.admin('/api/engagements/'+lost.id,{version:1,stage:'dead',details:{outcome:'Declined'}},'PATCH');
  assert.deepEqual(salesSummary((await f.admin(root)).deals),{won:750300,lost:525000,mrr:120050,arr:1440600});
  assert.deepEqual(salesSummary([{stage:'complete',signed_at:'2026-01-01',details:{monthly:90000,term:'annual'}}]),{won:1080000,lost:0,mrr:0,arr:0});
  assert.deepEqual(pipelineSummary([
    {stage:'lead',details:{monthly:1000,deal_value:20000}},{stage:'lead',details:{monthly:500,term:'6 months'}},
    {stage:'signed',signed_at:'2026-01-01',details:{monthly:9000}},{stage:'complete',signed_at:'2026-01-01',details:{monthly:1}},
    {stage:'dead',details:{monthly:2000,deal_value:5}},{stage:'retired',details:{monthly:7000}}],['lead']),
    {open:{count:2,monthly:1500,once:0,arr:18000},won:{count:2},lost:{count:1,arr:24000}});
  await f.admin(root+'/stages/signed',{},'DELETE',400);
});

test('monthly and one-time deal money are labelled and never added together',()=>{
  const text=d=>moneyText(dealMoney(d));
  assert.equal(text({monthly:900000}),'$9,000/mo');
  assert.equal(text({monthly:900000,deal_value:5400000}),'$9,000/mo');
  assert.equal(text({monthly:900000,project_fee:250000}),'$9,000/mo + $2,500 one-time');
  assert.equal(text({deal_value:1200050,project_fee:100}),'$12,000.50 one-time');
  assert.equal(text({deal_value:0}),'$0');
  assert.deepEqual([{},{deal_value:0},{monthly:1}].map(hasValue),[false,true,true]);
  const months=d=>firstYearValue({monthly:100,...d})/100;
  assert.deepEqual([{},{term:'6 months'},{term:'Six months'},{term:'12 months'},{term:'2 years'},{term:'Until further notice'},{term:'6 months',sca:{cash_months:3}}].map(months),[12,6,6,12,12,12,3],'bar uses the term, at most a year');
  assert.equal(firstYearValue({monthly:900000,project_fee:250000,term:'6 months'}),5650000);
  assert.equal(firstYearValue({deal_value:1800000}),1800000);
  assert.deepEqual(moneyCard(sumMoney([{details:{monthly:900000}},{details:{project_fee:250000}}])),{value:'$9,000/mo',note:'+ $2,500 one-time'});
  assert.deepEqual(moneyCard({monthly:0,once:250000}),{value:'$2,500',note:'one-time'});
  assert.deepEqual(moneyCard({monthly:0,once:0}),{value:'$0',note:''});
});

test('project boards preserve independent stages, authorized participants, weekly periods and percent in CSV',async t=>{
  const f=await fixture(t),a=await f.addClient('Shared A'),b=await f.addClient('Private B');
  const stageNames=Array.from({length:10},(_,i)=>'Stage '+(i+1));
  const root='/api/project-library';
  const p=await f.admin(root,{name:'Partner rollout',cadence:'week',stages:stageNames,clients:[a.id]});
  const path=root+'/'+p.id,week='2026-11-27';
  let board=(await f.admin(path+'?date='+week)).projects[0];
  assert.deepEqual(board.rows.map(r=>r.id),[a.id]); assert.equal(board.percent,0); assert.equal(board.stages[0].period,'2026-11-23');
  for(const stage of board.stages.slice(0,9)) await f.admin('/api/clients/'+a.id+'/milestones',{step:stage.id,period:week,status:'done',notes:'=approved, "yes"',version:0},'PUT');
  board=(await f.admin(path+'?date='+week)).projects[0];
  assert.equal(board.rows[0].percent,90);assert.equal(board.percent,90);
  const token=await f.tokenFor(a);
  const catalog=await f.call(token,'get_client_project',{client_id:a.id,month:'2026-11',week});
  assert.equal(catalog.boards.find(item=>item.id===p.id).stages[0].period,'2026-11-23');
  assert.equal(catalog.boards.find(item=>item.id===p.id).stages[0].name,'Stage 1');
  assert.equal((await f.admin(path+'?date=2026-12-01')).projects[0].percent,0);
  const r=await f.request(path+'/export?date='+week,{cookie:f.owner.cookie});
  assert.match(r.headers.get('Content-Type'),/text\/csv/);
  const csv=await r.text();assert.match(csv,/"90%"/);assert.match(csv,/"'=approved, ""yes"""/);assert(!csv.includes('Private B'));
  await f.admin('/api/clients/'+b.id+'/milestones',{step:board.stages[0].id,period:week,status:'done',version:0},'PUT',404);
  await f.admin(path+'/stages',{name:'Stage 1'},'POST',409);
  const {setup}=await f.admin('/api/admin/accounts',{name:'A member',email:'only-b@example.test',role:'member'});
  const member=await f.activate(setup.path),as=f.as(member.cookie);
  assert(!(await as(root)).projects.some(row=>row.id===p.id));
  await as(path+'/export',undefined,'GET',404);
  await as(path+'/clients',{clients:[b.id]},'POST',403);
  await f.admin(path+'/clients',{clients:[b.id]});
  assert.equal((await f.admin(path+'?date='+week)).projects[0].percent,45);
});

test('client timeline combines notes and archived intakes, and detects changed files with identical names and sizes',async t=>{
  const f=await fixture(t),c=await f.addClient('Linden'),root='/api/clients/'+c.id;
  async function intake(icp,bytes) {
    const form='/api'+(await f.admin(root+'/form-link',{})).path;
    await f.check(form+'/files',{method:'POST',body:{name:'deck.bin',purpose:'asset',data:Buffer.from(bytes).toString('base64')}});
    return (await f.check(form+'/submit',{method:'POST',body:{company:'Linden',contact_name:'Lee',contact_email:'lee@example.test',icp}})).result.submission;
  }
  const one=await intake('Hotels','AA'),two=await intake('Restaurants','BB');
  await f.admin(root+'/notes',{body:'Review the new targets.',source_key:'linden-visit'});
  const feed=await f.admin(root+'/timeline');
  assert.equal(feed.items.filter(r=>r.kind==='submission').length,2);
  assert(feed.items.some(r=>r.kind==='note' && r.body==='Review the new targets.'));
  const comparison=await f.admin(root+'/submissions/'+two.id+'?compare=1');
  assert.equal(comparison.previous.id,one.id);
  assert.equal(comparison.previous.answers.icp,'Hotels');
  assert.equal(comparison.submission.answers.icp,'Restaurants');
  assert.deepEqual(comparison.file_changes,{removed:[{name:'deck.bin',purpose:'asset'}],added:[{name:'deck.bin',purpose:'asset'}]});
  assert.equal((await f.admin(root+'/submissions/'+one.id+'?compare=1')).previous,undefined);
});

test('sign-in, client isolation, multiple admins, account revocation and audit', async t => {
  const f = await fixture(t);
  const anonymous = await f.request('/api/board');
  assert.equal(anonymous.status, 401);
  const denial = await f.request('/api/clients', { method: 'POST', body: { name: 'Bad origin' }, cookie: f.owner.cookie,
    headers: { Origin: 'https://invalid.example' } });
  assert.equal(denial.status, 403);
  const { setup } = await f.admin('/api/admin/accounts', { name: 'Member', email: 'member@example.test', role: 'member' });
  const member = await f.activate(setup.path);
  await f.check(`/api${setup.path}`, { method: 'POST', body: { password } }, 410);
  const client = await f.addClient('Shared client', { member_ids: [member.user.id] });
  const restricted = await f.addClient('Restricted client');
  const personal = f.as(member.cookie);
  assert.deepEqual((await personal('/api/clients')).items.map(row => row.id), [client.id]);
  await personal(`/api/clients/${restricted.id}`, undefined, 'GET', 404);
  await personal('/api/admin/accounts', undefined, 'GET', 403);
  const second = await f.admin('/api/admin/accounts', { name: 'Second Admin', email: 'second@example.test', role: 'admin' });
  const authorized = await f.activate(second.setup.path);
  assert.equal((await f.as(authorized.cookie)('/api/admin/accounts')).items.filter(u => u.role === 'admin').length, 2);
  await f.admin(`/api/admin/accounts/${member.user.id}`, { enabled: false }, 'PATCH');
  await personal('/api/today', undefined, 'GET', 401);
  const entries = (await f.admin('/api/admin/audit')).items;
  assert(entries.some(row => row.action === 'account.updated' && row.actor_id === f.owner.user.id));
  assert(entries.some(row => row.action === 'account.password_set' && row.actor_id === authorized.user.id));
});

test('Claude scope and replay-safe sent and reply logs, metrics, and alerts', async t => {
  const f = await fixture(t);
  const client = await f.addClient();
  const card = await f.addCard(client);
  const other = await f.addCard(await f.addClient('Outside job scope'));
  const job = await f.tokenFor(client);
  await f.rpc('invalid', 'tools/list', {}, 401);
  await f.rpc(job, 'tools/list', {}, 403, { Origin: 'https://invalid.example' });
  assert.equal((await f.rpc(job, 'initialize', { protocolVersion: '2025-11-25' })).protocolVersion, '2025-11-25');
  const tools = (await f.rpc(job, 'tools/list')).tools;
  assert.deepEqual(tools.filter(tool => !tool.annotations.readOnlyHint).map(tool => tool.name).sort(),
    ['add_suggested_lead','log_reply','log_sent_email','record_engagement_work','record_introduction_activity','save_client_contact','save_client_note','save_draft','save_introduction_research','save_weekly_report_draft','update_client_connection','update_engagement_followup','update_project_milestone']);
  assert.equal((await f.rpc(job, 'tools/call', { name: 'move_stage', arguments: {} })).code, -32602);
  assert.equal((await f.call(job, 'get_pipeline_card', { card_id: other.id })).status, 404);
  const sent = { card_id: card.id, mailbox_scope: 'team', outlook_message_id: 'outbound-1', sent_at: past(), subject: 'Intro' };
  const first = await f.call(job, 'log_sent_email', sent);
  assert.equal(first.actor, 'claude');
  assert.equal(first.replayed, false);
  assert.deepEqual(await f.call(job, 'log_sent_email', sent), { ...first, replayed: true });
  const reply = { card_id: card.id, mailbox_scope: 'team', outlook_message_id: 'inbound-1', received_at: past(), body: 'Let’s talk.' };
  const replayed = await Promise.all([f.call(job, 'log_reply', reply), f.call(job, 'log_reply', reply)]);
  assert.equal(replayed[0].activity_id, replayed[1].activity_id);
  assert.equal(replayed.filter(row => row.replayed).length, 1);
  assert.equal((await f.call(job, 'list_card_activity', { card_id: card.id })).items.length, 2);
  const feed = await f.call(job, 'list_events', {});
  assert.equal(feed.items.filter(row => row.type === 'reply_logged').length, 1);
  assert.equal(feed.items[0].audience[0].email, adminEmail);
  assert.equal((await f.call(job, 'list_events', { after: feed.next_cursor })).items.length, 0);
  assert.equal((await f.admin('/api/alerts')).unread, 1);
  const stats = await f.admin('/api/metrics');
  assert.equal(stats.sent, 1);
  assert.equal(stats.replies, 1);
  const sameClientCard = await f.addCard(client, { company: 'Different card' });
  assert.equal((await f.call(job, 'log_sent_email', { ...sent, card_id: sameClientCard.id })).status, 409);
});

test('OAuth MCP identities are read-only and require audience, scope and client access', async t => {
  const f = await fixture(t);
  const issuer = 'https://identity.example.test';
  const resource = new URL('/mcp', f.config.origin).href;
  f.config.oauth = { issuer, introspection: new URL('/introspect', issuer), clientId: 'mcp', secret: 'example' };
  const { setup } = await f.admin('/api/admin/accounts', { name: 'Reader', email: 'reader@example.test', role: 'member' });
  const reader = await f.activate(setup.path);
  await f.admin(`/api/admin/accounts/${reader.user.id}`, { oauth_subject: 'approved-subject' }, 'PATCH');
  const allowed = await f.addCard(await f.addClient('Assigned client', { member_ids: [reader.user.id] }));
  const denied = await f.addCard(await f.addClient('Unassigned client'));
  const fetchLocally = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input, options) => {
    if (input.href !== f.config.oauth.introspection.href) return fetchLocally(input, options);
    const bearer = options.body.get('token');
    return Promise.resolve(Response.json({ active: true, iss: issuer,
      aud: bearer === 'wrong-audience' ? 'https://elsewhere.example.test/mcp' : resource,
      scope: bearer === 'missing-scope' ? '' : bearer==='writer-token'?'pipeline:read pipeline:write':'pipeline:read', sub: 'approved-subject' }));
  });
  const discovery = await f.check('/.well-known/oauth-protected-resource/mcp', {});
  assert.equal(discovery.result.resource, resource);
  await f.rpc('wrong-audience', 'tools/list', {}, 401);
  await f.rpc('missing-scope', 'tools/list', {}, 403);
  assert((await f.rpc('reader-token', 'tools/list')).tools.every(tool => tool.annotations.readOnlyHint));
  assert.equal((await f.rpc('reader-token', 'tools/call', { name: 'log_reply' })).code, -32602);
  assert.equal((await f.call('reader-token', 'get_pipeline_card', { card_id: allowed.id })).card.id, allowed.id);
  assert.equal((await f.call('reader-token', 'get_pipeline_card', { card_id: denied.id })).status, 404);
  assert((await f.rpc('writer-token','tools/list')).tools.some(x=>x.name==='move_sales_stage'));
  assert.equal((await f.rpc('writer-token','tools/call',{name:'log_reply'})).code,-32602);
  const lead=await f.admin('/api/workspaces/solutions/engagements',{company:'Prospect',owner_id:reader.user.id});
  assert.equal((await f.call('writer-token','move_sales_stage',{engagement_id:lead.id,version:1,stage:'cold',due:'2027-01-01'})).version,2);
  assert.equal((await f.call('writer-token','move_sales_stage',{engagement_id:lead.id,version:2,stage:'signed'})).status,400);
  const moved = await f.call('writer-token', 'move_sales_stage', {
    engagement_id: lead.id, version: 2, stage: 'first_engagement', first_meeting_day: '2027-01-04',
  });
  assert.equal(moved.version, 3);
  assert.equal((await f.admin('/api/engagements/'+lead.id)).deal.details.first_meeting_day, '2027-01-04');
  assert.equal((await f.call('writer-token','get_engagement',{engagement_id:denied.client_id})).status,404);
  await f.admin(`/api/admin/accounts/${reader.user.id}`, { enabled: false }, 'PATCH');
  await f.rpc('reader-token', 'tools/list', {}, 403);
});

test('due occurrences, Today, draft protection, stage changes and event replay', async t => {
  const f = await fixture(t);
  const client = await f.addClient();
  const card = await f.addCard(client, { stage: 'reached_out', due_at: past(), email: 'contact@example.test' });
  const job = await f.tokenFor(client);
  const today = await f.admin('/api/today');
  assert.equal(today.followups[0].card_id, card.id);
  assert.equal(today.drafts[0].extra, 'template');
  const due = (await f.call(job, 'list_due_followups', {})).items[0];
  assert.equal(due.followup_id, card.followup_id);
  assert.equal((await f.call(job, 'get_pipeline_card', { card_id: card.id })).card.draft_status, 'awaiting_review');
  const input = { card_id: card.id, followup_id: due.followup_id, subject: 'Follow up', body: 'Can we talk next week?' };
  const saved = await f.call(job, 'save_draft', input);
  assert.equal((await f.call(job, 'save_draft', input)).replayed, true);
  const draft = (await f.admin(`/api/cards/${card.id}`)).drafts[0];
  assert.equal(draft.id, saved.draft_id);
  assert.equal(draft.source, 'claude');
  await f.admin(`/api/cards/${card.id}/drafts`, { draft_id: draft.id, updated_at: draft.updated_at, subject: 'Human edit', body: 'Edited text' });
  const changed = await f.call(job, 'save_draft', { ...input, mailbox_scope: 'team', outlook_message_id: 'source-2', body: 'New draft' });
  assert.equal(changed.preserved, true);
  assert.equal((await f.admin(`/api/cards/${card.id}`)).drafts[0].subject, 'Human edit');
  const reply = await f.call(job, 'log_reply', { card_id: card.id, mailbox_scope: 'team', outlook_message_id: 'fresh', received_at: past() });
  const fresh = await f.admin('/api/today');
  assert.equal(fresh.replies[0].id, reply.activity_id);
  assert.match(fresh.replies[0].href, /#activity-/);
  await f.admin('/api/today/seen', { reply_cursor: fresh.reply_cursor });
  assert.deepEqual((await f.admin('/api/today')).replies, []);
  await f.admin(`/api/cards/${card.id}`, { version: card.version, stage: 'in_conversation', due_at: future() }, 'PATCH');
  await f.admin(`/api/cards/${card.id}`, { version: card.version, stage: 'closed', outcome: 'Declined' }, 'PATCH', 409);
  const feed = (await f.call(job, 'list_events', {})).items;
  assert.equal(feed.filter(row => row.type === 'follow_up_due').length, 1);
  assert.equal(feed.find(row => row.type === 'follow_up_due').actionable, false);
  assert.equal(feed.filter(row => row.type === 'stage_changed').length, 1);
  const stageChange = (await f.call(job, 'list_card_activity', { card_id: card.id })).items.find(row => row.kind === 'stage');
  assert.equal(stageChange.detail.entered_at, card.entered_at);
});

test('discovered lead approval and dismissal stay with staff', async t => {
  const f = await fixture(t);
  const client = await f.addClient();
  const job = await f.tokenFor(client);
  const input = { client_id: client.id, company: 'New Restaurant Group', person: 'Rory Example', reason: 'Growing drive-through footprint',
    source: 'Apollo', evidence: [{ source: 'HubSpot', detail: 'Example ICP evidence' }], fit: 'Strong', branded_relationship: 'Known', score: 91, candidate_key: 'person:example-01' };
  const first = await f.call(job, 'add_suggested_lead', input);
  assert.equal(first.status, 'pending');
  assert.equal((await f.call(job, 'add_suggested_lead', input)).suggestion_id, first.suggestion_id);
  assert.equal((await f.admin('/api/today')).leads[0].id, first.suggestion_id);
  const path = `/api/suggestions/${first.suggestion_id}/decision`;
  const approved = await f.admin(path, { decision: 'approved' });
  assert.equal((await f.admin(path, { decision: 'approved' })).suggestion.card_id, approved.suggestion.card_id);
  const { card } = await f.admin(`/api/cards/${approved.suggestion.card_id}`);
  assert.equal(card.stage, 'to_contact');
  assert.equal(card.fit_reason, input.reason);
  assert.equal(card.person, input.person);
  assert.equal(card.branded_relationship, input.branded_relationship);
  const other = await f.call(job, 'add_suggested_lead', { ...input, candidate_key: 'company:example-02', person: '' });
  assert.equal((await f.admin(`/api/suggestions/${other.suggestion_id}/decision`, { decision: 'dismissed' })).suggestion.card_id, null);
  assert.deepEqual((await f.admin('/api/today')).leads, []);
});

test('onboarding drafts, a single submission event, archived versions and protected PDF', async t => {
  const f = await fixture(t);
  const client = await f.addClient('Café North');
  const job = await f.tokenFor(client);
  const link = await f.admin(`/api/clients/${client.id}/form-link`, {});
  assert.equal((await f.admin(`/api/clients/${client.id}/form-link`, {})).path, link.path);
  const form = `/api${link.path}`;
  const answers = { company: client.name, contact_name: 'Josée Example', contact_email: 'intake@example.test', icp: 'Multiunit QSR',
    minimum_locations: 0, priority_targets: [{ company: 'Named target' }], assets: [{ label: 'One-pager', link: 'https://example.com/folder' }] };
  await f.check(`${form}/draft`, { method: 'POST', body: answers });
  assert.equal((await f.check(form, {})).result.draft.company, client.name);
  const submitted = (await f.check(`${form}/submit`, { method: 'POST', body: answers })).result.submission;
  assert.deepEqual((await f.check(`${form}/submit`, { method: 'POST', body: answers })).result.submission, submitted);
  const saved = await f.call(job, 'get_onboarding_submission', { client_id: client.id });
  assert.equal(saved.submission.answers.contact_name, 'Josée Example');
  assert.equal(saved.submission.answers.minimum_locations, 0);
  const feed = await f.call(job, 'list_events', { types: ['onboarding_submitted'] });
  assert.equal(feed.items.length, 1);
  const pdfLink = await f.call(job, 'get_onboarding_pdf_link', { client_id: client.id, submission_id: submitted.id });
  assert.equal((await f.request(pdfLink.url)).status, 401);
  const pdf = await f.request(pdfLink.url, { cookie: f.owner.cookie });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  const second = await f.admin(`/api/clients/${client.id}/form-link`, {});
  assert.notEqual(second.path, link.path);
  const next = (await f.check(`/api${second.path}/submit`, { method: 'POST', body: { ...answers, icp: 'Updated ICP' } })).result.submission;
  assert.equal(next.version, 2);
  const old = await f.admin(`/api/clients/${client.id}/submissions/${submitted.id}`);
  assert.equal(old.submission.answers.icp, answers.icp);
});

test('one-time seed preview and atomic repeat import across clients', async t => {
  const f = await fixture(t);
  const input = { version: 1, namespace: 'legacy-export', clients: [{ id: 'a', name: 'Client A' }, { id: 'b', name: 'Client B' }],
    partners: [{ id: 'partner-1', client_id: 'a', company: 'Partner Group', stage: 'reached_out' }],
    introductions: [{ id: 'intro-1', client_id: 'a', partner_id: 'partner-1', occurred_at: past(), notes: 'Historical introduction' }],
    outreach_activity: [{ id: 'mail-1', client_id: 'a', partner_id: 'partner-1', kind: 'reply', occurred_at: past(),
      mailbox_scope: 'team', outlook_message_id: 'historic-reply' }],
    suggested_leads: [{ id: 'lead-1', client_id: 'b', company: 'New Group', reason: 'ICP fit', source: 'Outlook', status: 'new' }],
    onboarding_submissions: [{ id: 'form-a', client_id: 'a', submitted_at: past(), answers: { icp: 'First ICP' } },
      { id: 'form-b', client_id: 'b', submitted_at: past(), answers: { icp: 'Second ICP' } }] };
  const preview = await f.admin('/api/admin/import/preview', input);
  assert.equal(preview.counts.onboarding_submissions.added, 2);
  assert.deepEqual((await f.admin('/api/clients')).items, []);
  const invalid = { ...input, partners: [{ id: 'invalid', client_id: 'missing', company: 'Bad link' }] };
  await f.admin('/api/admin/import/apply', invalid, 'POST', 400);
  assert.deepEqual((await f.admin('/api/clients')).items, []);
  assert.equal((await f.admin('/api/admin/import/apply', input)).counts.introductions.added, 1);
  assert.equal((await f.admin('/api/admin/import/apply', input)).counts.clients.skipped, 2);
  const clients = (await f.admin('/api/clients')).items;
  assert.equal(clients.length, 2);
  for (const client of clients) assert.equal((await f.admin(`/api/clients/${client.id}/submissions`)).items.length, 1);
  assert.equal((await f.admin('/api/cards')).items.length, 1);
  assert.equal((await f.admin('/api/alerts')).unread, 0);
  assert.deepEqual((await f.admin('/api/today')).replies, []);
  assert.equal((await f.admin('/api/metrics')).replies, 1);
});

test('a signature opens one project, monthly follow-ups keep independent history and stale or out-of-scope writes fail',async t=>{
  const f=await fixture(t), deal=await f.admin('/api/workspaces/solutions/engagements',{company:'Juniper'});
  assert.equal((await f.admin('/api/projects')).projects.length,0);
  const path='/api/engagements/'+deal.id;
  await f.admin(path,{version:1,stage:'signed',details:{deal_value:0,package:'Monthly advisory'}},'PATCH');
  await f.admin(path,{version:1,stage:'signed'},'PATCH',409);
  const project=(await f.admin('/api/projects?month=2027-01')).projects[0], base='/api/clients/'+project.id;
  assert.equal(project.deliverables,'Monthly advisory');
  await f.admin(base+'/project',{goals:'Find growth partners',deliverables:'Two introductions',version:0},'PUT');
  const job=await f.tokenFor(project), outside=await f.addClient('Outside');
  const step={client_id:project.id,step:'monthly',period:'2027-01',status:'done',owner_id:f.owner.user.id,due:'2027-01-29',notes:'Reviewed outcomes',version:0};
  assert.equal((await f.call(job,'update_project_milestone',step)).version,1);
  assert.equal((await f.call(job,'update_project_milestone',step)).status,409);
  const jan=await f.call(job,'get_client_project',{client_id:project.id,month:'2027-01'});
  assert.equal(jan.project.steps.monthly.notes,step.notes); assert.equal(Object.keys(jan.milestones).length,21);
  assert.equal(jan.project.goals,'Find growth partners');
  const feb=await f.call(job,'get_client_project',{client_id:project.id,month:'2027-02'});
  assert.equal(feb.project.steps.monthly,undefined);
  assert.equal((await f.call(job,'get_client_project',{client_id:outside.id,month:'2027-01'})).status,404);
  await f.admin(base+'/milestones',{...step,period:'2027-13'},'PUT',400);
  const other=await f.admin('/api/admin/accounts',{name:'Other',email:'other@example.test',role:'member'});
  await f.admin(base+'/milestones',{...step,period:'2027-02',owner_id:other.user.id},'PUT',400);
});

test('intake, authored notes, CRM cards and edited contacts share a scoped, sourced client map',async t=>{
  const f=await fixture(t),c=await f.addClient('Branded client'),other=await f.addClient('Private client');
  const root='/api/clients/'+c.id, job=await f.tokenFor(c);
  await f.admin('/api/engagements/'+c.id+'/existing-agreement',{version:1,signed_day:'2026-01-02',agreement_url:'',notify_accounting:false});
  const link=(await f.admin(root+'/form-link',{})).path;
  const body={company:c.name,contact_name:'Primary Contact',contact_email:'primary@example.test',
    priority_targets:[{company:'East Harbor'}],partnerships:[{company:'Channel Partner',contact:'Kit'}],
    team:[{first_name:'Pia',last_name:'Gray',department:'Marketing',email:'pia@example.test',phone:'212-555-0101',title:'Director',notes:'Launch owner'}]};
  const blob=Buffer.from([0,1,40,255]);
  const attached=(await f.check('/api'+link+'/files',{method:'POST',body:{name:'archive.custom',purpose:'asset',data:blob.toString('base64')}})).result;
  const submission=(await f.check('/api'+link+'/submit',{method:'POST',body})).result.submission;
  await f.addCard(c,{company:'East Harbor',person:'Jules'});
  const named={client_id:c.id,source_key:'meeting:17',body:'East Harbor can introduce us.\nTarget: New Operator | Alex\nPartner: Second Channel'};
  const note=await f.call(job,'save_client_note',named); assert.equal((await f.call(job,'save_client_note',named)).id,note.id);
  const work=await f.call(job,'get_client_workspace',{client_id:c.id});
  assert.equal(work.notes.length,1); assert.equal(work.connections.length,4);
  const east=work.connections.find(n=>n.company==='East Harbor');
  assert.equal(east.category,'priority'); assert.equal(east.person,'Jules'); assert.equal(east.health,'unrated');
  assert.deepEqual(east.sources.map(s=>s.type).sort(),['card','intake','note']);
  assert.equal(east.sources.find(s=>s.type==='intake').id,submission.id);
  assert.equal(work.connections.find(n=>n.company==='Second Channel').category,'strategic');
  const assessment={key:east.key,version:0,company:east.company,person:east.person,category:east.category,health:'yellow',stage:'planning',notes:'Check in after the conference'};
  await f.admin(root+'/connections',assessment,'PUT');
  await f.admin(root+'/connections',assessment,'PUT',409);
  const contact=work.people.find(p=>p.first_name==='Pia');
  const updated={client_id:c.id,key:contact.key,version:0,first_name:'Pia',last_name:'Gray',title:'VP',department:'Partnerships',email:'new-pia@example.test',notes:'Regional lead'};
  assert.equal((await f.call(job,'save_client_contact',updated)).version,1);
  const after=await f.admin(root+'/workspace');
  assert.equal(after.people.filter(p=>p.first_name==='Pia').length,1); assert.equal(after.people.find(p=>p.key===contact.key).email,updated.email);
  assert.equal(after.connections.find(n=>n.key===east.key).health,'yellow');
  await f.admin(root+'/milestones',{step:'intake',status:'working',version:0},'PUT',409);
  const res=await f.request('/api/files/'+attached.id+'?preview=1',{cookie:f.owner.cookie});
  assert.match(res.headers.get('content-disposition'),/^attachment/); assert.deepEqual(Buffer.from(await res.arrayBuffer()),blob);
  assert.equal((await f.call(job,'get_client_workspace',{client_id:other.id})).status,404);
  assert.equal((await f.call(job,'save_client_note',{...named,client_id:other.id})).status,404);
});

test('designated CSV and Excel attachments populate targets and client contacts on submission and retain their source files',async t=>{
  const f=await fixture(t), c=await f.addClient('File intake'), root='/api/clients/'+c.id;
  const intake='/api'+(await f.admin(root+'/form-link',{})).path;
  const targets={name:'export.csv',purpose:'priority_targets',data:Buffer.from('Account Name,Contact Name,Notes\r\n"Harbor, LLC",Jamie Park,"Met at conference"\r\n').toString('base64')};
  const first=(await f.check(intake+'/files',{method:'POST',body:targets})).result;
  assert.match(first.list_note,/1 rows? recognized/);
  const replay=(await f.check(intake+'/files',{method:'POST',body:targets})).result;
  assert.equal(replay.id,first.id); assert.equal(f.store.get('SELECT count(*) n FROM attachments').n,1);
  const bytes=execFileSync(f.config.pdfPython,['-c',[
    'import io,sys,xlsxwriter','out=io.BytesIO()','book=xlsxwriter.Workbook(out,{"in_memory":True})','ws=book.add_worksheet()',
    'ws.write_row(0,0,["First Name","Last Name","Email Address","Department","Job Title","Phone Number","Notes"])',
    'ws.write_row(1,0,["Morgan","Lee","morgan@example.test","Sales","Director","212-555-0181","Meet weekly"])',
    'book.close()','sys.stdout.buffer.write(out.getvalue())'].join('\n')]);
  const roster=(await f.check(intake+'/files',{method:'POST',body:{name:'roster.xlsx',purpose:'team',data:bytes.toString('base64')}})).result;
  assert.match(roster.list_note,/1 rows? recognized/);
  assert.equal((await f.admin(root+'/workspace')).connections.length,0);
  await f.check(intake+'/submit',{method:'POST',body:{company:c.name,contact_name:'Owner',contact_email:'owner@example.test'}});
  const data=await f.admin(root+'/workspace');
  assert.equal(data.connections[0].company,'Harbor, LLC');assert.equal(data.connections[0].person,'Jamie Park');
  assert.equal(data.connections[0].sources[0].id,first.id);assert.equal(data.connections[0].sources[0].type,'file');
  const person=data.people.find(p=>p.last_name==='Lee');
  assert.equal(person.department,'Sales');assert.equal(person.phone,'212-555-0181');assert.equal(person.source,'roster.xlsx');
});

test('staff invitations honor assigned lines, delivery readiness and replaced links, and profile changes protect active sessions',async t=>{
  const f=await fixture(t);
  const invite={name:'Morgan',email:'morgan@example.test',role:'member',workspaces:['solutions'],delivery:'email'};
  await f.admin('/api/admin/accounts',invite,'POST',409);
  f.config.mail={tenant:'mock',app:'mock',secret:'mock',sender:'staff@example.test'};
  const invited=await f.admin('/api/admin/accounts',invite);
  assert.equal(invited.delivery,'queued');
  const requests=[];
  const fake=async(url,opts)=>{requests.push(JSON.parse(opts.body));return new Response(null,{status:202});};
  await drainMail(f.store,f.config,'mock',fake); await drainMail(f.store,f.config,'mock',fake);
  assert.equal(requests.length,1); assert.equal(requests[0].message.toRecipients[0].emailAddress.address,invite.email);
  assert(requests[0].message.body.content.includes(invited.setup.path));
  const dbMessage=f.store.get("SELECT body FROM dispatches WHERE kind='team_invite'");
  assert(!dbMessage.body.includes(invited.setup.path));
  const another=await f.admin('/api/admin/accounts',{...invite,email:'replace@example.test',workspaces:[]});
  await f.admin('/api/admin/accounts/'+another.user.id+'/setup',{});
  await drainMail(f.store,f.config,'mock',fake); assert.equal(requests.length,1);
  await f.check('/api'+another.setup.path,{},410);
  const staff=await f.activate(invited.setup.path), personal=f.as(staff.cookie);
  assert.deepEqual((await personal('/api/workspaces')).lines,['solutions']);
  const second=await f.check('/api/session',{method:'POST',body:{email:invite.email,password}});
  const previous=f.as(second.res.headers.get('set-cookie').split(';')[0]);
  const d={name:'Morgan Lee',job_title:'Partnerships',phone:'212-555-0102',bio:'Regional team',onboarding_alerts:true,version:1};
  await personal('/api/profile',d,'PATCH'); await personal('/api/profile',d,'PATCH',409);
  await personal('/api/profile/password',{current:'incorrect',password:'Replacement-password-42'},'POST',400);
  await personal('/api/profile/password',{current:password,password:'Replacement-password-42'});
  assert.equal((await personal('/api/profile')).phone,d.phone); await previous('/api/profile',undefined,'GET',401);
  await f.check('/api/session',{method:'POST',body:{email:invite.email,password}},401);
});

test('emailed invitations, resends and password recovery work through single-use links', async t => {
  const f = await fixture(t);
  f.config.mail = mailSettings({ RESEND_FROM_EMAIL:'team@example.test', RESEND_API_KEY:'test-key' }, false);
  const packets = [];
  const send = async (url, options) => {
    packets.push(JSON.parse(options.body));
    return Response.json({ id: randomUUID() });
  };
  const deliver = () => drainMail(f.store, f.config, null, send);
  const address = 'teammate@example.test';
  const invite = await f.admin('/api/admin/accounts', { name:'Teammate', email:address, role:'member' });
  assert.equal(invite.delivery, 'queued');
  const action = '/api/admin/accounts/' + invite.user.id + '/setup';
  const resent = await f.admin(action, { delivery:'email' });
  await deliver();
  assert.equal(packets.length, 1);
  assert.deepEqual(packets[0].to, [address]);
  assert(packets[0].html.includes(new URL(resent.setup.path, f.config.origin).href));
  await f.check('/api' + invite.setup.path, {}, 410);
  const forgot = email => f.check('/api/password-reset', { method:'POST', body:{email} });
  const generic = { ok:true };
  assert.deepEqual((await forgot(address)).result, generic);
  const first = await f.activate(resent.setup.path);
  await f.check('/api' + resent.setup.path, {}, 410);
  assert.deepEqual((await forgot('unknown@example.test')).result, generic);
  assert.deepEqual((await forgot(address)).result, generic);
  await forgot(address);
  await deliver();
  assert.equal(packets.length, 2);
  const reset = packets[1];
  assert.equal(reset.subject, 'Reset your Branded Tools password');
  const resetPath = new URL(reset.text.trim().split('\n').at(-1)).pathname;
  assert.equal((await f.check('/api' + resetPath)).result.reset, true);
  assert(reset.html.includes(resetPath));
  const expiry = f.store.get('SELECT expires_at FROM setup_tokens WHERE user_id=?', invite.user.id).expires_at;
  assert(expiry > Date.now() + 59 * 60000 && expiry <= Date.now() + 60 * 60000);
  const replacement = 'My-Changed-Password-79';
  await f.check('/api' + resetPath, { method:'POST', body:{password:replacement} });
  await f.check('/api' + resetPath, {}, 410);
  await f.as(first.cookie)('/api/profile', undefined, 'GET', 401);
  await f.check('/api/session', { method:'POST', body:{email:address,password} }, 401);
  await f.check('/api/session', { method:'POST', body:{email:address,password:replacement} });
  const adminReset = await f.admin(action, {delivery:'email'});
  await deliver();
  assert(packets[2].text.includes(adminReset.setup.path));
  f.store.run('UPDATE setup_tokens SET expires_at=? WHERE user_id=?', Date.now()-1, invite.user.id);
  await f.check('/api' + adminReset.setup.path, {}, 410);
  await f.admin('/api/admin/accounts/' + invite.user.id, { enabled:false }, 'PATCH');
  assert.deepEqual((await forgot(address)).result, generic);
  await deliver();
  assert.equal(packets.length, 3);
});

test('tutorial visits are per account and each tab has a short actionable tutorial', async t => {
  const f = await fixture(t);
  for (const guide of Object.values(guides)) {
    assert(guide.steps.length >= 3 && guide.steps.length <= 5, guide.name);
    assert(guide.steps.every(step => step.target && step.title && step.body), guide.name);
  }
  const resolve = href => {
    const url = new URL(href,'https://example.test');
    return guideFor(url.pathname,url.searchParams,true);
  };
  for (const tab of ['intake','map','people','notes','reports','account']) assert.equal(resolve('/clients/id?tab='+tab),'client-'+tab);
  for (const tab of ['operations','audit','deleted','import','mcp']) assert.equal(resolve('/settings?tab='+tab),'settings-'+tab);
  assert.equal(resolve('/settings?tab=accounts'),'settings-team');
  assert.equal(resolve('/overview'),'overview');
  assert.equal(resolve('/projects?board=sales'),'project-board');
  assert.equal(resolve('/solutions/pipelines/id?tab=activity'),'deal-activity');
  const visit = '/api/profile/tutorials/pipelines';
  await f.admin(visit, {});
  await f.admin(visit, {});
  assert.deepEqual((await f.admin('/api/session')).user.tutorials_seen, ['pipelines']);
  const teammate = await f.admin('/api/admin/accounts',{name:'Another teammate',email:'other@example.test',role:'member'});
  const member = await f.activate(teammate.setup.path);
  assert.deepEqual(member.user.tutorials_seen, []);
  await f.as(member.cookie)('/api/profile/tutorials/clients', {});
  assert.deepEqual((await f.admin('/api/session')).user.tutorials_seen, ['pipelines']);
  await f.check(visit,{method:'POST',body:{}},401);
  await f.admin('/api/profile/tutorials/unknown',{},'POST',404);
});

test('persistent store keeps accounts across restarts and only runs migrations once', () => {
  const temp = mkdtempSync(join(tmpdir(), 'branded-network-test-'));
  const file = join(temp, 'test.sqlite');
  try {
    const first = openStore(file);
    bootstrap(first, 'Persistent Admin', adminEmail);
    first.db.close();
    const reopened = openStore(file);
    try {
      assert.equal(reopened.get('SELECT email FROM users').email, adminEmail);
      assert.equal(reopened.get('PRAGMA user_version').user_version, 12);
    } finally { reopened.db.close(); }
  } finally {
    for (const suffix of ['', '-wal', '-shm']) rmSync(`${file}${suffix}`, { force: true });
    rmdirSync(temp);
  }
});

test('version 2 prospect migration preserves meeting details and keeps the old stage in the history exactly once',()=>{
  const dir=mkdtempSync(join(tmpdir(),'branded-legacy-')),file=join(dir,'workspace.sqlite');
  let db;
  try {
    db=new DatabaseSync(file);
    for(const name of ['schema','workspaces']) db.exec(readFileSync(new URL('../server/'+name+'.sql',import.meta.url),'utf8'));
    db.exec(`PRAGMA user_version=2;
      INSERT INTO users(id,name,email,role,created_at) VALUES('u','Staff','staff@example.test','member','2026-01-01');
      INSERT INTO companies VALUES('co','Company','company');
      INSERT INTO engagements(id,company_id,line,owner_id,title,stage,details,created_at,updated_at) VALUES
      ('a','co','solutions','u','Pipeline','first_meeting_scheduled','{"first_meeting_day":"2026-12-10"}','2026-01-01','2026-11-10'),
      ('b','co','media','u','Media','discussion','{}','2026-01-01','2026-11-10'),
      ('c','co','solutions','u','Advisory','discussion','{}','2026-01-01','2026-11-10');`);
    db.close(); db=null;
    for(let n=0;n<2;n++) {
      const store=openStore(file); db=store.db;
      const first=store.get("SELECT * FROM engagements WHERE id='a'");
      assert.equal(first.stage,'first_engagement');assert.equal(first.owner_id,'u');assert.equal(first.signed_at,null);
      assert.equal(JSON.parse(first.details).first_meeting_day,'2026-12-10');
      assert.equal(store.get("SELECT stage FROM engagements WHERE id='b'").stage,'discussion');
      assert.equal(store.get("SELECT stage FROM engagements WHERE id='c'").stage,'first_engagement');
      assert.equal(store.get("SELECT count(*) n FROM work_items WHERE kind='note'").n,2);
      db.close();db=null;
    }
  } finally {db?.close();rmSync(file,{force:true});for(const suffix of ['-wal','-shm'])rmSync(file+suffix,{force:true});rmdirSync(dir);}
});

test('version 1 clients and recorded introductions migrate once with the same owners, identifiers and permission boundaries', () => {
  const folder=mkdtempSync(join(tmpdir(),'bnt-v1-')),path=join(folder,'v1.sqlite');
  let db;
  try {
    db=new DatabaseSync(path);
    db.exec(readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8'));
    db.exec(`PRAGMA user_version=1;
      INSERT INTO users(id,name,email,role,created_at) VALUES('owner','Owner','o@example.test','member','2024-01-01'),('peer','Peer','p@example.test','member','2024-01-02');
      INSERT INTO clients VALUES('original','Harbor Table','owner','2024-02-01'),('second','Harbor Table','owner','2024-03-01');
      INSERT INTO client_members VALUES('original','peer');
      INSERT INTO cards(id,client_id,owner_id,company,stage,entered_at,created_at,updated_at) VALUES('contact','original','peer','Local Diner','in_conversation','2024-04-01','2024-03-01','2024-04-01');
      INSERT INTO activity(id,card_id,client_id,owner_id,kind,actor,body,occurred_at,logged_at) VALUES('touch','contact','original','peer','introduction','Peer','Introduced the operator.','2024-04-01','2024-04-01');
      INSERT INTO submissions(id,client_id,version,form_version,answers,submitted_at) VALUES('submission','original',1,1,'{"company":"Harbor Table"}','2024-04-01');`);
    db.close();db=null;
    for(let i=0;i<2;i++){
      const s=openStore(path);db=s.db;
      assert.equal(s.get('SELECT count(*) n FROM companies').n,1);
      assert.equal(s.get('SELECT count(*) n FROM engagements').n,2);
      assert.deepEqual({...s.get("SELECT id,client_id,stage,owner_id,signed_at FROM engagements WHERE id='original'")},
        {id:'original',client_id:'original',stage:'active',owner_id:'owner',signed_at:null});
      assert.equal(s.get("SELECT line FROM workspace_members WHERE user_id='peer'").line,'solutions');
      assert.equal(s.get("SELECT count(*) n FROM engagement_members WHERE user_id='peer'").n,1);
      assert.equal(s.get("SELECT body FROM activity WHERE card_id='contact' AND client_id='original'").body,'Introduced the operator.');
      assert.equal(s.get("SELECT client_id FROM submissions WHERE id='submission'").client_id,'original');db.close();db=null;
    }
  } finally {if(db)db.close();for(const suffix of ['','-wal','-shm'])rmSync(path+suffix,{force:true});rmdirSync(folder);}
});

test('one company can have private sales in three lines, with scoped sharing, nurture reminders, lost reasons and optimistic concurrency',async t=>{
  const f=await fixture(t);
  const member=await f.activate((await f.admin('/api/admin/accounts',{name:'Media owner',email:'media@example.test',role:'member'})).setup.path);
  const personal=f.as(member.cookie);
  await f.admin('/api/admin/accounts/'+member.user.id+'/workspaces',{workspaces:['media']},'PUT');
  assert.deepEqual((await personal('/api/workspaces')).lines,['media']);
  const keys={};
  for(const line of ['media','capital','solutions'])keys[line]=(await f.admin('/api/workspaces/'+line+'/engagements',{company:'Harbor Foods'})).id;
  assert.equal(f.store.get('SELECT count(*) n FROM companies').n,1);
  await personal('/api/workspaces/capital',undefined,'GET',403);
  await personal('/api/engagements/'+keys.media,undefined,'GET',404);
  await f.admin('/api/engagements/'+keys.media+'/team',{users:[member.user.id]},'PUT');
  const path='/api/engagements/'+keys.media;
  await personal(path,{version:1,stage:'cold'},'PATCH',400);
  await personal(path,{version:1,stage:'cold',details:{due:'2024-01-01',next_action:'Confirm next season'}},'PATCH');
  await personal(path,{version:1,stage:'outreach'},'PATCH',409);
  assert.equal((await personal('/api/work-due')).items[0].id,keys.media);
  await personal(path,{version:2,stage:'discussion'},'PATCH');
  await personal(path,{version:3,stage:'dead'},'PATCH',400);
  await personal(path,{version:3,stage:'dead',details:{outcome:'Budget withdrawn'}},'PATCH');
  assert.equal((await personal('/api/work-due')).items.length,0);
  assert.equal((await personal(path)).work.length,3);
  await f.admin('/api/admin/accounts/'+member.user.id+'/workspaces',{workspaces:[]},'PUT');
  await personal(path,undefined,'GET',404);
});

test('spoken sales checkpoints, line-specific delivery and inquiry counts stay consistent in each workspace', async t => {
  const f = await fixture(t);
  const shared = ['discovery', 'first_engagement', 'second_engagement'];
  const workflows = {
    solutions: { sales: ['agreement_sent'], delivery: [] },
    media: { sales: ['first_meeting_scheduled','discussion','pitch', 'agreement_sent'], delivery: ['production', 'complete'] },
    capital: { sales: ['first_meeting_scheduled','discussion','mandate_sent'], delivery: ['raising', 'complete'] },
  };
  for (const [line, workflow] of Object.entries(workflows)) {
    const source = await f.admin('/api/admin/inquiry-sources', { line, label: line, owner_id: f.owner.user.id });
    await f.check('/api'+source.path, { method: 'POST', body: {
      request_id: 'request', company: 'North Harbor', name: 'Morgan', email: 'morgan@example.test', message: 'Please follow up.',
    } });
    const [deal] = (await f.admin('/api/workspaces/'+line)).deals;
    const path = '/api/engagements/'+deal.id;
    const sourceTotals = async () => (await f.admin('/api/admin/operations')).sources.find(row => row.id === source.id);
    let version = deal.version;
    assert.equal(deal.stage, 'outreach');
    assert.equal((await sourceTotals()).in_discussion, 0);
    for (const stage of [...(line==='solutions'?['first_engagement']:shared), ...workflow.sales]) {
      const details = stage === 'first_engagement' ? {first_meeting_day: '2027-02-09'} : {};
      await f.admin(path, {version: version++, stage, details}, 'PATCH');
      assert.equal((await f.admin(path)).deal.stage, stage);
      assert.equal((await sourceTotals()).in_discussion, 1);
    }
    assert.equal((await f.admin(path)).dispatches.length, 0);
    await f.admin(path, {version, stage: workflow.delivery[0] || 'active'}, 'PATCH', 400);
    await f.admin(path, {version, stage: line === 'capital' ? 'agreement_sent' : 'mandate_sent'}, 'PATCH', 400);
    await f.admin(path, {version: version++, stage: 'signed', details: {deal_value:80000,agreement_url:'https://example.test/executed'}}, 'PATCH');
    if (line==='solutions') {
      for (const stage of ['discussion','first_meeting_scheduled','onboarding','active','complete']) await f.admin(path,{version,stage},'PATCH',400);
    }
    for (const stage of workflow.delivery) {
      await f.admin(path, {version: version++, stage}, 'PATCH');
      assert.equal((await f.admin(path)).deal.stage, stage);
    }
    const closed = await f.admin(path);
    assert.equal((await sourceTotals()).signed, 1);
    assert.equal((await sourceTotals()).in_discussion, 0);
    assert.equal(closed.deal.details.first_meeting_day, '2027-02-09');
    assert.equal(closed.dispatches.filter(row => row.kind === 'agreement_signed').length, 1);
    assert.equal(Boolean(closed.deal.client_id), line === 'solutions');
  }
});

test('signed agreement starts two onboarding tracks, attaches real files and issues one accounting packet and one billing supplement',async t=>{
  const f=await fixture(t);f.config.accountingEmail='ap@example.test';f.config.mail={sender:'staff@example.test'};
  const deal=await f.admin('/api/workspaces/solutions/engagements',{company:'Cedar Labs',details:{monthly:250000,term:'Six months',fee_percent:5,fee_terms:'Three years of referred sales'}});
  const path='/api/engagements/'+deal.id;
  await f.admin(path,{version:1,stage:'signed'},'PATCH');
  const bytes=Buffer.from('%PDF-1.7\nExecuted test agreement');
  const file=await f.admin(path+'/files',{name:'signed.pdf',purpose:'agreement',data:bytes.toString('base64')});
  await f.admin(path,{version:1,stage:'signed'},'PATCH',409);
  let detail=await f.admin(path);assert(detail.deal.signed_at);assert.equal(detail.dispatches.length,1);assert.equal(detail.work.filter(x=>x.status==='planned').length,2);
  const cid=detail.deal.client_id;
  const grant=await f.tokenFor({id:cid});
  assert.equal((await f.call(grant,'find_clients',{})).items[0].engagement_id,deal.id);
  assert.deepEqual((await f.call(grant,'list_engagements',{line:'solutions'})).items.map(r=>r.id),[deal.id]);
  assert.equal((await f.call(grant,'list_engagements',{line:'capital'})).status,403);
  const onboard='/api'+(await f.admin('/api/clients/'+cid+'/form-link',{})).path;
  const blob=Buffer.from('company,segment\nHarbor,restaurants');
  const uploaded=(await f.check(onboard+'/files',{method:'POST',body:{name:'targets.csv',purpose:'asset',data:blob.toString('base64')}})).result;
  await f.admin('/api/files/'+uploaded.id,undefined,'GET',404);
  const answers={company:'Cedar Labs',contact_name:'Evie',contact_email:'evie@example.test',icp:'Restaurant operators',priorities:'Operator introductions',kpis:'Meetings booked',billing_email:'finance@example.test'};
  const first=(await f.check(onboard+'/submit',{method:'POST',body:answers})).result.submission;
  assert.equal((await f.check(onboard+'/submit',{method:'POST',body:answers})).result.submission.id,first.id);
  await f.check(onboard+'/files',{method:'POST',body:{name:'targets.csv',purpose:'asset',data:blob.toString('base64')}},409);
  detail=await f.admin(path);assert.equal(detail.dispatches.length,2);assert.equal(detail.latest.files[0].id,uploaded.id);assert.equal(detail.deal.details.billing_email,answers.billing_email);
  assert.equal((await f.request('/api/files/'+uploaded.id)).status,401);
  assert.deepEqual(Buffer.from(await (await f.request('/api/files/'+uploaded.id,{cookie:f.owner.cookie})).arrayBuffer()),blob);
  const signedLink=accountingFileUrl(f.config,file.id);assert.deepEqual(Buffer.from(await (await f.request(signedLink)).arrayBuffer()),bytes);
  assert.equal((await f.request(accountingFileUrl(f.config,file.id,Date.now()-16*86400000))).status,404);
  const packets=[];await drainMail(f.store,f.config,'test',async(url,options)=>{packets.push(JSON.parse(options.body));return new Response(null,{status:202});});
  assert.equal(packets.length,2);assert.equal(packets[0].message.attachments[0].contentBytes,bytes.toString('base64'));
  assert(packets.every(x=>x.message.toRecipients[0].emailAddress.address==='ap@example.test'));assert.match(packets.at(-1).message.body.content,/finance@example.test/);
  assert((await f.admin(path)).dispatches.every(x=>x.status==='accepted'));
});

test('client research, file reads, explicit weekly activity and a reviewed report are isolated and replay-safe',async t=>{
  const f=await fixture(t),c=await f.addClient('Evergreen'),outside=await f.addClient('Other'),job=await f.tokenFor(c);
  const path='/api/engagements/'+c.id,today=todayKey(f.config.timeZone);
  const find={client_id:c.id,company:'Harbor',person:'Casey',candidate_key:'hubspot:18',reason:'Operator footprint',source:'HubSpot',
    evidence:[{source:'CRM',detail:'Relationship owner confirmed the contact'}],fit:'Strong',branded_relationship:'Known connection',score:90,tier:'introduce',next_action:'Ask for an introduction'};
  const proposal=await f.call(job,'save_introduction_research',find);
  assert.equal((await f.call(job,'save_introduction_research',{...find,reason:'Updated match'})).id,proposal.id);
  assert.equal((await f.call(job,'save_introduction_research',{...find,client_id:outside.id})).status,404);
  await f.admin('/api/suggestions/'+proposal.id+'/decision',{decision:'approved'});
  const detail=await f.admin(path);assert.equal(detail.suggestions.length,1);assert.equal(detail.suggestions[0].tier,'introduce');assert.equal(detail.suggestions[0].reason,'Updated match');
  await f.admin('/api/cards/'+detail.suggestions[0].card_id+'/activity',{kind:'introduction',body:'Connected Casey and the operator.'});
  const row={engagement_id:c.id,kind:'newsletter',title:'Newsletter placement published',status:'done',source_key:'newsletter:10',audience:'client'};
  const first=await f.call(job,'record_engagement_work',row);
  assert.equal((await f.call(job,'record_engagement_work',row)).id,first.id);
  await f.admin(path+'/work',{kind:'note',title:'Internal budget margin',status:'done',audience:'internal'});
  await f.admin(path+'/work',{kind:'task',title:'Arrange next meeting',status:'planned',audience:'client'});
  assert.equal((await f.call(job,'record_engagement_work',{...row,engagement_id:outside.id})).status,404);
  const dates={start_day:today,end_day:today};
  const newR=await f.admin(path+'/reports',dates);
  let r=(await f.admin(path)).reports.find(x=>x.id===newR.id);
  assert.match(r.body,/Newsletter placement/);assert.match(r.body,/Connected Casey/);assert.match(r.body,/Arrange next meeting/);assert.doesNotMatch(r.body,/Internal budget/);
  await f.admin(path+'/reports/'+r.id,{version:r.version,body:r.body+'\nReviewed.'},'PATCH');
  await f.admin(path+'/reports/'+r.id,{version:r.version,body:'stale'},'PATCH',409);
  r=(await f.admin(path)).reports[0];
  const exportPath = path+'/reports/'+r.id;
  assert.equal((await f.request(exportPath+'/xlsx')).status, 401);
  const otherStaff = await f.activate((await f.admin('/api/admin/accounts', {
    name: 'Other advisor', email: 'other@example.test', role: 'member',
  })).setup.path);
  assert.equal((await f.request(exportPath+'/pdf', {cookie: otherStaff.cookie})).status, 404);
  await f.admin('/api/engagements/'+outside.id+'/reports/'+r.id+'/xlsx', undefined, 'GET', 404);
  await f.admin(exportPath+'/xlsx?version=1', undefined, 'GET', 409);
  const pdf = await f.request(exportPath+'/pdf?version='+r.version,{cookie:f.owner.cookie});
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition'), /Evergreen-weekly-update-.+-v2\.pdf/);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(), '%PDF-');
  const book = await f.request(exportPath+'/xlsx?version='+r.version,{cookie:f.owner.cookie});
  assert.equal(book.status, 200);
  assert.match(book.headers.get('content-type'), /spreadsheetml.sheet/);
  const xml = execFileSync(f.config.pdfPython, ['-c', [
    'import io,sys,zipfile',
    'z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))',
    'assert z.testzip() is None',
    'sys.stdout.buffer.write(z.read("xl/sharedStrings.xml"))',
  ].join('\n')], {input: Buffer.from(await book.arrayBuffer()), windowsHide:true, encoding:'utf8'});
  assert.match(xml, /Reviewed\./);
  assert.match(xml, /Newsletter placement/);
  assert.doesNotMatch(xml, /Internal budget/);
  await f.admin(path+'/reports/'+r.id,{version:r.version,body:r.body,send_to:'owner@example.test'},'PATCH');
  f.config.mail={sender:'team@example.test'};await drainMail(f.store,f.config,'test',async()=>{throw new Error('Unknown transport result');});
  const event=(await f.admin(path)).dispatches[0];assert.equal(event.status,'check_delivery');
  let retries=0;await drainMail(f.store,f.config,'test',async()=>{retries++;return new Response(null,{status:202});});assert.equal(retries,0);
  await f.admin('/api/admin/dispatches/'+event.id,{decision:'confirmed_sent'});
  assert.equal((await f.admin(path)).reports[0].status,'sent');
  const asset=await f.admin(path+'/files',{name:'notes.csv',purpose:'asset',data:Buffer.from('one,two').toString('base64')});
  assert.equal((await f.call(job,'get_client_asset',{file_id:asset.id})).data,Buffer.from('one,two').toString('base64'));
  assert.equal((await f.call(await f.tokenFor(outside),'get_client_asset',{file_id:asset.id})).status,404);
  const aiDraft={...dates,engagement_id:c.id,source_key:'weekly:pilot:1',body:'Reviewed sources from this week.'};
  const savedDraft=await f.call(job,'save_weekly_report_draft',aiDraft);
  assert.equal((await f.call(job,'save_weekly_report_draft',{...aiDraft,body:'A retry'})).id,savedDraft.id);
  assert.equal((await f.admin(path)).reports.find(x=>x.id===savedDraft.id).body,aiDraft.body);
  const zipUrl='/api/skills/branded-introductions';
  const history='/api/engagements/'+outside.id+'/existing-agreement';
  await f.admin(history,{version:1,signed_day:'2024-01-03',agreement_url:'https://example.test/old-sca',notify_accounting:false});
  const historical=await f.admin('/api/engagements/'+outside.id);
  assert.equal(historical.deal.stage,'active');assert.match(historical.deal.signed_at,/^2024-01-03/);assert.equal(historical.dispatches.length,0);
  assert.equal((await f.request(zipUrl)).status,401);
  const zip=Buffer.from(await(await f.request(zipUrl,{cookie:f.owner.cookie})).arrayBuffer());
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  assert.match(zip.toString('utf8'),/branded-introductions\/SKILL.md/);
});

test('unanswered Media outreach gets one dated reminder until a reply, hand-set follow-up, meeting or disposition', async t => {
  const f = await fixture(t);
  const deal = await f.admin('/api/workspaces/media/engagements', {company:'Agency', details:{contact_email:'buyer@example.test'}});
  const path = '/api/engagements/' + deal.id;
  const board = async () => (await f.admin('/api/workspaces/media')).deals[0];
  const due = async () => (await f.admin('/api/work-due')).items;
  const send = {
    id:'sent-1', conversationId:'agency-pitch', subject:'Campaign pitch', sentDateTime:'2024-03-09T04:30:00Z',
    from:{emailAddress:{address:'media@example.test'}}, toRecipients:[{emailAddress:{address:'buyer@example.test'}}],
  };
  const folder = {stream:'media', box:'media@example.test', folder:'sentitems'};
  await f.admin(path+'/work', {kind:'sent', title:'Draft follow-up', status:'planned'});
  assert.equal((await board()).last_sent, null);
  for (let i=0; i<2; i++) classifyMessage(f.store, f.config, folder, send);
  const first = (await board()).reply_followup;
  assert.equal(first.due, '2024-03-11');
  assert.deepEqual(await due(), [first]);
  const outsider = await f.activate((await f.admin('/api/admin/accounts', {
    name:'Another owner', email:'peer@example.test', role:'member',
  })).setup.path);
  await f.admin('/api/admin/accounts/'+outsider.user.id+'/workspaces',{workspaces:['media']},'PUT');
  assert.deepEqual((await f.as(outsider.cookie)('/api/work-due')).items, []);
  const sent = (await f.admin(path)).work.find(row => row.title === 'Campaign pitch');
  await f.admin(path+'/work/'+sent.id, {status:'done', notes:'Corrected the internal note.'}, 'PATCH');
  assert.equal((await board()).last_sent, send.sentDateTime);
  f.config.mediaFollowupDays = 7;
  assert.equal((await board()).reply_followup.due, '2024-03-15');
  await f.admin(path, {version:1, details:{due:'2024-04-01', next_action:'Call buyer'}}, 'PATCH');
  assert.equal((await board()).reply_followup, null);
  assert.equal((await due())[0].title, 'Call buyer');
  await f.admin(path, {version:2, details:{due:''}}, 'PATCH');
  const reply = {id:'reply-1', conversationId:'agency-pitch', subject:'Please send a deck',
    from:{emailAddress:{address:'buyer@example.test'}}, receivedDateTime:'2024-03-12T15:00:00Z'};
  classifyMessage(f.store, f.config, {...folder,folder:'inbox'}, reply);
  assert.deepEqual(await due(), []);
  classifyMessage(f.store, f.config, folder, {...send,id:'sent-older',sentDateTime:'2024-03-09T14:00:00Z'});
  assert.equal((await board()).reply_followup, null);
  classifyMessage(f.store, f.config, folder, {...send,id:'sent-deck',sentDateTime:'2024-03-13T14:00:00Z'});
  assert.equal((await due())[0].due, '2024-03-20');
  await f.admin(path+'/work', {kind:'meeting', title:'Discussed the deck', status:'done', occurred_day:'2024-03-15'});
  assert.deepEqual(await due(), []);
  classifyMessage(f.store, f.config, folder, {...send,id:'sent-revised',sentDateTime:'2024-03-18T14:00:00Z'});
  const task = await f.admin(path+'/work', {kind:'task', title:'Review package', status:'planned', due:'2024-03-25'});
  assert.equal((await board()).reply_followup, null);
  assert.deepEqual((await due()).map(row=>row.title), ['Review package']);
  await f.admin(path+'/work/'+task.id, {status:'done'}, 'PATCH');
  await f.admin(path, {version:3, stage:'first_meeting_scheduled', details:{first_meeting_day:'2090-01-02'}}, 'PATCH');
  assert.deepEqual(await due(), []);
  await f.admin(path, {version:4, stage:'discussion'}, 'PATCH');
  assert.equal((await board()).reply_followup.due, '2024-03-25');
  await f.admin(path, {version:5, stage:'cold', details:{due:'2090-06-01'}}, 'PATCH');
  assert.deepEqual(await due(), []);
  await f.admin(path, {version:6, stage:'dead', details:{outcome:'Campaign cancelled', due:''}}, 'PATCH');
  assert.equal((await board()).reply_followup, null);
});

test('campaign imports, public inquiries and podcast mailbox routing keep independent, deduplicated records',async t=>{
  const f=await fixture(t),owner=f.owner.user.id;
  const source=await f.admin('/api/admin/inquiry-sources',{line:'media',label:'Sponsor inquiries',owner_id:owner});
  assert.deepEqual((await f.check('/api'+source.path,{})).result,{line:'media',label:'Sponsor inquiries'});
  const lead={request_id:'submission-01',company:'Sponsor',name:'Jordan',email:'jordan@example.test',message:'Please send rates.'};
  for(let i=0;i<2;i++)await f.check('/api'+source.path,{method:'POST',body:lead});
  const campaign={campaign:'Forbes',source:'Client target list',targets:[{company:'Sponsor',contact_email:'campaign@example.test'}]};
  assert.deepEqual(await f.admin('/api/workspaces/media/targets',campaign),{added:1,skipped:0});
  assert.deepEqual(await f.admin('/api/workspaces/media/targets',campaign),{added:0,skipped:1});
  const rows=(await f.admin('/api/workspaces/media')).deals;assert.equal(rows.length,2);
  const target=rows.find(r=>r.details.campaign),box='podcast@example.test';
  f.config.mail={sender:'staff@example.test',podcast:box};f.config.podcastOwner=adminEmail;
  const m={id:'immutable-1',internetMessageId:'mail-1',subject:'Guest pitch for Hospitality Hangout',from:{emailAddress:{address:'campaign@example.test'}},
    bodyPreview:'An operator for your podcast.',conversationId:'thread-1',receivedDateTime:new Date().toISOString(),internetMessageHeaders:[]};
  for(let i=0;i<2;i++)classifyMessage(f.store,f.config,{stream:'media',box:'media@example.test',folder:'inbox'},m);
  assert.equal((await f.admin('/api/engagements/'+target.id)).work.length,1);
  const second=await f.admin('/api/workspaces/media/engagements',{company:'Another campaign',details:{contact_email:'campaign@example.test'}});
  const ambiguous={...m,id:'immutable-2',internetMessageId:'both-campaigns'};
  classifyMessage(f.store,f.config,{stream:'media',box:'media@example.test',folder:'inbox'},ambiguous);
  const missed=(await f.admin('/api/admin/operations')).unmatched;
  assert.equal((await f.admin('/api/admin/operations')).sources[0].inquiries,1);
  assert.equal(missed.length,1);assert.equal(missed[0].choices.length,2);
  await f.admin('/api/admin/media-matches/'+missed[0].id,{engagement_id:second.id});
  classifyMessage(f.store,f.config,{stream:'media',box:'media@example.test',folder:'inbox'},ambiguous);
  assert.equal((await f.admin('/api/engagements/'+second.id)).work.length,1);
  for(let i=0;i<2;i++)classifyMessage(f.store,f.config,{stream:'podcast',box,folder:'inbox'},m);
  classifyMessage(f.store,f.config,{stream:'podcast',box,folder:'inbox'},{...m,id:'reply',conversationId:'other-thread',subject:'Re: Guest pitch'});
  classifyMessage(f.store,f.config,{stream:'podcast',box,folder:'inbox'},{...m,id:'unclear',conversationId:'other',subject:'Hello',bodyPreview:'Hello there'});
  const queue=(await f.admin('/api/podcast')).items;assert.equal(queue.length,2);assert.equal(queue.filter(p=>p.ack_status==='queued').length,1);
  const unclear=queue.find(p=>p.status==='review');await f.admin('/api/podcast/'+unclear.id,{status:'dismissed'},'PATCH');
  const paths=[];await drainMail(f.store,f.config,'test',async(path,options)=>{
    paths.push(path);
    const packet=JSON.parse(options.body);
    assert.equal(packet.message.body.contentType,'HTML');
    assert.match(packet.message.body.content,/wordmark\.png/);
    assert.match(packet.message.body.content,/Hospitality Hangout team/);
    assert.equal(packet.comment,undefined);
    return new Response(null,{status:202});
  });
  assert.equal(paths.length,1);assert.match(paths[0],/immutable-1\/reply$/);
  await f.admin('/api/admin/inquiry-sources/'+source.id+'/disable',{});await f.check('/api'+source.path,{},404);
});

test('mailbox activation, failed reads, page replay and expired cursors preserve the activation window',async t=>{
  const f=await fixture(t),box='podcast@example.test';
  const requests=[],delta='https://graph.microsoft.com/v1.0/users/test/delta?track=1';
  const poll=(response)=>pollFolder(f.store,f.config,'mock','podcast',box,'inbox',async u=>{requests.push(u);return response;});
  await assert.rejects(poll(new Response(null,{status:503})),/503/);
  await poll(Response.json({value:[],'@odata.deltaLink':delta}));
  assert.equal(requests[0],requests[1]);assert.match(new URL(requests[0]).searchParams.get('$filter'),/^receivedDateTime ge /);
  await poll(new Response(null,{status:410}));assert.equal(requests[2],delta);
  await poll(Response.json({value:[],'@odata.deltaLink':delta}));assert.equal(requests[3],requests[0]);
});

test('signed delivery, versioned intake review, shared introduction history and week-specific client exports', async t=>{
  const f=await fixture(t), engagements='/api/workspaces/solutions/engagements';
  const deal=await f.admin(engagements,{client_mode:'new',company:'Pilot Group',details:{contact_email:'client@example.test'}});
  const cid=deal.client_id,root='/api/clients/'+cid,pipeline='/api/engagements/'+deal.id;
  const board=async(key,date='2026-12-08')=>(await f.admin('/api/project-library/'+key+'?date='+date));
  const clientRow=result=>result.projects[0].rows.find(c=>c.id===cid);
  const projects=(await f.admin('/api/project-library')).projects;
  assert.deepEqual(projects.map(p=>p.id),['onboarding','introductions','follow-ups','weekly-report']);
  assert(!clientRow(await board('onboarding')));
  const sca={status:'execution',effective:'2026-10-01',cash_months:3,renewal:'conditional',safe_purchase:3750000,safe_discount:20,equity_monthly:300000,
    rules:[{type:'referral',period:'Year 1',unit:'percent',rate:8,basis:'Net revenue'},{type:'referral',period:'Year 2',unit:'percent',rate:4},
      {type:'assist',unit:'order',rate:0.05,period:'First 24 months'},{type:'assist',unit:'discretionary',basis:'Quarterly review'}]};
  await f.admin(pipeline,{version:1,details:{monthly:1000000,term:'3 years',sca}},'PATCH');
  await f.admin(pipeline,{version:2,stage:'signed'},'PATCH');
  assert.deepEqual((await f.admin(pipeline)).deal.details.sca,sca);
  for(const p of projects) assert(clientRow(await board(p.id)));
  assert.equal(f.store.get("SELECT count(*) n FROM dispatches WHERE kind='client_intake'").n,0);
  assert.deepEqual(salesSummary([(await f.admin(pipeline)).deal],'2027-01-01'),{won:3000000,lost:0,mrr:0,arr:0});
  const intake=async(body)=>{const path=(await f.admin(root+'/form-link',{})).path;await f.check('/api'+path,{});return (await f.check('/api'+path+'/submit',{method:'POST',body})).result.submission;};
  const answers={company:'Pilot Group',contact_name:'Paying Client',contact_email:'client@example.test',team:[{first_name:'Client',last_name:'CEO'}],
    priority_targets:[{company:'Restaurant Group',contact:'Target CEO',title:'CEO',email:'target@example.test'}],partnerships:[{company:'Platform partner'}]};
  const sub=await intake(answers),review=await f.admin(root+'/intake-review');
  assert.equal(review.submission.id,sub.id);
  const checklist=(await import('../public/intake-fields.mjs')).sections.map(section=>({section:section.fields[0].key,reviewed:true,notes:''}));
  checklist[6]={...checklist[6],reviewed:false,notes:'Logo outstanding'};
  const saveReview=(version,status)=>({step:'intake_review',submission_id:sub.id,checklist,version,status,owner_id:f.owner.user.id});
  await f.admin(root+'/milestones',saveReview(0,'working'),'PUT');
  await f.admin(root+'/milestones',saveReview(1,'done'),'PUT',400);
  await f.admin(root+'/milestones',{step:'kickoff',status:'done',version:0},'PUT');
  assert.equal(clientRow(await board('onboarding')).percent,50);
  checklist[6].reviewed=true;
  await f.admin(root+'/milestones',saveReview(1,'done'),'PUT');
  await intake(answers);assert.deepEqual((await f.admin(root+'/intake-review')).checklist,[]);
  const historical=(await f.admin(root+'/submissions/'+sub.id)).submission;
  assert.equal(historical.review.length,9);assert.equal(historical.review[6].notes,'Logo outstanding');
  await f.admin(root+'/milestones',saveReview(3,'done'),'PUT',409);
  const workspace=await f.admin(root+'/workspace'),n=workspace.connections.find(n=>n.company==='Restaurant Group');
  assert.equal(n.email,'target@example.test');assert(!workspace.people.some(person=>person.email===n.email));
  const track=(kind,day,fields={})=>({key:n.key,kind,occurred_at:day+'T17:00:00Z',source_key:'entry-'+kind,...fields});
  const sent=track('sent','2026-12-07',{solutions_copied:true,next_action:'Check for a reply'});
  assert.deepEqual(await f.admin(root+'/introductions/activity',sent),await f.admin(root+'/introductions/activity',sent));
  assert((await board('follow-ups')).targets.find(t=>t.key===n.key).unanswered);
  await f.admin(root+'/introductions/activity',track('opened','2026-12-08'));
  await f.admin(root+'/introductions/activity',track('handoff','2026-12-09',{recipient:'Marketing Director',recipient_title:'CMO',internal_notes:'Confidential call notes',next_action:'Send the pilot brief'}));
  await f.admin(root+'/introductions/activity',track('note','2026-12-10',{notes:'Staff only note',reportable:false}));
  const result=(await board('introductions')).targets.find(t=>t.key===n.key);assert(!result.unanswered);assert.equal(result.next_action,'Send the pilot brief');
  const later=(await f.admin(root+'/workspace')).connections.find(t=>t.key===n.key);assert(later.open_confirmed);assert.equal(later.events.length,4);
  assert((await f.admin(root+'/timeline')).items.some(i=>i.title==='Intake form opened'));
  const work={kind:'social',status:'done',title:'Published launch video',notes:'240 views',audience:'client',occurred_day:'2026-12-10'};
  await f.admin(pipeline+'/work',work);
  await f.admin(pipeline+'/work',{...work,kind:'press',title:'Conference panel confirmed'});
  const week=clientRow(await board('weekly-report'));
  assert.equal(week.activity.weekly_intros.length,3);assert.equal(week.activity.weekly_social.length,1);assert.equal(week.activity.weekly_press.length,1);
  assert.deepEqual(clientRow(await board('weekly-report','2026-12-15')).activity.weekly_intros,[]);
  const report=await f.admin(root+'/weekly-update?start_day=2026-12-07');
  assert.match(report.body,/Marketing Director/);assert.match(report.body,/240 views/);assert.match(report.body,/Conference panel confirmed/);
  assert.doesNotMatch(report.body,/Confidential call notes|Staff only note/);
  const isolated=await f.tokenFor(await f.addClient('Separate client'));
  assert.equal((await f.call(isolated,'record_introduction_activity',{...sent,client_id:cid})).status,404);
});
test('a connection deleted from the map stays off it and returns when added again', async t=>{
  const f=await fixture(t);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Map Client'});
  const cid=deal.client_id,root='/api/clients/'+cid;
  await f.admin('/api/engagements/'+deal.id,{version:1,stage:'signed',details:{deal_value:0}},'PATCH');
  const link=(await f.admin(root+'/form-link',{})).path;
  await f.check('/api'+link+'/submit',{method:'POST',body:{company:'Map Client',contact_name:'Lee',contact_email:'lee@example.test',
    priority_targets:[{company:'Harbor Group',contact:'Sam Target'},{company:'Keep Group'}]}});
  const nodes=async()=>(await f.admin(root+'/workspace')).connections;
  const target=(await nodes()).find(n=>n.company==='Harbor Group');
  assert.equal(target.category,'priority');
  await f.admin(root+'/introductions/activity',{key:target.key,kind:'sent',occurred_at:'2026-12-07T17:00:00Z',source_key:'intro-1'});
  await f.admin(root+'/connections',{key:'0'.repeat(64)},'DELETE',404);
  await f.admin(root+'/connections',{key:target.key},'DELETE');
  // The intake still names the target, yet it stays off the map and the follow-up board.
  assert.deepEqual((await nodes()).map(n=>n.company),['Keep Group']);
  assert(!(await f.admin('/api/project-library/follow-ups')).targets.some(n=>n.key===target.key));
  await f.admin(root+'/introductions/activity',{key:target.key,kind:'reply',occurred_at:'2026-12-08T17:00:00Z',source_key:'intro-2'},'POST',404);
  // Adding the same name again brings it back with its history.
  await f.admin(root+'/connections',{version:0,company:'Harbor Group',person:'Sam Target',category:'priority',health:'green',stage:'introduced'},'PUT');
  const restored=(await nodes()).find(n=>n.key===target.key);
  assert.equal(restored.health,'green');assert.equal(restored.events.length,1);
  assert((await f.admin('/api/admin/audit?action=connection.removed')).items.length===1);
  // Audit log filters: module, action suffix, search and date range.
  const all=await f.admin('/api/admin/audit');
  assert(all.actions.includes('connection.removed'));
  const byModule=(await f.admin('/api/admin/audit?module=connection')).items;
  assert(byModule.length>0 && byModule.every(r=>r.action.startsWith('connection.')));
  assert((await f.admin('/api/admin/audit?verb=removed')).items.every(r=>r.action.endsWith('.removed')));
  const sample=all.items.find(r=>r.entity_id);
  assert((await f.admin('/api/admin/audit?q='+encodeURIComponent(sample.entity_id.slice(0,8)))).items.some(r=>r.seq===sample.seq));
  assert.equal((await f.admin('/api/admin/audit?q=%25')).items.filter(r=>!/%/.test(r.entity+r.entity_id+r.action)).length,0);
  assert.equal((await f.admin('/api/admin/audit?to=2000-01-01')).items.length,0);
  assert((await f.admin('/api/admin/audit?from=2000-01-01')).items.length===all.items.length);
  // Audit log sort: oldest first reverses the default, Module and Action sort by name, paging moves by position.
  const oldest=(await f.admin('/api/admin/audit?sort=at&dir=asc')).items.map(r=>r.seq);
  assert.deepEqual(oldest,[...oldest].sort((a,b)=>a-b));
  const modules=(await f.admin('/api/admin/audit?sort=module')).items.map(r=>r.action);
  assert.deepEqual(modules,[...modules].sort());
  const verbs=(await f.admin('/api/admin/audit?sort=verb&dir=desc')).items.map(r=>r.action.split('.').slice(1).join('.'));
  assert.deepEqual(verbs,[...verbs].sort().reverse());
  const byModule2=await f.admin('/api/admin/audit?sort=module&module=connection');
  assert(byModule2.items.every(r=>r.action.startsWith('connection.')));
  if(byModule2.next!==null){
    const page2=await f.admin('/api/admin/audit?sort=module&module=connection&offset='+byModule2.next);
    assert(!page2.items.some(r=>byModule2.items.some(x=>x.seq===r.seq)));
  }
  await f.admin('/api/admin/audit?sort=bogus',undefined,'GET',400);
});

test('only the client owner or an admin can delete a connection from the map', async t=>{
  const f=await fixture(t);
  const account=async(email)=>{const {setup}=await f.admin('/api/admin/accounts',{name:email,email,role:'member',workspaces:['solutions']});return f.activate(setup.path);};
  const helper=await account('helper@example.test'), owner=await account('owner@example.test');
  const shared=await f.addClient('Shared Map',{member_ids:[helper.user.id]});
  const owned=await f.addClient('Owned Map',{owner_id:owner.user.id});
  const add=async(client,company)=>{
    await f.admin('/api/clients/'+client.id+'/connections',{version:0,company,person:'',category:'priority',health:'unrated',stage:'identified'},'PUT');
    return (await f.admin('/api/clients/'+client.id+'/workspace')).connections.find(n=>n.company===company).key;
  };
  const sharedKey=await add(shared,'Helper Target'), ownedKey=await add(owned,'Owner Target');
  // A team member who doesn't own the client can see the map but can't delete from it.
  await f.as(helper.cookie)('/api/clients/'+shared.id+'/connections',{key:sharedKey},'DELETE',403);
  assert.equal((await f.admin('/api/clients/'+shared.id+'/workspace')).connections.length,1);
  await f.as(owner.cookie)('/api/clients/'+owned.id+'/connections',{key:ownedKey},'DELETE');
  assert.equal((await f.admin('/api/clients/'+owned.id+'/workspace')).connections.length,0);
  await f.admin('/api/clients/'+shared.id+'/connections',{key:sharedKey},'DELETE');
  assert.equal((await f.admin('/api/clients/'+shared.id+'/workspace')).connections.length,0);
});

test('the introductions tracker gives each introduction one status, flags a BCC move and only shows clients the viewer can open', async t=>{
  const f=await fixture(t);
  const account=async(email,workspaces=['solutions'])=>{const {setup}=await f.admin('/api/admin/accounts',{name:email,email,role:'member',workspaces});return f.activate(setup.path);};
  const saylor=await account('saylor@example.test'), media=await account('media@example.test',['media']);
  const mine=await f.addClient('Tracker Client',{member_ids:[saylor.user.id]}), hidden=await f.addClient('Hidden Client');
  const add=async(client,company,person,stage,extra={})=>{
    await f.admin('/api/clients/'+client.id+'/connections',{version:0,company,person,category:'priority',health:'unrated',stage,owner_id:client===mine && stage!=='identified'?saylor.user.id:'',...extra},'PUT');
    return (await f.admin('/api/clients/'+client.id+'/workspace')).connections.find(n=>n.person===person).key;
  };
  const harbor=await add(mine,'Harbor Group','Sam Target','planning');
  const quiet=await add(mine,'Harbor Group','Alex Second','contacted');
  await add(mine,'Not Yet Co','Nobody Yet','identified');
  await add(mine,'Done Co','Dana Done','closed');
  await add(mine,'Late Co','Lee Late','contacted',{due:'2020-01-01'});
  await add(hidden,'Secret Co','Pat Secret','contacted');
  const ago=n=>new Date(Date.now()-n*86400000).toISOString();
  const log=(key,kind,daysAgo,extra={})=>f.admin('/api/clients/'+mine.id+'/introductions/activity',
    {key,kind,occurred_at:ago(daysAgo),source_key:'tracker-'+key.slice(0,6)+kind+daysAgo,...extra});
  const read=async(as=f.as(saylor.cookie))=>(await as('/api/introductions'));
  const intro=async(key)=>(await read()).intros.find(i=>i.key===key);

  // Nothing sent yet.
  assert.equal((await intro(harbor)).status,'notstarted');
  // A sent intro waits for a reply and gets a follow-up date two days later.
  await log(harbor,'sent',0);
  let i=await intro(harbor);assert.equal(i.status,'waiting');assert.equal(i.due,new Date(Date.parse(todayKey(f.config.timeZone))+2*86400000).toISOString().slice(0,10));
  await log(harbor,'reply',0,{notes:'Happy to talk'});
  assert.equal((await intro(harbor)).status,'replied');
  await log(harbor,'bcc',0,{notes:'Moved us to BCC'});
  i=await intro(harbor);
  assert.equal(i.status,'bcc');assert.equal(i.latest.notes,'Moved us to BCC');assert.equal(i.events.length,3);assert(i.introduced_at);
  await log(harbor,'followup',0);
  assert.equal((await intro(harbor)).status,'waiting');
  // The follow-up date passing with no activity since is what needs a follow-up; quiet time alone does not.
  await log(quiet,'sent',10,{due:ago(8).slice(0,10)});
  assert.equal((await intro(quiet)).status,'followup');
  await log(quiet,'followup',1);
  assert.equal((await intro(quiet)).status,'waiting');

  const data=await read();
  // A member sees only their own clients, including targets that haven't started yet.
  assert.deepEqual([...new Set(data.intros.map(x=>x.client))],['Tracker Client']);
  assert.deepEqual(data.intros.map(x=>x.person).sort(),['Alex Second','Dana Done','Lee Late','Nobody Yet','Sam Target']);
  assert.equal(data.intros.find(x=>x.person==='Dana Done').status,'closed');
  assert.equal(data.intros.find(x=>x.person==='Nobody Yet').status,'notstarted');
  const late=data.intros.find(x=>x.person==='Lee Late');assert(late.overdue);assert.equal(late.status,'followup');
  assert.deepEqual(data.owners,[{id:saylor.user.id,name:'saylor@example.test'}]);
  assert.deepEqual(data.clients.map(c=>c.name),['Tracker Client']);
  assert(data.clients[0].team.some(u=>u.id===saylor.user.id));
  assert.deepEqual([...new Set((await read(f.admin)).intros.map(x=>x.client))].sort(),['Hidden Client','Tracker Client']);
  await f.as(media.cookie)('/api/introductions',undefined,'GET',403);
});

test('adding an introduction puts the person on the client map as Waiting with a follow-up date', async t=>{
  const f=await fixture(t);
  const {setup}=await f.admin('/api/admin/accounts',{name:'Saylor',email:'saylor@example.test',role:'member',workspaces:['solutions']});
  const saylor=await f.activate(setup.path), as=f.as(saylor.cookie);
  const client=await f.addClient('Intro Client',{member_ids:[saylor.user.id]}), other=await f.addClient('Other Client');
  const body={client_id:client.id,person:'Morgan Lee',company:'Harbor Group',email:'morgan@harbor.example',owner_id:saylor.user.id,due:'2030-01-05',source_key:'add-1'};
  const added=await as('/api/introductions',body);
  // Retrying the same form does not log the intro twice.
  assert.deepEqual(await as('/api/introductions',body),added);
  const node=(await f.admin('/api/clients/'+client.id+'/workspace')).connections.find(n=>n.key===added.key);
  assert.equal(node.email,'morgan@harbor.example');assert.equal(node.owner_id,saylor.user.id);assert.equal(node.due,'2030-01-05');assert.equal(node.events.length,1);
  const intro=(await as('/api/introductions')).intros.find(i=>i.key===added.key);
  assert.equal(intro.status,'waiting');assert.equal(intro.client,'Intro Client');
  // The client card counts the same open map introductions as the summary.
  const listed=(await f.admin('/api/clients')).items;
  assert.equal(listed.find(c=>c.id===client.id).active_introductions,1);assert.equal(listed.find(c=>c.id===other.id).active_introductions,0);
  // Owners must be on the client's team, and members can't add to clients they can't open.
  await f.admin('/api/introductions',{...body,client_id:other.id,source_key:'add-2'},'POST',400);
  await as('/api/introductions',{...body,client_id:other.id,source_key:'add-3',owner_id:''},'POST',404);
  await as('/api/introductions',{client_id:client.id,source_key:'add-4'},'POST',400);
});

test('a won engagement can leave Won for any stage without an agreement, and winning again repeats nothing', async t=>{
  const f=await fixture(t);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Return Table',details:{monthly:500000,term:'12 months'}});
  const path='/api/engagements/'+deal.id,cid=deal.client_id;
  const onBoard=async()=>Boolean((await f.admin('/api/project-library/onboarding')).projects[0].rows.find(c=>c.id===cid));
  const mails=()=>f.store.all("SELECT status FROM dispatches WHERE engagement_id=? AND kind='agreement_signed'",deal.id).map(r=>r.status);
  const tasks=()=>f.store.get("SELECT count(*) n FROM work_items WHERE engagement_id=? AND source_key IN ('billing-contact','advisory-intake')",deal.id).n;
  assert.equal(f.store.get("SELECT count(*) n FROM attachments WHERE engagement_id=? AND purpose='agreement'",deal.id).n,0);

  await f.admin(path,{version:1,stage:'signed'},'PATCH');
  assert(await onBoard());
  assert.deepEqual(mails(),['queued']);assert.equal(tasks(),2);
  await f.admin('/api/clients/'+cid+'/milestones',{step:'kickoff',status:'done',version:0,notes:'Kickoff held'},'PUT');

  // Out of Won with no agreement on file: the unsent accounting email is cancelled and the client leaves the boards.
  await f.admin(path,{version:2,stage:'first_engagement'},'PATCH');
  let row=(await f.admin(path)).deal;
  assert.equal(row.signed_at,null);assert.equal(row.stage,'first_engagement');assert(row.details.unwon_at);
  assert(!await onBoard());
  assert.deepEqual(mails(),[]);
  assert.equal(f.store.get('SELECT status FROM project_steps WHERE client_id=? AND step=?',cid,'kickoff').status,'done');
  assert.equal(f.store.get("SELECT count(*) n FROM audit_log WHERE action='engagement.reopened'").n,1);

  // Won again before accounting was emailed: the email is queued again (otherwise accounting would never hear), tasks are not duplicated.
  await f.admin(path,{version:3,stage:'signed'},'PATCH');
  assert(await onBoard());
  assert.deepEqual(mails(),['queued']);assert.equal(tasks(),2);
  assert.equal((await f.admin(path)).deal.details.unwon_at,undefined);

  // Once accounting has been emailed, leaving and re-entering Won sends nothing new.
  f.store.run("UPDATE dispatches SET status='accepted' WHERE engagement_id=?",deal.id);
  await f.admin(path,{version:4,stage:'dead'},'PATCH');
  assert(!await onBoard());assert.deepEqual(mails(),['accepted']);
  await f.admin(path,{version:5,stage:'outreach'},'PATCH');
  await f.admin(path,{version:6,stage:'signed'},'PATCH');
  assert.deepEqual(mails(),['accepted']);assert.equal(tasks(),2);
  assert.equal(f.store.get('SELECT status FROM project_steps WHERE client_id=? AND step=?',cid,'kickoff').status,'done');

  // Media and Capital keep their rule.
  f.store.run("INSERT INTO workspace_members VALUES(?,'media') ON CONFLICT DO NOTHING",f.owner.user.id);
  const media=await f.admin('/api/workspaces/media/engagements',{company:'Studio Group',details:{agreement_url:'https://example.com/a'}});
  await f.admin('/api/engagements/'+media.id,{version:1,stage:'signed'},'PATCH');
  await f.admin('/api/engagements/'+media.id,{version:2,stage:'outreach'},'PATCH',400);
});

test('deleting a client needs the word DELETE, hides it everywhere and can be undone', async t=>{
  const f=await fixture(t);
  const {setup}=await f.admin('/api/admin/accounts',{name:'Owner',email:'owner@example.test',role:'member',workspaces:['solutions']});
  const member=await f.activate(setup.path),mine=f.as(member.cookie);
  const other=await f.admin('/api/admin/accounts',{name:'Teammate',email:'mate@example.test',role:'member',workspaces:['solutions']});
  const mate=await f.activate(other.setup.path),theirs=f.as(mate.cookie);
  const deal=await mine('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Mistake Foods'});
  const cid=deal.client_id,root='/api/clients/'+cid;
  await f.admin(root,{member_ids:[mate.user.id]},'PATCH');
  const link=(await mine(root+'/form-link',{})).path;

  // The owner can fix the name. A teammate with access cannot rename or delete.
  assert.equal((await mine(root,{name:'Mistake Foods Inc'},'PATCH')).client.name,'Mistake Foods Inc');
  await mine(root,{owner_id:f.owner.user.id},'PATCH',403);
  await theirs(root,{name:'Renamed'},'PATCH',403);
  await theirs(root,{confirm:'DELETE'},'DELETE',403);
  await mine(root,{confirm:'delete'},'DELETE',400);
  await mine(root,{},'DELETE',400);
  assert.equal((await mine(root,{confirm:'DELETE'},'DELETE')).name,'Mistake Foods Inc');

  for(const who of [mine,f.admin]) {
    await who(root,undefined,'GET',404);
    assert(!(await who('/api/clients')).items.some(c=>c.id===cid));
    assert(!(await who('/api/workspaces/solutions')).deals.some(d=>d.id===deal.id));
    await who('/api/engagements/'+deal.id,undefined,'GET',404);
  }
  await f.check('/api'+link,{},410);
  // The name is free again, and the deleted record is untouched.
  const again=await mine('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Mistake Foods Inc'});
  await mine('/api/admin/deleted-clients',undefined,'GET',403);
  assert.deepEqual((await f.admin('/api/admin/deleted-clients')).items.map(c=>[c.id,c.name]),[[cid,'Mistake Foods Inc']]);
  await f.admin('/api/admin/deleted-clients/'+cid+'/restore',{},'POST',409);
  await mine('/api/clients/'+again.client_id,{name:'Mistake Foods Two'},'PATCH');
  await f.admin('/api/admin/deleted-clients/'+cid+'/restore',{});
  assert.equal((await mine(root)).client.name,'Mistake Foods Inc');
  assert((await mine('/api/workspaces/solutions')).deals.some(d=>d.id===deal.id));
  const actions=(await f.admin('/api/admin/audit')).items.map(r=>r.action);
  assert(actions.includes('client.deleted') && actions.includes('client.restored'));
});


test('hand-picked project boards keep their own list when a client leaves Won and is won again', async t=>{
  const f=await fixture(t);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Return Table',details:{monthly:500000,term:'12 months'}});
  const path='/api/engagements/'+deal.id,cid=deal.client_id;
  let version=1;
  const move=async stage=>f.admin(path,{version:version++,stage},'PATCH');
  const board=async(name,clients)=>(await f.admin('/api/project-library',{name,cadence:'once',stages:['Brief'],clients})).id;
  const onBoard=async key=>Boolean((await f.admin('/api/project-library/'+key)).projects[0].rows.find(c=>c.id===cid));
  // Taking the client off a board on purpose is the normal Edit project save with them unticked.
  const removeFrom=async key=>{
    const p=(await f.admin('/api/project-library/'+key)).projects[0];
    await f.admin('/api/project-library/'+key,{name:p.name,description:p.description,icon:p.icon,cadence:p.cadence,all_clients:false,
      version:p.version,stages:p.stages.map(x=>({id:x.id,name:x.name})),clients:p.rows.map(c=>c.id).filter(x=>x!==cid)},'PATCH');
  };
  const picked=await board('Launch plan',[cid]),other=await board('Other client plan',[]);
  const removedWhileOut=await board('Removed while out of Won',[cid]),removedWhileWon=await board('Removed while Won',[cid]);

  await move('signed');
  await removeFrom(removedWhileWon);
  await move('first_engagement');
  // Leaving Won does not take anyone off a hand-picked board, so there is nothing to restore later.
  assert(await onBoard(picked));assert(await onBoard(removedWhileOut));assert(!await onBoard('onboarding'));
  // The board marks them as out of Won (the "Not currently won" tag reads these two fields).
  const pickedBoard=(await f.admin('/api/project-library/'+picked)).projects[0];
  assert(!pickedBoard.all_clients);assert.equal(pickedBoard.rows.find(c=>c.id===cid).delivery_ready,false);
  await removeFrom(removedWhileOut);
  await move('signed');

  assert(await onBoard('onboarding'));
  assert(await onBoard(picked),'still on the board they were on');
  assert.equal((await f.admin('/api/project-library/'+picked)).projects[0].rows.find(c=>c.id===cid).delivery_ready,true);
  assert(!await onBoard(other),'never added to a board they were not on');
  assert(!await onBoard(removedWhileOut),'removed on purpose while out of Won stays removed');
  assert(!await onBoard(removedWhileWon),'removed on purpose while Won stays removed');
});

async function claudeGrant(f, scope = 'pipeline:read pipeline:write offline_access', as = f.admin, redirect_uri = 'https://claude.ai/api/mcp/auth_callback') {
  const resource = new URL('/mcp', f.config.origin).href;
  const { result: { client_id } } = await f.check('/oauth/register', { method: 'POST',
    body: { client_name: 'Claude', token_endpoint_auth_method: 'none', redirect_uris: [redirect_uri] } }, 201);
  const code_verifier = randomUUID() + randomUUID();
  const query = '?' + new URLSearchParams({ client_id, resource, response_type:'code', scope, state:'example+state',
    code_challenge_method:'S256', code_challenge: createHash('sha256').update(code_verifier).digest('base64url'), redirect_uri });
  const { id: user_id } = await as('/api/profile');
  const decision = approved => as('/api/claude/authorize', { query, approved, user_id });
  assert.equal((await as('/api/claude/authorize' + query)).host, new URL(redirect_uri).host);
  assert.equal(new URL((await decision(false)).redirect).searchParams.get('error'), 'access_denied');
  const callback = new URL((await decision(true)).redirect);
  assert.equal(callback.searchParams.get('state'), 'example+state');
  const exchange = async (params, status = 200) => {
    const res = await fetch(new URL('/oauth/token',f.config.origin), { method:'POST', body:new URLSearchParams({client_id,resource,...params}) });
    const data = await res.json();
    assert.equal(res.status, status, data.error);
    return data;
  };
  const request = { grant_type:'authorization_code', code:callback.searchParams.get('code'), code_verifier, redirect_uri };
  assert.equal((await exchange({...request,code_verifier:'x'.repeat(50)},400)).error, 'invalid_grant');
  assert.equal((await exchange({...request,resource:'https://wrong.example/mcp'},400)).error, 'invalid_target');
  const tokens = await exchange(request);
  assert.equal((await exchange(request,400)).error, 'invalid_grant');
  return { ...tokens, client_id, refresh:(refresh_token,status) => exchange({grant_type:'refresh_token',refresh_token},status) };
}

test('ChatGPT signs in through the same OAuth with the same scopes, and look-alike callbacks are refused', async t => {
  const f = await fixture(t);
  for (const bad of ['https://chatgpt.com.evil.test/connector_platform_oauth_redirect','http://chatgpt.com/connector_platform_oauth_redirect',
    'https://chatgpt.com/connector/oauth/../../evil','https://chatgpt.com/connector/oauth/','https://evil.test/connector_platform_oauth_redirect'])
    await f.check('/oauth/register',{method:'POST',body:{redirect_uris:[bad]}},400);
  for (const redirect of ['https://chatgpt.com/connector_platform_oauth_redirect','https://chatgpt.com/connector/oauth/cb_Abc-123']) {
    const grant = await claudeGrant(f,'pipeline:read offline_access',f.admin,redirect);
    assert.equal(grant.scope,'pipeline:read offline_access');
    assert.equal((await f.call(grant.access_token,'get_connection_status',{})).until_revoked,true);
  }
  const rows = (await f.admin('/api/claude/connections')).connections;
  assert.deepEqual(rows.map(r=>r.label),['ChatGPT','ChatGPT']);
  assert(rows.every(r=>!r.scope.includes('pipeline:write')));
  // Read-only stays read-only: a ChatGPT grant without pipeline:write cannot use write tools.
  const reader = await claudeGrant(f,'pipeline:read offline_access',f.admin,'https://chatgpt.com/connector_platform_oauth_redirect');
  assert.equal((await f.rpc(reader.access_token,'tools/call',{name:'create_client',arguments:{name:'Forbidden'}})).code,-32602);
});

test('Claude discovery, approval, PKCE, durable sign-in, safe retry and immediate revocation', async t => {
  const f = await fixture(t);
  const challenge = await f.request('/mcp',{method:'POST',body:{}});
  assert.equal(challenge.status,401);
  assert.match(challenge.headers.get('www-authenticate'),/oauth-protected-resource\/mcp.*pipeline:read pipeline:write offline_access/);
  const { result: meta } = await f.check('/.well-known/oauth-protected-resource/mcp');
  assert.deepEqual(meta.authorization_servers,[f.config.origin.origin]);
  const { result: issuer } = await f.check('/.well-known/oauth-authorization-server');
  assert(issuer.scopes_supported.includes('offline_access'));
  assert.deepEqual(meta.scopes_supported,issuer.scopes_supported);
  await f.check('/oauth/register',{method:'POST',body:{redirect_uris:['https://claude.ai.evil.test/api/mcp/auth_callback']}},400);
  await f.check('/api/claude/authorize',{method:'POST',body:{}},401);
  const grant = await claudeGrant(f,challenge.headers.get('www-authenticate').match(/scope="([^"]+)"/)[1]);
  assert.equal(grant.expires_in,3600);
  assert.equal((await f.call(grant.access_token,'get_connection_status',{})).until_revoked,true);
  const [{id}] = (await f.admin('/api/claude/connections')).connections;
  const row=f.store.get('SELECT * FROM claude_connections WHERE id=?',id);
  assert(!JSON.stringify(row).includes(grant.access_token));
  assert(!JSON.stringify(row).includes(grant.refresh_token));
  f.store.run('UPDATE claude_connections SET access_expires=0 WHERE id=?',id);
  await f.rpc(grant.access_token,'ping',{},401);
  const next=await grant.refresh(grant.refresh_token);
  assert.notEqual(grant.refresh_token,next.refresh_token);
  assert.equal((await grant.refresh(grant.refresh_token)).access_token,next.access_token);
  await f.rpc(next.access_token,'ping');
  await f.admin('/api/claude/connections/'+id+'/revoke',{});
  await f.rpc(next.access_token,'ping',{},401);
  await grant.refresh(next.refresh_token,400);
  const reader=await claudeGrant(f,'pipeline:read offline_access');
  assert((await f.rpc(reader.access_token,'tools/list')).tools.every(item=>item.annotations.readOnlyHint));
  assert.equal((await f.rpc(reader.access_token,'tools/call',{name:'create_client',arguments:{name:'Forbidden'}})).code,-32602);
  await f.admin('/api/session/logout',{});
  const renewed=await reader.refresh(reader.refresh_token);
  await f.rpc(renewed.access_token,'ping');
  f.store.run('UPDATE claude_used_refresh SET used_at=0');
  await reader.refresh(reader.refresh_token,400);
  await f.rpc(renewed.access_token,'ping',{},401);
});

test('Claude full workspace manages sales, notes, card activity, files, projects, stages, accounts and restores clients', async t => {
  const f=await fixture(t), grant=await claudeGrant(f), token=grant.access_token;
  const tools=(await f.rpc(token,'tools/list')).tools;
  assert(tools.length>=95);
  for(const name of ['update_engagement','get_client_timeline','review_card_draft','send_intake_email','get_operations',
    'update_project','update_guest_pitch','upload_engagement_file','set_team_workspaces','log_reply','list_team']) assert(tools.some(x=>x.name===name),name);
  assert(!tools.some(x=>/password|create_key|issue_token/.test(x.name)));
  assert(tools.find(x=>x.name==='send_intake_email').annotations.openWorldHint);
  const call=async(name,args={})=>{
    const response=await f.rpc(token,'tools/call',{name,arguments:args});
    assert(!response.isError && response.structuredContent, name+' '+JSON.stringify(response).slice(0,300));
    return response.structuredContent;
  };
  for(const name of ['get_connection_status','get_profile','get_today','get_alerts','get_metrics','get_operations','list_team','get_audit_log','list_work_due','list_projects','list_mcp_connections']) await call(name);
  const c=(await call('create_client',{name:'Slate'})).client, client_id=c.id;
  const deal=await call('create_engagement',{client_id,line:'solutions',request_id:'slate-1'}),engagement_id=deal.id;
  await call('update_engagement',{engagement_id,version:1,stage:'signed',details:{deal_value:270000,pipeline_note:'Slate renewal in June'}});
  assert((await call('get_workspace',{line:'solutions'})).deals.some(e=>e.id===deal.id&&e.stage==='signed'));
  assert.equal((await call('get_client',{client_id})).client.name,'Slate');
  const {id:note_id}=await call('save_client_note',{client_id,body:'Lunch in May',source_key:'slate-1'});
  await call('edit_client_note',{client_id,note_id,previous_body:'Lunch in May',body:'Lunch in June'});
  assert.equal((await f.call(token,'edit_client_note',{client_id,note_id,previous_body:'Lunch in May',body:'Overwrite'})).status,409);
  const {card}=await call('create_pipeline_card',{client_id,company:'Example Co'});
  await call('record_card_activity',{card_id:card.id,kind:'note',body:'June partners'});
  await call('get_card_detail',{card_id:card.id});
  assert((await call('get_client_timeline',{client_id})).items.length);
  await call('get_client_project',{client_id});
  await call('get_project_brief',{client_id});
  const {id:project_id}=await call('create_project',{name:'Launch',cadence:'once',stages:['Review'],clients:[client_id]});
  const step=(await call('get_project',{project_id})).projects[0].stages[0].id;
  await call('update_project_milestone',{client_id,step,status:'working',version:0,notes:'June launch'});
  await call('update_project_milestone',{client_id,step,status:'done',version:1});
  const found=await call('search_notes',{client_id,q:'JUNE'});
  assert.deepEqual(found.items.map(x=>x.source).sort(),['card','client','milestone','pipeline']);
  const file=await call('upload_engagement_file',{engagement_id,name:'memo.txt',purpose:'asset',data:Buffer.from('Approved').toString('base64')});
  assert.equal(Buffer.from((await call('get_client_asset',{file_id:file.id})).data,'base64').toString(),'Approved');
  const weekly=await call('get_weekly_update',{client_id});
  assert(!weekly.pdf_url.includes('undefined'));
  assert.match((await call('create_intake_link',{client_id})).url,/\/onboard\//);
  await call('revoke_intake_links',{client_id});
  await call('add_sales_stage',{name:'Review'});
  await call('delete_client',{client_id,confirm:'DELETE'});
  assert.equal((await call('search_notes')).items.length,0);
  await call('restore_client',{client_id});
  assert.equal((await call('search_notes',{client_id})).items.length,4);
  const intake={client_id,previous_version:0,answers:{company:'Slate',contact_name:'Avery',contact_email:'avery@example.test',
    priority_targets:[{company:'Bay Group',notes:'Focus on the Atlantic coast'}]}};
  assert.equal((await call('record_onboarding_submission',intake)).version,1);
  assert.equal((await f.call(token,'record_onboarding_submission',intake)).status,409);
  assert.equal((await call('search_notes',{q:'Atlantic'})).items[0].source,'intake');
  f.config.mail={tenant:'test',app:'test',secret:'test',sender:'staff@example.test'};
  const invite=await call('invite_team_member',{name:'Staff',email:'staff@example.test',role:'member',workspaces:['solutions']});
  assert(!invite.setup && !JSON.stringify(invite).includes('/setup/'));
  assert.equal(invite.delivery,'queued');
  assert(f.store.get("SELECT 1 FROM audit_log WHERE action='mcp.write' AND actor_id=? AND details LIKE '%Claude%'",f.owner.user.id));
});

test('Claude personal keys and scoped jobs respect current permissions, note pagination and revocation', async t => {
  const f=await fixture(t), {setup}=await f.admin('/api/admin/accounts',{name:'Team',email:'member@example.test',role:'member'});
  const member=await f.activate(setup.path), as=f.as(member.cookie), user_id=member.user.id;
  const allowed=await f.addClient('Shared',{member_ids:[user_id]}), other=await f.addClient('Private');
  const {token}=await as('/api/claude/personal-key',{label:'Member personal key',confirm:true});
  assert(!(await f.rpc(token,'tools/list')).tools.some(x=>x.name==='list_team'));
  assert.equal((await f.rpc(token,'tools/call',{name:'list_team'})).code,-32602);
  assert.equal((await f.call(token,'get_client',{client_id:other.id})).status,404);
  assert.equal((await f.call(token,'get_client',{client_id:'../admin/accounts'})).status,400);
  assert.equal((await f.call(token,'save_client_note',{client_id:other.id,source_key:'bad',body:'Oops'})).status,404);
  await f.admin('/api/clients/'+other.id+'/notes',{source_key:'hidden',body:'Team only'});
  const job=await f.admin('/api/admin/job-tokens',{label:'Daily',persistent:true,all_clients:false,client_ids:[allowed.id]});
  assert.equal(job.expires_at,null);
  assert.equal((await f.rpc(job.token,'tools/call',{name:'update_engagement'})).code,-32602);
  for(let i=0;i<8;i++) await f.call(token,'save_client_note',{client_id:allowed.id,source_key:'source-'+i,body:'a'.repeat(7000)});
  let json='', offset=0;
  do {
    const page=await f.call(token,'search_notes',{result_offset:offset});
    json+=page.json_chunk;
    offset=page.next_result_offset;
  } while (offset);
  assert.equal(JSON.parse(json).items.length,8);
  assert.equal((await f.call(job.token,'search_notes',{q:'Team only'})).items.length,0);
  await f.admin('/api/admin/job-tokens/'+job.id+'/revoke',{});
  await f.rpc(job.token,'ping',{},401);
  await f.admin('/api/admin/accounts/'+user_id+'/workspaces',{workspaces:[]},'PUT');
  assert.equal((await f.call(token,'search_notes')).items.length,0);
  await f.admin('/api/admin/accounts/'+user_id,{enabled:false},'PATCH');
  await f.rpc(token,'ping',{},401);
  await f.admin('/api/admin/accounts/'+user_id,{enabled:true},'PATCH');
  await f.rpc(token,'ping',{},401);
});

test('the weekly update Send button queues one email for the owner or an admin, never for other staff', async t=>{
  const f=await fixture(t),c=await f.addClient('Send Table'),root='/api/clients/'+c.id;
  const {setup}=await f.admin('/api/admin/accounts',{name:'Robin',email:'robin@example.test',role:'member',workspaces:['solutions']});
  const member=await f.activate(setup.path);
  await f.admin(root,{member_ids:[member.user.id]},'PATCH');
  const preview=await f.admin(root+'/weekly-update');
  assert(preview.send,'admins can send');
  assert.equal((await f.as(member.cookie)(root+'/weekly-update')).send,null);
  const body={start_day:preview.start_day,end_day:preview.end_day,revision:preview.revision,to:'owner@sendtable.example',source_key:'s1'};
  await f.as(member.cookie)(root+'/weekly-update/send',{...body,source_key:'s0'},'POST',403);
  await f.admin(root+'/weekly-update/send',{...body,revision:'stale',source_key:'s2'},'POST',409);
  await f.admin(root+'/weekly-update/send',{...body,to:'not-an-email',source_key:'s3'},'POST',400);
  const sent=await f.admin(root+'/weekly-update/send',body);
  assert.equal(sent.status,'queued');
  // Pressing Send twice (same form) queues one email.
  assert.equal((await f.admin(root+'/weekly-update/send',body)).id,sent.id);
  const mail=f.store.all("SELECT recipient,subject,body,status FROM dispatches WHERE kind='weekly_report'");
  assert.equal(mail.length,1);assert.equal(mail[0].recipient,'owner@sendtable.example');assert.equal(mail[0].body,preview.body);
  assert.match(mail[0].subject,/Send Table/);assert.match(mail[0].subject,/Weekly update/);
  const again=await f.admin(root+'/weekly-update');
  assert.equal(again.saved[0].status,'queued');assert.equal(again.saved[0].recipient,'owner@sendtable.example');
});

test('follow-up activity shows looks-done hints once per day, and Mark done clears them', async t=>{
  const f=await fixture(t);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Hint Client'});
  const cid=deal.client_id,root='/api/clients/'+cid;
  await f.admin('/api/engagements/'+deal.id,{version:1,stage:'signed',details:{deal_value:0}},'PATCH');
  const link=(await f.admin(root+'/form-link',{})).path;
  await f.check('/api'+link+'/submit',{method:'POST',body:{company:'Hint Client',contact_name:'Lee',contact_email:'lee@example.test',
    priority_targets:[{company:'Harbor Group',contact:'Sam'},{company:'Keep Group',contact:'Kim'}]}});
  const [a,b]=(await f.admin(root+'/workspace')).connections;
  const log=(key,at,sk)=>f.admin(root+'/introductions/activity',{key,kind:'followup',occurred_at:at,source_key:sk});
  // Two follow-ups on one day count once; a later day fills the next box.
  await log(a.key,'2026-12-08T17:00:00Z','f1');await log(b.key,'2026-12-08T18:00:00Z','f2');await log(a.key,'2026-12-10T17:00:00Z','f3');
  const board=async()=>(await f.admin('/api/project-library/follow-ups?date=2026-12-15')).projects[0];
  let p=await board(),steps=p.rows.find(r=>r.id===cid).steps;
  assert.match(steps.follow_1.hint.why,/^Follow-up logged Dec (7|8)$/);
  assert(steps.follow_2.hint && !steps.follow_3?.hint);
  assert(steps.monthly.hint);
  assert.notEqual(steps.follow_1.status,'done');
  assert.equal(p.looks_done,3);
  assert.equal((await f.admin('/api/project-library?date=2026-12-15')).projects.find(x=>x.id==='follow-ups').looks_done,3);
  // Confirming saves the milestone; its hint goes away and nothing else is ticked.
  await f.admin(root+'/milestones',{step:'follow_1',period:'',status:'done',version:0},'PUT');
  p=await board();steps=p.rows.find(r=>r.id===cid).steps;
  assert.equal(steps.follow_1.status,'done');assert(!steps.follow_1.hint);
  assert.notEqual(steps.follow_2.status,'done');assert.equal(p.looks_done,2);
});

test('intake links show In progress until a person sets the step, and an opened link hints Intake sent looks done', async t=>{
  const f=await fixture(t);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Started Client'});
  const cid=deal.client_id,root='/api/clients/'+cid;
  await f.admin('/api/engagements/'+deal.id,{version:1,stage:'signed',details:{deal_value:0}},'PATCH');
  const row=async()=>(await f.admin('/api/project-library/onboarding?date=2026-12-15')).projects[0].rows.find(r=>r.id===cid).steps;
  let steps=await row();
  assert(!steps.intake_sent && !steps.intake);
  // A link exists: Intake sent is under way. Nothing is marked done.
  const link=(await f.admin(root+'/form-link',{})).path;
  steps=await row();
  assert.equal(steps.intake_sent.status,'working');assert(steps.intake_sent.started);assert(!steps.intake);
  // The client opens it: Intake received is in progress and Intake sent gets a hint, not a tick.
  await f.check('/api'+link,{});
  steps=await row();
  assert.equal(steps.intake.status,'working');assert.equal(steps.intake_sent.status,'working');
  assert.match(steps.intake_sent.hint.why,/^Client opened the intake link /);
  // A person's own choice wins, even Not started.
  await f.admin(root+'/milestones',{step:'intake',period:'',status:'pending',version:0},'PUT');
  steps=await row();
  assert.equal(steps.intake.status,'pending');assert(!steps.intake.started);
  // Submitting the intake marks Intake received done from the record, as before.
  await f.check('/api'+link+'/submit',{method:'POST',body:{company:'Started Client',contact_name:'Lee',contact_email:'lee@example.test'}});
  steps=await row();
  assert.equal(steps.intake.status,'done');assert(steps.intake.evidence);
});

test('admins get a failed-email count for the banner and members do not', async t=>{
  const f=await fixture(t);
  const {setup}=await f.admin('/api/admin/accounts',{name:'Robin',email:'robin@example.test',role:'member',workspaces:['solutions']});
  const member=await f.activate(setup.path);
  assert.equal((await f.admin('/api/alerts')).mail_problems,0);
  const sent={id:'mail-1'};
  f.store.run("INSERT INTO dispatches(id,dedupe_key,kind,recipient,subject,body,created_at) VALUES(?,?,?,?,?,?,?)",sent.id,'test:mail-1','team_invite','robin@example.test','Invite','Hello',new Date().toISOString());
  assert.equal((await f.admin('/api/alerts')).mail_problems,0);
  f.store.run("UPDATE dispatches SET status='failed' WHERE id=?",sent.id);
  assert.equal((await f.admin('/api/alerts')).mail_problems,1);
  f.store.run("UPDATE dispatches SET status='check_delivery' WHERE id=?",sent.id);
  assert.equal((await f.admin('/api/alerts')).mail_problems,1);
  assert.equal((await f.as(member.cookie)('/api/alerts')).mail_problems,undefined);
});

test('Settings > Recently deleted lists every deleted type for admins, and each one restores from there', async t=>{
  const f=await fixture(t),list=(q='',method,status)=>f.admin('/api/admin/recently-deleted'+q,undefined,method,status);
  assert.deepEqual(await list(),{items:[],total:0,next:null});
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Bin Bistro'});
  const root='/api/clients/'+deal.client_id;
  const file=await f.admin('/api/engagements/'+deal.id+'/files',{name:'menu.csv',purpose:'asset',data:Buffer.from('a').toString('base64')});
  await f.admin(root+'/connections',{version:0,company:'Harbor 100%',person:'Sam',category:'priority',health:'green',stage:'planning'},'PUT');
  const node=(await f.admin(root+'/workspace')).connections.find(n=>n.company==='Harbor 100%');
  const lib='/api/project-library',p=await f.admin(lib,{name:'Old rollout',icon:'flag',cadence:'once',stages:['Brief'],clients:[]});
  await f.admin('/api/files/'+file.id,{},'DELETE');
  await f.admin(root+'/connections',{key:node.key},'DELETE');
  await f.admin(lib+'/'+p.id,{version:(await f.admin(lib+'/'+p.id)).projects[0].version},'DELETE');
  const kinds=r=>r.items.map(x=>x.kind).sort();
  let page=await list();
  assert.deepEqual(kinds(page),['connection','file','project']);assert.equal(page.total,3);
  assert(page.items.every(x=>x.deleted_by==='First Admin' && !x.blocked));
  assert.deepEqual(page.items.filter(x=>x.kind!=='project').map(x=>x.client_name),['Bin Bistro','Bin Bistro']);
  assert.equal(page.items.find(x=>x.kind==='connection').name,'Harbor 100% · Sam');

  // Search covers the item and its client, treats % as text, and combines with the type.
  assert.deepEqual(kinds(await list('?q=bistro')),['connection','file']);
  assert.deepEqual(kinds(await list('?q='+encodeURIComponent('0%'))),['connection']);
  assert.deepEqual(kinds(await list('?q=bistro&type=file')),['file']);
  assert.equal((await list('?type=client')).total,0);
  await list('?type=nope','GET',400);

  // While the client is deleted, its file and connection say to restore the client first; the project doesn't.
  await f.admin(root,{confirm:'DELETE'},'DELETE');
  page=await list();
  assert.deepEqual(page.items.filter(x=>x.blocked).map(x=>[x.kind,x.blocked]).sort(),[['connection','Restore Bin Bistro first'],['file','Restore Bin Bistro first']]);
  const restore=async kind=>f.admin('/api/admin/audit/'+(await list('?type='+kind)).items[0].seq+'/restore',{});
  for(const kind of ['client','file','connection','project']) await restore(kind);
  assert.equal((await list()).total,0);
  assert((await f.admin(root)).files.some(x=>x.id===file.id));
  assert((await f.admin(root+'/workspace')).connections.some(n=>n.key===node.key));

  // Deleted a second time: the newest delete is the one restored.
  await f.admin('/api/files/'+file.id,{},'DELETE');await restore('file');assert.equal((await list()).total,0);

  // Members, including a client's owner, can't open it. Paging reaches every item once.
  const {setup}=await f.admin('/api/admin/accounts',{name:'Member',email:'bin-member@example.test',role:'member',workspaces:['solutions']});
  await f.as((await f.activate(setup.path)).cookie)('/api/admin/recently-deleted',undefined,'GET',403);
  for(let i=0;i<53;i++) f.store.run("INSERT INTO clients(id,name,owner_id,created_at,deleted_at) SELECT ?,?,owner_id,created_at,created_at FROM clients WHERE id=?",'bin-'+i,'Bin '+i,deal.client_id);
  page=await list();assert.equal(page.items.length,50);assert.equal(page.next,50);
  const rest=await list('?offset=50');assert.equal(rest.next,null);
  assert.equal(new Set([...page.items,...rest.items].map(x=>x.name)).size,53);
});

test('files can be renamed, soft-deleted and restored; agreement and intake files need DELETE typed', async t=>{
  const f=await fixture(t);f.config.mail={sender:'staff@example.test'};
  const deal=await f.admin('/api/workspaces/solutions/engagements',{company:'Wrong File Co',details:{monthly:100000}});
  const path='/api/engagements/'+deal.id;
  await f.admin(path,{version:1,stage:'signed'},'PATCH');
  const agreement=await f.admin(path+'/files',{name:'signed.pdf',purpose:'agreement',data:Buffer.from('%PDF-1.7\nwrong one').toString('base64')});
  const asset=await f.admin(path+'/files',{name:'notes.csv',purpose:'asset',data:Buffer.from('a,b').toString('base64')});
  const cid=(await f.admin(path)).deal.client_id;
  assert.equal((await f.admin(path)).dispatches.filter(d=>d.status==='queued').length,1);

  // Rename keeps the extension and is logged.
  assert.equal((await f.admin('/api/files/'+asset.id,{name:'Client notes'},'PATCH')).name,'Client notes.csv');
  assert.equal((await f.admin('/api/files/'+asset.id,{name:'Final.pdf'},'PATCH')).name,'Final.pdf.csv');
  await f.admin('/api/files/'+asset.id,{name:'  '},'PATCH',400);

  // A normal file deletes straight away, disappears everywhere and can be restored.
  await f.admin('/api/files/'+asset.id,{},'DELETE');
  assert(!(await f.admin(path)).files.some(x=>x.id===asset.id));
  assert(!(await f.admin('/api/clients/'+cid)).files.some(x=>x.id===asset.id));
  assert.equal(Number((await f.admin('/api/workspaces/solutions')).deals.find(d=>d.id===deal.id).file_count),1);
  await f.admin('/api/files/'+asset.id,undefined,'GET',404);
  assert.deepEqual((await f.admin('/api/clients/'+cid+'/deleted-files')).items.map(x=>[x.id,x.deleted_by]),[[asset.id,'First Admin']]);
  await f.admin('/api/files/'+asset.id,{},'DELETE',404);
  await f.admin('/api/files/'+asset.id+'/restore',{});
  assert((await f.admin('/api/clients/'+cid)).files.some(x=>x.id===asset.id));
  assert.equal((await f.admin('/api/clients/'+cid+'/deleted-files')).items.length,0);

  // While an accounting email waits, the only agreement on the deal cannot be deleted, even with the right name.
  let usage=await f.admin('/api/files/'+agreement.id+'/usage');
  assert.equal(usage.protected,true);assert.equal(usage.queued_accounting,1);assert.equal(usage.blocked,true);
  await f.admin('/api/files/'+agreement.id,{confirm:'DELETE'},'DELETE',409);
  // Once the right agreement is uploaded, the wrong one can go, with DELETE typed.
  const right=await f.admin(path+'/files',{name:'signed-final.pdf',purpose:'agreement',data:Buffer.from('%PDF-1.7\nright one').toString('base64')});
  usage=await f.admin('/api/files/'+agreement.id+'/usage');assert.equal(usage.blocked,false);
  await f.admin('/api/files/'+agreement.id,{},'DELETE',400);
  await f.admin('/api/files/'+agreement.id,{confirm:'delete'},'DELETE',400);
  await f.admin('/api/files/'+agreement.id,{confirm:'DELETE'},'DELETE');
  assert.equal((await f.request(accountingFileUrl(f.config,agreement.id))).status,404);
  assert.equal((await f.admin('/api/files/'+right.id+'/usage')).blocked,true);
  // The waiting accounting email then goes out with only the right agreement.
  f.config.accountingEmail='ap@example.test';
  const packets=[];await drainMail(f.store,f.config,'test',async(url,options)=>{packets.push(JSON.parse(options.body));return new Response(null,{status:202});});
  assert.equal(packets.length,1);assert.deepEqual(packets[0].message.attachments.map(a=>a.name),['signed-final.pdf']);

  // Submitted intake files are protected the same way; unsubmitted ones cannot be touched from here.
  const onboard='/api'+(await f.admin('/api/clients/'+cid+'/form-link',{})).path;
  const intake=(await f.check(onboard+'/files',{method:'POST',body:{name:'logo.png',purpose:'logo',data:Buffer.from('89504e470d0a1a0a00','hex').toString('base64')}})).result;
  await f.admin('/api/files/'+intake.id,{},'DELETE',404);
  await f.check(onboard+'/submit',{method:'POST',body:{company:'Wrong File Co',contact_name:'Ana',contact_email:'ana@example.test',icp:'Hotels',priorities:'Intros',kpis:'Meetings',billing_email:'ap@example.test'}});
  assert.equal((await f.admin('/api/files/'+intake.id+'/usage')).intake,true);
  await f.admin('/api/files/'+intake.id,{},'DELETE',400);
  await f.admin('/api/files/'+intake.id,{confirm:'DELETE'},'DELETE');
  assert(!(await f.admin(path)).latest.files.some(x=>x.id===intake.id));

  // Someone without access to the client cannot see, rename or delete its files.
  const {setup}=await f.admin('/api/admin/accounts',{name:'Outsider',email:'out@example.test',role:'member',workspaces:['solutions']});
  const out=f.as((await f.activate(setup.path)).cookie);
  await out('/api/files/'+asset.id,{name:'x'},'PATCH',404);
  await out('/api/files/'+asset.id,{},'DELETE',404);
  await out('/api/clients/'+cid+'/deleted-files',undefined,'GET',404);

  const actions=(await f.admin('/api/admin/audit')).items.map(r=>r.action);
  for(const a of ['file.renamed','file.deleted','file.restored']) assert(actions.includes(a),a);
});

test('board cards carry the client file count and the same active introduction count as Client Portal',async t=>{
  const f=await fixture(t),client=await f.addClient('Juniper Hall'),root='/api/clients/'+client.id;
  const deal=(await f.admin('/api/workspaces/solutions')).deals.find(d=>d.client_id===client.id);
  await f.admin('/api/engagements/'+deal.id+'/files',{name:'deck.bin',purpose:'asset',data:Buffer.from('deck').toString('base64')});
  const form='/api'+(await f.admin(root+'/form-link',{})).path;
  await f.check(form+'/submit',{method:'POST',body:{company:'Juniper Hall',contact_name:'Jo',contact_email:'jo@example.test',
    priority_targets:[{company:'Atlas Foods',contact:'Ana'},{company:'Birch Hotels',contact:'Ben'}]}});
  const card=(await f.admin('/api/workspaces/solutions')).deals.find(d=>d.id===deal.id);
  const listed=(await f.admin('/api/clients?q=Juniper')).items.find(c=>c.id===client.id);
  assert.equal(Number(card.file_count),1);
  assert.equal(card.intro_count,listed.active_introductions);
  assert.equal(card.intro_count,2);
  assert.equal(card.client_owner_id,client.owner_id);
});

test('audit log side panel: entries carry a readable name, and Restore works only on deletes that can come back', async t=>{
  const f=await fixture(t);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Panel Foods'});
  const cid=deal.client_id;
  const file=await f.admin('/api/engagements/'+deal.id+'/files',{name:'brief.csv',purpose:'asset',data:Buffer.from('a,b').toString('base64')});
  await f.admin('/api/files/'+file.id,{},'DELETE');
  await f.admin('/api/clients/'+cid,{confirm:'DELETE'},'DELETE');
  const entry=action=>f.admin('/api/admin/audit?verb=deleted').then(p=>p.items.find(r=>r.action===action));

  // Names come from the record itself, even after it was deleted; files also name their client.
  const clientGone=await entry('client.deleted'), fileGone=await entry('file.deleted');
  assert.equal(clientGone.record_name,'Panel Foods');assert.equal(clientGone.restorable,true);
  assert.equal(fileGone.record_name,'brief.csv');assert.equal(fileGone.client_name,'Panel Foods');assert.equal(fileGone.restorable,true);
  // Other entries are never restorable.
  assert((await f.admin('/api/admin/audit')).items.filter(r=>!r.action.endsWith('.deleted')).every(r=>r.restorable===false));

  // Members can't restore; admins can, once. The restore is logged as Restored.
  const {setup}=await f.admin('/api/admin/accounts',{name:'Member',email:'panel-member@example.test',role:'member',workspaces:['solutions']});
  const member=f.as((await f.activate(setup.path)).cookie);
  await member('/api/admin/audit/'+clientGone.seq+'/restore',{},'POST',403);
  await f.admin('/api/admin/audit/'+clientGone.seq+'/restore',{});
  assert.equal((await f.admin('/api/clients/'+cid)).client.name,'Panel Foods');
  assert.equal((await entry('client.deleted')).restorable,false);
  await f.admin('/api/admin/audit/'+clientGone.seq+'/restore',{},'POST',409);
  await f.admin('/api/admin/audit/'+fileGone.seq+'/restore',{});
  assert((await f.admin('/api/clients/'+cid)).files.some(x=>x.id===file.id));
  const restored=(await f.admin('/api/admin/audit?verb=restored')).items.map(r=>r.action).sort();
  assert.deepEqual(restored,['client.restored','file.restored']);

  // Entries that aren't restorable deletes are refused, and unknown entries are 404.
  const created=(await f.admin('/api/admin/audit?action=client.created')).items[0];
  await f.admin('/api/admin/audit/'+created.seq+'/restore',{},'POST',400);
  await f.admin('/api/admin/audit/999999/restore',{},'POST',404);
});

test('audit log Restore brings back deleted projects and map connections, but not a connection whose client is deleted', async t=>{
  const f=await fixture(t),c=await f.addClient('Restore Diner'),lib='/api/project-library';
  // Project: stages and milestone notes come back with it.
  const p=await f.admin(lib,{name:'Comeback',icon:'flag',cadence:'once',stages:['Brief'],clients:[c.id]});
  const before=(await f.admin(lib+'/'+p.id)).projects[0];
  await f.admin('/api/clients/'+c.id+'/milestones',{step:before.stages[0].id,status:'done',notes:'Kept',period:'',version:0},'PUT');
  await f.admin(lib+'/'+p.id,{version:(await f.admin(lib+'/'+p.id)).projects[0].version},'DELETE');
  const gone=(await f.admin('/api/admin/audit?action=project.deleted')).items[0];
  assert.equal(gone.record_name,'Comeback');assert.equal(gone.restorable,true);
  await f.admin('/api/admin/audit/'+gone.seq+'/restore',{});
  const back=(await f.admin(lib+'/'+p.id)).projects[0];
  assert.equal(back.name,'Comeback');assert.equal(back.rows[0].steps[back.stages[0].id].notes,'Kept');
  assert.equal((await f.admin('/api/admin/audit?action=project.deleted')).items[0].restorable,false);
  await f.admin('/api/admin/audit/'+gone.seq+'/restore',{},'POST',409);

  // Map connection: comes back on its own client's map with its history.
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Map Return'});
  const root='/api/clients/'+deal.client_id;
  await f.admin(root+'/connections',{version:0,company:'Harbor Group',person:'Sam',category:'priority',health:'green',stage:'planning'},'PUT');
  const nodes=async()=>(await f.admin(root+'/workspace')).connections;
  const node=(await nodes()).find(n=>n.company==='Harbor Group');
  await f.admin(root+'/introductions/activity',{key:node.key,kind:'sent',occurred_at:'2026-12-07T17:00:00Z',source_key:'r-1'});
  await f.admin(root+'/connections',{key:node.key},'DELETE');
  assert(!(await nodes()).some(n=>n.key===node.key));
  const removed=()=>f.admin('/api/admin/audit?action=connection.removed').then(r=>r.items[0]);
  const entry=await removed();
  assert.equal(entry.restorable,true);assert.equal(entry.client_name,'Map Return');
  const {setup}=await f.admin('/api/admin/accounts',{name:'Member',email:'restore-member@example.test',role:'member',workspaces:['solutions']});
  await f.as((await f.activate(setup.path)).cookie)('/api/admin/audit/'+entry.seq+'/restore',{},'POST',403);
  await f.admin('/api/admin/audit/'+entry.seq+'/restore',{});
  const returned=(await nodes()).find(n=>n.key===node.key);
  assert(returned);assert.equal(returned.events.length,1);
  assert.equal((await removed()).restorable,false);
  assert.deepEqual((await f.admin('/api/admin/audit?verb=restored')).items.map(r=>r.action).sort(),['connection.restored','project.restored']);

  // Removed again, then its client is deleted: no Restore, and the panel says why.
  await f.admin(root+'/connections',{key:node.key},'DELETE');
  await f.admin(root,{confirm:'DELETE'},'DELETE');
  const blocked=await removed();
  assert.equal(blocked.restorable,false);assert.match(blocked.restore_blocked,/Restore the client first/);
  await f.admin('/api/admin/audit/'+blocked.seq+'/restore',{},'POST',409);
});

test('audit log rows name the item they are about, and never its private text', async t=>{
  const f=await fixture(t);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Named Foods'});
  const cid=deal.client_id,root='/api/clients/'+cid;
  const row=async action=>(await f.admin('/api/admin/audit?action='+action)).items[0];
  const name=async action=>(await row(action)).record_name;

  assert.equal(await name('engagement.created'),'Named Foods');
  await f.admin('/api/engagements/'+deal.id,{version:1,title:'Spring launch'},'PATCH');
  assert.equal(await name('engagement.updated'),'Spring launch');
  // Rows saved before the rename show the name people see today.
  assert.equal(await name('engagement.created'),'Spring launch');

  await f.admin('/api/engagements/'+deal.id+'/work',{kind:'task',title:'Call the venue',status:'planned'});
  const work=f.store.get("SELECT id FROM work_items WHERE title='Call the venue'");
  await f.admin('/api/engagements/'+deal.id+'/work/'+work.id,{status:'done'},'PATCH');
  assert.equal(await name('activity.updated'),'Call the venue');

  const card=await f.addCard({id:cid},{company:'Harbor Hotels'});
  assert.equal(await name('card.created'),'Harbor Hotels');
  const created=await row('card.created');
  assert.equal(created.client_name,'Named Foods');
  f.store.run("INSERT INTO audit_log(actor,actor_id,action,entity,entity_id,client_id,details,at) VALUES('Old',NULL,'followup.completed','card',?,?,'{}',?)",card.id,cid,new Date().toISOString());
  assert.equal(await name('followup.completed'),'Harbor Hotels');

  // A milestone change is saved under the client, so the row names the milestone.
  const p=await f.admin('/api/project-library',{name:'Launch',icon:'flag',cadence:'once',stages:['Brief'],clients:[cid]});
  const step=(await f.admin('/api/project-library/'+p.id)).projects[0].stages[0].id;
  await f.admin(root+'/milestones',{step,status:'working',period:'',version:0},'PUT');
  assert.equal(await name('project.milestone_updated'),'Brief');

  // Map connections share a key between clients; each row must use its own client's record.
  const other=await f.addClient('Second Diner'),node={company:'Atlas',person:'Sam',category:'priority',health:'green',stage:'planning',version:0};
  await f.admin(root+'/connections',node,'PUT');
  const key=(await row('connection.saved')).entity_id;
  f.store.run(`INSERT INTO client_connections(client_id,node_key,company,person,category,health,stage,next_action,due,notes,version)
    VALUES(?,?,'Birch','Sam','priority','green','planning','','','',1)`,other.id,key);
  for (const [client,company] of [[cid,'Atlas'],[other.id,'Birch']]) {
    f.store.run("INSERT INTO audit_log(actor,actor_id,action,entity,entity_id,client_id,details,at) VALUES('Old',NULL,'introduction.activity','connection',?,?,'{}',?)",key,client,new Date().toISOString());
    assert.equal(await name('introduction.activity'),company);
  }

  // A note's text and a record that no longer exists: no name is made up and nothing private shows.
  const at=new Date().toISOString();
  f.store.run("INSERT INTO client_notes(id,client_id,body,author,created_at,company,person,category,source_key) VALUES('note-1',?,'secret words','Sam',?,'','','','k1')",cid,at);
  f.store.run("INSERT INTO audit_log(actor,actor_id,action,entity,entity_id,client_id,details,at) VALUES('Old',NULL,'client.note_added','client_note','note-1',?,'{}',?)",cid,at);
  const note=await row('client.note_added');
  assert.equal(note.record_name,'');assert.equal(note.client_name,'Named Foods');
  assert.doesNotMatch(JSON.stringify(note),/secret words/);
  f.store.run("INSERT INTO audit_log(actor,actor_id,action,entity,entity_id,client_id,details,at) VALUES('Old',NULL,'suggestion.viewed','suggestion','gone',?,'{}',?)",cid,at);
  assert.equal(await name('suggestion.viewed'),'');
});

test('audit log search finds the names rows show, across the whole log', async t=>{
  const f=await fixture(t),at=new Date().toISOString();
  const find=async(q,more='')=>(await f.admin('/api/admin/audit?q='+encodeURIComponent(q)+more)).items;
  const old=(action,entity,key,client,details={})=>f.store.run("INSERT INTO audit_log(actor,actor_id,action,entity,entity_id,client_id,details,at) VALUES('Old',NULL,?,?,?,?,?,?)",action,entity,key,client,JSON.stringify(details),at);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Findable Foods'}),cid=deal.client_id;
  await f.admin('/api/engagements/'+deal.id,{version:1,title:'Spring Launch'},'PATCH');

  // Today's name finds rows saved before the rename, even when they are far past the first page.
  for (let i=0;i<60;i++) old('today.viewed','dashboard',null,null);
  assert(!(await f.admin('/api/admin/audit')).items.some(r=>r.record_name==='Spring Launch'));
  const deals=await find('spring la');
  assert(deals.some(r=>r.action==='engagement.created'));assert(deals.every(r=>r.record_name==='Spring Launch'));
  // The client under a row counts as a shown name too.
  assert((await find('Findable')).some(r=>r.action==='engagement.created'&&r.client_name==='Findable Foods'));

  // A record that is gone is found by the name its entry kept, and one with no name by its type.
  old('sales.stage_removed','sales_stage','gone',null,{name:'Paused deals'});
  assert.deepEqual((await find('paused')).map(r=>r.record_name),['Paused deals']);
  old('client.note_added','client_note','gone-note',cid);
  assert((await find('client note')).some(r=>r.entity_id==='gone-note'));
  // A name the entry kept is not a match once the row shows a newer one.
  old('client.restored','client',cid,cid,{name:'Former Foods'});
  assert.equal((await find('Former Foods')).length,0);

  // Private text is never searched, symbols are plain text, and other filters still apply.
  f.store.run("INSERT INTO client_notes(id,client_id,body,author,created_at,company,person,category,source_key) VALUES('note-2',?,'hidden words','Sam',?,'','','','k2')",cid,at);
  old('client.note_added','client_note','note-2',cid);
  assert.equal((await find('hidden words')).length,0);
  assert.equal((await find('Spring%Launch')).length,0);
  assert((await find('spring','&verb=created')).every(r=>r.action.endsWith('.created')));
  assert((await find('spring','&sort=module&dir=asc')).length>1);
});

test('audit log entries read in plain words, with the old value beside the new one', async t=>{
  const f=await fixture(t);
  const last=async action=>(await f.admin('/api/admin/audit?action='+action)).items[0];
  const lines=async action=>(await last(action)).readable.map(l=>l.label+': '+(l.from===undefined?'':l.from+' → ')+l.value);
  const deal=await f.admin('/api/workspaces/solutions/engagements',{client_mode:'new',company:'Plain Foods'});
  const path='/api/engagements/'+deal.id,cid=deal.client_id,root='/api/clients/'+cid;
  const columns=f.store.all('SELECT id,name FROM solution_sales_stages ORDER BY position'),name=k=>columns.find(c=>c.id===k).name;
  const open=columns.find(c=>!['outreach','signed','dead'].includes(c.id));

  // A deal: the stage uses the column names on the board, money reads as money, long text and links are never copied.
  await f.admin(path,{version:1,stage:open.id,details:{monthly:250000,due:'2027-01-05',fee_terms:'private terms text',agreement_url:'https://example.test/?key=abc'}},'PATCH');
  assert.deepEqual((await lines('engagement.updated')).sort(),[`Agreement link: Edited`,`Follow-up date: Empty → Jan 5, 2027`,`Monthly retainer: Empty → $2,500.00`,
    `Referral or success-fee terms: Edited`,`Stage: ${name('outreach')} → ${open.name}`].sort());
  const stored=f.store.get("SELECT details FROM audit_log WHERE action='engagement.updated' ORDER BY seq DESC LIMIT 1").details;
  assert.doesNotMatch(stored,/private terms|key=abc/);
  await f.admin(path,{version:2,title:'New title'},'PATCH');
  assert.deepEqual(await lines('engagement.updated'),['Title: Plain Foods → New title']);
  await f.admin(path,{version:3,title:'New title'},'PATCH');
  assert.deepEqual(await lines('engagement.updated'),['Changes: None. It was saved as it was.']);

  // An entry from before old values were kept shows only the new value.
  f.store.run("INSERT INTO audit_log(actor,actor_id,action,entity,entity_id,client_id,details,at) VALUES('Old',NULL,'engagement.updated','engagement',?,?,?,?)",
    deal.id,cid,JSON.stringify({stage:'outreach'}),new Date().toISOString());
  assert.deepEqual((await last('engagement.updated')).readable,[{label:'Stage',value:name('outreach')}]);

  // Clients, connections, contacts, milestones, projects, team accounts and profiles.
  const {user,setup}=await f.admin('/api/admin/accounts',{name:'Robin Vale',email:'robin@example.test',role:'member',workspaces:['solutions']});
  await f.activate(setup.path);
  await f.admin(root,{name:'Plainer Foods',member_ids:[user.id]},'PATCH');
  assert.deepEqual(await lines('client.updated'),['Name: Plain Foods → Plainer Foods','Team added: Robin Vale']);
  const node={company:'Harbor',person:'Sam',category:'priority',health:'green',stage:'planning'};
  await f.admin(root+'/connections',{...node,version:0},'PUT');
  assert((await lines('connection.saved')).includes('Stage: Planning introduction'));
  await f.admin(root+'/connections',{...node,version:1,stage:'introduced',notes:'secret note'},'PUT');
  assert.deepEqual(await lines('connection.saved'),['Stage: Planning introduction → Introduced','Notes: Edited']);
  const p=await f.admin('/api/project-library',{name:'Launch',icon:'flag',cadence:'once',stages:['Brief','Draft'],clients:[cid]});
  const board=(await f.admin('/api/project-library/'+p.id)).projects[0];
  await f.admin(root+'/milestones',{step:board.stages[0].id,status:'working',period:'',version:0},'PUT');
  assert.deepEqual(await lines('project.milestone_updated'),['Milestone: Brief','Status: Not started → In progress']);
  await f.admin('/api/project-library/'+p.id,{name:'Relaunch',description:'',icon:'flag',cadence:'once',all_clients:false,clients:[],version:board.version,
    stages:[{id:board.stages[0].id,name:'Outline'},{name:'Ship'}]},'PATCH');
  assert.deepEqual(await lines('project.updated'),['Name: Launch → Relaunch','Clients removed: Plainer Foods','Milestones renamed: Brief → Outline','Milestones added: Ship','Milestones removed: Draft']);
  await f.admin('/api/admin/accounts/'+user.id,{role:'admin',oauth_subject:'subject-123'},'PATCH');
  const account=await last('account.updated');
  assert.deepEqual(account.readable,[{label:'Role',from:'Member',value:'Admin'},{label:'Sign-in ID',value:'Edited'}]);
  assert.doesNotMatch(JSON.stringify(account),/subject-123/);

  await f.admin('/api/admin/accounts/'+user.id+'/workspaces',{workspaces:['media']},'PUT');
  assert.deepEqual(await lines('workspace.access'),['Workspace access added: Media','Workspace access removed: Solutions']);
  const me=await f.admin('/api/profile');
  await f.admin('/api/profile',{name:me.name,job_title:'Director',phone:'555-0199',bio:me.bio,onboarding_alerts:Boolean(me.onboarding_alerts),version:me.profile_version},'PATCH');
  assert.deepEqual(await lines('profile.updated'),['Job title: Empty → Director','Phone: Edited']);
  assert.doesNotMatch(JSON.stringify(await last('profile.updated')),/555-0199/);
  const card=await f.addCard({id:cid});
  await f.admin('/api/cards/'+card.id,{version:card.version,stage:'reached_out',branded_relationship:'private note'},'PATCH');
  assert.deepEqual((await lines('card.stage_changed')).sort(),['Branded relationship: Edited','Stage: To Contact → Reached Out']);
  await f.admin('/api/engagements/'+deal.id+'/work',{kind:'task',title:'Call them',status:'planned'});
  const work=f.store.get("SELECT id FROM work_items WHERE title='Call them'");
  await f.admin('/api/engagements/'+deal.id+'/work/'+work.id,{status:'done',due:'2027-02-01'},'PATCH');
  assert.deepEqual(await lines('activity.updated'),['Status: Planned → Done','Due date: Empty → Feb 1, 2027']);

  // A deleted stage keeps its name in the log, and Restore still works.
  await f.admin('/api/workspaces/solutions/stages/'+open.id,{destination:'outreach'},'DELETE');
  f.store.run("INSERT INTO audit_log(actor,actor_id,action,entity,entity_id,client_id,details,at) VALUES('Old',NULL,'engagement.updated','engagement',?,?,?,?)",
    deal.id,cid,JSON.stringify({stage:open.id}),new Date().toISOString());
  assert.deepEqual((await last('engagement.updated')).readable,[{label:'Stage',value:open.name}]);
  await f.admin(root,{confirm:'DELETE'},'DELETE');
  const gone=await last('client.deleted');
  assert.equal(gone.restorable,true);
  await f.admin('/api/admin/audit/'+gone.seq+'/restore',{});
});
