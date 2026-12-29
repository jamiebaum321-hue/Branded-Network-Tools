// Client Portal: right-click (or ⋯) menu on a client card, quick edit and delete with a typed DELETE.
// Admins restore deleted clients in Settings > Recently deleted (deleted-items.mjs).
// Adapted from the client menu proposed in PR #1. It shares the menu with the Introduction map.
import { btn, field, h, hidden, pathId } from './ui.mjs';
import { clientForm } from './views.mjs';
import { closeMenu, openMenu } from './map-actions.mjs';

const form = (name, id, body) => `<form class="stack" data-form="${name}" data-id="${h(id)}">${body}</form>`;

export function clientActions({ api, navigate, render, showDialog, notify, getUser, getContext }) {
  const close = () => document.querySelector('#dialog').close();
  // Edit and delete are for the client's owner and admins. Everyone else only sees Open client.
  const mine = owner => getUser()?.role === 'admin' || owner === getUser()?.id;
  const items = el => [
    // On the client's own page there is nothing to open.
    ...(el.matches('button') ? [] : [{ label: 'Open client', action: 'client-open', glyph: 'arrow', data: { id: el.dataset.id } }]),
    ...(mine(el.dataset.owner) ? [
      { label: 'Edit client', action: 'client-quick-edit', glyph: 'edit', data: { id: el.dataset.id } },
      { label: 'Delete client', action: 'client-delete', glyph: 'trash', danger: true, data: { id: el.dataset.id, name: el.dataset.name } },
    ] : []),
  ];
  const show = (el, x, y) => openMenu(items(el), x, y, 'Actions for ' + (el.dataset.name || 'this client'));

  document.addEventListener('contextmenu', event => {
    const el = event.target.closest('[data-menu="client"]');
    // Shift + right-click keeps the browser's own menu.
    if (!el || event.shiftKey) return;
    event.preventDefault();
    show(el, event.clientX, event.clientY);
  });

  const actions = {
    // The ⋯ button on a card opens the same menu as a right-click, for touch screens and keyboards.
    'client-menu': button => {
      const el = button.parentElement.querySelector('[data-menu="client"]'), box = button.getBoundingClientRect();
      if (el) show(el, box.left, box.bottom + 4);
    },
    'client-open': button => { closeMenu(); navigate('/clients/' + pathId(button.dataset.id)); },
    'client-quick-edit': async button => {
      const [info, context] = await Promise.all([api('/api/clients/' + pathId(button.dataset.id)), getContext()]);
      if (getUser().role === 'admin') return showDialog('Edit client', clientForm(context, info), { glyph: 'building' });
      showDialog('Edit client', form('client-rename', info.client.id, field('Client name', 'name', info.client.name, { required: true, max: 180 })
        + '<p class="quiet">An admin can change the owner and who has access.</p>' + btn('Save client', { kind: 'primary', type: 'submit' })), { glyph: 'building' });
    },
    'client-delete': button => showDialog('Delete client', form('client-delete', button.dataset.id, hidden('name', button.dataset.name)
      + `<div class="delete-warning"><strong>Delete ${h(button.dataset.name)}?</strong>
        <p>This removes the client from the Client Portal, the pipeline and every project board, and turns off their intake link. Use it for a client created by mistake.</p>
        <p>Their records are kept, so an admin can restore the client from Settings, under Recently deleted.</p></div>`
      + field('Type DELETE to confirm', 'confirm', '', { required: true, max: 10, autocomplete: 'off', placeholder: 'DELETE' })
      + `<div class="actions">${btn('Delete client', { kind: 'danger', type: 'submit' })}${btn('Cancel', { action: 'close-dialog' })}</div>`), { glyph: 'building' }),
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
  };
  return { actions, forms };
}
