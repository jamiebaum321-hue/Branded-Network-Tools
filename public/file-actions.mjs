// Client Portal files: ⋯ (or right-click) menu with Rename and Delete, and Recently deleted with Restore.
// Admins restore in Settings > Recently deleted; the list under the files is for everyone else, who can't open Settings.
// Delete only hides a file. Agreement and submitted intake files ask for DELETE to be typed first.
import { btn, field, formatDate, h, pathId } from './ui.mjs';
import { closeMenu, openMenu } from './map-actions.mjs';

const form = (name, id, body) => `<form class="stack" data-form="${name}" data-id="${h(id)}">${body}</form>`;

export function fileActions({ api, render, showDialog, notify, getUser, getZone }) {
  const close = () => document.querySelector('#dialog').close();
  const admin = () => getUser()?.role === 'admin';
  const items = el => [
    { label: 'Rename', action: 'file-rename', glyph: 'edit', data: { id: el.dataset.id, name: el.dataset.name } },
    { label: 'Delete', action: 'file-delete', glyph: 'trash', danger: true, data: { id: el.dataset.id, name: el.dataset.name } },
  ];
  const show = (el, x, y) => openMenu(items(el), x, y, 'Actions for ' + el.dataset.name);

  document.addEventListener('contextmenu', event => {
    const el = event.target.closest('[data-menu="file"]');
    if (!el || event.shiftKey) return;
    event.preventDefault();
    show(el, event.clientX, event.clientY);
  });

  async function loadDeleted(holder, clientId) {
    const { items: rows } = await api('/api/clients/' + pathId(clientId) + '/deleted-files');
    holder.innerHTML = rows.length ? rows.map(row => `<div class="deleted-row"><div><strong>${h(row.name)}</strong>
      <small>Deleted ${h(formatDate(row.deleted_at, getZone(), { year: 'numeric' }))}${row.deleted_by ? ' · ' + h(row.deleted_by) : ''}</small></div>
      ${btn('Restore', { action: 'file-restore', glyph: 'history', data: `data-id="${h(row.id)}"` })}</div>`).join('')
      : '<p class="quiet">No deleted files.</p>';
  }
  document.addEventListener('toggle', event => {
    const section = event.target;
    if (section.matches?.('details[data-deleted-files]') && section.open)
      loadDeleted(section.querySelector('.deleted-list'), section.dataset.client).catch(error => notify(error.message));
  }, true);

  const actions = {
    'file-menu': button => {
      const el = button.closest('[data-menu="file"]'), box = button.getBoundingClientRect();
      if (el) show(el, box.left, box.bottom + 4);
    },
    'file-rename': button => {
      closeMenu();
      const name = button.dataset.name, dot = name.lastIndexOf('.'), ext = dot > 0 ? name.slice(dot) : '';
      showDialog('Rename file', form('file-rename', button.dataset.id,
        field('File name', 'name', name, { required: true, max: 180, autocomplete: 'off', hint: ext ? `The ${ext} ending stays the same.` : '' })
        + `<div class="actions">${btn('Save name', { kind: 'primary', type: 'submit' })}${btn('Cancel', { action: 'close-dialog' })}</div>`), { glyph: 'edit' });
    },
    'file-delete': async button => {
      closeMenu();
      const f = await api('/api/files/' + pathId(button.dataset.id) + '/usage');
      const why = f.purpose === 'agreement'
        ? '<p>This is the signed agreement on file. Accounting emails attach it, and the deal needs one to count as signed. If it is the wrong file, upload the right one too.</p>'
        : f.intake ? '<p>The client sent this with their intake form, so it is part of their submission history.</p>' : '';
      if (f.blocked) return showDialog("Can't delete this agreement yet", `<div class="stack"><div class="delete-warning"><strong>${h(f.name)} can't be deleted right now.</strong>
        <p>An accounting email for this deal is waiting to send, and this is the only agreement it would attach.</p>
        <p>To swap it, upload the right agreement first, then delete this one.</p></div>
        <div class="actions">${btn('OK', { kind: 'primary', action: 'close-dialog' })}</div></div>`, { glyph: 'trash' });
      const queued = f.queued_accounting
        ? `<p class="delete-alert"><strong>An accounting email for this deal is still waiting to send.</strong> It will attach the other agreement on file instead of this one.</p>` : '';
      showDialog('Delete file', form('file-delete', f.id, `<input type="hidden" name="name" value="${h(f.name)}">`
        + `<div class="delete-warning"><strong>Delete ${h(f.name)}?</strong>${why}${queued}
          <p>You can restore it from ${admin() ? 'Settings, under Recently deleted' : 'Recently deleted under the file list'}.</p></div>`
        + (f.protected ? field('Type DELETE to confirm', 'confirm', '', { required: true, max: 10, autocomplete: 'off', placeholder: 'DELETE' }) : '')
        + `<div class="actions">${btn('Delete file', { kind: 'danger', type: 'submit' })}${btn('Cancel', { action: 'close-dialog' })}</div>`), { glyph: 'trash' });
    },
    'file-restore': async button => {
      const { name } = await api('/api/files/' + pathId(button.dataset.id) + '/restore', 'POST');
      await render();
      notify(name + ' restored.');
    },
  };
  const forms = {
    async 'file-rename'(f, values) {
      const { name } = await api('/api/files/' + pathId(f.dataset.id), 'PATCH', { name: String(values.get('name')) });
      close(); await render(); notify('Renamed to ' + name + '.');
    },
    async 'file-delete'(f, values) {
      const confirm = values.has('confirm') ? String(values.get('confirm')).trim() : undefined;
      if (confirm !== undefined && confirm !== 'DELETE') throw new Error('Type DELETE in capital letters to confirm.');
      await api('/api/files/' + pathId(f.dataset.id), 'DELETE', confirm === undefined ? {} : { confirm });
      close(); await render();
      notify(values.get('name') + ` deleted. Restore it from ${admin() ? 'Settings, under ' : ''}Recently deleted.`);
    },
  };
  return { actions, forms };
}
