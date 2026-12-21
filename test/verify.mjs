// Identity verification: selfie + ID/licence + utility bill, reviewed by a person, gating the
// money she can earn from calls. Runs against a real server with the flow switched on.
// node --no-warnings test/verify.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const PORT = 8098, BASE = `http://127.0.0.1:${PORT}`, DIR = '/tmp/atay-verify';
fs.rmSync(DIR, { recursive: true, force: true });
const env = { ...process.env, PORT: String(PORT), DATA_DIR: DIR, OTP_DEV: '1', ALLOW_SANDBOX: '1', ALLOW_EPHEMERAL_DATA: '1', ADMIN_PASSWORD: 'test-admin-pass', APP_SECRET: 'y'.repeat(64), OTP_IP_LIMIT: '400', SIGNUPS_PER_IP_PER_DAY: '300', VERIFY_ENABLED: '1', VERIFY_ALLOW_DEV_LOGIN: '1' };
const srv = spawn(process.execPath, ['--no-warnings', 'src/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
srv.stdout.on('data', d => { log += d; });
srv.stderr.on('data', d => { log += d; });

let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name, extra ?? ''); } };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

await (async () => {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { const r = await fetch(BASE + '/'); if (r.status < 500) return; } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
})();

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch {}
  return { status: res.status, j };
}
async function signup(phone, name, gender, seeking) {
  const s = await call('POST', '/api/auth/start', { phone });
  const v = await call('POST', '/api/auth/verify', { phone, code: s.j.devCode });
  const t = v.j.token;
  await call('POST', '/api/me/consent', { age18: true, terms: true }, t);
  await call('PATCH', '/api/me', { name, birthdate: '1996-03-03', gender, seeking, city: 'İstanbul' }, t);
  await call('POST', '/api/me/photo', { dataUrl: PNG }, t);
  await call('POST', '/api/me/selfie', { dataUrl: PNG }, t);
  const done = await call('POST', '/api/me/complete', {}, t);
  return { token: t, user: done.j.user };
}

