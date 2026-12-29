// Introductions tracker: one cross-client overview of every introduction, for the Solutions team.
// Reads the same map data as each client's Introduction map, so nothing here is stored separately.
import { AppError, canAccessClient, clientScope, iso } from './store.mjs';
import { checkLine, day as validDay, todayKey } from './engagements.mjs';
import { clientWorkspace, mapInputs, recordIntroduction, relationshipMap, saveConnection, trackerStatus } from './solution-clients.mjs';
import { midnight } from './dashboard.mjs';
import { bool, object, str, validate } from './validation.mjs';

const day = 86400000;

export function introductionTracker(s, a, config, now = new Date()) {
  checkLine(s, a, 'solutions');
  const [scope, args] = clientScope(a, 'c.id');
  const clients = s.all(`SELECT c.id,c.name FROM clients c WHERE ${scope} ORDER BY lower(c.name),c.id`, ...args);
  const people = s.all('SELECT id,name FROM users WHERE enabled=1 ORDER BY lower(name)');
  const inputs = mapInputs(s, clients.map(c => c.id));
  const names = new Map(s.all('SELECT id,name FROM users').map(u => [u.id, u.name]));
  const today = todayKey(config.timeZone, now);
  const intros = [];
  for (const c of clients) {
    for (const n of relationshipMap(inputs.get(c.id))) {
      const latest = n.events[0];
      const overdue = Boolean(n.due && n.stage !== 'closed' && n.due < today);
      const idleDays = latest ? Math.floor((now - Date.parse(latest.occurred_at)) / day) : null;
      const introduced = [...n.events].reverse().find(e => e.kind === 'sent');
      intros.push({
        key: n.key, client_id: c.id, client: c.name, company: n.company || '', person: n.contact_name || n.person || '',
        title: n.title || '', email: n.email || '', stage: n.stage,
        status: trackerStatus(n, { today }),
        owner_id: n.owner_id || '', owner: names.get(n.owner_id) || '',
        due: n.due || '', overdue, next_action: n.next_action || '',
        introduced_at: introduced?.occurred_at || '', idle_days: idleDays,
        latest: latest ? { kind: latest.kind, at: latest.occurred_at, notes: latest.notes || '' } : null,
        // Staff-only internal notes stay out; the tracker shows what was logged as the update.
        events: n.events.slice(0, 12).map(e => ({ id: e.legacy ? '' : e.id, reportable: Boolean(e.legacy || e.reportable), kind: e.kind, at: e.occurred_at, author: e.author, notes: e.notes || '' })),
      });
    }
  }
  const owners = new Map(intros.filter(i => i.owner_id).map(i => [i.owner_id, i.owner]));
  return {
    today, intros,
    // For the Add introduction form: each client and the team members who can own its introductions.
    clients: clients.map(c => ({ id: c.id, name: c.name, team: people.filter(u => canAccessClient(s, u.id, c.id)) })),
    owners: [...owners].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name)),
  };
}

export const addIntroductionSchema = object({
  client_id: str(80), company: str(180, 0), person: str(150, 0), email: str(254, 0), owner_id: str(80, 0), due: str(10, 0), source_key: str(420),
  sent: bool, sent_on: str(10, 0), reportable: bool,
}, ['client_id', 'source_key']);

// Adds a person to the client's Introduction map (or reuses the existing entry), so the summary and the map stay one record.
// The intro email is logged as sent unless `sent` is false; then the person waits as Not started.
export function addIntroduction(s, a, input, config = {}) {
  checkLine(s, a, 'solutions');
  const d = validate(addIntroductionSchema, input);
  if (!d.person?.trim() && !d.company?.trim()) throw new AppError(400, 'Enter a person or a company.');
  if (d.due) validDay(d.due);
  const sent = d.sent !== false, today = todayKey(config.timeZone);
  if (sent && d.sent_on && d.sent_on > today) throw new AppError(400, 'The sent date cannot be in the future.');
  // Only a day is known for an earlier email, so it is logged at midday.
  const at = sent && d.sent_on && d.sent_on !== today ? new Date(midnight(d.sent_on, config.timeZone) + day / 2).toISOString() : iso();
  const company = d.company?.trim() || '', person = d.person?.trim() || '';
  const find = () => clientWorkspace(s, a, d.client_id).connections.find(n => n.company === company && (n.contact_name || n.person) === person);
  const existing = find();
  saveConnection(s, a, {
    client_id: d.client_id, version: existing?.version || 0, company, person,
    category: existing?.category || 'other', health: existing?.health || 'unrated',
    stage: existing && existing.stage !== 'identified' ? existing.stage : sent ? 'contacted' : 'planning',
    owner_id: d.owner_id || existing?.owner_id || '', ...(d.email ? { email: d.email } : {}),
    ...(!sent && d.due ? { due: d.due } : {}),
    // Someone who has not been introduced yet, or whose introduction was marked internal, is not announced to the client.
  }, config, !sent || d.reportable === false);
  const node = find();
  if (sent) recordIntroduction(s, a, { client_id: d.client_id, key: node.key, kind: 'sent', occurred_at: at, source_key: d.source_key, reportable: d.reportable !== false, ...(d.due ? { due: d.due } : {}) }, config);
  return { key: node.key };
}
