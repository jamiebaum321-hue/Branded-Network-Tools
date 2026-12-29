// Click outside a popup, side panel or ••• menu to close it, as well as with its X.
// A popup with a form someone has typed into does NOT close on an outside click: it shows a short
// "unsaved changes" note instead, so typing is never lost by a stray click. The X, Cancel and Escape still close it.
// The browser's Back and Forward buttons follow the same rule.

// Typing in these never counts as unsaved work: field searches and filter/sort choices that haven't been applied.
const notWork = '[data-field-search], input[type="search"], [data-combo-input], form[data-form="list-filters"] *, form[data-form="list-sort"] *';
// Dropdown menus built from <details> (folds and sections stay open until their own summary is clicked).
const menus = 'details.project-menu[open], details.workspace-switch[open], details.map-filter[open]';

const outside = (el, event) => {
  const r = el.getBoundingClientRect();
  return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
};

export const hasUnsaved = dialog => Boolean(dialog.querySelector('form[data-unsaved]'));

function warn(dialog) {
  let note = dialog.querySelector('.unsaved-note');
  if (!note) {
    note = document.createElement('p');
    note.className = 'unsaved-note';
    note.setAttribute('role', 'status');
    note.textContent = 'You have unsaved changes. Save them, or close with X to discard.';
    const head = dialog.querySelector('.dialog-head, .drawer-head');
    if (head) head.after(note); else dialog.prepend(note);
  }
  clearTimeout(note._timer);
  note.hidden = false;
  note._timer = setTimeout(() => { note.hidden = true; }, 4000);
  dialog.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }],
    { duration: 220, easing: 'ease-in-out' });
}

// Each page in the browser's history gets a number, so when Back or Forward is refused we know which way to return.
let here = history.state?.at ?? 0;
export const numbered = (state, replace) => ({ ...state, at: replace ? here : ++here });

export function guardBack(leave) {
  history.replaceState({ ...history.state, at: here }, '');
  let returning = false;
  const unsavedPopup = () => [...document.querySelectorAll('dialog[open]')].find(hasUnsaved);
  window.addEventListener('popstate', () => {
    if (returning) { returning = false; return; }
    const at = history.state?.at, popup = unsavedPopup();
    if (popup && at !== here) {
      returning = true;
      history.go(at === undefined ? 1 : here - at);
      warn(popup);
      return;
    }
    // An address with a #section, followed by the browser itself, has no number yet.
    if (at === undefined) history.replaceState(numbered(history.state), '');
    else here = at;
    leave();
  });
  // Reloading, closing the tab or going back to another website: only the browser itself can ask.
  window.addEventListener('beforeunload', event => { if (unsavedPopup()) event.preventDefault(); });
}

export function outsideClose() {
  // Remember forms inside popups that someone has changed. The mark lives on the form, so a new popup starts clean.
  const mark = event => {
    const form = event.target.closest?.('dialog form');
    if (form && !event.target.matches(notWork)) form.dataset.unsaved = '1';
  };
  document.addEventListener('input', mark);
  document.addEventListener('change', mark);

  // A click only counts as outside when it also started outside, so dragging to select text in a field and
  // letting go over the shaded area doesn't close anything.
  let pressed = null;
  document.addEventListener('pointerdown', event => {
    pressed = event.target instanceof HTMLDialogElement && event.target.open && outside(event.target, event) ? event.target : null;
  }, true);

  document.addEventListener('click', event => {
    const target = event.target;

    // 1) Popups and side drawers (<dialog>): a click on the shaded backdrop has the dialog itself as its target.
    if (target instanceof HTMLDialogElement && target.open && target === pressed && outside(target, event)) {
      pressed = null;
      event.stopImmediatePropagation();
      if (hasUnsaved(target)) warn(target);
      else target.close();
      return;
    }
    pressed = null;

    // 2) ••• and dropdown menus, including those inside a popup or side panel.
    for (const menu of document.querySelectorAll(menus)) if (!menu.contains(target)) menu.open = false;
    if (document.querySelector('dialog[open]')) return;

    // 3) The Introductions side panel (not a dialog): close it unless the click was on something that does its own thing,
    //    like another person's row, so that click still opens that person.
    const panel = document.querySelector('.intro-panel');
    if (panel && !panel.contains(target) && !target.closest('a, button, input, select, textarea, label, summary, [data-action], [role="option"]')) {
      panel.querySelector('.intro-close')?.click();
    }
  }, true);
}
