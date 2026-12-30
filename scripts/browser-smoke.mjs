import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { configuration } from '../server/config.mjs';
import { openStore } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';
import { loadDemo } from '../server/demo.mjs';

const localRequire = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = localRequire('playwright-core'));
} catch {
  ({ chromium } = createRequire(process.execPath)('playwright'));
}
const store = openStore(':memory:'),
  config = configuration({ PDF_PYTHON: process.env.PDF_PYTHON }, { demo: true });
await loadDemo(store, config);
const server = createApp(store, config);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
config.origin = new URL('http://127.0.0.1:' + server.address().port);
let browser;
let activePage;
const failures = [];
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.BNT_SMOKE_CHROMIUM || undefined,
  });
  const staff = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await staff.newPage();
  activePage = page;
  page.setDefaultTimeout(10000);
  const watch = (p) => p.on('pageerror', (e) => failures.push(e.message));
  watch(page);
  const heading = (p, name) => p.getByRole('heading', { name, exact: true, level: 1 }).waitFor();
  const button = (p, name) => p.getByRole('button', { name, exact: true });
  const capture = async (p, name) => {
    if (process.env.BNT_SMOKE_SHOTS) {
      mkdirSync(process.env.BNT_SMOKE_SHOTS, { recursive: true });
      await p.screenshot({ path: join(process.env.BNT_SMOKE_SHOTS, name + '.png'), fullPage: true });
    }
  };
  const checkWidth = async (p) =>
    assert(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Page overflows at ' + p.url()
    );
  await page.goto(config.origin.href);
  const tutorial = page.getByRole('complementary', { name:'Page tutorial' });
  const replay = button(page, 'Replay page tutorial');
  await tutorial.getByText('Use your team email', {exact:true}).waitFor();
  await page.getByRole('link',{name:'Forgot password?'}).click();
  await heading(page,'Reset your password');
  await tutorial.getByText('Enter your account email',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Back to sign in'}).click();
  await heading(page,'Sign in');
  assert.equal(await tutorial.count(),0);
  await button(page, 'Sign in').click();
  await page.getByRole('heading',{name:/^Overview/,level:1}).waitFor();
  await tutorial.getByText('Start with Today',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Pipelines',exact:true}).click();
  await heading(page, 'Pipelines');
  await tutorial.getByText('Step 1 of 4',{exact:true}).waitFor();
  await button(tutorial,'Next').click();
  await tutorial.getByText('Move a deal forward',{exact:true}).waitFor();
  assert(await page.locator('.sales-board').evaluate(el=>el.classList.contains('tutorial-target')));
  await button(tutorial,'Back').click();
  await button(tutorial,'Next').click();
  await button(tutorial,'Next').click();
  await button(tutorial,'Next').click();
  await button(tutorial,'Done').click();
  assert.equal(await tutorial.count(),0);
  assert.deepEqual(await page.locator('.sales-board h2').allTextContents(),['Initial Contact','Engagement','Proposal Sent','Signed / Won','Lost']);
  assert(await page.locator('.card-top').first().isVisible());
  await page.evaluate(()=>document.fonts.ready);
  assert(await page.evaluate(()=>document.fonts.check('40px Anton')));
  await capture(page, 'pipelines-expanded');
  const firstCard=page.locator('.deal-card').first();
  assert(await firstCard.getByRole('button',{name:/^Add activity for /}).isVisible());
  assert.equal(await firstCard.locator('.card-icon').count(),5);
  const engagementColumn=page.locator('[data-ws-stage="first_engagement"]');
  await engagementColumn.getByRole('button',{name:'Collapse Engagement'}).click();
  await page.locator('[data-ws-stage="first_engagement"].is-folded').waitFor();
  assert((await engagementColumn.boundingBox()).width<70);
  await page.reload(); await page.locator('[data-ws-stage="first_engagement"].is-folded').waitFor();
  await engagementColumn.getByRole('button',{name:'Expand Engagement'}).click();
  await page.locator('[data-ws-stage="first_engagement"]:not(.is-folded) .deal-card').first().waitFor();
  // An empty stage closes by itself; opening it by hand is remembered.
  const lostColumn=page.locator('[data-ws-stage="dead"]');
  assert((await lostColumn.boundingBox()).width<70);
  await lostColumn.getByRole('button',{name:'Expand Lost'}).click();
  await page.locator('[data-ws-stage="dead"]:not(.is-folded)').waitFor();
  await page.reload(); await lostColumn.getByText('No engagements').waitFor();
  await lostColumn.getByRole('button',{name:'Collapse Lost'}).click();
  await page.locator('[data-ws-stage="dead"].is-folded').waitFor();
  await page.getByLabel('Select Cinder Hospitality').check();
  const bulkBar=page.getByRole('region',{name:'Selected engagements'});
  assert.equal(await bulkBar.locator('[data-bulk-count]').textContent(),'1 selected');
  await bulkBar.getByRole('button',{name:'Edit'}).click();
  const bulk=page.locator('#bulk-edit');
  await bulk.locator('summary',{hasText:'Follow-up date'}).click();
  await bulk.getByLabel('Follow-up date',{exact:true}).fill('2031-01-08');
  await button(bulk,'Apply changes').click();
  await page.locator('.deal-card').filter({hasText:'Cinder Hospitality'}).locator('time[datetime="2031-01-08"]').waitFor();
  assert(await bulkBar.isHidden());
  await page.locator('.deal-card').filter({hasText:'Cinder Hospitality'}).click({position:{x:12,y:90}});
  const preview=page.getByRole('dialog');
  await preview.getByRole('heading',{name:'Cinder Hospitality'}).waitFor();
  assert.equal(await preview.locator('.preview-money strong').first().textContent(),'$5,500.00');
  await preview.getByText('Worked out from the retainer').waitFor();
  await button(preview,'Notes & activity').click();
  const activity=page.locator('#activity-panel');
  await activity.getByRole('heading',{name:'Notes & activity'}).waitFor();
  await button(activity,'Add activity').click();
  await page.locator('#dialog').getByLabel('Action, introduction or outcome').fill('Shared operator shortlist');
  await button(page.locator('#dialog'),'Add activity').click();
  await activity.getByText('Shared operator shortlist').waitFor();
  await capture(page,'pipelines-activity-panel');
  await button(activity,'Close').click();
  // The name opens the same summary as the rest of the card.
  const kite=await page.locator('.deal-card').filter({hasText:'Kite Kitchen'}).locator('strong').first().boundingBox();
  await page.mouse.click(kite.x+kite.width/2,kite.y+kite.height/2);
  await preview.getByRole('heading',{name:'Kite Kitchen'}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('switch',{name:'Compact cards'}).click(); await page.locator('.compact-cards').waitFor();
  assert(!await page.locator('.card-top').first().isVisible());
  assert(await page.locator('.deal-card').evaluateAll(cards=>cards.every(card=>card.getBoundingClientRect().height<=75)));
  await page.getByText('Cinder Hospitality', { exact: true }).first().waitFor();
  await capture(page, 'solutions-desktop');
  await checkWidth(page);
await page.reload();
  await page.locator('.compact-cards').waitFor();
  assert.equal(await tutorial.count(),0);
  await replay.click();
  await tutorial.getByText('Step 1 of 4',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await tutorial.count(),0);
  assert.equal(await page.getByLabel('Jump to stage').count(),0);
  assert.equal(await page.getByRole('switch',{name:'Compact cards'}).getAttribute('aria-checked'),'true');
  assert.deepEqual(await page.locator('.stat-cards dt').allTextContents(),['Won','Lost','ARR','MRR','Pipeline']);
  await button(page,'Edit stages').click();
  await page.getByLabel('New stage name').fill('Contract review');
  await button(page.getByRole('dialog'),'Add stage').click();
  const editor=page.getByRole('dialog');
  const newChip=editor.locator('.stage-chip').filter({hasText:'Contract review'});
  await newChip.getByRole('button',{name:'Rename'}).click();
  await editor.getByLabel('Stage name').fill('Legal review');await button(editor,'Save name').click();
  const renamed=editor.locator('.stage-chip').filter({hasText:'Legal review'});
  const grip=renamed.getByRole('button',{name:'Reorder Legal review'});
  const before=await renamed.getAttribute('class');
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/stages/order')&&r.ok()),grip.dragTo(editor.locator('[data-stage-row="first_engagement"]'))]);
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/stages/order')&&r.ok()),grip.press('ArrowUp')]);
  assert.equal(await renamed.getAttribute('class'),before);
  assert.equal(await editor.locator('.stage-chip strong').first().textContent(),'Legal review');
  await capture(page,'stage-editor');await page.keyboard.press('Escape');
  const review=page.locator('.deal-column').filter({has:page.getByRole('heading',{name:'Legal review'})});
  await review.waitFor();
  await page.locator('.deal-card').filter({hasText:'Cinder Hospitality'}).dragTo(review);
  await review.getByText('Cinder Hospitality',{exact:true}).waitFor();
  await button(page,'Edit stages').click();
  await page.locator('.stage-chip').filter({hasText:'Legal review'}).getByRole('button',{name:'Delete'}).click();
  await page.getByLabel('Move engagements to').selectOption('first_engagement');
  await button(page.getByRole('dialog'),'Delete stage').click();
  await page.locator('[data-ws-stage="first_engagement"]').getByText('Cinder Hospitality',{exact:true}).waitFor();
  await button(page, 'New engagement').click();
  let dialog = page.getByRole('dialog');
  await button(dialog,'New client').click();
  await dialog.locator('input[name=company]').fill('Browser Pilot');
  await dialog.locator('input[name=contact]').fill('Devon Ray');
  await dialog.locator('[name=pipeline_note]').fill('Pilot timing confirmed.');
  await dialog.locator('summary').filter({ hasText: 'Commercial terms' }).click();
  await dialog.getByLabel('Monthly retainer (USD)').fill('1500.50');
  await dialog.locator('summary').filter({hasText:'SCA terms and fee schedule'}).click();
  await dialog.getByLabel('Months with a cash retainer').fill('3');
  await dialog.getByLabel('Renewal',{exact:true}).selectOption('conditional');
  await button(dialog,'Add fee rule').click();await dialog.getByLabel('Rate type').selectOption('order');
  await dialog.getByLabel('Rate',{exact:true}).fill('0.10');await dialog.getByLabel('Year or fee period').fill('First 24 months');
  await button(dialog, 'Create engagement').click();
  await heading(page, 'Browser Pilot');
  await page.getByText(/First 24 months · 0.1 USD per order/).waitFor();
  const path = new URL(page.url()).pathname;
  await page.getByRole('link',{name:'Client profile'}).click();await heading(page,'Browser Pilot');
  const originalClient=new URL(page.url()).pathname;
  await page.locator('.awaiting-intake').waitFor();
  await button(page,'New engagement').click();await dialog.getByLabel('Engagement name').fill('Pilot renewal');
  await button(dialog,'Create engagement').click();await heading(page,'Browser Pilot');
  await page.getByRole('link',{name:'Client profile'}).click();assert.equal(new URL(page.url()).pathname,originalClient);
  await page.getByRole('link',{name:'Agreement & billing',exact:true}).click();await page.getByRole('navigation',{name:'Client engagements'}).getByText('Pilot renewal').waitFor();
  await page.goto(new URL(path,config.origin).href);
  for (const [stage, label] of [
    ['first_engagement', 'Engagement'],
    ['agreement_sent', 'Proposal Sent'],
  ]) {
    await button(page, 'Move stage').click();
    await dialog.getByLabel('Stage', {exact:true}).selectOption(stage);
    await button(dialog, 'Save stage').click();
    await page.locator('.page-head .stage-pill').getByText(label, {exact:true}).waitFor();
  }
  const upload = page.locator('form[data-form="ws-file"]');
  await upload
    .locator('input[type=file]')
    .setInputFiles({
      name: 'pilot-sca.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\nPilot SCA'),
    });
  await button(upload, 'Upload file').click();
  await page.getByRole('link', { name: 'pilot-sca.pdf' }).waitFor();
  await button(page, 'Move stage').click();
  await dialog.getByLabel('Stage', { exact: true }).selectOption('signed');
  await button(dialog, 'Save stage').click();
  await page.getByRole('heading',{name:'Client intake',exact:true}).waitFor();
  await button(page,'Send client intake form').click();await dialog.getByLabel('Recipient email').waitFor();
  // Previewing the email and every form page must not call the server: opening a real link would mark it as opened.
  const previewCalls=[],track=r=>{if(new URL(r.url()).pathname.startsWith('/api/')) previewCalls.push(r.url());};
  page.on('request',track);
  const intakePreview=dialog.locator('.intake-preview');
  await dialog.getByLabel('Recipient email').fill('check@example.test');
  await intakePreview.getByText('check@example.test',{exact:true}).waitFor();
  await button(intakePreview,'Intake form').click();await intakePreview.getByText('Page 1 of 9',{exact:true}).waitFor();
  for(let i=2;i<=9;i++) {await button(intakePreview.locator('.intake-preview-nav'),'Next page').click();await intakePreview.getByText('Page '+i+' of 9',{exact:true}).waitFor();}
  await intakePreview.getByText('Logos and supporting files',{exact:true}).waitFor();await capture(page,'intake-preview-form');
  page.off('request',track);assert.deepEqual(previewCalls,[]);
  // This page was opened directly, so Back leaves the app: the browser asks first, and staying keeps the typing.
  const popupPage=page.url(),asked=page.waitForEvent('dialog');await page.evaluate(()=>{setTimeout(()=>history.back());});
  const question=await asked;assert.equal(question.type(),'beforeunload');await question.dismiss();
  assert.equal(page.url(),popupPage);assert.equal(await dialog.getByLabel('Recipient email',{exact:true}).inputValue(),'check@example.test');
  // Inside the app, Back keeps a popup with typing in it, and works again once the popup is closed.
  const guarded=await page.context().newPage(),popup=guarded.locator('#dialog');guarded.setDefaultTimeout(10000);
  await guarded.goto(new URL('/projects',config.origin).href);await guarded.getByRole('link',{name:'Client Portal'}).first().click();
  await button(guarded,'Add client').click();await popup.getByLabel('Client name').fill('Half typed');
  await guarded.evaluate(()=>history.back());await popup.locator('.unsaved-note').waitFor();await guarded.waitForURL('**/clients');
  assert.equal(await popup.getByLabel('Client name').inputValue(),'Half typed');
  await button(popup,'Close').click();await guarded.evaluate(()=>history.back());await guarded.waitForURL('**/projects');await guarded.close();
  await button(dialog,'Open email draft').waitFor();await page.keyboard.press('Escape');
  const clientId=new URL(page.url()).pathname.split('/').at(-1);
  const [generated] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/form-link') && r.request().method() === 'POST'),
    button(page, 'Copy link').click(),
  ]);
  const onboarding = new URL((await generated.json()).path, config.origin).href;
  const guest = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const client = await guest.newPage();
  watch(client);
  client.setDefaultTimeout(10000);
  activePage = client;
  await client.goto(onboarding);
  await heading(client, 'Welcome to Branded Hospitality Solutions!');
  await checkWidth(client);
  await client.getByLabel('Primary contact name').fill('Alex Person');
  await client.getByLabel('Primary contact email').fill('alex@example.test');
  await client.getByLabel('Who is your ideal customer?').fill('Multi-location restaurant operators.');
  // Typed answers save on their own, so a reload keeps them.
  await client.locator('.save-state[data-state=saved]').waitFor(); await client.reload();
  await client.getByLabel('Primary contact name').waitFor();
  assert.equal(await client.getByLabel('Primary contact name').inputValue(),'Alex Person');
  const intakeUpload = client.locator('form[data-form="ws-intake-file"]');
  await intakeUpload
    .locator('input[type=file]')
    .setInputFiles({
      name: 'existing-presentation.pptx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('company,segment\nBlue House,QSR'),
    });
  await button(intakeUpload, 'Upload file').click();
  await client
    .locator('#intake-files')
    .getByText(/existing-presentation.pptx/)
    .waitFor();
