// The verification flow is a gate that stays shut on its own: off unless VERIFY_ENABLED=1, and it
// refuses documents while the dev login is on, because that login lets anyone sign in as any
// number. node --no-warnings test/verify-off.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name, extra ?? ''); } };

async function boot(port, dir, extraEnv) {
  fs.rmSync(dir, { recursive: true, force: true });
  const env = { ...process.env, PORT: String(port), DATA_DIR: dir, OTP_DEV: '1', ALLOW_SANDBOX: '1', ALLOW_EPHEMERAL_DATA: '1', APP_SECRET: 'z'.repeat(64), OTP_IP_LIMIT: '400', SIGNUPS_PER_IP_PER_DAY: '300', ...extraEnv };
  const srv = spawn(process.execPath, ['--no-warnings', 'src/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  srv.stdout.on('data', d => { log += d; });
  srv.stderr.on('data', d => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { const r = await fetch(base + '/'); if (r.status < 500) break; } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  return { srv, base, log: () => log };
}

function helpers(base) {
  const call = async (method, path, body, token) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await res.json(); } catch {}
    return { status: res.status, j };
  };
  const signup = async (phone, name, gender, seeking) => {
    const s = await call('POST', '/api/auth/start', { phone });
    const v = await call('POST', '/api/auth/verify', { phone, code: s.j.devCode });
    const t = v.j.token;
    await call('POST', '/api/me/consent', { age18: true, terms: true }, t);
    await call('PATCH', '/api/me', { name, birthdate: '1996-03-03', gender, seeking, city: 'İstanbul' }, t);
    await call('POST', '/api/me/photo', { dataUrl: PNG }, t);
    await call('POST', '/api/me/selfie', { dataUrl: PNG }, t);
    const done = await call('POST', '/api/me/complete', {}, t);
    return { token: t, user: done.j.user };
  };
  return { call, signup };
}

try {
  // ---- 1. the flow is off by default ----
  {
    const s = await boot(8097, '/tmp/atay-verify-off');
    const { call, signup } = helpers(s.base);
    const cfg = await call('GET', '/api/config');
    check('the app says verification is off', cfg.j.verify?.enabled === false, cfg.j.verify);
    const W = await signup('05553220001', 'Wera', 'kadin', 'erkek');
    const id = await call('POST', '/api/me/verify/id', { dataUrl: PNG }, W.token);
    check('no ID can be uploaded while the flow is off', id.status === 403 && id.j.error === 'verification_disabled', id.j);
    const bill = await call('POST', '/api/me/verify/bill', { dataUrl: PNG }, W.token);
    check('no bill can be uploaded while the flow is off', bill.status === 403 && bill.j.error === 'verification_disabled', bill.j);
    const sub = await call('POST', '/api/me/verify/submit', { bill_holder: 'self', id_no: '12345678901' }, W.token);
    check('nothing can be submitted while the flow is off', sub.status === 403 && sub.j.error === 'verification_disabled', sub.j);
    // nothing changes for calls: an unverified account still takes them
    const M = await signup('05553220002', 'Mira', 'erkek', 'kadin');
    const db = new DatabaseSync('/tmp/atay-verify-off/atay.db');
    const place = db.prepare('SELECT id FROM places LIMIT 1').get();
    const [x, y] = [W.user.id, M.user.id].sort();
    db.prepare("INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted,accepted_at) VALUES(?,?,?,?,?,1,?)").run('m_off', x, y, new Date().toISOString(), 'match', new Date().toISOString());
    db.prepare("INSERT INTO bookings(id,match_id,place_id,created_by,at,code,coins,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run('bk_off', 'm_off', place.id, M.user.id, new Date(Date.now() + 3600e3).toISOString(), '111111', 400, 'confirmed', new Date().toISOString());
    db.close();
    const gate = await call('GET', '/api/matches/m_off/call-status', null, M.token);
    check('with the flow off an unverified account can still be called', gate.j.can_call === true, gate.j);
    s.srv.kill();
  }

  // ---- 2. documents stay shut while the dev login is on ----
  {
    const s = await boot(8096, '/tmp/atay-verify-dev', { VERIFY_ENABLED: '1' });
    const { call, signup } = helpers(s.base);
    const cfg = await call('GET', '/api/config');
    check('the flow reports itself on', cfg.j.verify?.enabled === true, cfg.j.verify);
    const V = await signup('05553220003', 'Vildan', 'kadin', 'erkek');
    const id = await call('POST', '/api/me/verify/id', { dataUrl: PNG }, V.token);
    check('an ID is refused while the dev login is on', id.status === 403 && id.j.error === 'verification_needs_real_login', id.j);
    const bill = await call('POST', '/api/me/verify/bill', { dataUrl: PNG }, V.token);
    check('a bill is refused while the dev login is on', bill.status === 403 && bill.j.error === 'verification_needs_real_login', bill.j);
    // the signup selfie is stored privately as before; no ID and no bill ever reach the disk
    const files = fs.readdirSync('/tmp/atay-verify-dev/private/verify');
    check('no ID and no bill were written to the document folder', !files.some(f => f.startsWith('id-') || f.startsWith('bill-')), files);
    s.srv.kill();
  }
} catch (e) {
  fail++; console.log('  FAIL exception', e);
} finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
