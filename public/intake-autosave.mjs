// Saves the client intake as it is typed, in the same server draft the Save draft button uses. Nothing is kept in the
// client's browser. Each save says which draft it started from, so two people on one link don't overwrite each other.
import { h, btn, pathId } from './ui.mjs';
import { sections } from './intake-fields.mjs';

const pause = 2000, gap = 8000, retry = 10000; // The gap keeps steady typing under the server's limit on form writes.
const labels = Object.fromEntries(sections.flatMap(section => section.fields).map(field => [field.key, field.label]));

// An empty field, a missing one and a blank row all count as "no answer".
const plain = value => Array.isArray(value)
  ? value.map(row => Object.entries(row).filter(([, item]) => String(item ?? '').trim()).map(([key, item]) => [key, String(item).trim()]).sort()).filter(row => row.length)
  : String(value ?? '').trim();
const text = value => { const result = plain(value); return result.length ? JSON.stringify(result) : ''; };
const same = (a, b) => text(a) === text(b);
const sameDraft = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => text(a[key]).toLowerCase() === text(b[key]).toLowerCase());

const preview = value => {
  const answer = plain(value);
  if (Array.isArray(answer)) return answer.length ? answer.length + (answer.length === 1 ? ' entry' : ' entries') + ', starting with ' + answer[0].map(([, item]) => item).join(', ').slice(0, 80) : 'empty';
  return answer ? (answer.length > 160 ? answer.slice(0, 160) + '…' : answer) : 'empty';
};

// Take the other person's changes, except where this person changed the same answer or has it on screen: those are theirs to decide.
export function mergeDraft({ base, mine, theirs, visible }) {
  const answers = { ...mine }, conflicts = [];
  for (const key of new Set([...Object.keys(base), ...Object.keys(theirs)])) {
    if (same(theirs[key], base[key]) || same(theirs[key], mine[key])) continue;
    if (visible.includes(key) || !same(mine[key], base[key])) conflicts.push(key);
    else if (theirs[key] === undefined) delete answers[key];
    else answers[key] = theirs[key];
  }
  return { answers, conflicts };
}

