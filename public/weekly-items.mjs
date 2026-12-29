import { weekRange } from './week-range.mjs';
import { healthStates, introKinds, milestoneStates, relationshipStages } from './solution-model.mjs';

// Weekly update items arrive as one line of " · "-separated parts, e.g.
// "2026-12-18 · BrightFork Burgers · Morgan Ellis · Introduction email sent · Due 2026-12-20".
// For the on-screen preview only, split them so the date, the name and any status read at a glance.
// The email and PDF keep the original line.
const tones = {};
const tag = (tone, labels) => labels.forEach((l) => { if (l) tones[l] = tone; });
tag('', [milestoneStates.pending, relationshipStages.identified, relationshipStages.closed]);
tag('blue', [milestoneStates.working, relationshipStages.contacted, relationshipStages.introduced, introKinds.sent, introKinds.followup, introKinds.opened, healthStates.yellow, 'Email sent']);
tag('amber', [milestoneStates.waiting, relationshipStages.planning, relationshipStages.followup, introKinds.scheduled]);
tag('green', [milestoneStates.done, introKinds.reply, introKinds.meeting, healthStates.green]);
tag('red', [healthStates.red, introKinds.missed]);

const isoDay = /^\d{4}-\d{2}-\d{2}$/;
// "2026-12-20" -> "Dec 20". Day strings carry no time, so read them at noon UTC to avoid shifting a day.
export const shortDay = (day) => isoDay.test(day)
  ? new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : day;

// "Dec 28 – Jan 3". Weeks that don't touch the current year keep theirs.
export const shortRange = (start, end, year = String(new Date().getFullYear())) =>
  [start, end].some((d) => String(d).startsWith(year)) ? shortDay(start) + ' – ' + shortDay(end) : weekRange(start, end);

export function itemParts(text) {
  let parts = String(text).split(' · ');
  const date = parts.length > 1 && isoDay.test(parts[0]) ? parts.shift() : '';
  const last = parts.at(-1) || '';
  const due = parts.length > 1 && /^Due \d{4}-\d{2}-\d{2}$/.test(last) ? (parts.pop(), last.slice(4)) : '';
  const tags = [];
  if (parts.length > 1) parts = parts.filter((p, i) => i === 0 || !(p in tones) || (tags.push({ label: p, tone: tones[p] }), false));
  return { date, title: parts[0] || '', rest: parts.slice(1), tags, due };
}

// The saved email body: a title, a date line, then blocks of "Heading\n• item\n• item" or "Heading\nNo items recorded."
export function bodySections(body) {
  const blocks = String(body || '').split(/\n\n/).slice(2);
  return blocks.map((b) => {
    const [title, ...lines] = b.split('\n'), items = [];
    // A line without a bullet continues the item above it (notes can span lines).
    for (const l of lines) {
      if (l.startsWith('• ')) items.push(l.slice(2));
      else if (items.length && l !== 'No items recorded.') items[items.length - 1] += '\n' + l;
    }
    return { title, items };
  }).filter((s) => s.title);
}