// A program is refused with its name, and nothing is uploaded.
  await intakeUpload.locator('input[type=file]').setInputFiles({name:'setup.exe',mimeType:'application/octet-stream',buffer:Buffer.from('x')});
  await button(intakeUpload,'Upload file').click(); await intakeUpload.getByText(/setup\.exe · Programs, scripts and web pages/).waitFor();
  assert.equal(await client.locator('#intake-files').getByText(/setup\.exe/).count(),0);
await intakeUpload.locator('select').selectOption('logo');
  await intakeUpload.locator('input[type=file]').setInputFiles({name:'company.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAAZpKq8AAAAASUVORK5CYII=','base64')});
  await button(intakeUpload,'Upload file').click(); await client.locator('#intake-files').getByText(/company.png/).waitFor();
  const advance=async(n)=>{await button(client,'Save and continue').click();await client.getByText('Step '+n+' of 9',{exact:true}).waitFor();};
  await advance(2); await advance(3); await button(client,'Add target').click();
  await client.getByLabel('Company',{exact:true}).fill('Harbor Kitchens'); await client.getByLabel('Person',{exact:true}).fill('Morgan Lee');
  await advance(4); await advance(5); await client.locator('button[data-key="partnerships"]').click();
  await client.getByLabel('Partner',{exact:true}).fill('Channel Collective');
  await advance(6); await advance(7); await advance(8); await client.getByLabel('Engagement priorities').fill('Secure introductions in the Northeast.');
  await advance(9); await button(client,'Add team member').click();
  await client.getByLabel('First name').fill('Devon'); await client.getByLabel('Last name').fill('Ray');
  await client.getByLabel('Function').selectOption('Partnerships'); await client.getByLabel('Phone number').fill('212-555-0100');
  await client.getByLabel('Email',{exact:true}).fill('devon@example.test'); await client.getByLabel('Job title').fill('VP');
  await client.getByLabel('Contact notes').fill('Runs partner outreach.'); await client.getByLabel('Invoice recipient email').fill('billing@example.test');
  await button(client, 'Submit answers').click();
  await heading(client, 'Response submitted');
  activePage = page;
  await page.reload();
  await page.getByRole('link',{name:'Introduction map',exact:true}).click();
  const node=(name)=>page.locator('.map-node').filter({hasText:name});
  await node('Harbor Kitchens').waitFor();
  await page.locator('.map-branch').filter({hasText:'Strategic and channel partners'}).getByText('Channel Collective').waitFor();
  await page.getByRole('img',{name:'Browser Pilot logo'}).waitFor();
  await node('Harbor Kitchens').click(); await dialog.getByLabel('Relationship health').selectOption('green');
  await dialog.getByLabel('Next action').fill('Ask Morgan for an introduction.');
  await dialog.getByRole('link',{name:'Intake 1'}).waitFor(); await button(dialog,'Save connection').click(); await node('Harbor Kitchens').getByText(/Strong/).waitFor();
  await node('Harbor Kitchens').click();await button(dialog,'Log activity').click();
  // Nothing is chosen for you: what happened and whether the client sees it are both asked.
  assert.equal(await dialog.getByLabel('What happened?').inputValue(),'');assert.equal(await dialog.getByLabel('Show in the client’s weekly update?').inputValue(),'');
  await dialog.getByLabel('What happened?').selectOption('sent');await dialog.getByLabel('Show in the client’s weekly update?').selectOption('yes');
  await dialog.getByLabel('Shared Solutions mailbox was copied').check();
  await dialog.getByLabel('Update or outcome').fill('Introduced the operating team');
  await button(dialog,'Save activity').click();await node('Harbor Kitchens').getByText('Awaiting reply').waitFor();
  await page.getByRole('link',{name:'Notes & activity',exact:true}).click();
  await button(page,'Add note').click(); await dialog.getByLabel('Working note').fill('Harbor Kitchens wants an introduction to North Bay.');
  // New notes are internal, so opt this one into the client's weekly update.
  await dialog.getByLabel('Include in weekly update').check();
  await dialog.locator('summary').click(); await dialog.getByLabel('Target company').fill('North Bay'); await button(dialog,'Save note').click(); await page.getByRole('link',{name:'Introduction map',exact:true}).click(); await node('North Bay').waitFor();
  await node('Harbor Kitchens').click(); await dialog.getByText('Harbor Kitchens wants an introduction to North Bay.',{exact:true}).waitFor(); await page.keyboard.press('Escape');
