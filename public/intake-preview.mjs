// Preview inside the "Send client intake form" popup: the email and every page of the form, view-only.
// It is drawn in the browser from the client's name, so opening it never calls the server: no form link is created or
// opened, no draft is saved, no onboarding step moves and nothing is sent.
import { brandedEmail, intakeDraft, intakeMessage } from './email-brand.mjs';
import { sections } from './intake-fields.mjs';
import { h, icon } from './ui.mjs';
import { intakePage } from './views.mjs';
import { intakeAssets } from './workspace.mjs';

export const intakePreview = () => `<section class="intake-preview" aria-label="Preview">
  <div class="intake-preview-bar"><div role="group" aria-label="Choose a preview"><button type="button" data-view="email" aria-pressed="true">Email</button><button type="button" data-view="form" aria-pressed="false">Intake form</button></div>
  <span>${icon('eye')}Preview only. Nothing is sent or saved.</span></div>
  <div class="intake-preview-nav" hidden><button type="button" data-step="-1">Back</button><span role="status"></span><button type="button" data-step="1">Next page</button></div>
  <div class="intake-preview-box" tabindex="0" role="region"></div></section>`;

// The site blocks inline styles in pages. The email relies on them, so they are applied one by one from script,
// inside a shadow root that keeps the site's own styles out of the email.
function drawEmail(host, html) {
  const root = host.attachShadow({ mode: 'open' }), page = new DOMParser().parseFromString(html, 'text/html');
  const sheet = new CSSStyleSheet();
  sheet.replaceSync([...page.querySelectorAll('style')].map(style => style.textContent).join('\n'));
  root.adoptedStyleSheets = [sheet];
  for (const node of page.body.children) root.append(document.importNode(node, true));
  for (const node of root.querySelectorAll('[style]')) node.style.cssText = node.getAttribute('style');
  // The real link is made when the email is sent, so the one shown here goes nowhere.
  for (const anchor of root.querySelectorAll('a')) anchor.removeAttribute('href');
}

export function wireIntakePreview(root, { company, ready, recipient }) {
  const box = root.querySelector('.intake-preview-box'), nav = root.querySelector('.intake-preview-nav');
  const [back, next] = nav.querySelectorAll('button');
  let step = 0;
  const showRecipient = () => { const to = box.querySelector('[data-to]'); if (to) to.textContent = recipient.value.trim() || 'Add a recipient above'; };
  const draw = view => {
    root.querySelectorAll('[data-view]').forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.view === view)));
    nav.hidden = view !== 'form';
    box.setAttribute('aria-label', view === 'form' ? 'Intake form preview' : 'Email preview');
    if (view === 'form') {
      const info = { client_name: company, files: [] };
      // inert: the fields and buttons look real but cannot be clicked, typed in or submitted.
      box.innerHTML = `<div class="intake-preview-form" inert>${intakePage(info, 'preview', step, { company })}${intakeAssets(info, 'preview')}</div>`;
      nav.querySelector('span').textContent = `Page ${step + 1} of ${sections.length}`;
      back.disabled = step === 0;
      next.disabled = step === sections.length - 1;
    } else {
      const link = location.origin + '/onboard/private-link-added-when-sent';
      const { subject, body } = ready ? intakeMessage(company) : intakeDraft(company, link);
      box.innerHTML = `<dl class="intake-preview-meta"><dt>To</dt><dd data-to></dd><dt>Subject</dt><dd>${h(subject)}</dd></dl>${ready ? '<div data-email></div>' : `<pre>${h(body)}</pre>`}`;
      if (ready) drawEmail(box.querySelector('[data-email]'), brandedEmail({ kind: 'client_intake', subject, body }, location.origin, link).html);
      showRecipient();
    }
    box.scrollTop = 0;
  };
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button?.dataset.view) draw(button.dataset.view);
    else if (button?.dataset.step) { step = Math.min(sections.length - 1, Math.max(0, step + Number(button.dataset.step))); draw('form'); }
  });
  recipient.addEventListener('input', showRecipient);
  draw('email');
}
