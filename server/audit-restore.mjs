// Settings > Audit log side panel: a readable name for each entry, and Restore for deletes that only hid the record.
// Restorable: clients, files, projects and map connections. All four only hide the record when deleted, so nothing is lost.
// Anything else stays read-only in the panel, so the Restore button never promises more than the app can do.
import { AppError, audit, requireAdmin, requireHuman } from './store.mjs';
import { restoreClient } from './clients.mjs';
import { auditReader } from './audit-readable.mjs';
import { restoreFile } from './files.mjs';

// Where each kind of record keeps its name. Names are read when the log is opened and never copied into it.
// Only short titles are used: never note text, email text, answers or research, so those rows show who or what they are about.
const nameQueries = {
  client: 'SELECT id,name FROM clients WHERE id', attachment: 'SELECT id,name FROM attachments WHERE id', user: 'SELECT id,name FROM users WHERE id',
  delivery_project: 'SELECT id,name FROM delivery_projects WHERE id', sales_stage: 'SELECT id,name FROM solution_sales_stages WHERE id',
  engagement: 'SELECT id,title AS name FROM engagements WHERE id', work_item: 'SELECT id,title AS name FROM work_items WHERE id',
  card: 'SELECT id,company AS name FROM cards WHERE id', suggestion: 'SELECT id,company AS name FROM suggestions WHERE id',
  activity: 'SELECT a.id,c.company AS name FROM activity a JOIN cards c ON c.id=a.card_id WHERE a.id',
  draft: 'SELECT d.id,c.company AS name FROM drafts d JOIN cards c ON c.id=d.card_id WHERE d.id',
  client_note: 'SELECT id,company AS name FROM client_notes WHERE id',
  report: 'SELECT r.id,e.title AS name FROM report_versions r JOIN engagements e ON e.id=r.engagement_id WHERE r.id',
  pitch: 'SELECT id,subject AS name FROM guest_pitches WHERE id', dispatch: 'SELECT id,subject AS name FROM dispatches WHERE id',
  inquiry_source: 'SELECT id,label AS name FROM inquiry_sources WHERE id', mcp_token: 'SELECT id,label AS name FROM mcp_tokens WHERE id',
  claude_connection: 'SELECT id,label AS name FROM claude_connections WHERE id',
  // Milestone changes on a client's project board are saved under the client; the milestone itself is in the details.
  step: 'SELECT id,name FROM delivery_stages WHERE id',
  // These two are only unique within their client.
  connection: "SELECT client_id || ' ' || node_key AS id,company AS name FROM client_connections WHERE client_id || ' ' || node_key",
  client_person: "SELECT client_id || ' ' || person_key AS id,first_name || ' ' || last_name AS name FROM client_people WHERE client_id || ' ' || person_key",
};
const recordKey = row => row.entity === 'project' ? ['step', row.details?.step]
  : ['connection', 'client_person'].includes(row.entity) ? [row.entity, row.client_id && row.entity_id && row.client_id + ' ' + row.entity_id]
  : [row.entity, row.entity_id];

const toolName = tool => { const words = String(tool || '').replaceAll('_', ' '); return words.charAt(0).toUpperCase() + words.slice(1); };

