// Settings > Audit log side panel: a readable name for each entry, and Restore for deletes that only hid the record.
// Restorable: clients, files, projects and map connections. All four only hide the record when deleted, so nothing is lost.
// Anything else stays read-only in the panel, so the Restore button never promises more than the app can do.
import { AppError, audit, requireAdmin, requireHuman } from './store.mjs';
import { restoreClient } from './clients.mjs';
import { auditReader } from './audit-readable.mjs';
import { restoreFile } from './files.mjs';

const nameTables = { client: 'clients', attachment: 'attachments', user: 'users', delivery_project: 'delivery_projects' };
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

const nameOf = (store, table, key) => key ? store.get(`SELECT name FROM ${table} WHERE id=?`, key)?.name : undefined;

// Adds record_name, client_name, the plain-English lines (readable) and restorable to each row. A page is at most 50 rows, so a few lookups each is fine.
export function describeAudit(store, page, zone) {
  const readable = auditReader(store, zone);
  const items = page.items.map(row => {
    const details = row.details || {};
    const table = nameTables[row.entity];
    const record = (table && nameOf(store, table, row.entity_id)) || details.name || details.company || details.person || '';
    const client = row.client_id && row.entity !== 'client' ? nameOf(store, 'clients', row.client_id) || '' : '';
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
