// Search and actions menu: the "Search or jump to…" box in the top bar, or Cmd-K / Ctrl-K on any page.
// It offers only what the app already has: its own actions (run through the same data-action handlers as the
// page buttons), the pages in the side menu, and search over introductions, clients and deals the person can see.
import { engagementPath } from './addresses.mjs';
import { h, icon, pathId } from './ui.mjs';

const limit = 6;
const has = (text, q) => text.toLowerCase().includes(q);
// Marks the first match of the query inside already-escaped text.
const mark = (text, q) => {
  const at = q ? text.toLowerCase().indexOf(q) : -1;
  return at < 0 ? h(text) : h(text.slice(0, at)) + '<mark>' + h(text.slice(at, at + q.length)) + '</mark>' + h(text.slice(at + q.length));
};

// Pure: what the menu lists for a query. Exported for tests.
export function commandItems({ q = '', actions = [], pages = [], intros = [], clients = [], deals = [] }) {
  q = q.trim().toLowerCase();
  const groups = [];
  const add = (title, items) => { if (items.length) groups.push({ title, items: items.slice(0, limit) }); };
  add('Actions', actions.filter(a => !q || has(a.label, q)));
  add('Go to', pages.filter(p => !q || has(p.label, q)));
  if (q) {
    add('Introductions', intros.filter(i => has([i.person, i.company, i.client].join(' '), q)).map(i => ({ glyph: 'team', label: i.person || i.company,
      sub: [i.person && i.company, 'for ' + i.client].filter(Boolean).join(' · '), href: '/overview?open=' + encodeURIComponent(i.client_id + '~' + i.key) })));
    add('Clients', clients.filter(c => has(c.name, q)).map(c => ({ glyph: 'building', label: c.name, href: '/clients/' + pathId(c.id) })));
    add('Deals', deals.filter(d => has([d.company, d.title].join(' '), q)).map(d => ({ glyph: 'board', label: d.company, sub: d.title, href: engagementPath('solutions', d.id) })));
  }
  return groups;
}

export function commandMenu({ api, navigate, getUser }) {
  const box = document.createElement('dialog');
  box.id = 'command';
  box.className = 'command';
  box.setAttribute('aria-label', 'Search and actions');
  box.innerHTML = `<label class="command-input">${icon('search')}<input type="text" placeholder="Search people, clients, deals or type an action" aria-label="Search people, clients, deals or actions"
    role="combobox" aria-expanded="true" aria-controls="command-list" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></label>
    <div class="command-list" id="command-list" role="listbox"></div>
    <footer><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>Esc</kbd> close</span></footer>`;
  document.body.append(box);
  const input = box.querySelector('input'), list = box.querySelector('.command-list');
  let data = { intros: [], clients: [], deals: [] }, loaded = 0, flat = [], active = 0, clientTimer;

  // The menu's own actions and pages come from what this person can already see in the side menu.
  const actions = () => {
    const solutions = Boolean(document.querySelector('.main-nav a[href="/overview"]'));
    return [
      ...(solutions ? [{ glyph: 'plus', label: 'Add introduction', action: 'intro-add' }, { glyph: 'plus', label: 'New engagement', action: 'ws-new' }] : []),
      ...(solutions && getUser()?.role === 'admin' ? [{ glyph: 'plus', label: 'Add client', action: 'add-client' }] : []),
    ];
  };
  const pages = () => [...document.querySelectorAll('.main-nav a')].map(a => ({ glyph: 'arrow', label: a.textContent.trim(), href: a.getAttribute('href') }));

  // Introductions and deals load once per open (they are small); clients are searched on the server as you type.
  const optional = path => api(path).catch(() => null);
  async function load() {
    if (Date.now() - loaded < 30000) return;
    loaded = Date.now();
    const [intros, board] = await Promise.all([optional('/api/introductions'), optional('/api/workspaces/solutions')]);
    data = { ...data, intros: intros?.intros || [], deals: board?.deals || [] };
    draw();
  }
  async function findClients(q) {
    clearTimeout(clientTimer);
    if (!q.trim()) { data.clients = []; return; }
    clientTimer = setTimeout(async () => {
      const found = await optional('/api/clients?limit=' + limit + '&q=' + encodeURIComponent(q.trim()));
      if (input.value === q) { data.clients = found?.items || []; draw(); }
    }, 150);
  }

  function draw() {
    const q = input.value.trim().toLowerCase();
    const groups = commandItems({ q, actions: actions(), pages: pages(), ...data });
    flat = groups.flatMap(g => g.items);
    active = Math.min(active, Math.max(flat.length - 1, 0));
    let n = 0;
    list.innerHTML = groups.length ? groups.map(g => `<h4>${h(g.title)}</h4><ul>${g.items.map(item => { const i = n++;
      return `<li id="command-${i}" role="option" data-index="${i}"${i === active ? ' class="on" aria-selected="true"' : ''}>${icon(item.glyph)}<span><b>${mark(item.label, q)}</b>${item.sub ? `<small>${mark(item.sub, q)}</small>` : ''}</span><kbd>↵</kbd></li>`; }).join('')}</ul>`).join('')
      : `<p class="command-empty">No matches for “${h(input.value.trim())}”.</p>`;
    input.setAttribute('aria-activedescendant', flat.length ? 'command-' + active : '');
  }
  function move(step) {
    if (!flat.length) return;
    active = (active + step + flat.length) % flat.length;
    list.querySelectorAll('li').forEach(li => { const on = Number(li.dataset.index) === active; li.classList.toggle('on', on); on ? li.setAttribute('aria-selected', 'true') : li.removeAttribute('aria-selected'); });
    input.setAttribute('aria-activedescendant', 'command-' + active);
    list.querySelector('li.on')?.scrollIntoView({ block: 'nearest' });
  }
  function run(item) {
    if (!item) return;
    box.close();
    if (item.href) return navigate(item.href);
    // Runs the action through the page's normal button handler, so it behaves exactly like the button on the page.
    const button = document.createElement('button');
    button.type = 'button';
    button.hidden = true;
    button.dataset.action = item.action;
    document.body.append(button);
    button.click();
    button.remove();
  }

  function open() {
    if (!getUser() || box.open) return;
    input.value = '';
    active = 0;
    data.clients = [];
    draw();
    box.showModal();
    input.focus();
    void load();
  }

  input.addEventListener('input', () => { active = 0; draw(); void findClients(input.value); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); run(flat[active]); }
  });
  list.addEventListener('mousemove', e => { const li = e.target.closest('li[data-index]'); if (li && Number(li.dataset.index) !== active) move(Number(li.dataset.index) - active); });
  list.addEventListener('click', e => { const li = e.target.closest('li[data-index]'); if (li) run(flat[Number(li.dataset.index)]); });
  // A click on the dimmed area around the menu closes it.
  box.addEventListener('click', e => { if (e.target === box) box.close(); });
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (box.open) box.close(); else if (!document.querySelector('#dialog[open]')) open();
    }
  });
  document.addEventListener('click', e => { if (e.target.closest('[data-command-open]')) open(); });
  return { open };
}