await page.locator('.map-filter summary').click();
  await page.getByLabel('Relationship health').selectOption('green');
  await button(page,'Apply filters').click();
  // The old page stays on screen while the filtered one loads, so wait for the load to finish.
  await page.locator('#main[aria-busy="false"]').waitFor();
  await node('Harbor Kitchens').waitFor();
  assert.equal(await node('North Bay').count(),0);
  await page.locator('.map-filter summary').click(); await page.getByRole('link',{name:'Reset'}).click();
  await node('North Bay').waitFor();
  await page.locator('.map-branch').first().locator('.map-info-button').hover(); await page.getByRole('tooltip').first().waitFor({state:'visible'});
  await page.getByRole('button',{name:'Zoom in'}).click(); assert.equal(await page.locator('.map-zoom-level').textContent(),'110%');
  await page.locator('.map-zoom-level').click();
  await node('North Bay').click({button:'right'}); await page.getByRole('menuitem',{name:'Delete from map'}).click();
  await button(dialog,'Delete from map').click(); await node('North Bay').waitFor({state:'detached'});
  await capture(page,'client-map'); await page.getByRole('link',{name:'Contacts',exact:true}).click();
  const person=page.locator('.person-row').filter({hasText:'Devon Ray'}); await person.getByText('212-555-0100').waitFor(); await button(person,'Edit Devon Ray').click();
  await dialog.getByLabel('Title',{exact:true}).fill('VP, Partnerships'); await button(dialog,'Save contact').click(); await person.getByText('VP, Partnerships').waitFor();
  await page.getByRole('link',{name:'Notes & activity',exact:true}).click(); await page.getByRole('link',{name:'View submission',exact:true}).click();
  await page.getByRole('link',{name:'Back to notes and activity'}).click(); await page.locator('.feed-entry').filter({hasText:'Harbor Kitchens wants an introduction'}).waitFor();
  await page.getByRole('link',{name:'Client intake',exact:true}).click(); await page.getByText('Multi-location restaurant operators.',{exact:true}).waitFor();
  await page.getByRole('link',{name:'existing-presentation.pptx'}).first().waitFor();
  await page.getByRole('link', { name: 'Notes & activity', exact: true }).click();
  await button(page, 'Add activity').click();
  const log = page.locator('form[data-form="ws-work"]');
  await log.getByLabel('Activity', { exact: true }).selectOption('newsletter');
  await log.getByLabel('Status', { exact: true }).selectOption('done');
  await log.getByLabel('Action, introduction or outcome').fill('Published the pilot newsletter');
  // New activity defaults to Internal only, so opt this one into the client's weekly draft.
  assert.equal(await log.getByLabel('Weekly client report').inputValue(), 'internal');
  await log.getByLabel('Weekly client report').selectOption('client');
  await button(log, 'Add activity').click();
  await page.getByRole('heading', { name: 'Published the pilot newsletter' }).waitFor();
  await page.getByRole('link', { name: 'Weekly updates' }).click();
  const report=page.getByRole('article',{name:'Weekly update preview'});
  await report.getByText(/Published the pilot newsletter/).waitFor();
  await report.getByText(/Harbor Kitchens wants an introduction/).waitFor();
  assert.equal(await page.getByLabel('Recipient for email').count(),0);
  assert.equal(await page.getByLabel('Action',{exact:true}).count(),0);
  for(const [label,extension] of [['Export PDF','.pdf'],['Export workbook','.xlsx']]){
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('link', {name:label}).click(),
    ]);
    assert(download.suggestedFilename().includes('-weekly-update-') && download.suggestedFilename().endsWith(extension));
    assert.equal(await download.failure(), null);
  }
  await page.getByRole('link',{name:'Introduction map',exact:true}).click();
