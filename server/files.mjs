import { createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { extname } from 'node:path';
import { AppError, audit, clientFor, digest, id, iso, requireHuman } from './store.mjs';
import { receivePart } from './upload-parts.mjs';
import { getFormLink } from './clients.mjs';
import { engagement } from './engagements.mjs';
import { choice, object, str, validate } from './validation.mjs';

import { listPurposes, readContactList } from './contact-list.mjs';
import { blockedFileMessage, blockedFileName, fileLimitMiB } from '../public/solution-model.mjs';
export const fileLimit = fileLimitMiB * 1024 * 1024;
export const uploadLimit = Math.ceil((fileLimit * 4) / 3) + 8192;
const types = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
  gif: 'image/gif',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};
const fields = 'id,name,mime,purpose,length(bytes) AS size,created_at,submission_id,(SELECT note FROM attachment_lists WHERE file_id=attachments.id) list_note';
// Checked by name first, so a large program is refused at its first part.
function refuseBlockedName(name) {
  if (blockedFileName(name)) throw new AppError(400, blockedFileMessage);
}
// A program keeps its opening bytes when it is renamed to look like a document: Windows, Linux, then Mac.
function isProgram(bytes) {
  if (bytes.length < 4) return false;
  if (bytes.toString('latin1', 0, 2) === 'MZ' && bytes.length >= 64) {
    const header = bytes.readUInt32LE(60);
    if (header + 4 <= bytes.length && bytes.toString('latin1', header, header + 4) === 'PE\0\0') return true;
  }
  return ['7f454c46', 'feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'].includes(bytes.toString('hex', 0, 4));
}
function decodeFile(input) {
  const data = validate(
    object({
      name: str(180),
      data: str(uploadLimit),
      purpose: choice('asset', 'logo', 'agreement', 'collateral', ...listPurposes),
    }),
    input
  );
  const name = data.name.replace(/[\\/:"<>|?*\x00-\x1f\x7f]/g, '_');
  refuseBlockedName(name);
  const ext = extname(name).slice(1).toLowerCase(),
    mime = Object.hasOwn(types,ext) ? types[ext] : 'application/octet-stream';
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data.data.slice(-8)) ||
    data.data.length % 4 !== 0
  )
    throw new AppError(400, 'The upload data is incomplete.');
  const bytes = Buffer.from(data.data, 'base64');
  if (!bytes.length || bytes.length > fileLimit || bytes.toString('base64') !== data.data)
    throw new AppError(400, `Each file must be valid and at most ${fileLimitMiB} MiB.`);
  if (isProgram(bytes)) throw new AppError(400, blockedFileMessage);
  const prefix = bytes.subarray(0, 600).toString('utf8');
  const matches = {
    pdf: prefix.startsWith('%PDF-'),
    xlsx: bytes.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4])),
    xls: bytes.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex')),
    png: bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    jpg: bytes[0] === 255 && bytes[1] === 216,
    webp: prefix.startsWith('RIFF') && prefix.slice(8, 12) === 'WEBP',
    svg: /<svg[\s>]/i.test(prefix),
    gif: prefix.startsWith('GIF87a') || prefix.startsWith('GIF89a'),
    csv: !bytes.includes(0) || (bytes[0]===255 && bytes[1]===254) || (bytes[0]===254 && bytes[1]===255),
  };
  if (Object.hasOwn(types,ext) && !matches[ext === 'jpeg' ? 'jpg' : ext])
    throw new AppError(400, 'The file content does not match its extension.');
  return { name, mime, bytes, purpose: data.purpose };
}
function insert(s, f, { client = null, deal = null, form = null }, list) {
const existing=s.get(`SELECT id,name,purpose,(SELECT note FROM attachment_lists WHERE file_id=attachments.id) list_note
    FROM attachments WHERE (form_key=? OR engagement_id=?) AND deleted_at IS NULL AND name=? AND purpose=? AND length(bytes)=? AND bytes=?`,
    form,deal,f.name,f.purpose,f.bytes.length,f.bytes);
  if(existing) return {...existing,replayed:true};
  const used = s.get(
    'SELECT count(*) n,coalesce(sum(length(bytes)),0) total FROM attachments WHERE (form_key=? OR engagement_id=?) AND deleted_at IS NULL',
    form,
    deal
  );
  if (used.n >= 32 || used.total + f.bytes.length > 250 * 1024 * 1024)
    throw new AppError(413, 'This record has reached its upload allowance.');
  const key = id();
  s.run(
    'INSERT INTO attachments(id,client_id,engagement_id,form_key,purpose,name,mime,bytes,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    key,
    client,
    deal,
    form,
    f.purpose,
    f.name,
    f.mime,
    f.bytes,
    iso()
  );
  if(list) s.run('INSERT INTO attachment_lists VALUES(?,?,?)',key,JSON.stringify(list.rows),list.note);
  return { id: key, name: f.name, purpose: f.purpose, ...(list?{list_note:list.note}:{}) };
}
export async function intakeUpload(s, token, data, config) {
  const initial=getFormLink(s,token,config.linkSecret);
  if (initial.submission_id) throw new AppError(409,'This intake has already been submitted.');
  if (!['logo','asset',...listPurposes].includes(data?.purpose)) throw new AppError(400,'Choose an intake file purpose.');
  refuseBlockedName(data.name);
  if (data.upload_id) return receivePart(s,'intake:'+digest(token),data,file=>intakeUpload(s,token,file,config));
  const file=decodeFile(data), list=await readContactList(file,config);
  return s.tx(() => {
    const f = getFormLink(s, token, config.linkSecret);
    if (f.submission_id) throw new AppError(409, 'This intake has already been submitted.');
    return insert(s, file, { client: f.client_id, form: f.token_hash },list);
  });
}
export async function dealUpload(s, a, key, data,config) {
  requireHuman(a);
  engagement(s,a,key);
  refuseBlockedName(data?.name);
  if (data?.upload_id) return receivePart(s,'deal:'+key+':'+a.id,data,file=>dealUpload(s,a,key,file,config));
  const decoded=decodeFile(data), list=await readContactList(decoded,config);
  return s.tx(() => {
    const e=engagement(s,a,key);
    const file = insert(s, decoded, { deal: key, client: e.client_id },list);
    if (!file.replayed) audit(s, a, 'file.added', 'attachment', file.id, e.client_id);
    return file;
  });
}
export function filesFor(s, deal) {
  return s.all(
    `SELECT ${fields} FROM attachments WHERE (engagement_id=? OR (client_id=? AND submission_id IS NOT NULL)) AND deleted_at IS NULL ORDER BY created_at DESC`,
    deal.id,
    deal.client_id
  );
}
export function authorizedFile(s, a, key) {
  const file = s.get(`SELECT ${fields},engagement_id,client_id FROM attachments WHERE id=? AND deleted_at IS NULL`, key);
  if (!file) throw new AppError(404, 'File not found.');
  if (file.engagement_id) engagement(s, a, file.engagement_id);
  else {
    if (!file.submission_id) throw new AppError(404, 'File not submitted.');
    clientFor(s, a, file.client_id);
  }
  return { ...file, bytes: Buffer.from(s.get('SELECT bytes FROM attachments WHERE id=?', key).bytes) };
}
export function sendFile(res, f, preview = false) {
  const stream = f.bytes.length > 2*1024*1024;
  res.writeHead(200, {
    'Content-Type': f.mime,
    'Content-Disposition':
      (preview && f.mime.startsWith('image/') ? 'inline' : 'attachment') +
      "; filename*=UTF-8''" +
      encodeURIComponent(f.name).replace(/'/g, '%27'),
    'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(stream ? {} : { 'Content-Length': f.bytes.length }),
  });
  if (!stream) return res.end(f.bytes);
  const chunks = Readable.from((function* () {
    for (let i=0; i<f.bytes.length; i+=65536) yield f.bytes.subarray(i,i+65536);
  })());
  res.once('close', () => chunks.destroy());
  chunks.pipe(res);
}
const signature = (secret, key, until) =>
  createHmac('sha256', secret)
    .update('accounting-file:' + key + ':' + until)
    .digest('base64url');
export function accountingFileUrl(config, key, now = Date.now()) {
  const until = Math.floor(now / 1000) + 14 * 86400;
  return new URL(
    '/api/accounting-file/' + key + '?until=' + until + '&sig=' + signature(config.linkSecret, key, until),
    config.origin
  ).href;
}
export function billingDownload(s, config, key, url) {
  const until = url.searchParams.get('until') || '',
    sig = url.searchParams.get('sig') || '';
  const expected = signature(config.linkSecret, key, until);
  if (
    !/^\d{10}$/.test(until) ||
    Number(until) * 1000 < Date.now() ||
    !/^[\w-]{43}$/.test(sig) ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(sig))
  )
    throw new AppError(404, 'This accounting link is unavailable.');
  const f = s.get("SELECT name,mime,bytes FROM attachments WHERE id=? AND purpose='agreement' AND deleted_at IS NULL", key);
  if (!f) throw new AppError(404, 'File not found.');
  return { ...f, bytes: Buffer.from(f.bytes) };
}

