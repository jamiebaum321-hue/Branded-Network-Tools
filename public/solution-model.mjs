export const milestoneStates = { pending:'Not started', working:'In progress', waiting:'Waiting', done:'Done' };
export const groups = {priority:'Ideal Customer Profile (ICP)', strategic:'Strategic and channel partners', technology:'Technology partners', other:'Other introductions'};
export const healthStates = {unrated:'Unrated', green:'Strong', yellow:'Developing', red:'At risk'};
export const relationshipStages = {identified:'Identified', planning:'Planning introduction', contacted:'Contacted', introduced:'Introduced', followup:'Following up', closed:'Closed'};
export const departments = ['Leadership','Sales','Business development','Marketing','Partnerships','Other'];
export const projectIcons={
  'desk-bell':'Service bell','field-notes':'Notebook','room-key':'Room key','correspondence':'Envelopes',
  'target':'Target','team':'Team','network':'Connections','flag':'Flag','clock':'Clock','board':'Board','draft':'Document','building':'Building',
};
export const fileLimitMiB = 25;
// Files that can run or open something on the computer of whoever downloads them. Everything else is accepted.
const blockedExtensions = new Set([
  'exe','com','scr','pif','cpl','dll','sys','msi','msix','msixbundle','msp','mst','appx','appxbundle','application','gadget', // Windows programs and installers
  'app','pkg','mpkg','dmg','deb','rpm','appimage','run','apk','xapk','ipa','jar','jnlp', // Mac, Linux, phone and Java programs
  'bat','cmd','ps1','psm1','psd1','vbs','vbe','vb','js','jse','mjs','cjs','wsf','wsh','wsc','sct','hta','reg','inf','msc','chm', // scripts and system files
  'sh','bash','zsh','command','scpt','applescript','workflow','py','pyw','pl','rb','php',
  'html','htm','xhtml','xht','shtml','mht','mhtml', // web pages
  'lnk','url','webloc','desktop','scf', // shortcuts
  'iso','img','vhd','vhdx', // disc images
]);
export const blockedFileMessage = 'Programs, scripts and web pages can’t be uploaded. Choose your files again without this one.';
// Windows ignores dots and spaces at the end of a name, so "setup.exe." still opens as a program.
export const blockedFileName = name => blockedExtensions.has(/\.([^.]*)$/.exec(String(name ?? '').replace(/[.\s]+$/, ''))?.[1].toLowerCase());
// Divisible by three so complete base64 parts concatenate without padding.
export const uploadPartBytes = 1536 * 1024;

export const introKinds = {
  sent:'Introduction email sent', opened:'Email open confirmed', unopened:'No open observed', no_reply:'No reply confirmed', reply:'Reply received',
  handoff:'Referred to another contact', scheduled:'Call scheduled', missed:'Call missed', meeting:'Call held',
  followup:'Follow-up sent', bcc:'Branded moved to BCC', note:'Note or transcript', outcome:'Outcome recorded'
};
// Asked, never assumed, wherever an introduction is logged: introductions are most of the client's weekly update.
export const reportChoices = [{id:'yes',name:'Yes, show it'},{id:'no',name:'No, keep it internal'}];
export const introOrigins = {intake:'Client intake',network:'Branded network',hubspot:'HubSpot',client:'Client recommendation',other:'Other'};
export const feeTypes = { referral:'Referral',assist:'Assist',success:'Success',other:'Other' };
export const rateUnits = { percent:'Percent',order:'USD per order',fixed:'Fixed USD',discretionary:'Discretionary',external:'Separate agreement' };
// Short explanations shown by the (i) button on each Introduction map box.
export const groupInfo = {
  priority:'Companies that fit the client’s ideal customer profile, which we aim to introduce them to.',
  strategic:'Resellers, referral partners and distributors who can bring the client to buyers.',
  technology:'Platforms the client integrates with, or wants to.',
  other:'Useful contacts that don’t fit the other three boxes.',
};