await button(page,'Add connection').click(); await dialog.getByLabel('Company',{exact:true}).fill('Pilot Prospect');
  await button(dialog,'Save connection').click(); await node('Pilot Prospect').waitFor();
  await page.getByRole('link',{name:'Project management',exact:true}).click(); await heading(page,'Project management');
  await capture(page,'project-library');
  assert.deepEqual(await page.locator('.stat-cards dt').allTextContents(),['Clients','Overdue steps','In progress','Waiting']);
  await page.locator('.project-tile').filter({hasText:'Onboarding'}).click(); await heading(page,'Client onboarding');
  assert.deepEqual(await page.locator('.stat-cards dt').allTextContents(),['Done','In progress','Waiting']);
  await capture(page,'onboarding-board');
  await page.locator('.project-grid').getByRole('link',{name:'Browser Pilot'}).click();
  const grid=page.locator('.project-grid');
  await button(grid,'Browser Pilot, Intake received, Done').waitFor();
  await page.locator('.project-sheet').getByText('Secure introductions in the Northeast.').waitFor();
  const pilotRow=grid.getByRole('row').filter({hasText:'Browser Pilot'});
  await pilotRow.getByRole('button',{name:/^Browser Pilot, Intake form sent/}).click();
  await button(dialog,'Send intake form').click();await dialog.getByLabel('Recipient email').waitFor();await page.keyboard.press('Escape');
  await button(grid,'Browser Pilot, Intake form reviewed, Not started').click();
  await dialog.getByLabel('Reviewed',{exact:true}).first().waitFor();
  assert.equal(await dialog.getByLabel('Reviewed',{exact:true}).count(),9);
  await dialog.getByLabel('Reviewed',{exact:true}).first().check();await dialog.locator('[data-review="assets"] [name="section_notes"]').fill('Request logo guidelines');
  await dialog.getByLabel('Status',{exact:true}).selectOption('working');await button(dialog,'Save step').click();
  await button(grid,'Browser Pilot, Intake form reviewed, In progress').click();
  assert.equal(await dialog.locator('[data-review="assets"] [name="section_notes"]').inputValue(),'Request logo guidelines');
  await page.keyboard.press('Escape');
  await button(grid,'Browser Pilot, Kickoff email sent or call set, Not started').click();
  await dialog.getByLabel('Status',{exact:true}).selectOption('done'); await dialog.getByLabel('Step notes').fill('Welcome email recorded.');
  await button(dialog,'Save step').click(); await grid.getByText('Welcome email recorded.',{exact:true}).waitFor();
  assert.equal(await grid.getByRole('row').filter({hasText:'Browser Pilot'}).locator('.client-share').textContent(),'50%');
  await capture(page,'project-management'); await checkWidth(page);
  await button(page,'Edit project brief').click(); await dialog.getByLabel('Agreed deliverables').fill('Three introductions.');
  await button(dialog,'Save project brief').click(); await page.getByText('Three introductions.',{exact:true}).waitFor();