// Rename, delete and restore. Delete only hides a file (deleted_at), so it can be restored from Recently deleted.
// Agreement and submitted intake files need DELETE typed to delete, like Delete client, because accounting emails and intake
// history use them.
function fileFor(s, a, key, deleted = false) {
  const f = s.get(`SELECT id,name,purpose,engagement_id,client_id,submission_id FROM attachments
    WHERE id=? AND deleted_at IS ${deleted ? 'NOT ' : ''}NULL`, key);
  if (!f) throw new AppError(404, 'File not found.');
  if (f.engagement_id) return { ...f, client_id: engagement(s, a, f.engagement_id).client_id };
  if (!f.submission_id) throw new AppError(404, 'File not found.');
  clientFor(s, a, f.client_id);
  return f;
}
const queuedAccounting = (s, f) => f.purpose !== 'agreement' || !f.engagement_id ? 0 :
  Number(s.get(`SELECT count(*) n FROM dispatches WHERE engagement_id=? AND status='queued'
    AND kind IN ('agreement_signed','billing_completed')`, f.engagement_id).n);
// A queued accounting email attaches the deal's agreements when it sends. While one waits, the last agreement on
// the deal cannot be deleted; upload the right one first, then delete the wrong one.
const blocksDelete = (s, f) => queuedAccounting(s, f) > 0 &&
  !s.get(`SELECT 1 FROM attachments WHERE engagement_id=? AND purpose='agreement' AND deleted_at IS NULL AND id<>?`, f.engagement_id, f.id);
