const sections = {
  team_invite: 'Team access',
  password_reset: 'Account security',
  client_intake: 'Client onboarding',
  agreement_signed: 'Signed agreement',
  billing_completed: 'Billing update',
  weekly_report: 'Weekly update',
  guest_ack: 'Hospitality Hangout',
  outreach_draft: 'Introductions',
};
const actions = { team_invite: 'Accept invitation', password_reset: 'Reset password', client_intake: 'Open client intake', error_alert: 'Open the logs' };
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const linkStyle = 'color:#205b93;text-decoration:underline;word-break:break-all';
export const brandedText = (body,actionUrl='',labels=true) => (labels?'BRANDED NETWORK\n\n':'')+body+(actionUrl?'\n\n'+actionUrl:'');

// The intake email's wording lives here once, so the preview in the send popup always matches what goes out.
export const intakeMessage = company => ({ subject: 'Branded Hospitality Solutions | '+company+' client intake',
  body: 'Please complete the Branded Hospitality Solutions intake for '+company+'. You can include existing documents and shared links.' });
// Used instead when workspace email is off and the sender's own email app opens a draft.
export const intakeDraft = (company,url) => ({ subject: intakeMessage(company).subject,
  body: 'Hi,\n\nPlease complete the Branded Hospitality Solutions intake for '+company+'. You can include existing files and shared links.\n\n'+url+'\n\nThank you,\nBranded Hospitality Solutions' });

function textLine(line) {
  return line.split(/(https?:\/\/[^\s<>"']+)/gi).map(part => {
    if (!/^https?:\/\//i.test(part)) return escape(part);
    const target=part.replace(/[.,;!?]+$/,'');
    try {
      const url=new URL(target);
      if (!url.username && !url.password)
        return `<a href="${escape(url.href)}" style="${linkStyle}">${escape(target)}</a>${escape(part.slice(target.length))}`;
    } catch { /* Incomplete URLs remain readable. */ }
    return escape(part);
  }).join('');
}

// Keep the sender's original message and attachments intact. The text delivery includes the same action link.
export function brandedEmail({kind, subject, body}, origin, actionUrl = '') {
  const section=Object.hasOwn(sections,kind)?sections[kind]:'Workspace update';
  const label=Object.hasOwn(actions,kind)?actions[kind]:'Open Branded Tools';
  const url=escape(actionUrl);
  const logo=escape(new URL('/assets/brand/wordmark.png',origin).href);
  const orbit=escape(new URL('/assets/brand/blueprint-orbit.png',origin).href);
  const labels=kind!=='error_alert'; // Error alerts carry no small capital labels, in the header, the footer or the plain text.
  // The header already shows the section label and the subject, so neither is repeated: the label is dropped from the
  // heading, and a weekly update's opening title and date lines are dropped from the text below it.
  const heading=subject.startsWith(section+' · ')?subject.slice(section.length+3):subject;
  const blocks=String(body).trim().split(/\r?\n[ \t]*\r?\n/).filter(Boolean);
  if(kind==='weekly_report') while(blocks.length>1 && (' · '+subject+' · ').includes(' · '+blocks[0].trim()+' · ')) blocks.shift();
  const paragraphs=blocks.map(block=>
    `<p style="margin:0 0 16px;color:#253b4c;font:15px/1.6 Arial,Helvetica,sans-serif">${block.split(/\r?\n/).map(textLine).join('<br>')}</p>`).join('');
  const button=actionUrl?`<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#25639d" style="background:#25639d;border-radius:5px;mso-padding-alt:12px 20px">
    <a href="${url}" style="display:inline-block;padding:12px 20px;color:#ffffff;font:bold 15px Arial,Helvetica,sans-serif;text-decoration:none">${label}</a></td></tr></table>
    <p style="margin:20px 0 0;color:#536575;font:13px/1.55 Arial,Helvetica,sans-serif">You can also copy this link into your browser.<br><a href="${url}" style="${linkStyle}">${url}</a></p>`:'';
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title>
    <style>@media(max-width:480px){.email-orbit{display:none!important;width:0!important}.email-title{font-size:26px!important}}</style></head>
    <body style="margin:0;padding:0;background:#f7f9fb"><table role="presentation" width="100%" bgcolor="#f7f9fb" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
    <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;border:1px solid #d8e0e6;border-radius:7px;background:#ffffff">
    <tr><td bgcolor="#0b1726" style="background:#0b1726;padding:21px 26px;border-radius:6px 6px 0 0"><img src="${logo}" alt="BRANDED" width="143" height="41" style="display:block;border:0;color:#ffffff;font:bold 23px Arial,sans-serif"></td></tr>
    <tr><td bgcolor="#10253d" style="background:#10253d;border-bottom:3px solid #6aa4db"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="padding:23px 18px 26px 26px">${labels?`<p style="margin:0 0 9px;color:#a5d9ff;letter-spacing:1.7px;font:bold 11px/1.5 'Courier New',monospace;text-transform:uppercase">${section}</p>`:''}
    <h1 class="email-title" style="margin:0;color:#ffffff;font:bold 30px/1.18 'Arial Narrow',Arial,Helvetica,sans-serif;letter-spacing:-0.7px;text-transform:uppercase">${escape(heading)}</h1></td>
    <td class="email-orbit" width="150" align="right" aria-hidden="true"><img src="${orbit}" width="150" height="110" alt="" style="display:block;border:0"></td></tr></table></td></tr>
    <tr><td bgcolor="#ffffff" style="background:#ffffff;padding:27px 26px 19px;word-wrap:break-word">${paragraphs}${button}</td></tr>
    ${labels?`<tr><td bgcolor="#edf2f5" style="background:#edf2f5;padding:14px 26px;border-top:1px solid #d8e0e6;color:#495c70;font:11px/1.5 'Courier New',monospace;letter-spacing:1px">BRANDED NETWORK</td></tr>`:''}</table>
    <!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  return {html,text:brandedText(body,actionUrl,labels)};
}
