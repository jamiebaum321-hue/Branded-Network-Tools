import { weeklyActivity } from './weekly-activity.mjs';

// "Looks done" hints: activity suggests a milestone is finished, but a person still confirms it.
// Nothing here changes a milestone; it only explains why the box might be done.
const followSteps = ['follow_1', 'follow_2', 'follow_3', 'follow_4', 'follow_5'];
const weeklySteps = ['weekly_intros', 'weekly_social', 'weekly_press'];

export function milestoneHints(s, ids, { week, month, zone }) {
  const hints = new Map(ids.map(id => [id, {}]));
  if (!ids.length) return hints;
  const localDay = at => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
  const label = day => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
  // Follow-ups count once per day, so a burst of follow-ups on one day fills one box, not five.
  const followups = s.all(`SELECT e.client_id,e.occurred_at FROM connection_events e JOIN client_connections n ON n.client_id=e.client_id AND n.node_key=e.node_key
    WHERE e.kind='followup' AND e.client_id IN (SELECT value FROM json_each(?)) ORDER BY e.occurred_at,e.id`, JSON.stringify(ids));
  const days = new Map(ids.map(id => [id, new Set()]));
  for (const f of followups) days.get(f.client_id).add(localDay(f.occurred_at));
  for (const [id, set] of days) {
    const list = [...set];
    list.slice(0, followSteps.length).forEach((day, i) => { hints.get(id)[followSteps[i]] = { day, why: 'Follow-up logged ' + label(day) }; });
    const inMonth = list.filter(day => day.startsWith(month)).at(-1);
    if (inMonth) hints.get(id).monthly = { day: inMonth, why: 'Follow-up logged ' + label(inMonth) };
  }
  // Intake form sent: the client opening the link (or sending the intake back) shows it reached them, even if no email was logged.
  const intakes = s.all(`SELECT f.client_id,min(coalesce(f.opened_at,sub.submitted_at)) at FROM form_links f LEFT JOIN submissions sub ON sub.id=f.submission_id
    WHERE (f.opened_at IS NOT NULL OR f.submission_id IS NOT NULL) AND f.client_id IN (SELECT value FROM json_each(?)) GROUP BY f.client_id`, JSON.stringify(ids));
  for (const r of intakes) if (r.at) {
    const day = localDay(r.at);
    hints.get(r.client_id).intake_sent = { day, why: 'Client opened the intake link ' + label(day) };
  }
  if (week) {
    const end = new Date(Date.parse(week + 'T12:00:00Z') + 6 * 86400000).toISOString().slice(0, 10);
    for (const [id, activity] of weeklyActivity(s, ids, week, end, zone)) {
      for (const step of weeklySteps) {
        const n = activity[step].length;
        if (n) hints.get(id)[step] = { why: n + (n === 1 ? ' item' : ' items') + ' recorded this week' };
      }
    }
  }
  return hints;
}
