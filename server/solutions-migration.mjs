import { randomUUID } from 'node:crypto';

// Called inside the schema migration transaction on both database engines.
export function upgradeSolutions(s) {
  const columns=s.all('SELECT * FROM solution_sales_stages ORDER BY position,id');
  for (const [old,label] of [['discovery','Discovery'],['second_engagement','Second engagement']]) {
    const column=columns.find(c=>c.id===old);
    if (column && column.name!==label) continue; // Preserve user-defined stages.
    const at=new Date().toISOString();
    for(const deal of s.all("SELECT id FROM engagements WHERE line='solutions' AND stage=?",old)) {
      s.run("INSERT INTO work_items(id,engagement_id,kind,title,status,recorded_at,actor) VALUES(?,?,'note',?,'done',?,'System')",
        randomUUID(),deal.id,label+' → Engagement',at);
    }
    s.run("UPDATE engagements SET stage='first_engagement',version=version+1 WHERE line='solutions' AND stage=?",old);
    s.run('DELETE FROM solution_sales_stages WHERE id=?',old);
  }
  const defaults=[['outreach','Initial Contact',0],['first_engagement','Engagement',2],['agreement_sent','Proposal Sent',4],['signed','Signed / Won',5],['dead','Lost',3]];
  const ids=defaults.map(([id])=>id);
  const remaining=s.all('SELECT * FROM solution_sales_stages ORDER BY position,id');
  const custom=remaining.filter(c=>!ids.includes(c.id));
  const names=new Set(remaining.map(c=>c.name.toLowerCase()));
  function unique(label) {
    let candidate=label,n=1;
    while(names.has(candidate.toLowerCase())) candidate=label+' '+(++n);
    names.add(candidate.toLowerCase());
    return candidate;
  }
  for(const c of remaining) {
    if(ids.includes(c.id)) s.run('UPDATE solution_sales_stages SET name=? WHERE id=?',unique('Migrating '+c.id),c.id);
    else if(defaults.some(([,label])=>label.toLowerCase()===c.name.toLowerCase()))
      s.run('UPDATE solution_sales_stages SET name=? WHERE id=?',unique(c.name+' (custom)'),c.id);
  }
  for(const [i,[id,name,color]] of defaults.entries()) {
    const position=i<3?i:i+custom.length;
    s.run(`INSERT INTO solution_sales_stages(id,name,position,color) VALUES(?,?,?,?) ON CONFLICT(id)
      DO UPDATE SET name=excluded.name,position=excluded.position`,id,name,position,color);
  }
  custom.forEach((c,i)=>s.run('UPDATE solution_sales_stages SET position=? WHERE id=?',i+3,c.id));

  const boards=[
    ['onboarding','Send the intake, review each section and arrange kickoff.'],
    ['introductions','Track introductions to the client’s targets and the Branded network.'],
    ['follow-ups','Follow up on unanswered introductions, handoffs and meetings.'],
    ['weekly-report','Collect introductions, social and press activity for each client and week.']
  ];
  boards.forEach(([id,description],i)=>s.run('UPDATE delivery_projects SET position=?,description=?,version=version+1 WHERE id=?',i+1,description,id));
  const plans={
    onboarding:[
      ['intake_sent','Intake form sent','Intake'],['intake','Intake received','Intake'],
      ['intake_review','Intake form reviewed','Review'],['kickoff','Kickoff email sent or call set','Kickoff']
    ],
    'weekly-report':[
      ['weekly_intros','Introductions','Activity'],['weekly_social','Social media activity','Activity'],
      ['weekly_press','Press activity','Activity'],['weekly_draft','Report drafted','Report'],['weekly_sent','Report delivered','Report']
    ]
  };
  const retired=new Set(['asset_review','team_confirmed','goals','deliverables','plan_approved','report','weekly_collect','weekly_metrics','weekly_review']);
  for (const [project,plan] of Object.entries(plans)) {
    const current=s.all('SELECT * FROM delivery_stages WHERE project_id=? ORDER BY position,id',project);
    const keys=new Set(plan.map(([id])=>id));
    let pos=plan.length;
    // Free labels before applying the new order, retaining historical cells under their original keys.
    for (const c of current) {
      if (keys.has(c.id)) s.run('UPDATE delivery_stages SET name=? WHERE id=?','Migrating '+c.id,c.id);
      else {
        if (plan.some(([,label])=>label.toLowerCase()===c.name.toLowerCase())) {
          let label=c.name+' (previous)',n=1;
          while(s.get('SELECT 1 FROM delivery_stages WHERE project_id=? AND name=?',project,label)) label=c.name+' (previous '+(++n)+')';
          s.run('UPDATE delivery_stages SET name=? WHERE id=?',label,c.id);
        }
        if (retired.has(c.id)) s.run('UPDATE delivery_stages SET archived=1 WHERE id=?',c.id);
        else if (!c.archived) s.run('UPDATE delivery_stages SET position=? WHERE id=?',++pos,c.id);
      }
    }
    for (const [i,[id,name,phase]] of plan.entries())
      s.run(`INSERT INTO delivery_stages(id,project_id,name,phase,cadence,position,archived) VALUES(?,?,?,?,?,?,0)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,phase=excluded.phase,position=excluded.position,archived=0`,
        id,project,name,phase,project==='onboarding'?'once':'week',i+1);
  }
}
