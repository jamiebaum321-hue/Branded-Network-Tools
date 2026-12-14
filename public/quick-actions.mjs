// Right-click menus, and the client and map actions they open.
import { btn, field, formatDate, h, hidden, icon, pathId } from './ui.mjs';
import { clientForm } from './views.mjs';

const glyphs = {
  trash: '<path d="M4 7h16M9 7V4h6v3m-9 0 1 13h8l1-13m-7 4v5m4-5v5"/>',
  dots: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5"/>',
};
export const glyph = name => `<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name]}</svg>`;
const form = (name, id, body) => `<form class="stack" data-form="${name}" data-id="${h(id)}">${body}</form>`;
const data = values => Object.entries(values).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => `data-${key}="${h(value)}"`).join(' ');

let menu = null;
export function closeMenu() { menu?.remove(); menu = null; }

// items: [{label, action, glyph, danger, data:{...}}]. Each item is a button the page's action handler runs.
export function openMenu(items, x, y, label) {
  closeMenu();
  menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', label);
  menu.innerHTML = items.map(item => `<button type="button" role="menuitem" class="${item.danger ? 'danger' : ''}" data-action="${h(item.action)}" ${data(item.data || {})}>
    ${glyphs[item.glyph] ? glyph(item.glyph) : icon(item.glyph)}<span>${h(item.label)}</span></button>`).join('');
  document.body.append(menu);
  const box = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - box.height - 8)) + 'px';
  menu.querySelector('button').focus({ preventScroll: true });
}

