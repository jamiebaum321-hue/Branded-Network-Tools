import { fileLimitMiB, uploadPartBytes } from '../public/solution-model.mjs';
import { AppError, iso } from './store.mjs';
import { int, object, str, validate } from './validation.mjs';

const fileLimit = fileLimitMiB * 1024 * 1024;
const fields = object({ upload_id: str(36), part: int(0, Math.ceil(fileLimit/uploadPartBytes)-1),
  size: int(1, fileLimit), name: str(180), purpose: str(30), data: str(4*uploadPartBytes/3) });

export async function receivePart(s, scope, input, save) {
  const d = validate(fields, input);
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(d.upload_id)) throw new AppError(400, 'Invalid upload ID.');
  const expected = Math.min(uploadPartBytes, d.size - d.part * uploadPartBytes);
  const bytes = Buffer.from(d.data, 'base64');
  if (expected <= 0 || bytes.length !== expected || bytes.toString('base64') !== d.data) throw new AppError(400, 'Incomplete file part.');
  const now = iso();
  const staged = s.tx(() => {
    let upload = s.get('SELECT * FROM staged_uploads WHERE id=?',d.upload_id);
    if (!upload) {
      if (d.part !== 0) throw new AppError(409, 'Restart this upload.');
      if (s.get('SELECT count(*) n FROM staged_uploads WHERE scope=? AND result IS NULL AND expires_at>?',scope,now).n >= 4)
        throw new AppError(429, 'Finish an existing upload or try again later.');
      s.run('INSERT INTO staged_uploads(id,scope,name,purpose,size,expires_at) VALUES (?,?,?,?,?,?)',
        d.upload_id,scope,d.name,d.purpose,d.size,new Date(Date.now()+3600000).toISOString());
    } else {
      if (upload.scope !== scope || upload.name !== d.name || upload.purpose !== d.purpose || upload.size !== d.size || upload.expires_at <= now)
        throw new AppError(409, 'This upload has changed or expired.');
      if (upload.result) return { response: JSON.parse(upload.result) };
    }
    const inserted = s.run('INSERT INTO staged_upload_parts VALUES (?,?,?) ON CONFLICT DO NOTHING',d.upload_id,d.part,d.data);
    if (!inserted.changes && s.get('SELECT data FROM staged_upload_parts WHERE upload_id=? AND part=?',d.upload_id,d.part).data !== d.data)
      throw new AppError(409, 'This part differs from the previous upload.');
    if (s.get('SELECT count(*) n FROM staged_upload_parts WHERE upload_id=?',d.upload_id).n < Math.ceil(d.size/uploadPartBytes))
      return { response: { pending: true } };
    return { data: s.all('SELECT data FROM staged_upload_parts WHERE upload_id=? ORDER BY part',d.upload_id).map(p=>p.data).join('') };
  });
  if (staged.response) return staged.response;
  const result = await save({ name: d.name, purpose: d.purpose, data: staged.data });
  s.tx(() => {
    s.run('UPDATE staged_uploads SET result=? WHERE id=?',JSON.stringify(result),d.upload_id);
    s.run('DELETE FROM staged_upload_parts WHERE upload_id=?',d.upload_id);
  });
  return result;
}
