// End to end for Web Push without a real push service: a local HTTP listener plays the part
// of FCM/APNs, so we can prove the server really sends an encrypted push when a message
// arrives, and that the receiving side can decrypt it.
import { spawn } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';

const APP_PORT = 8092, PUSH_PORT = 8091;
const DIR = '/tmp/atay-push-e2e';
fs.rmSync(DIR, { recursive: true, force: true });
const env = { ...process.env, PORT: String(APP_PORT), DATA_DIR: DIR, OTP_DEV: '1', ALLOW_SANDBOX: '1', ALLOW_EPHEMERAL_DATA: '1', ADMIN_PASSWORD: 'test-admin-pass', APP_SECRET: 'y'.repeat(64) };
const BASE = `http://127.0.0.1:${APP_PORT}`;

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name, extra); } };
const wait = (ms) => new Promise(r => setTimeout(r, ms));

// --- the fake push service ---
const received = [];
const pushServer = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => { received.push({ headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(201); res.end(''); });
});
await new Promise(r => pushServer.listen(PUSH_PORT, '127.0.0.1', r));

const srv = spawn('node', ['--no-warnings', 'src/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stderr.on('data', d => { const t = String(d); if (!t.includes('ExperimentalWarning')) process.stderr.write(t); });
await wait(3500);

const api = async (method, path, body, token) => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch {}
  return { status: res.status, j };
};

try {
  const tokenOf = async (phone) => {
    const out = spawn('node', ['--no-warnings', 'test/demo-user.mjs', phone], { env });
    let buf = '';
    out.stdout.on('data', d => { buf += d; });
    await new Promise(r => out.on('close', r));
    return buf.trim().split('\n').pop();
  };
  const A = await tokenOf('+905559990001');
  const B = await tokenOf('+905559990002');
  check('two accounts exist', !!A && !!B);

  // the key the browser subscribes with
  const keyRes = await api('GET', '/api/push/key', null, A);
  const key = keyRes.j.key || '';
  const keyBytes = Buffer.from(key, 'base64url');
  check('server hands out a VAPID public key', keyRes.status === 200 && keyBytes.length === 65 && keyBytes[0] === 4, `${keyRes.status} len=${keyBytes.length}`);

  // a browser-side subscription: real P-256 key pair and 16 byte auth secret
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const auth = crypto.randomBytes(16);
  const subscription = {
    endpoint: `http://127.0.0.1:${PUSH_PORT}/push/abc123`,
    keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
  };
  const subRes = await api('POST', '/api/push/subscribe', { subscription }, A);
  check('subscription is stored', subRes.status === 200 && subRes.j.subscribed === true, JSON.stringify(subRes.j));

  // A and B match, B writes, A should get an encrypted push
  const meA = (await api('GET', '/api/me', null, A)).j.user;
  const meB = (await api('GET', '/api/me', null, B)).j.user;
  await api('POST', '/api/likes', { target: meB.id, kind: 'like' }, A);
  const match = await api('POST', '/api/likes', { target: meA.id, kind: 'like' }, B);
  check('match created', !!match.j.matchId, JSON.stringify(match.j));
  await wait(1200); // the match push is fire-and-forget, let it land before counting
  received.length = 0;
  const sent = await api('POST', `/api/matches/${match.j.matchId}/messages`, { body: 'Selam, kahve içelim mi?' }, B);
  check('message accepted', sent.status === 200, JSON.stringify(sent.j));
  await wait(1500);

  check('push reached the push service', received.length === 1, `got ${received.length}`);
  const push = received[0];
  if (push) {
    check('push uses aes128gcm', push.headers['content-encoding'] === 'aes128gcm', push.headers['content-encoding']);
    check('push carries a vapid authorization', String(push.headers.authorization || '').startsWith('vapid t='), push.headers.authorization);
    // decrypt it the way a browser would
    const body = push.body;
    const salt = body.subarray(0, 16), idlen = body[20];
    const asPublic = body.subarray(21, 21 + idlen);
    const ct = body.subarray(21 + idlen);
    const shared = ua.computeSecret(asPublic);
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]);
    const prkKey = Buffer.from(crypto.hkdfSync('sha256', shared, auth, keyInfo, 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', prkKey, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', prkKey, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(ct.subarray(-16));
    const plain = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]);
    let payload = {};
    try { payload = JSON.parse(plain.subarray(0, -1).toString()); } catch {}
    check('the browser can decrypt the payload', !!payload.title, JSON.stringify(payload).slice(0, 120));
    check('payload names the sender and the chat', payload.title && payload.data?.matchId === match.j.matchId, JSON.stringify(payload).slice(0, 160));
  }

  // unsubscribe removes it, so nothing is sent afterwards
  await api('POST', '/api/push/unsubscribe', { endpoint: subscription.endpoint }, A);
  received.length = 0;
  await api('POST', `/api/matches/${match.j.matchId}/messages`, { body: 'İkinci mesaj' }, B);
  await wait(1200);
  check('no push after unsubscribe', received.length === 0, `got ${received.length}`);
} catch (e) {
  fail++; console.log('  FAIL threw', e.message);
} finally {
  srv.kill();
  pushServer.close();
  await wait(300);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