// One query per kind of record on the page, not one per row.
function namesFor(store, rows) {
  const wanted = new Map(), names = new Map();
  const want = (kind, key) => { if (key && Object.hasOwn(nameQueries, kind)) wanted.set(kind, (wanted.get(kind) || new Set()).add(key)); };
  for (const row of rows) { want(...recordKey(row)); want('client', row.client_id); }
  for (const [kind, keys] of wanted) {
    for (const found of store.all(`${nameQueries[kind]} IN (${[...keys].map(() => '?').join(',')})`, ...keys)) names.set(kind + ' ' + found.id, found.name.trim());
  }
  return (kind, key) => names.get(kind + ' ' + key) || '';
}
// still: the record is still deleted. blocked: why it can't come back yet. run: put it back (writes the "Restored" entry).
const clientGone = (store, clientId) => Boolean(store.get('SELECT 1 FROM clients WHERE id=? AND deleted_at IS NOT NULL', clientId));
const restorers = {
  'client.deleted': { still: (store, row) => store.get('SELECT 1 FROM clients WHERE id=? AND deleted_at IS NOT NULL', row.entity_id),
    run: (store, actor, row) => restoreClient(store, actor, row.entity_id) },
  'file.deleted': { still: (store, row) => store.get('SELECT 1 FROM attachments WHERE id=? AND deleted_at IS NOT NULL', row.entity_id),
    run: (store, actor, row) => restoreFile(store, actor, row.entity_id) },
  // A project keeps its stages, clients and milestone ticks while deleted, so clearing the flag brings all of it back.
  'project.deleted': { still: (store, row) => store.get('SELECT 1 FROM delivery_projects WHERE id=? AND deleted_at IS NOT NULL', row.entity_id),
    run: (store, actor, row) => store.tx(() => {
      const project = store.get('SELECT id,name FROM delivery_projects WHERE id=? AND deleted_at IS NOT NULL', row.entity_id);
      store.run('UPDATE delivery_projects SET deleted_at=NULL,version=version+1 WHERE id=?', project.id);
      audit(store, actor, 'project.restored', 'delivery_project', project.id, null, { name: project.name });
      return { ok: true, id: project.id };
    }) },
  // A map connection's key is only unique within its client, so both are needed. Its history and notes were never removed.
  'connection.removed': { still: (store, row) => row.client_id && store.get('SELECT 1 FROM client_connections WHERE client_id=? AND node_key=? AND removed_at IS NOT NULL', row.client_id, row.entity_id),
    blocked: (store, row) => clientGone(store, row.client_id) ? 'This connection’s client is deleted. Restore the client first.' : '',
    run: (store, actor, row) => store.tx(() => {
      const node = store.get('SELECT company,person,contact_name FROM client_connections WHERE client_id=? AND node_key=?', row.client_id, row.entity_id);
      store.run('UPDATE client_connections SET removed_at=NULL,version=version+1 WHERE client_id=? AND node_key=?', row.client_id, row.entity_id);
      audit(store, actor, 'connection.restored', 'connection', row.entity_id, row.client_id, { company: node.company, person: node.contact_name || node.person });
      return { ok: true, key: row.entity_id };
    }) },
};

// Adds record_name, client_name, the plain-English lines (readable) and restorable to each row. 
export function describeAudit(store, page, zone) {
  const readable = auditReader(store, zone);
  const nameOf = namesFor(store, page.items);
  const items = page.items.map(row => {
    const details = row.details || {};
    const client = row.client_id && row.entity !== 'client' ? nameOf('client', row.client_id) : '';
    // A record that is gone for good, or never had a name, falls back to what the entry kept. The page shows its type when even that is empty.
    const record = nameOf(...recordKey(row)) || details.name || details.company || details.person || details.label || details.subject
      || (row.entity === 'mcp_tool' ? toolName(details.tool) : '');
    const fix = restorers[row.action];
    const still = Boolean(fix && row.entity_id && fix.still(store, row));
    const blocked = still && fix.blocked ? fix.blocked(store, row) : '';
    return { ...row, record_name: record, client_name: client, restorable: still && !blocked, restore_blocked: blocked, readable: readable(row) };
  });
  return { ...page, items };
}

// Restore from an audit entry. Admin only; the restore itself writes the "Restored" entry.
export function restoreFromAudit(store, actor, seq) {
  requireAdmin(actor);
  requireHuman(actor);
  const row = store.get('SELECT action,entity_id,client_id FROM audit_log WHERE seq=?', seq);
  if (!row) throw new AppError(404, 'Audit entry not found.');
  const fix = restorers[row.action];
  if (!fix || !row.entity_id) throw new AppError(400, 'This entry can’t be restored.');
  if (!fix.still(store, row)) throw new AppError(409, 'This was already restored.');
  const blocked = fix.blocked?.(store, row);
  if (blocked) throw new AppError(409, blocked);
  return fix.run(store, actor, row);
}