export function quickActions({ api, navigate, render, showDialog, notify, getUser, getContext, getZone }) {
  const close = () => document.querySelector('#dialog').close();
  const mine = owner => getUser()?.role === 'admin' || owner === getUser()?.id;
  const menus = {
    client: el => [
      { label: 'Open client', action: 'client-open', glyph: 'arrow', data: { id: el.dataset.id } },
      ...(mine(el.dataset.owner) ? [
        { label: 'Edit client', action: 'client-quick-edit', glyph: 'edit', data: { id: el.dataset.id } },
        { label: 'Delete client', action: 'client-delete', glyph: 'trash', danger: true, data: { id: el.dataset.id, name: el.dataset.name } },
      ] : []),
    ],
    connection: el => [
      { label: 'Edit connection', action: 'sol-connection', glyph: 'edit', data: { key: el.dataset.key } },
      { label: 'Log activity', action: 'intro-log', glyph: 'plus', data: { key: el.dataset.key } },
      { label: 'Delete from map', action: 'connection-remove', glyph: 'trash', danger: true, data: { key: el.dataset.key, name: el.dataset.name } },
    ],
  };
  const show = (el, x, y) => {
    const items = menus[el.dataset.menu]?.(el);
    if (items?.length) openMenu(items, x, y, 'Actions for ' + (el.dataset.name || 'this item'));
    return Boolean(items?.length);
  };
  document.addEventListener('contextmenu', event => {
    const el = event.target.closest('[data-menu]');
    if (el && !event.shiftKey && show(el, event.clientX, event.clientY)) event.preventDefault();
  });
  // Registered after the page's own click handler, so a chosen item runs before the menu goes away.
  document.addEventListener('click', event => { if (menu && !event.target.closest('[data-action="item-menu"]')) closeMenu(); });
  document.addEventListener('keydown', event => {
    if (!menu) return;
    const items = [...menu.querySelectorAll('button')], index = items.indexOf(document.activeElement);
    if (event.key === 'Escape') closeMenu();
    else if (event.key === 'ArrowDown') items[(index + 1) % items.length].focus();
    else if (event.key === 'ArrowUp') items[(index - 1 + items.length) % items.length].focus();
    else return;
    event.preventDefault();
  });
  for (const type of ['scroll', 'resize']) window.addEventListener(type, closeMenu, { passive: true, capture: true });
  window.addEventListener('popstate', closeMenu);

  async function loadDeleted(holder) {
    const { items } = await api('/api/admin/deleted-clients');
    holder.innerHTML = items.length ? items.map(row => `<div class="deleted-row"><div><strong>${h(row.name)}</strong>
      <small>Deleted ${h(formatDate(row.deleted_at, getZone(), { year: 'numeric' }))} · ${h(row.owner_name)}</small></div>
      <button type="button" class="button" data-action="client-restore" data-id="${h(row.id)}">${glyph('restore')}Restore</button></div>`).join('')
      : '<p class="quiet">No deleted clients.</p>';
  }
  document.addEventListener('toggle', event => {
    const section = event.target;
    if (section.matches?.('details[data-deleted-clients]') && section.open) loadDeleted(section.querySelector('.deleted-list')).catch(error => notify(error.message));
  }, true);

  const actions = {
    // The ⋯ button on a card opens the same menu as a right-click, for touch screens and keyboards.
    'item-menu': button => {
      const el = button.closest('[data-menu]') ?? button.parentElement.querySelector('[data-menu]');
      const box = button.getBoundingClientRect();
      if (el) show(el, box.left, box.bottom + 4);
    },
    'client-open': button => navigate('/clients/' + pathId(button.dataset.id)),
    'client-quick-edit': async button => {
      const [info, context] = await Promise.all([api('/api/clients/' + pathId(button.dataset.id)), getContext()]);
      if (getUser().role === 'admin') return showDialog('Edit client', clientForm(context, info), { glyph: 'building' });
      showDialog('Edit client', form('client-rename', info.client.id, field('Client name', 'name', info.client.name, { required: true, max: 180 })
        + '<p class="quiet">An admin can change the owner and who has access.</p>' + btn('Save client', { kind: 'primary', type: 'submit' })), { glyph: 'building' });
    },
    'client-delete': button => showDialog('Delete client', form('client-delete', button.dataset.id, hidden('name', button.dataset.name)
      + `<div class="delete-warning"><strong>Delete ${h(button.dataset.name)}?</strong>
        <p>This removes the client from the Client Portal, the pipeline and every project board, and turns off their intake link. Use it for a client created by mistake.</p>
        <p>Their records are kept, so an admin can restore the client from Recently deleted on the Client Portal.</p></div>`
      + field('Type DELETE to confirm', 'confirm', '', { required: true, max: 10, autocomplete: 'off', placeholder: 'DELETE' })
      + `<div class="actions">${btn('Delete client', { kind: 'danger', type: 'submit' })}${btn('Cancel', { action: 'close-dialog' })}</div>`), { glyph: 'building' }),
    'client-restore': async button => {
      const { id } = await api('/api/admin/deleted-clients/' + pathId(button.dataset.id) + '/restore', 'POST');
      notify('Client restored.');
      navigate('/clients/' + pathId(id));
    },
    'connection-remove': button => showDialog('Delete from map', form('connection-remove', button.dataset.key,
      `<div class="delete-warning"><strong>Delete ${h(button.dataset.name)} from this map?</strong>
        <p>It also leaves the introduction and follow-up boards. Its history is kept, and adding the same name again brings it back.</p></div>
      <div class="actions">${btn('Delete from map', { kind: 'danger', type: 'submit' })}${btn('Cancel', { action: 'close-dialog' })}</div>`), { glyph: 'network' }),
  };
  const forms = {
    async 'client-rename'(f, values) {
      await api('/api/clients/' + pathId(f.dataset.id), 'PATCH', { name: values.get('name') });
      close(); await render(); notify('Client saved.');
    },
    async 'client-delete'(f, values) {
      if (String(values.get('confirm')).trim() !== 'DELETE') throw new Error('Type DELETE in capital letters to confirm.');
      await api('/api/clients/' + pathId(f.dataset.id), 'DELETE', { confirm: 'DELETE' });
      close();
      if (location.pathname.startsWith('/clients/' + f.dataset.id)) navigate('/clients', { replace: true }); else await render();
      notify(values.get('name') + ' deleted.');
    },
    async 'connection-remove'(f) {
      await api('/api/clients/' + pathId(location.pathname.split('/')[2]) + '/connections', 'DELETE', { key: f.dataset.id });
      close(); await render(); notify('Removed from the map.');
    },
  };
  return { actions, forms };
}