const [exported]=await Promise.all([page.waitForEvent('download'),page.getByRole('link',{name:'Export CSV'}).click()]);
  assert.match(exported.suggestedFilename(),/Onboarding.*\.csv$/); assert.equal(await exported.failure(),null);
  await page.locator('main').getByRole('link',{name:'All projects',exact:true}).click(); await heading(page,'Project management');
  await page.locator('.project-tile').filter({hasText:'Client follow-ups'}).click();
  await page.getByRole('link',{name:/^\d+ Awaiting reply$/}).click();
  const targetRow=page.locator('.tracking-table tr').filter({hasText:'Harbor Kitchens'});await targetRow.waitFor();
  await button(targetRow,'Log activity').click();await dialog.getByLabel('What happened?').selectOption('handoff');
  await dialog.getByLabel('Name',{exact:true}).fill('Sample CMO');await dialog.getByLabel('Next action').fill('Send product brief');await dialog.getByLabel('Show in the client’s weekly update?').selectOption('no');await button(dialog,'Save activity').click();
  await page.getByRole('link',{name:/^\d+ All targets$/}).click();await targetRow.getByText('Send product brief').waitFor();
  await page.locator('main').getByRole('link',{name:'All projects',exact:true}).click();
  await page.locator('.project-tile').filter({hasText:'Weekly report'}).click();
  await button(page,'Browser Pilot, Social media activity, Not started').click();
  await button(dialog,'Add activity').click();await dialog.getByLabel('Title or placement').fill('Published pilot social video');
  await dialog.getByLabel('Results, impressions or views').fill('128 impressions');await button(dialog,'Add activity').click();
  await page.locator('.project-grid tr').filter({hasText:'Browser Pilot'}).getByRole('link',{name:'Weekly update'}).click();
  await page.locator('.weekly-preview').getByText(/128 impressions/).waitFor();
  await page.getByRole('link',{name:'Project management',exact:true}).click();
  await button(page,'New project').click(); await dialog.getByLabel('Project name').fill('Partner launch'); await dialog.getByLabel('Target',{exact:true}).check();
  await dialog.getByLabel('Step 1',{exact:true}).fill('Brief'); await button(dialog,'Add another step').click();
  await dialog.getByLabel('Step 2',{exact:true}).fill('Review');
  await dialog.getByLabel('Browser Pilot',{exact:true}).check(); await button(dialog,'Create project').click(); await heading(page,'Partner launch');
  await page.getByLabel('More options for Partner launch').click();await button(page,'Add step').click(); await dialog.getByLabel('Step name').fill('Handoff'); await button(dialog,'Add step').click();
  await page.locator('.project-grid').getByRole('columnheader',{name:/Handoff/}).waitFor();
  await page.getByLabel('More options for Partner launch').click();await button(page,'Edit project').click();
  await dialog.getByLabel('Project name').fill('Partner rollout');await dialog.getByLabel('Step 2',{exact:true}).fill('Partner review');
  await dialog.getByLabel('Flag',{exact:true}).check();await button(dialog,'Save project').click();await heading(page,'Partner rollout');
  await page.locator('.project-grid').getByRole('columnheader',{name:/Partner review/}).waitFor();
  await page.locator('main').getByRole('link',{name:'All projects',exact:true}).click();
  await page.getByLabel('More options for Partner rollout').click();await button(page,'Delete project').click();await button(dialog,'Delete project').click();
  await page.getByText('Project deleted.',{exact:true}).waitFor();assert.equal(await page.locator('.project-tile').filter({hasText:'Partner rollout'}).count(),0);
  await page.getByRole('link',{name:'Client Portal',exact:true}).click();await heading(page,'Client Portal');
  await button(page,'Add client').click();await dialog.getByLabel('Client name',{exact:true}).fill('Dock House');
  await dialog.getByLabel('Contact name').fill('Aria');await dialog.getByLabel('Add to pipeline').selectOption('first_engagement');
  await button(dialog,'Add client').click();await heading(page,'Dock House');
  await page.getByRole('link',{name:'Pipelines',exact:true}).click();await page.locator('[data-ws-stage="first_engagement"]').getByText('Dock House').waitFor();
  await button(page,'New engagement').click();await button(dialog,'Existing client').click();
  await dialog.getByLabel('Search clients').fill('Dock House');await dialog.getByRole('button',{name:/Dock House/}).click();
  assert.equal(await dialog.getByLabel('Contact name').inputValue(),'Aria');
  await dialog.getByLabel('Engagement name').fill('Second location');await button(dialog,'Create engagement').click();await heading(page,'Dock House');
  await page.getByRole('link',{name:'Client profile'}).click();await page.getByRole('link',{name:'Agreement & billing',exact:true}).click();
  await page.getByRole('navigation',{name:'Client engagements'}).getByText('Second location').waitFor();
  const switchTo=async(label)=>{
    const sw=page.locator('.workspace-switch:visible'); await sw.locator('summary').click();
    await sw.getByRole('link',{name:label,exact:true}).click();
  };
  for(const label of ['Media','Capital']){
    await switchTo(label); await heading(page,label); await page.getByText('Under construction',{exact:true}).waitFor();
    assert.equal(await page.locator('.deal-column').count(),0);
  }
  await switchTo('Solutions'); await heading(page,'Pipelines');
  await page.getByRole('link',{name:'Settings',exact:true}).click(); await heading(page,'Settings');
  await page.getByRole('link',{name:'Workspace access',exact:true}).click(); await page.getByRole('heading',{name:'Workspace access',exact:true}).waitFor();
  await page.getByRole('link',{name:'People',exact:true}).click(); await button(page,'Invite people').click();
  await dialog.getByLabel('Name',{exact:true}).fill('Invited staff'); await dialog.getByLabel('Email',{exact:true}).fill('invited@example.test');
  const [invite]=await Promise.all([page.waitForResponse((r)=>r.url().endsWith('/admin/accounts') && r.request().method()==='POST'),button(dialog,'Invite person').click()]);
  const memberView=await browser.newContext(), member=await memberView.newPage(); watch(member); activePage=member;
  await member.goto(new URL((await invite.json()).setup.path,config.origin).href); await heading(member,'Set your password');
  await member.getByLabel('Password',{exact:true}).fill('Private-Demo-Password-24'); await member.getByLabel('Confirm password').fill('Private-Demo-Password-24');
  await button(member,'Activate account').click(); await member.getByRole('heading',{name:/^Overview/,level:1}).waitFor();
  await member.getByRole('button',{name:/Account menu/}).click(); await member.getByRole('link',{name:'My profile',exact:true}).click();
  await member.getByLabel('Job title').fill('Account director'); await button(member,'Save profile').click(); await member.getByText('Profile saved.').waitFor();
  await member.reload(); assert.equal(await member.getByLabel('Job title').inputValue(),'Account director');
  assert.equal((await memberView.request.get(new URL('/api/clients/'+clientId+'/workspace',config.origin).href)).status(),404);
  activePage=page; await page.keyboard.press('Escape');
  // Overview's old address keeps working, filters included.
  await page.goto(new URL('/introductions?view=all&group=client',config.origin).href); await page.getByRole('heading',{name:/^Overview/,level:1}).waitFor();
  assert(page.url().endsWith('/overview?view=all&group=client')); assert.equal(await page.getByLabel('Group by',{exact:true}).inputValue(),'client');
  await page.setViewportSize({width:390,height:844}); await page.goto(new URL('/today',config.origin).href); await heading(page,'Pipelines'); await checkWidth(page);
