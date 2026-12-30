// Page addresses that changed. Old bookmarks, emails and saved links keep working: they are rewritten to the new address.
export const pipelinesPath = '/solutions/pipelines';
export const engagementPath = (line, id = '') => (line === 'solutions' ? pipelinesPath : '/work/' + line) + (id ? '/' + encodeURIComponent(id) : '');
const moved = [[/^\/introductions$/, '/overview'], [/^\/admin$/, '/settings'], [/^\/work\/solutions(?=\/|$)/, pipelinesPath], [/^\/solutions$/, pipelinesPath]];
export function currentAddress(path) {
  for (const [old, now] of moved) if (old.test(path)) return path.replace(old, now);
  return path;
}