try {
  const A = await signup('05553110001', 'Alican', 'erkek', 'kadin');
  const V = await signup('05553110002', 'Vera', 'kadin', 'erkek');
  const M = await signup('05553110003', 'Metin', 'erkek', 'kadin');
  check('three profiles complete', A.user?.profile_done && V.user?.profile_done && M.user?.profile_done);
  check('her verification starts empty', (await call('GET', '/api/me/verify', null, V.token)).j.verify.status === 'none');

  // ---- the three documents ----
  const onlySelfie = await call('POST', '/api/me/verify/selfie', { dataUrl: PNG }, V.token);
  check('she can store a selfie', onlySelfie.status === 200 && onlySelfie.j.verify.has.selfie === true, onlySelfie.j);
  const tooEarly = await call('POST', '/api/me/verify/submit', { bill_holder: 'self', id_no: '12345678901' }, V.token);
  check('a submission without every document is refused', tooEarly.status === 400 && tooEarly.j.error === 'missing_documents' && tooEarly.j.missing.includes('id') && tooEarly.j.missing.includes('bill'), tooEarly.j);
  const badId = await call('POST', '/api/me/verify/id', { dataUrl: PNG }, V.token);
  check('an ID image is stored', badId.status === 200 && badId.j.verify.has.id === true, badId.j);
  const badBill = await call('POST', '/api/me/verify/bill', { dataUrl: PNG }, V.token);
  check('a bill image is stored', badBill.status === 200 && badBill.j.verify.has.bill === true, badBill.j);
  const badNumber = await call('POST', '/api/me/verify/submit', { bill_holder: 'self', id_no: '1234' }, V.token);
  check('a malformed ID number is refused', badNumber.status === 400 && badNumber.j.error === 'invalid_id_no', badNumber.j);
  const sent = await call('POST', '/api/me/verify/submit', { bill_holder: 'baba', id_no: '12345678901' }, V.token);
  check('she sends the three documents for review', sent.status === 200 && sent.j.verify.status === 'pending' && sent.j.verify.bill_holder === 'baba', sent.j.verify);
  const herView = (await call('GET', '/api/me/verify', null, V.token)).j.verify;
  check('she sees what she sent and that she cannot earn yet', herView.status === 'pending' && herView.can_earn === false && herView.id_no === '12345678901', herView);

  // ---- privacy: the files are not on any public path ----
  const db = new DatabaseSync(`${DIR}/atay.db`);
  const row = db.prepare('SELECT verify_selfie, verify_id, verify_bill FROM users WHERE id=?').get(V.user.id);
  check('all three files are stored', !!row.verify_selfie && !!row.verify_id && !!row.verify_bill, row);
  const publicTry = await fetch(`${BASE}/uploads/${row.verify_selfie}`);
  check('a document is not readable from the public uploads path', publicTry.status === 404, publicTry.status);
  // the owner route only ever answers with the caller's own file: with his own removed, his
  // request finds nothing even though hers is still on disk
  db.prepare('UPDATE users SET verify_selfie=NULL WHERE id=?').run(M.user.id);
  const strangerTry = await call('GET', '/api/me/verify/photo/selfie', null, M.token);
  check('the owner route cannot reach someone else\'s document', strangerTry.status === 404, strangerTry.status);
  db.prepare('UPDATE users SET verify_selfie=? WHERE id=?').run(row.verify_selfie, V.user.id);
  const anonTry = await call('GET', `/api/admin/users/${V.user.id}/verify/photo/selfie`, null, null);
  check('the admin document route needs a session', anonTry.status === 401, anonTry.status);

  // ---- the admin sees it ----
  const admin = await call('POST', '/api/admin/login', { user: 'admin', password: 'test-admin-pass' });
  const queue = await call('GET', '/api/admin/selfies', null, admin.j.token);
  const q = queue.j.selfies.find(x => x.id === V.user.id);
  check('she is in the review queue with every document', !!q && q.has.selfie && q.has.id && q.has.bill, q);
  check('the list shows the number masked', q.id_no_masked === '123******01', q?.id_no_masked);
  check('the full number is not in the list payload', !JSON.stringify(queue.j).includes('12345678901'));
  const detail = await call('GET', `/api/admin/users/${V.user.id}/verify`, null, admin.j.token);
  check('opening the account shows the full number and all three images', detail.j.verify.id_no === '12345678901' && detail.j.verify.has.selfie && detail.j.verify.has.id && detail.j.verify.has.bill, detail.j.verify);
  const img = await fetch(`${BASE}/api/admin/users/${V.user.id}/verify/photo/id?token=${encodeURIComponent(admin.j.token)}`);
  check('an admin can read a document', img.status === 200 && (img.headers.get('content-type') || '').startsWith('image/'), img.status);
  const noStore = img.headers.get('cache-control') || '';
  check('a document is never cached', noStore.includes('no-store'), noStore);

  // ---- the money gate ----
  const place = db.prepare('SELECT id FROM places LIMIT 1').get();
  const [x, y] = [A.user.id, V.user.id].sort();
  db.prepare("INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted,accepted_at) VALUES(?,?,?,?,?,1,?)").run('m_verify', x, y, new Date().toISOString(), 'match', new Date().toISOString());
  db.prepare("INSERT INTO bookings(id,match_id,place_id,created_by,at,code,coins,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run('bk_verify', 'm_verify', place.id, A.user.id, new Date(Date.now() + 3600e3).toISOString(), '424242', 400, 'confirmed', new Date().toISOString());
  const gate = await call('GET', '/api/matches/m_verify/call-status', null, A.token);
  check('an unverified account cannot be called', gate.j.can_call === false && gate.j.reason === 'calls_off', gate.j);
  const refused = await call('POST', '/api/matches/m_verify/calls', { kind: 'audio' }, A.token);
  check('the call is refused before it rings', refused.status === 403, refused.j);

  // ---- approval: money opens, documents go ----
  const approved = await call('POST', `/api/admin/users/${V.user.id}/selfie`, { status: 'approved' }, admin.j.token);
  check('an admin approves her', approved.status === 200 && approved.j.selfie_status === 'approved', approved.j);
  const filesLeft = fs.readdirSync(`${DIR}/private/verify`).filter(f => f.includes(V.user.id));
  check('her documents are deleted the moment the decision is made', filesLeft.length === 0, filesLeft);
  const afterRow = db.prepare('SELECT verify_selfie, verify_id, verify_bill, verify_id_no, selfie_status, verify_decided_at FROM users WHERE id=?').get(V.user.id);
  check('the number goes with them and the decision stays', afterRow.verify_id_no === null && afterRow.verify_selfie === null && afterRow.selfie_status === 'approved' && !!afterRow.verify_decided_at, afterRow);
  const detailAfter = await call('GET', `/api/admin/users/${V.user.id}/verify`, null, admin.j.token);
  check('the closed account shows no documents', detailAfter.j.verify.has.selfie === false && detailAfter.j.verify.has.id === false && detailAfter.j.verify.id_no === null, detailAfter.j.verify);
  db.prepare('UPDATE users SET coins=200 WHERE id=?').run(A.user.id);
  const gate2 = await call('GET', '/api/matches/m_verify/call-status', null, A.token);
  check('a verified account can be called', gate2.j.can_call === true, gate2.j);
  const callOk = await call('POST', '/api/matches/m_verify/calls', { kind: 'audio' }, A.token);
  check('the call goes through now', callOk.status === 200 && callOk.j.call.status === 'requested', callOk.j);
  const answered = await call('POST', `/api/calls/${callOk.j.call.id}/answer`, { accept: true }, V.token);
  check('she can accept it and start earning', answered.status === 200 && answered.j.call.status === 'active', answered.j);
  await call('POST', `/api/calls/${callOk.j.call.id}/end`, { reason: 'hangup' }, A.token);

  // ---- rejection: a reason she can act on ----
  const R = await signup('05553110004', 'Rana', 'kadin', 'erkek');
  await call('POST', '/api/me/verify/selfie', { dataUrl: PNG }, R.token);
  await call('POST', '/api/me/verify/id', { dataUrl: PNG }, R.token);
  await call('POST', '/api/me/verify/bill', { dataUrl: PNG }, R.token);
  await call('POST', '/api/me/verify/submit', { bill_holder: 'anne', id_no: 'A1234567' }, R.token);
  const noReason = await call('POST', `/api/admin/users/${R.user.id}/selfie`, { status: 'rejected' }, admin.j.token);
  check('a rejection without a reason is refused', noReason.status === 400 && noReason.j.error === 'reason_required', noReason.j);
  const rejected = await call('POST', `/api/admin/users/${R.user.id}/selfie`, { status: 'rejected', reason: 'Fatura okunmuyor' }, admin.j.token);
  check('a rejection with a reason lands', rejected.status === 200 && rejected.j.selfie_status === 'rejected', rejected.j);
  const herRejected = (await call('GET', '/api/me/verify', null, R.token)).j.verify;
  check('she reads the reason and can try again', herRejected.status === 'rejected' && herRejected.reason === 'Fatura okunmuyor' && herRejected.has.selfie === false, herRejected);
  const again = await call('POST', '/api/me/verify/selfie', { dataUrl: PNG }, R.token);
  check('a rejected account can upload again', again.status === 200 && again.j.verify.has.selfie === true, again.j);

  // ---- deleting the account deletes the documents ----
  const D = await signup('05553110005', 'Duru', 'kadin', 'erkek');
  await call('POST', '/api/me/verify/selfie', { dataUrl: PNG }, D.token);
  await call('POST', '/api/me/verify/id', { dataUrl: PNG }, D.token);
  await call('POST', '/api/me/verify/bill', { dataUrl: PNG }, D.token);
  await call('POST', '/api/me/verify/submit', { bill_holder: 'self', id_no: '98765432109' }, D.token);
  check('her documents are on disk before deletion', fs.readdirSync(`${DIR}/private/verify`).some(f => f.includes(D.user.id)));
  const del = await call('DELETE', '/api/me', null, D.token);
  check('the account is deleted', del.status === 200 && del.j.deleted === true, del.j);
  check('her documents go with the account', !fs.readdirSync(`${DIR}/private/verify`).some(f => f.includes(D.user.id)));
  db.close();
} catch (e) {
  fail++; console.log('  FAIL exception', e);
} finally {
  srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log('server log:\n' + log.slice(-2500));
  process.exit(fail ? 1 : 0);
}