export function fileUsage(s, a, key) {
  requireHuman(a);
  const f = fileFor(s, a, key);
  return { id: f.id, name: f.name, purpose: f.purpose, intake: Boolean(f.submission_id),
    protected: f.purpose === 'agreement' || Boolean(f.submission_id), queued_accounting: queuedAccounting(s, f), blocked: blocksDelete(s, f) };
}
export function renameFile(s, a, key, input) {
  requireHuman(a);
  const { name } = validate(object({ name: str(180) }), input);
  return s.tx(() => {
    const f = fileFor(s, a, key);
    let next = name.trim().replace(/[\\/:"<>|?*\x00-\x1f\x7f]/g, '_');
    // The extension stays, so the download still opens in the right app.
    const ext = extname(f.name);
    if (ext && extname(next).toLowerCase() !== ext.toLowerCase()) next += ext;
    if (!next.replace(ext, '').trim()) throw new AppError(400, 'Enter a file name.');
    if (next.length > 180) throw new AppError(400, 'The file name is too long.');
    // A file saved without an extension must not become a program by being renamed.
    if (blockedFileName(next) && !blockedFileName(f.name)) throw new AppError(400, 'Choose a name that doesn’t end like a program, script or web page.');
    if (next === f.name) return { id: f.id, name: f.name };
    s.run('UPDATE attachments SET name=? WHERE id=?', next, f.id);
    audit(s, a, 'file.renamed', 'attachment', f.id, f.client_id, { from: f.name, to: next });
    return { id: f.id, name: next };
  });
}
export function deleteFile(s, a, key, input = {}) {
  requireHuman(a);
  const { confirm = '' } = validate(object({ confirm: str(10, 0) }, []), input || {});
  return s.tx(() => {
    const f = fileFor(s, a, key);
    if ((f.purpose === 'agreement' || f.submission_id) && confirm.trim() !== 'DELETE')
      throw new AppError(400, 'Type DELETE to confirm.');
    if (blocksDelete(s, f))
      throw new AppError(409, 'An accounting email for this deal is waiting to send with this agreement. Upload the right agreement first, then delete this one.');
    const queued = queuedAccounting(s, f);
    s.run('UPDATE attachments SET deleted_at=? WHERE id=?', iso(), f.id);
    audit(s, a, 'file.deleted', 'attachment', f.id, f.client_id,
      { name: f.name, purpose: f.purpose, ...(f.submission_id ? { intake: true } : {}), ...(queued ? { queued_accounting_emails: queued } : {}) });
    return { ok: true, id: f.id, name: f.name };
  });
}
export function restoreFile(s, a, key) {
  requireHuman(a);
  return s.tx(() => {
    const f = fileFor(s, a, key, true);
    s.run('UPDATE attachments SET deleted_at=NULL WHERE id=?', f.id);
    audit(s, a, 'file.restored', 'attachment', f.id, f.client_id, { name: f.name, purpose: f.purpose });
    return { ok: true, id: f.id, name: f.name };
  });
}
export function deletedFiles(s, a, clientId) {
  requireHuman(a);
  clientFor(s, a, clientId);
  return { items: s.all(`SELECT f.id,f.name,f.purpose,f.deleted_at,
      (SELECT actor FROM audit_log WHERE entity='attachment' AND entity_id=f.id AND action='file.deleted' ORDER BY at DESC LIMIT 1) deleted_by
    FROM attachments f LEFT JOIN engagements e ON e.id=f.engagement_id
    WHERE (e.client_id=? OR (f.client_id=? AND f.submission_id IS NOT NULL)) AND f.deleted_at IS NOT NULL
    ORDER BY f.deleted_at DESC LIMIT 100`, clientId, clientId) };
}
