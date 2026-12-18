import { AppError, audit, clientFor, clientScope } from './store.mjs';
import { engagementScope } from './engagements.mjs';
import { int, object, str } from './validation.mjs';
import { sections } from '../public/intake-fields.mjs';

// Build SQL only from the built-in intake definition, never from a caller's field names.
const intakeSources = sections.flatMap(section => section.fields)
  .filter(field => field.rows?.some(child => child.key === 'notes'))
  .map(field => `SELECT client_id,id,submitted_at,'${field.key}' category,json_extract(answers,'$.${field.key}') entries FROM submissions`)
  .join(' UNION ALL ');

// A campaign may have no Solutions client. Use its own membership predicate for work and sales notes.
export const searchNotes = {
  description: 'Search or browse notes across visible clients, introductions, people, milestones, cards, sales and work. Omit q for all. Follow next_offset.',
  schema: object({ q: str(400), client_id: str(80), limit: int(1, 100), offset: int(0, 1000000) }, []),
  run(s, a, { client_id, q = '', limit = 30, offset = 0 }) {
    if (client_id) clientFor(s, a, client_id);
    const [clients, clientArgs] = clientScope(a, 'c.id');
    const [deals, dealArgs] = engagementScope(a);
    const items = s.all(`WITH intake AS (
        ${intakeSources}
        UNION ALL SELECT coalesce(e.client_id,f.client_id),f.id,f.created_at,f.purpose,l.rows
          FROM attachments f JOIN attachment_lists l ON l.file_id=f.id LEFT JOIN engagements e ON e.id=f.engagement_id
          WHERE (e.client_id IS NOT NULL OR f.submission_id IS NOT NULL) AND f.deleted_at IS NULL
      ), notes(client_id,source,record_id,context,body,author,noted_at) AS (
        SELECT client_id,'client',id,company||' '||person,body,author,created_at FROM client_notes
        UNION ALL SELECT i.client_id,'intake',i.id,i.category||' '||coalesce(json_extract(item.value,'$.company'),
            json_extract(item.value,'$.email'),json_extract(item.value,'$.first_name'),''),
            json_extract(item.value,'$.notes'),'',i.submitted_at FROM intake i CROSS JOIN json_each(i.entries) item
        UNION ALL SELECT r.client_id,'review',r.submission_id,json_extract(item.value,'$.section'),
            json_extract(item.value,'$.notes'),'',s.submitted_at FROM intake_reviews r JOIN submissions s ON s.id=r.submission_id
            CROSS JOIN json_each(r.checklist) item
        UNION ALL SELECT s.client_id,'research',s.id,s.company,r.research,'',s.created_at
            FROM suggestions s JOIN introduction_research r ON r.suggestion_id=s.id
        UNION ALL SELECT client_id,'milestone',step,period,notes,'',updated_at FROM project_steps
        UNION ALL SELECT client_id,'card',id,card_id,body,actor,occurred_at FROM activity WHERE kind='note'
        UNION ALL SELECT client_id,'introduction',id,node_key,notes,author,occurred_at FROM connection_events
        UNION ALL SELECT client_id,'internal',id,node_key,internal_notes,author,occurred_at FROM connection_events
        UNION ALL SELECT client_id,'person',person_key,first_name||' '||last_name,notes,'',NULL FROM client_people
        UNION ALL SELECT client_id,'connection',node_key,company||' '||person,notes,'',added_at
          FROM client_connections WHERE removed_at IS NULL
      ), visible_deals AS (
        SELECT e.*,c.name company FROM engagements e JOIN companies c ON c.id=e.company_id WHERE (${deals})
      ), visible AS (
        SELECT n.*,c.name company,'' engagement_id FROM notes n JOIN clients c ON c.id=n.client_id WHERE (${clients})
        UNION ALL SELECT e.client_id,'work',w.id,w.title,w.notes,w.actor,w.recorded_at,e.company,e.id
          FROM work_items w JOIN visible_deals e ON e.id=w.engagement_id
        UNION ALL SELECT e.client_id,'pipeline',e.id,e.title,json_extract(e.details,'$.pipeline_note'),'',e.updated_at,e.company,e.id
          FROM visible_deals e
      ) SELECT * FROM visible WHERE body<>'' ${client_id ? 'AND client_id=?' : ''}
        AND instr(lower(company||' '||context||' '||body||' '||author),lower(?))>0
        ORDER BY coalesce(noted_at,'') DESC,source,record_id,client_id,context,body LIMIT ? OFFSET ?`,
      ...dealArgs, ...clientArgs, ...(client_id ? [client_id] : []), q, limit + 1, offset);
    return { items: items.slice(0, limit), next_offset: items.length > limit ? offset + limit : null };
  },
};

export const editNote = {
  workspace: true, write: true, description: 'Correct an existing client note. Supply its exact previous body from search_notes to avoid overwriting someone else’s changes.',
  schema: object({ client_id: str(80), note_id: str(80), previous_body: str(8000), body: str(8000) }),
  run(s, a, d) {
    clientFor(s, a, d.client_id);
    return s.tx(() => {
      const changed = s.run('UPDATE client_notes SET body=? WHERE client_id=? AND id=? AND body=?',
        d.body, d.client_id, d.note_id, d.previous_body);
      if (!changed.changes) throw new AppError(409, 'Note unavailable or changed. Refresh the note first.');
      audit(s, a, 'client.note_edited', 'client_note', d.note_id, d.client_id);
      return { id: d.note_id, updated: true };
    });
  },
};
