// Settings > Recently deleted: one list of deleted clients, projects, files and map connections, each with Restore.
import { btn, emptyState, field, formatDate, h, initials, select } from './ui.mjs';

const kinds = { client: 'Client', project: 'Project', file: 'File', connection: 'Map connection' };

export function deletedRows(rows, zone) {
  return rows.map(row => {
    const actor = row.deleted_by === 'claude' ? 'Claude' : row.deleted_by;
    return `<tr><td data-label="Name"><span class="audit-name">${h(row.name)}</span>${row.client_name ? `<span class="audit-sub">${h(row.client_name)}</span>` : ''}</td>
      <td data-label="Type">${kinds[row.kind]}</td>
      <td data-label="Deleted by">${actor ? `<span class="audit-who"><span class="audit-avatar" aria-hidden="true">${h(initials(actor))}</span>${h(actor)}</span>` : '—'}</td>
      <td data-label="Deleted on">${h(formatDate(row.deleted_at, zone, { year: 'numeric' }))}<span class="audit-sub">${h(formatDate(row.deleted_at, zone, { month: undefined, day: undefined, hour: 'numeric', minute: '2-digit' }))}</span></td>
      <td>${row.blocked ? `<small class="deleted-blocked">${h(row.blocked)}</small>` : row.seq === null ? '' : btn('Restore', { action: 'deleted-restore',
        data: `data-seq="${h(row.seq)}" data-name="${h(row.name)}" aria-label="Restore ${h(row.name)}"` })}</td></tr>`;
  }).join('');
}

export function deletedPage(data, query, zone) {
  const filtered = Boolean(query.get('q') || query.get('type'));
  const none = filtered
    ? `<div class="empty"><strong>No matching deleted items.</strong><p><a class="button" href="/admin?tab=deleted">Clear filters</a></p></div>`
    : emptyState('Nothing has been deleted.', 'Deleted clients, projects, files and map connections will show here.');
  return `<div class="settings-head"><div><h2>Recently deleted</h2><p>Deleted items are kept until you restore them.</p></div></div><div class="deleted-items"><form class="client-search list-toolbar" data-form="list-search" data-live-search role="search">
      ${field('Search', 'q', query.get('q'), { type: 'search', placeholder: 'Name or client', max: 120, glyph: 'search' })}
      ${select('Type', 'type', Object.entries(kinds).map(([id, name]) => ({ id, name })), query.get('type'), 'All types')}
      <p class="deleted-count" role="status">${data.total} ${data.total === 1 ? 'item' : 'items'}</p></form>
    <section class="panel flush audit-panel" aria-label="Recently deleted">${data.items.length ? `<table class="audit-table deleted-table"><thead><tr><th scope="col">Name</th><th scope="col">Type</th>
      <th scope="col">Deleted by</th><th scope="col">Deleted on</th><th scope="col"><span class="visually-hidden">Restore</span></th></tr></thead>
      <tbody id="deleted-list">${deletedRows(data.items, zone)}</tbody></table>` : none}
      ${data.next === null ? '' : `<div class="pagination">${btn('Load more', { action: 'more-deleted', endGlyph: 'down', data: `data-next="${h(data.next)}"` })}</div>`}</section></div>`;
}

export function deletedItems({ api, render, notify }) {
  return { actions: {
    'deleted-restore': async button => {
      const at = [...document.querySelectorAll('[data-action="deleted-restore"]')].indexOf(button);
      await api('/api/admin/audit/' + encodeURIComponent(button.dataset.seq) + '/restore', 'POST', {});
      notify(button.dataset.name + ' restored. It’s back where it was.');
      await render();
      // Keep keyboard users in the list: the next Restore button, or the search box once the list is empty.
      const left = document.querySelectorAll('[data-action="deleted-restore"]');
      (left[Math.min(at, left.length - 1)] || document.querySelector('.deleted-items [name="q"]'))?.focus();
    },
  } };
}