export function intakeAutosave({ api, getWizard, read, redraw }) {
  let timer, lastSave = 0, queue = Promise.resolve();
  const currentForm = () => document.querySelector('#main form[data-form="intake"]');
  const unsaved = w => Boolean(w && !w.info.submitted && w.edits !== w.savedEdits);
  const say = (message, state = '') => {
    const line = currentForm()?.querySelector('.save-state');
    if (line && line.textContent !== message) line.textContent = message;
    if (line) line.dataset.state = state;
  };

  function start(key, info) {
    // The base is a copy, because reading the form changes the answers in place.
    return { key, info, answers: info.draft, step: 0, base: structuredClone(info.draft), version: info.draft_version, edits: 0, savedEdits: 0, sent: null, conflict: null };
  }

  // Half-typed emails and links would make the server refuse the whole draft, so leave those out until they are finished.
  function sendable(w, form) {
    const answers = { ...w.answers }, unfinished = [];
    for (const input of form?.elements ?? []) {
      if (!input.name || !input.validity || input.validity.valid || input.validity.valueMissing) continue;
      unfinished.push(input.getAttribute('aria-label'));
      const [, key, index, child] = input.name.split('|');
      if (key) answers[key] = answers[key].map((row, at) => at === Number(index) ? { ...row, [child]: '' } : row);
      else if (w.base[input.name] === undefined) delete answers[input.name];
      else answers[input.name] = w.base[input.name];
    }
    return { answers, unfinished };
  }

  function askWhich(w) {
    const box = currentForm()?.querySelector('.save-conflict');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = `<p><strong>Someone else changed the same answers.</strong> Theirs are:</p>
      <ul>${w.conflict.keys.map(key => `<li>${h(labels[key] ?? key)}: ${h(preview(w.conflict.theirs[key]))}</li>`).join('')}</ul>
      <div class="actions">${btn('Use their answers', { action: 'intake-theirs' })}${btn('Keep my answers', { action: 'intake-mine' })}</div>`;
    say('Not saved yet. Choose which answers to keep.', 'waiting');
  }

  // Sends the draft (or the final answers). On a clash it merges and tries again, or stops and asks.
  async function send(w, how) {
    if (w.conflict) { askWhich(w); throw new Error('Choose which answers to keep first.'); }
    for (let attempt = 0; attempt < 4; attempt++) {
      const form = currentForm();
      if (form) read(form);
      const edits = w.edits, { answers, unfinished } = how === 'submit' ? { answers: w.answers, unfinished: [] } : sendable(w, form);
      const previous = w.sent;
      w.sent = structuredClone(answers);
      try {
        const result = await api(`/api/onboard/${pathId(w.key)}/${how}?base=${pathId(w.version)}`, 'POST', answers);
        w.sent = null;
        if (how === 'draft') { w.base = result.draft; w.version = result.draft_version; }
        if (!unfinished.length) w.savedEdits = edits;
        return unfinished;
      } catch (error) {
        const theirs = error.details?.draft;
        if (error.code !== 409 || !theirs) {
          if (error.code) { w.sent = previous; throw error; }
          throw new Error('Not saved. Check your connection and try again.', { cause: error });
        }
        // An earlier save of ours can arrive even when its reply is lost. That is not someone else's change.
        const ours = previous && sameDraft(theirs, previous);
        w.sent = null;
        if (form?.isConnected) read(form);
        const merged = ours ? { answers: w.answers, conflicts: [] }
          : mergeDraft({ base: w.base, mine: w.answers, theirs, visible: sections[w.step].fields.map(field => field.key) });
        if (merged.conflicts.length) {
          w.conflict = { keys: merged.conflicts, answers: merged.answers, theirs, version: error.details.draft_version };
          askWhich(w);
          throw new Error('Someone else changed this form. Choose which answers to keep.');
        }
        w.answers = merged.answers; w.base = theirs; w.version = error.details.draft_version;
      }
    }
    throw new Error('This form is being changed by someone else. Try again in a moment.');
  }

  // One request at a time, so a slow save can't land after a newer one.
  const save = (w, how = 'draft') => {
    clearTimeout(timer);
    const run = queue.then(async () => { lastSave = Date.now(); return send(w, how); });
    queue = run.catch(() => {});
    return run;
  };

  async function auto() {
    const w = getWizard();
    if (!unsaved(w) || w.conflict) return;
    try {
      const unfinished = await save(w);
      if (getWizard() !== w) return;
      if (unfinished.length) say(`Not saved yet: finish ${unfinished.join(', ')}.`, 'waiting');
      else if (unsaved(w)) schedule(pause);
      else say('Saved', 'saved');
    } catch (error) {
      if (getWizard() !== w || w.conflict) return;
      const refused = error.code >= 400 && error.code < 500 && error.code !== 429;
      say(refused ? `Not saved yet. ${error.message}` : 'Not saved yet. We’ll keep trying.', 'waiting');
      if (!refused) schedule(retry);
    }
  }

  function schedule(wait) {
    clearTimeout(timer);
    timer = setTimeout(auto, Math.max(wait, lastSave + gap - Date.now()));
  }

  function touched() {
    const w = getWizard();
    if (!w) return;
    w.edits++;
    if (w.conflict) return;
    say('Not saved yet', 'waiting');
    schedule(pause);
  }

  function settle(keepMine) {
    const w = getWizard(), form = currentForm();
    if (!w?.conflict || !form) return;
    read(form);
    const { keys, answers, theirs, version } = w.conflict;
    // Answers typed while the question was on screen still count.
    const next = { ...answers, ...Object.fromEntries(sections[w.step].fields.map(field => [field.key, w.answers[field.key]])) };
    if (!keepMine) for (const key of keys) next[key] = theirs[key];
    Object.assign(w, { answers: next, base: theirs, version, conflict: null });
    w.edits++;
    redraw(w);
    say('Not saved yet', 'waiting');
    schedule(0);
  }

  document.addEventListener('input', event => { if (event.target.closest('#main form[data-form="intake"]')) touched(); });
  window.addEventListener('beforeunload', event => { if (unsaved(getWizard())) event.preventDefault(); });
  window.addEventListener('online', () => { if (unsaved(getWizard())) schedule(0); });
  // Phones can close a page in the background without asking, so save as soon as it is hidden.
  document.addEventListener('visibilitychange', () => { if (document.hidden) void auto(); });
  return { start, save, touched, saved: () => say('Saved', 'saved'), actions: { 'intake-theirs': () => settle(false), 'intake-mine': () => settle(true) } };
}
