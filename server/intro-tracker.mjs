// Introductions tracker: one cross-client overview of every introduction, for the Solutions team.
// Reads the same map data as each client's Introduction map, so nothing here is stored separately.
import { clientScope } from './store.mjs';
import { checkLine, todayKey } from './engagements.mjs';
import { mapInputs, relationshipMap } from './solution-clients.mjs';

export const staleDays = 7;
const sentKinds = ['sent', 'followup', 'no_reply'];
const responseKinds = ['reply', 'handoff', 'scheduled', 'meeting', 'outcome'];
const decisionKinds = [...sentKinds, ...responseKinds, 'missed', 'bcc'];
const day = 86400000;

// One status per introduction, most urgent first:
// closed > moved to BCC > needs follow-up (Branded owes the next move) > waiting (their move) > replied.
export function trackerStatus(n, { overdue, idleDays }) {
  if (n.stage === 'closed') return 'closed';
  if (n.bcc) return 'bcc';
  const decision = n.events.find(e => decisionKinds.includes(e.kind));
  if (overdue || !decision || decision.kind === 'missed' || idleDays >= staleDays) return 'followup';
  return sentKinds.includes(decision.kind) ? 'waiting' : 'replied';
}

export function introductionTracker(s, a, config, now = new Date()) {
  checkLine(s, a, 'solutions');
  const [scope, args] = clientScope(a, 'c.id');
  const clients = s.all(`SELECT c.id,c.name FROM clients c WHERE ${scope} ORDER BY lower(c.name),c.id`, ...args);
  const inputs = mapInputs(s, clients.map(c => c.id));
  const names = new Map(s.all('SELECT id,name FROM users').map(u => [u.id, u.name]));
  const today = todayKey(config.timeZone, now);
  const intros = [];
  for (const c of clients) {
    for (const n of relationshipMap(inputs.get(c.id))) {
      // A target still sitting at "Identified" with no logged activity has not been introduced yet.
      if (n.stage === 'identified' && !n.events.length) continue;
      const latest = n.events[0];
      const overdue = Boolean(n.due && n.stage !== 'closed' && n.due < today);
      const idleDays = latest ? Math.floor((now - Date.parse(latest.occurred_at)) / day) : null;
      const introduced = [...n.events].reverse().find(e => e.kind === 'sent');
      intros.push({
        key: n.key, client_id: c.id, client: c.name, company: n.company || '', person: n.contact_name || n.person || '',
        title: n.title || '', email: n.email || '', stage: n.stage,
        status: trackerStatus(n, { overdue, idleDays: idleDays ?? 0 }),
        owner_id: n.owner_id || '', owner: names.get(n.owner_id) || '',
        due: n.due || '', overdue, next_action: n.next_action || '',
        introduced_at: introduced?.occurred_at || '', idle_days: idleDays,
        latest: latest ? { kind: latest.kind, at: latest.occurred_at, notes: latest.notes || '' } : null,
        // Staff-only internal notes stay out; the tracker shows what was logged as the update.
        events: n.events.slice(0, 12).map(e => ({ kind: e.kind, at: e.occurred_at, author: e.author, notes: e.notes || '' })),
      });
    }
  }
  const owners = new Map(intros.filter(i => i.owner_id).map(i => [i.owner_id, i.owner]));
  return {
    today, stale_days: staleDays, intros,
    owners: [...owners].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name)),
  };
}
