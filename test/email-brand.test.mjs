import test from 'node:test';
import assert from 'node:assert/strict';
import { brandedEmail } from '../public/email-brand.mjs';

test('every workspace email uses the brand, preserves plain text and escapes client content', () => {
  const origin='https://branded.example';
  const cases=[
    ['team_invite','Team access','Accept invitation'],['password_reset','Account security','Reset password'],
    ['client_intake','Client onboarding','Open client intake'],['agreement_signed','Signed agreement'],
    ['billing_completed','Billing update'],['weekly_report','Weekly client update'],['guest_ack','Hospitality Hangout'],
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
