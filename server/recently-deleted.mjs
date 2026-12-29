// Settings > Recently deleted: every deleted client, project, file and map connection in one list. Admin only.
// Deleting only hides a record, so this reads the hidden records themselves. Restore goes through the Audit log's
// restore (audit-restore.mjs), using the entry that recorded the delete, so there is one set of restore rules.
import { requireAdmin } from './store.mjs';

const hiddenRecords = `
  SELECT 'client' kind,c.id entity_id,c.id client_id,c.name name,c.deleted_at deleted_at,'client.deleted' action
    FROM clients c WHERE c.deleted_at IS NOT NULL
  UNION ALL SELECT 'project',p.id,CAST(NULL AS TEXT),p.name,p.deleted_at,'project.deleted'
    FROM delivery_projects p WHERE p.deleted_at IS NOT NULL
  UNION ALL SELECT 'file',f.id,coalesce(e.client_id,f.client_id),f.name,f.deleted_at,'file.deleted'
    FROM attachments f LEFT JOIN engagements e ON e.id=f.engagement_id WHERE f.deleted_at IS NOT NULL
  UNION ALL SELECT 'connection',n.node_key,n.client_id,
      CASE WHEN n.company<>'' AND coalesce(nullif(n.contact_name,''),n.person)<>''
        THEN n.company || ' · ' || coalesce(nullif(n.contact_name,''),n.person)
        ELSE n.company || coalesce(nullif(n.contact_name,''),n.person) END,n.removed_at,'connection.removed'
    FROM client_connections n WHERE n.removed_at IS NOT NULL`;
const pageSize = 50;

export function recentlyDeleted(store, actor, { q, type, offset = 0 } = {}) {
  requireAdmin(actor);
  const filters = [], params = [];
  if (type) { filters.push('g.kind=?'); params.push(type); }
  if (q) {
    const like = '%' + q.toLowerCase().replace(/[\\%_]/g, c => '\\' + c) + '%';
    filters.push("(lower(g.name) LIKE ? ESCAPE '\\' OR (g.kind<>'client' AND lower(coalesce(c.name,'')) LIKE ? ESCAPE '\\'))");
    params.push(like, like);
  }
  const from = `FROM (${hiddenRecords}) g LEFT JOIN clients c ON c.id=g.client_id ${filters.length ? 'WHERE ' + filters.join(' AND ') : ''}`;
  const total = Number(store.get(`SELECT count(*) n ${from}`, ...params).n);
  // The newest matching entry is the delete in force. A connection's key is only unique within its client.
  const rows = store.all(`SELECT g.kind,g.entity_id,g.name,g.deleted_at,c.name client_name,c.deleted_at client_deleted_at,
      (SELECT max(a.seq) FROM audit_log a WHERE a.action=g.action AND a.entity_id=g.entity_id
        AND (g.kind<>'connection' OR a.client_id=g.client_id)) seq
    ${from} ORDER BY g.deleted_at DESC,g.kind,g.entity_id LIMIT ? OFFSET ?`, ...params, pageSize, offset);
  const items = rows.map(row => {
    const owned = row.kind !== 'client';
    return { kind: row.kind, seq: row.seq ?? null, name: row.name, client_name: owned ? row.client_name || '' : '', deleted_at: row.deleted_at,
      deleted_by: row.seq ? store.get('SELECT actor FROM audit_log WHERE seq=?', row.seq).actor : '',
      blocked: owned && row.client_deleted_at ? `Restore ${row.client_name} first` : '' };
  });
  return { items, total, next: offset + rows.length < total ? offset + rows.length : null };
}
