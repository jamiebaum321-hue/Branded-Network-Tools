import { midnight } from './dashboard.mjs';
import { introKinds } from '../public/solution-model.mjs';
import { kinds } from '../public/business-lines.mjs';

export function weeklyActivity(s,clients,start,end,zone) {
  const data=new Map(clients.map(id=>[id,{weekly_intros:[],weekly_social:[],weekly_press:[]}]));
  if(!clients.length) return data;
  const args=[JSON.stringify(clients),new Date(midnight(start,zone)).toISOString(),new Date(midnight(end,zone,1)).toISOString()];
  const events=s.all(`SELECT v.*,n.company,coalesce(nullif(n.contact_name,''),n.person) person FROM connection_events v JOIN client_connections n
    ON n.client_id=v.client_id AND n.node_key=v.node_key WHERE v.client_id IN (SELECT value FROM json_each(?))
    AND v.reportable=1 AND v.occurred_at>=? AND v.occurred_at<? ORDER BY v.occurred_at,v.id`,...args);
  const date=at=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
  for(const e of events) {
    const handoff=[e.recipient,e.recipient_title].filter(Boolean).join(', ');
    data.get(e.client_id).weekly_intros.push([date(e.occurred_at),e.company,e.person,introKinds[e.kind],handoff,e.notes,e.meeting_at && 'Call '+date(e.meeting_at),
      e.next_action && 'Next: '+e.next_action,e.due && 'Due '+e.due].filter(Boolean).join(' · '));
  }
  const cards=s.all(`SELECT a.client_id,a.kind,a.occurred_at,a.body,c.company,c.person FROM activity a JOIN cards c ON c.id=a.card_id
    WHERE a.client_id IN (SELECT value FROM json_each(?)) AND a.occurred_at>=? AND a.occurred_at<? AND a.kind IN ('sent','reply','introduction')
    ORDER BY a.occurred_at,a.seq`,...args);
  for(const c of cards) data.get(c.client_id).weekly_intros.push([date(c.occurred_at),c.company,c.person,kinds[c.kind],c.kind==='introduction' && c.body].filter(Boolean).join(' · '));
  const work=s.all(`SELECT e.client_id,w.kind,w.title,w.external_ref,h.at,current_work.notes FROM work_items w JOIN engagements e ON e.id=w.engagement_id
    JOIN work_history h ON h.seq=(SELECT seq FROM work_history h2 WHERE h2.item_id=w.id AND h2.status='done' ORDER BY h2.at,h2.seq LIMIT 1)
    JOIN work_history current_work ON current_work.seq=(SELECT seq FROM work_history latest WHERE latest.item_id=w.id AND latest.at<? ORDER BY latest.at DESC,latest.seq DESC LIMIT 1)
    WHERE e.client_id IN (SELECT value FROM json_each(?)) AND h.at>=? AND h.at<? AND w.audience='client' AND current_work.status='done'
    AND w.kind IN ('social','press','newsletter','conference','introduction') ORDER BY h.at,w.id`,args[2],...args);
  for(const w of work) {
    const category=w.kind==='social'?'weekly_social':w.kind==='introduction'?'weekly_intros':'weekly_press';
    data.get(w.client_id)[category].push([date(w.at),kinds[w.kind],w.title,w.notes,w.external_ref].filter(Boolean).join(' · '));
  }
  return data;
}
