// Introduction map: right-click menus on connections, delete from map, and zoom.
// The menu is adapted from the client and map menus proposed in PR #1.
import { btn, h, icon } from './ui.mjs';
import { mapZoom, toggleBranch, zoomSteps } from './solution-ui.mjs';

let menu = null;
export function closeMenu() { menu?.remove(); menu = null; }

const data = values => Object.entries(values).filter(([, value]) => value).map(([key, value]) => `data-${key}="${h(value)}"`).join(' ');

// items: [{label, action, glyph, danger, data:{...}}]. Each item is a button that the page's own click handler runs.
export function openMenu(items, x, y, label) {
  closeMenu();
  menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', label);
  menu.innerHTML = items.map(item => `<button type="button" role="menuitem" class="${item.danger ? 'danger' : ''}" data-action="${h(item.action)}" ${data(item.data || {})}>
    ${icon(item.glyph)}<span>${h(item.label)}</span></button>`).join('');
  document.body.append(menu);
  const box = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - box.height - 8)) + 'px';
  menu.querySelector('button').focus({ preventScroll: true });
}

const connectionMenu = el => [
  { label: 'Edit connection', action: 'sol-connection', glyph: 'edit', data: { key: el.dataset.key } },
  { label: 'Log activity', action: 'intro-log', glyph: 'plus', data: { key: el.dataset.key } },
  ...(el.dataset.canDelete ? [{ label: 'Delete from map', action: 'connection-remove', glyph: 'trash', danger: true, data: { key: el.dataset.key, name: el.dataset.name } }] : []),
];
const show = (el, x, y) => openMenu(connectionMenu(el), x, y, 'Actions for ' + (el.dataset.name || 'this connection'));

function setZoom(value) {
  sessionStorage.setItem('map-zoom', String(value));
  const canvas = document.querySelector('.map-canvas');
  if (canvas) canvas.dataset.zoom = String(value);
  const level = document.querySelector('.map-zoom-level');
  if (level) level.textContent = Math.round(value * 100) + '%';
}
const stepZoom = step => {
  const index = zoomSteps.indexOf(mapZoom());
  setZoom(step === 0 ? 1 : zoomSteps[Math.max(0, Math.min(zoomSteps.length - 1, index + step))]);
};

export function mapActions({ api, render, showDialog, notify }) {
  document.addEventListener('contextmenu', event => {
    const el = event.target.closest('[data-menu="connection"]');
    // Shift + right-click keeps the browser's own menu.
    if (!el || event.shiftKey) return;
    event.preventDefault();
    show(el, event.clientX, event.clientY);
  });
  // Registered after the page's own click handler, so a chosen item runs before the menu goes away.
  document.addEventListener('click', event => { if (menu && !event.target.closest('[data-action="map-item-menu"], [data-action="client-menu"], [data-action="file-menu"]')) closeMenu(); });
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
  // Ctrl + scroll, or a trackpad pinch, zooms the map rather than the whole page.
  let wheelAt = 0;
  document.addEventListener('wheel', event => {
    if (!event.ctrlKey || !event.target.closest('.map-viewport')) return;
    event.preventDefault();
    if (event.timeStamp - wheelAt < 120) return;
    wheelAt = event.timeStamp;
    stepZoom(event.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  const actions = {
    // The ⋯ button opens the same menu as a right-click, for touch screens and keyboards.
    'map-item-menu': button => {
      const el = button.parentElement.querySelector('[data-menu]'), box = button.getBoundingClientRect();
      if (el) show(el, box.left, box.bottom + 4);
    },
    'map-branch-more': toggleBranch,
    'map-zoom': button => stepZoom(Number(button.dataset.step)),
    'connection-remove': button => showDialog('Delete from map', `<form class="stack" data-form="connection-remove" data-id="${h(button.dataset.key)}">
      <div class="delete-warning"><strong>Delete ${h(button.dataset.name)} from this map?</strong>
        <p>It also leaves the introduction and follow-up boards. Its history is kept, and adding the same name again brings it back.</p></div>
      <div class="actions">${btn('Delete from map', { kind: 'danger', type: 'submit' })}${btn('Cancel', { action: 'close-dialog' })}</div></form>`, { glyph: 'network' }),
  };
  const forms = {
    async 'connection-remove'(form) {
      await api('/api/clients/' + location.pathname.split('/')[2] + '/connections', 'DELETE', { key: form.dataset.id });
      document.querySelector('#dialog').close();
      await render();
      notify('Removed from the map.');
    },
  };
  return { actions, forms };
}
