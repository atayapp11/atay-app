// Web Push (RFC 8030 + RFC 8291) with no dependencies: VAPID keys, the aes128gcm
// content coding, and the POST to the browser's push service. This is the only way a
// notification reaches a phone when the app is closed, and the only way it reaches an
// iPhone at all (iOS 16.4+ requires the site to be on the Home Screen).
import crypto from 'node:crypto';
import { config } from './config.js';
import { all, one, run, now } from './db.js';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || '').replace(/\s+/g, ''), 'base64url');

// ---- VAPID keys -----------------------------------------------------------
// Generated once and kept in the settings table: a deploy that wipes the database makes
// new keys, and the old subscriptions stop working, which is why the client re-subscribes
// whenever the key it holds differs from the server's.
export function vapid() {
  const row = one("SELECT value FROM settings WHERE key='vapid_keys'");
  if (row?.value) {
    try { return JSON.parse(row.value); } catch {}
  }
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const keys = { d: jwk.d, x: jwk.x, y: jwk.y };
  keys.publicKey = b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)]));
  run("INSERT INTO settings(key,value) VALUES('vapid_keys',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(keys));
  return keys;
}

function vapidAuth(endpoint, keys) {
  const aud = new URL(endpoint).origin;
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payload = b64u(JSON.stringify({
    aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: config.push.subject || 'mailto:destek@atay.app',
  }));
  const input = `${header}.${payload}`;
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: keys.d, x: keys.x, y: keys.y }, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${input}.${b64u(sig)}, k=${keys.publicKey}`;
}

// ---- content coding -------------------------------------------------------
// aes128gcm per RFC 8291: ECDH on P-256, HKDF-SHA256, AES-128-GCM over the payload with
// the 0x02 record delimiter, header = salt | rs | idlen | our public key.
export function encryptPayload(subscription, payload, opts = {}) {
  const uaPublic = unb64u(subscription.p256dh);
  const authSecret = unb64u(subscription.auth);
  const ecdh = crypto.createECDH('prime256v1');
  if (opts.privateKey) ecdh.setPrivateKey(unb64u(opts.privateKey));
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = opts.salt ? unb64u(opts.salt) : crypto.randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const prkKey = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', prkKey, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', prkKey, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  const header = Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic]);
  // aes128gcm authenticates with an empty AAD: the RFC 8291 test vector only reproduces
  // when no associated data is set. The header still binds the keys through the HKDF info.
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([Buffer.from(payload), Buffer.from([2])]);
  const ct = Buffer.concat([cipher.update(body), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([header, ct]);
}

// ---- subscriptions --------------------------------------------------------
export function saveSubscription(userId, sub, ua = '') {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) throw new Error('bad_subscription');
  run(`INSERT INTO push_subs(endpoint,user_id,p256dh,auth,ua,created_at,last_seen) VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, ua=excluded.ua, last_seen=excluded.last_seen`,
    sub.endpoint, userId, sub.keys.p256dh, sub.keys.auth, ua.slice(0, 200), now(), now());
}

export function dropSubscription(endpoint, userId) {
  run('DELETE FROM push_subs WHERE endpoint=? AND user_id=?', String(endpoint || ''), userId);
}

export function subscriptionsOf(userId) {
  return all('SELECT * FROM push_subs WHERE user_id=?', userId);
}

// Sends one notification to every device this user registered. A 404/410 means the
// subscription is dead, so it is removed; anything else is logged and skipped.
export async function pushWebToUser(userId, { title, body, data = {} }) {
  const subs = subscriptionsOf(userId);
  if (!subs.length) return { sent: 0, skipped: 'no_subscriptions' };
  const keys = vapid();
  const payload = JSON.stringify({ title, body, data });
  let sent = 0;
  for (const s of subs) {
    try {
      const res = await fetch(s.endpoint, {
        method: 'POST',
        headers: {
          Authorization: vapidAuth(s.endpoint, keys),
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '86400',
          Urgency: 'high',
        },
        body: encryptPayload(s, payload),
      });
      if (res.ok) { sent++; run('UPDATE push_subs SET last_seen=? WHERE endpoint=?', now(), s.endpoint); }
      else if (res.status === 404 || res.status === 410) run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint);
      else console.error('push rejected', res.status, await res.text().catch(() => ''));
    } catch (e) { console.error('push failed', e.message); }
  }
  return { sent };
}
