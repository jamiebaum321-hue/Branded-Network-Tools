// Settings > Audit log side panel: a readable name for each entry, and Restore for deletes that only hid the record.
// Only clients and files are restorable here: both are soft-deleted and already have a restore that the rest of the app uses.
// Anything else stays read-only in the panel, so the Restore button never promises more than the app can do.
import { AppError, requireAdmin, requireHuman } from './store.mjs';
import { restoreClient } from './clients.mjs';
import { restoreFile } from './files.mjs';

const nameTables = { client: 'clients', attachment: 'attachments', user: 'users', delivery_project: 'delivery_projects' };
const restorers = {
  'client.deleted': { still: 'SELECT 1 FROM clients WHERE id=? AND deleted_at IS NOT NULL', run: restoreClient },
  'file.deleted': { still: 'SELECT 1 FROM attachments WHERE id=? AND deleted_at IS NOT NULL', run: restoreFile },
};

const nameOf = (store, table, key) => key ? store.get(`SELECT name FROM ${table} WHERE id=?`, key)?.name : undefined;

// Adds record_name, client_name and restorable to each row. A page is at most 50 rows, so a few lookups each is fine.
export function describeAudit(store, page) {
  const items = page.items.map(row => {
    const details = row.details || {};
    const table = nameTables[row.entity];
    const record = (table && nameOf(store, table, row.entity_id)) || details.name || details.company || details.person || '';
    const client = row.client_id && row.entity !== 'client' ? nameOf(store, 'clients', row.client_id) || '' : '';
    const fix = restorers[row.action];
    const restorable = Boolean(fix && row.entity_id && store.get(fix.still, row.entity_id));
    return { ...row, record_name: record, client_name: client, restorable };
  });
  return { ...page, items };
}

// Restore from an audit entry. Admin only; the restore itself writes the "Restored" entry.
export function restoreFromAudit(store, actor, seq) {
  requireAdmin(actor);
  requireHuman(actor);
  const row = store.get('SELECT action,entity_id FROM audit_log WHERE seq=?', seq);
  if (!row) throw new AppError(404, 'Audit entry not found.');
  const fix = restorers[row.action];
  if (!fix || !row.entity_id) throw new AppError(400, 'This entry can’t be restored.');
  if (!store.get(fix.still, row.entity_id)) throw new AppError(409, 'This was already restored.');
  return fix.run(store, actor, row.entity_id);
}
