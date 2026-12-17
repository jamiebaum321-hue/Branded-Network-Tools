// Introductions tracker: one cross-client overview of every introduction, for the Solutions team.
// Reads the same map data as each client's Introduction map, so nothing here is stored separately.
import { clientScope } from './store.mjs';
import { checkLine, todayKey } from './engagements.mjs';
import { mapInputs, relationshipMap } from './solution-clients.mjs';

const movedDays = 7;

export function introductionTracker(s, a, config, now = new Date()) {
  checkLine(s, a, 'solutions');
  const [scope, args] = clientScope(a, 'c.id');
  const clients = s.all(`SELECT c.id,c.name,c.owner_id,u.name owner_name FROM clients c JOIN users u ON u.id=c.owner_id
    WHERE ${scope} ORDER BY lower(c.name),c.id`, ...args);
  const ids = clients.map(c => c.id);
  const inputs = mapInputs(s, ids);
  const names = new Map(s.all('SELECT id,name FROM users').map(u => [u.id, u.name]));
  const today = todayKey(config.timeZone, now);
  const since = new Date(now.getTime() - movedDays * 86400000).toISOString();
  // Status or next-action edits made in the dialog leave an audit entry, not an activity event.
  const edited = new Map(s.all(`SELECT client_id,entity_id,max(at) at FROM audit_log
    WHERE action='connection.saved' AND at>=? AND client_id IN (SELECT value FROM json_each(?)) GROUP BY client_id,entity_id`,
  since, JSON.stringify(ids)).map(r => [r.client_id + ' ' + r.entity_id, r.at]));

  const result = clients.map(c => {
    const nodes = relationshipMap(inputs.get(c.id));
    const intros = [];
    let notStarted = 0;
    for (const n of nodes) {
      // A target still sitting at "Identified" with no logged activity has not been introduced yet.
      if (n.stage === 'identified' && !n.events.length) { notStarted++; continue; }
      const latest = n.events[0];
      const latestAt = [latest?.occurred_at || '', edited.get(c.id + ' ' + n.key) || ''].sort().at(-1);
      const owner = n.owner_id || '';
      intros.push({
        key: n.key, company: n.company || '', person: n.contact_name || n.person || '', title: n.title || '', category: n.category,
        stage: n.stage, owner_id: owner, owner: names.get(owner) || '', next_action: n.next_action || '', due: n.due || '',
        overdue: Boolean(n.due && n.stage !== 'closed' && n.due < today),
        unanswered: n.unanswered, needs_followup: n.needs_followup, bcc: Boolean(n.bcc),
        latest: latest ? { kind: latest.kind, at: latest.occurred_at, author: latest.author, notes: latest.notes || '' } : null,
        moved: Boolean(latestAt && latestAt >= since), moved_at: latestAt,
      });
    }
    return { id: c.id, name: c.name, owner_id: c.owner_id, owner: c.owner_name, not_started: notStarted, intros };
  });
  // Filter choices: everyone who owns at least one introduction shown here.
  const owners = new Map(result.flatMap(c => c.intros.filter(i => i.owner_id).map(i => [i.owner_id, i.owner])));
  return { today, moved_days: movedDays, clients: result,
    owners: [...owners].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name)) };
}
