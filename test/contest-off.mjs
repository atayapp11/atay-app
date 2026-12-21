// One switch for the earning programme: her earnings screen and the weekly prize live and die
// together. Off by default; while it is off no user sees earnings and no prize is owed.
// node --no-warnings test/contest-off.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name, extra ?? ''); } };

async function boot(port, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  const env = { ...process.env, PORT: String(port), DATA_DIR: dir, OTP_DEV: '1', ALLOW_SANDBOX: '1', ALLOW_EPHEMERAL_DATA: '1', ADMIN_PASSWORD: 'test-admin-pass', APP_SECRET: 'q'.repeat(64), OTP_IP_LIMIT: '400', SIGNUPS_PER_IP_PER_DAY: '300' };
  delete env.EARNINGS_ENABLED;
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

const call = async (base, method, path, body, token) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch {}
  return { status: res.status, j };
};

try {
  const s = await boot(8095, '/tmp/atay-earnings-off');
  const c = (m, p, b, t) => call(s.base, m, p, b, t);
  const admin = await c('POST', '/api/admin/login', { user: 'admin', password: 'test-admin-pass' });
  const cfg = await c('GET', '/api/config');
  check('the app says the earning programme is off', cfg.j.earnings?.enabled === false, cfg.j.earnings);
  const A = await c('POST', '/api/auth/start', { phone: '05553330001' });
  const av = await c('POST', '/api/auth/verify', { phone: '05553330001', code: A.j.devCode });
  const her = await c('GET', '/api/me/earnings', null, av.j.token);
  check('her earnings screen is closed while it is off', her.status === 403 && her.j.error === 'earnings_disabled', her.j);
  const view = await c('GET', '/api/admin/contest', null, admin.j.token);
  check('the admin sees the programme off', view.status === 200 && view.j.enabled === false, view.j.enabled);
  check('no prize is owed while it is off', Array.isArray(view.j.prizes) && view.j.prizes.length === 0, view.j.prizes);
  const pay = await c('POST', '/api/admin/contest/prize', { week: view.j.week, rank: 1 }, admin.j.token);
  check('a prize cannot be marked paid while it is off', pay.status === 403 && pay.j.error === 'earnings_disabled', pay.j);
  const anon = await c('GET', '/api/admin/contest', null, null);
  check('the view still needs a session', anon.status === 401, anon.status);

  const on = await c('POST', '/api/admin/earnings', { enabled: true }, admin.j.token);
  check('the admin turns the programme on from the panel', on.status === 200 && on.j.enabled === true, on.j);
  const cfg2 = await c('GET', '/api/config');
  check('the app now shows the earnings row', cfg2.j.earnings?.enabled === true, cfg2.j.earnings);
  const her2 = await c('GET', '/api/me/earnings', null, av.j.token);
  check('her earnings screen opens', her2.status === 200 && typeof her2.j.total_cent === 'number', her2.j);
  const view2 = await c('GET', '/api/admin/contest', null, admin.j.token);
  check('the weekly prize is live with it, four flat prizes', view2.j.enabled === true && view2.j.prizes.map(x => x.prize_tl).join('|') === '1000|1000|1000|1000', view2.j.prizes?.map(x => x.prize_tl));
  const off = await c('POST', '/api/admin/earnings', { enabled: false }, admin.j.token);
  const her3 = await c('GET', '/api/me/earnings', null, av.j.token);
  check('and it closes again from the same switch', off.j.enabled === false && her3.status === 403, { off: off.j, her: her3.status });
  s.srv.kill();
} catch (e) {
  fail++; console.log('  FAIL exception', e);
} finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
