import { guides } from './tutorial-content.mjs';

export function createTutorials(api) {
  const root = document.querySelector('#tutorial-help');
  const panel = root.querySelector('#tutorial-panel');
  // The page header has its own "?". The corner one only shows on pages with no header, such as sign-in and public forms.
  const launchers = () => [...document.querySelectorAll('[data-tour="replay"]')];
  const expanded = open => launchers().forEach(el => el.setAttribute('aria-expanded', String(open)));
  const next = root.querySelector('[data-tour="next"]');
  const seen = new Set();
  const syncing = new Set();
  const synced = new Set();
  let guideId, identity, index = 0, target, inline = false;

  function clearTarget() {
    target?.classList.remove('tutorial-target');
    target = null;
  }

  function close(focus = false) {
    clearTarget();
    panel.hidden = true;
    inline = false;
    panel.classList.remove('tutorial-inline');
    if (panel.parentElement !== root) root.prepend(panel);
    root.removeAttribute('data-placement');
    expanded(false);
    if (focus) launchers().find(el => el.getClientRects().length)?.focus({ preventScroll: true });
  }

  function place() {
    root.removeAttribute('data-placement');
    if (!target || panel.hidden || inline) return;
    const at = target.getBoundingClientRect(), box = panel.getBoundingClientRect();
    if (at.left < box.right && at.right > box.left && at.top < box.bottom && at.bottom > box.top
      && at.top > box.height + 24) root.dataset.placement = 'top';
  }

  function draw(scroll = false) {
    clearTarget();
    const guide = guides[guideId], step = guide.steps[index];
    panel.classList.toggle('tutorial-inline', inline);
    if (inline) {
      const main = document.querySelector('#main');
      const heading = main.querySelector('.bluehero, .page-head, .heading');
      if (heading && heading.nextElementSibling !== panel) heading.after(panel);
      else if (!heading && !main.contains(panel)) main.prepend(panel);
    } else if (panel.parentElement !== root) root.prepend(panel);
    const selectors = Array.isArray(step.target) ? step.target : [step.target];
    for (const selector of selectors) {
      target = [...document.querySelectorAll(selector)].find(el => el.getClientRects().length && (el.checkVisibility?.() ?? true));
      if (target) break;
    }
    if (target) {
      target.classList.add('tutorial-target');
      const rect = target.getBoundingClientRect();
      if (scroll && (rect.bottom < 70 || rect.top > innerHeight - 70)) target.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
    panel.hidden = false;
    expanded(true);
    panel.querySelector('#tutorial-name').textContent = guide.name;
    panel.querySelector('#tutorial-count').textContent = 'Step ' + (index + 1) + ' of ' + guide.steps.length;
    panel.querySelector('#tutorial-title').textContent = step.title;
    panel.querySelector('#tutorial-text').textContent = step.body;
    panel.querySelector('[data-tour="back"]').hidden = index === 0;
    next.textContent = index === guide.steps.length - 1 ? 'Done' : 'Next';
    panel.querySelector('#tutorial-steps').innerHTML = guide.steps.map((_, n) => '<i' + (n <= index ? ' class="done"' : '') + '></i>').join('');
    place();
  }

  function visit(id, user) {
    if (!id) {
      close();
      guideId = null;
      root.hidden = true;
      return;
    }
    const who = user?.id || 'visitor';
    const key = 'branded-tutorial-v1/' + who + '/' + id;
    const onAccount = Boolean(user?.tutorials_seen?.includes(id));
    let already = onAccount || seen.has(key);
    try { already ||= localStorage.getItem(key) === '1'; } catch { /* Private browsing may disable storage. */ }
    const changed = guideId !== id || identity !== who;
    guideId = id;
    identity = who;
    root.hidden = false;
    if (changed) {
      close();
      index = 0;
      if (!already) { inline = true; draw(); }
    } else if (!panel.hidden) draw();
    seen.add(key);
    try { localStorage.setItem(key, '1'); } catch { /* Keep it in memory for this visit. */ }
    if (user && !onAccount && !synced.has(key) && !syncing.has(key)) {
      syncing.add(key);
      void api('/api/profile/tutorials/' + id, 'POST').then(() => synced.add(key)).catch(() => {}).finally(() => syncing.delete(key));
    }
  }

  function control(event) {
    const action = event.target.closest('[data-tour]')?.dataset.tour;
    if (action === 'replay') {
      inline = false;
      index = 0;
      draw(true);
      next.focus({ preventScroll: true });
    } else if (action === 'skip' || (action === 'next' && index + 1 === guides[guideId].steps.length)) close(true);
    else if (action === 'next' || action === 'back') {
      inline = false;
      index += action === 'next' ? 1 : -1;
      draw(true);
      (action === 'next' || index === 0 ? next : panel.querySelector('[data-tour="back"]')).focus({ preventScroll: true });
    }
  }
  // The header is drawn again on every page, so listen on the document for its button.
  document.addEventListener('click', event => { if (event.target.closest('[data-tour="replay"]')) control(event); });
  panel.addEventListener('click', control);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden && !document.querySelector('dialog[open]')) close(root.contains(document.activeElement) || panel.contains(document.activeElement));
  });
  document.addEventListener('pointerdown', event => {
    if (!inline && !panel.hidden && !root.contains(event.target) && !event.target.closest('[data-tour="replay"]')) close();
  });
  window.addEventListener('resize', place);
  return { visit };
}
