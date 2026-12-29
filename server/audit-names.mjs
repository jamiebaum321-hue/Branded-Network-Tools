// The name each audit log row shows. Search uses the same expression, so it finds exactly what people see.
// Names are read when the log is opened and never copied into it. Only short titles are used: never note text,
// email text, answers or research, so those rows show who or what they are about.
const own = (column, table) => `SELECT ${column} FROM ${table} WHERE id=audit_log.entity_id`;
const nameQueries = {
  client: own('name', 'clients'), attachment: own('name', 'attachments'), user: own('name', 'users'),
  delivery_project: own('name', 'delivery_projects'), sales_stage: own('name', 'solution_sales_stages'),
  engagement: own('title', 'engagements'), work_item: own('title', 'work_items'),
  card: own('company', 'cards'), suggestion: own('company', 'suggestions'), client_note: own('company', 'client_notes'),
  activity: 'SELECT c.company FROM activity a JOIN cards c ON c.id=a.card_id WHERE a.id=audit_log.entity_id',
  draft: 'SELECT c.company FROM drafts d JOIN cards c ON c.id=d.card_id WHERE d.id=audit_log.entity_id',
  report: 'SELECT e.title FROM report_versions r JOIN engagements e ON e.id=r.engagement_id WHERE r.id=audit_log.entity_id',
  pitch: own('subject', 'guest_pitches'), dispatch: own('subject', 'dispatches'),
  inquiry_source: own('label', 'inquiry_sources'), mcp_token: own('label', 'mcp_tokens'), claude_connection: own('label', 'claude_connections'),
  // Milestone changes on a client's project board are saved under the client; the milestone itself is in the details.
  project: "SELECT name FROM delivery_stages WHERE id=json_extract(audit_log.details,'$.step')",
  // These two are only unique within their client.
  connection: 'SELECT company FROM client_connections n WHERE n.client_id=audit_log.client_id AND n.node_key=audit_log.entity_id',
  client_person: "SELECT p.first_name || ' ' || p.last_name FROM client_people p WHERE p.client_id=audit_log.client_id AND p.person_key=audit_log.entity_id",
  mcp_tool: "SELECT replace(json_extract(audit_log.details,'$.tool'),'_',' ')",
};
const live = `CASE entity ${Object.entries(nameQueries).map(([kind, query]) => `WHEN '${kind}' THEN (SELECT CAST((${query}) AS TEXT))`).join(' ')} END`;
// A record that is gone for good, or never had a name, falls back to what the entry kept, then to its type.
const kept = ['name', 'company', 'person', 'label', 'subject'].map(key => `NULLIF(json_extract(audit_log.details,'$.${key}'),'')`).join(',');
export const recordName = `COALESCE(NULLIF(TRIM(${live}),''),${kept},'')`;
export const clientName = `COALESCE(CASE WHEN entity<>'client' THEN (SELECT name FROM clients WHERE id=audit_log.client_id) END,'')`;
export const shownName = `COALESCE(NULLIF(${recordName},''),replace(entity,'_',' '))`;
