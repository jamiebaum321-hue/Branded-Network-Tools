import test from 'node:test';
import assert from 'node:assert/strict';
import { brandedEmail } from '../public/email-brand.mjs';
import { weeklyBody } from '../server/delivery.mjs';

test('a weekly update says its title and dates once, and leaves out empty sections', () => {
  const body=weeklyBody('Juniper & Co','2026-12-14','2026-12-20',[['Introductions',['A · B']],['Press activity',[]]]);
  assert.equal(body,'Weekly update · Juniper & Co\n\nDec 14 – Dec 20, 2026\n\nIntroductions\n• A · B');
  assert.match(weeklyBody('Quiet Co','2026-12-14','2026-12-20',[['Introductions',[]]]),/No updates recorded for this period\.$/);
  const subject=body.split('\n\n').slice(0,2).join(' · ');
  const {html,text}=brandedEmail({kind:'weekly_report',subject,body},'https://branded.example'), shown=html.slice(html.indexOf('<body'));
  for(const once of ['Weekly update','Juniper &amp; Co','Dec 14 – Dec 20, 2026']) assert.equal(shown.split(once).length,2,once);
  assert(shown.includes('Introductions<br>• A · B'));
  // The plain-text version has no header of its own, so it keeps both lines.
  assert.equal(text,'BRANDED NETWORK\n\n'+body);
});

test('every workspace email uses the brand, preserves plain text and escapes client content', () => {
  const origin='https://branded.example';
  const cases=[
    ['team_invite','Team access','Accept invitation'],['password_reset','Account security','Reset password'],
    ['client_intake','Client onboarding','Open client intake'],['agreement_signed','Signed agreement'],
    ['billing_completed','Billing update'],['weekly_report','Weekly update'],['guest_ack','Hospitality Hangout'],
    ['outreach_draft','Introductions'],['new_notification','Workspace update'],
  ];
  for (const [kind,section,action] of cases) {
    const body='Client & partner <notes>\nLine two\n\nView https://branded.example/reports?a=1&b=2';
    const actionUrl=action?origin+'/action?key=one&v=2':'';
    const {html,text}=brandedEmail({kind,subject:'Update for <Company>',body},origin,actionUrl);
    assert(html.includes('src="'+origin+'/assets/brand/wordmark.png"') && html.includes('alt="BRANDED"'),kind);
    assert(html.includes(section) && html.includes('bgcolor="#10253d"'),kind);
    assert(html.includes('Update for &lt;Company&gt;') && html.includes('Client &amp; partner &lt;notes&gt;<br>Line two'),kind);
    assert(html.includes('href="https://branded.example/reports?a=1&amp;b=2"'),kind);
    assert.equal(text,'BRANDED NETWORK\n\n'+body+(action?'\n\n'+actionUrl:''));
    if(action) assert(html.includes('>'+action+'</a>') && html.includes('href="https://branded.example/action?key=one&amp;v=2"'),kind);
  }
});

test('an error alert has no small capital labels in the header, footer or plain text', () => {
  const {html,text}=brandedEmail({kind:'error_alert',subject:'Something broke in sign-in',body:'What broke: sign-in'},'https://branded.example','https://branded.example/logs');
  assert(!/App alert|Workspace update|BRANDED NETWORK|Courier New/i.test(html));
  assert(html.includes('Something broke in sign-in') && html.includes('alt="BRANDED"') && html.includes('>Open the logs</a>'));
  assert.equal(text,'What broke: sign-in\n\nhttps://branded.example/logs');
});