assert.equal(await page.locator('.deal-column:visible').count(),5);
  await page.locator('[data-ws-stage=signed]').getByRole('button',{name:'Preview Browser Pilot'}).click();
  await page.getByRole('dialog').getByText('Total contract value (USD)').waitFor(); await checkWidth(page);
  await page.getByRole('dialog').getByRole('link',{name:'Open in full'}).click();
  await page.getByRole('heading',{name:'Client intake',exact:true}).waitFor(); await checkWidth(page);
  await page.getByRole('link',{name:'Introduction map',exact:true}).click();
  await node('Harbor Kitchens').waitFor(); await checkWidth(page); await capture(page,'client-map-mobile');
  await page.getByRole('link',{name:'Project management',exact:true}).click(); await heading(page,'Project management'); await checkWidth(page);
  await page.locator('.project-tile').filter({hasText:'Weekly report'}).click(); await heading(page,'Weekly report'); await checkWidth(page);
  const phone=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,storageState:await staff.storageState()});
  const touchPage=await phone.newPage();watch(touchPage);activePage=touchPage;
  await touchPage.goto(new URL('/solutions/pipelines',config.origin).href);await heading(touchPage,'Pipelines');
  const source=touchPage.locator('[data-ws-stage="outreach"] .deal-card').first(), target=touchPage.locator('[data-ws-stage="first_engagement"]');
  await source.scrollIntoViewIfNeeded();
  const cardBox=await source.boundingBox(),stageBox=await target.boundingBox(),touchId=await source.getAttribute('data-deal');
  const touchSession=await phone.newCDPSession(touchPage);
  const x=Math.floor(cardBox.x+cardBox.width/2),y=Math.floor(cardBox.y+cardBox.height/2);
  await touchSession.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await touchPage.locator('.deal-card.is-lifted').waitFor();
  assert.equal(await source.evaluate(el=>getComputedStyle(el).animationName),'rainbow-ring');
  await touchSession.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.floor(Math.min(374,stageBox.x+20)),y}]});
  await target.locator('xpath=self::*[contains(@class,"drop-ready")]').waitFor();
  await touchSession.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await target.locator('[data-deal="'+touchId+'"]').waitFor();
  await touchPage.setViewportSize({width:320,height:720});await checkWidth(touchPage);
  await button(touchPage,'Replay page tutorial').tap();
  const mobileTour=touchPage.getByRole('complementary',{name:'Page tutorial'});
  await mobileTour.getByText('Step 1 of 4',{exact:true}).waitFor();
  await button(mobileTour,'Next').tap();
  await mobileTour.getByText('Step 2 of 4',{exact:true}).waitFor();
  await button(mobileTour,'Skip').tap();
  await checkWidth(touchPage);
  await touchPage.locator('.board-scrollbar:visible').waitFor();
  await touchPage.waitForFunction(()=>{const s=document.querySelector('.board-scrollbar'),b=document.querySelector('.sales-board');return s.scrollWidth===b.scrollWidth&&s.scrollWidth>s.clientWidth;});
  await touchPage.locator('.board-scrollbar').evaluate(el=>{el.scrollLeft=el.scrollWidth;});
  await touchPage.waitForFunction(()=>{const b=document.querySelector('.sales-board');return b.scrollLeft>100;});
  await touchPage.emulateMedia({reducedMotion:'reduce'});
  await target.locator('.deal-card').first().evaluate(el=>el.classList.add('is-lifted'));
  assert.equal(await target.locator('.is-lifted').evaluate(el=>getComputedStyle(el).animationName),'none');
  await phone.close();activePage=page;
  const connector=await browser.newContext({viewport:{width:390,height:844},permissions:['clipboard-read','clipboard-write']});
  const consent=await connector.newPage();
  consent.setDefaultTimeout(10000);
  activePage=consent;
  watch(consent);
  const callback='https://claude.ai/api/mcp/auth_callback';
  await consent.route(callback+'*',route=>route.fulfill({status:200,body:'Connected'}));
  const endpoint=path=>new URL(path,config.origin).href;
  const registration=await connector.request.post(endpoint('/oauth/register'),{data:{redirect_uris:[callback],token_endpoint_auth_method:'none'}});
  const {client_id}=await registration.json(), verifier=randomUUID()+randomUUID();
  const params=new URLSearchParams({client_id,redirect_uri:callback,resource:endpoint('/mcp'),response_type:'code',state:'local-test',
    scope:'pipeline:read pipeline:write offline_access',code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')});
  await consent.goto(endpoint('/oauth/authorize?'+params));
  await button(consent,'Sign in').click();
  await heading(consent,'Connect Claude');
  assert.equal(await consent.getByRole('complementary',{name:'Page tutorial'}).count(),0);
  await checkWidth(consent);
  await capture(consent,'claude-consent');
  await button(consent,'Allow access').click();
  await consent.waitForURL(callback+'*');
  const code=new URL(consent.url()).searchParams.get('code');
  assert(code);
  const exchange=await connector.request.post(endpoint('/oauth/token'),{form:{grant_type:'authorization_code',client_id,code,redirect_uri:callback,code_verifier:verifier}});
  assert((await exchange.json()).refresh_token);
  await consent.goto(endpoint('/settings?tab=mcp'));
  await button(consent,'Copy connector URL').waitFor();
  const tour=consent.getByRole('complementary',{name:'Page tutorial'});
  if(await tour.isVisible()) await button(tour,'Skip').click();
  await button(consent,'Copy connector URL').click();
  assert.equal(await consent.evaluate(()=>navigator.clipboard.readText()),endpoint('/mcp'));
  await checkWidth(consent);
  await capture(consent,'claude-access');
  consent.once('dialog',d=>d.accept());
  await button(consent,'Disconnect').click();
  await consent.getByText('No active connections yet.').waitFor();
  await connector.close();
  activePage=page;
  const pilot=await staff.request.get(new URL('/api/engagements/'+path.split('/').at(-1),config.origin).href);
  assert.equal((await pilot.json()).deal.stage,'signed'); assert.deepEqual(failures,[]);
  console.log('Desktop and mobile workflows passed, including mouse and touch stage moves, custom projects, CSV export, intake, notes, file and report downloads, invitations and reduced motion.');
} catch (error) {
  if (activePage) console.error((await activePage.locator('body').innerText()).slice(-2700), failures);
  throw error;
} finally {
  await browser?.close();
  const stopped = new Promise((resolve) => server.close(resolve));
  server.closeAllConnections();
  await stopped;
  store.db.close();
}
