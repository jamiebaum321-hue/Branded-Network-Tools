// One date style for weekly updates on screen, in exports and in email: "Dec 7 – Dec 13, 2026".
export function weekRange(start, end) {
  const day = (value, year) => new Date(value + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !/^\d{4}-\d{2}-\d{2}$/.test(end || '')) return `${start} to ${end}`;
  return start.slice(0, 4) === end.slice(0, 4) ? `${day(start)} – ${day(end, true)}` : `${day(start, true)} – ${day(end, true)}`;
}
// The heading line used at the top of the text version (email body and saved drafts).
export const weeklyTitle = (client) => 'Weekly update · ' + client;
