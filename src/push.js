import crypto from 'node:crypto';
import { config } from './config.js';
import { all, one, run, now } from './db.js';

let cached = null;

async function accessToken() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  if (!config.push.serviceAccountJson) throw new Error('push_not_configured');
  const sa = JSON.parse(config.push.serviceAccountJson);
  const t = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: t, exp: t + 3600,
  })).toString('base64url');
  const sig = crypto.createSign('RSA-SHA256').update(`${header}.${claim}`).sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claim}.${sig}` }),
  });
  if (!res.ok) throw new Error(`fcm_token: ${res.status}`);
  const j = await res.json();
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}

export function registerToken(userId, token, platform = 'android') {
  run(`INSERT INTO device_tokens(token,user_id,platform,created_at,last_seen) VALUES(?,?,?,?,?)
       ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id, last_seen=excluded.last_seen`,
    token, userId, platform, now(), now());
}

export function dropToken(token) {
  run('DELETE FROM device_tokens WHERE token=?', token);
}

// Sends a notification to every device the user has registered. Silent no-op when
// Firebase is not configured, so the rest of the app never depends on it.
export async function pushToUser(userId, { title, body, data = {} }) {
  if (!config.push.serviceAccountJson) return { sent: 0, skipped: 'push_not_configured' };
  const tokens = all('SELECT token FROM device_tokens WHERE user_id=?', userId).map(r => r.token);
  if (!tokens.length) return { sent: 0, skipped: 'no_devices' };
  let sent = 0;
  try {
    const token = await accessToken();
    const projectId = config.push.projectId || JSON.parse(config.push.serviceAccountJson).project_id;
    for (const deviceToken of tokens) {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: deviceToken,
            notification: { title, body },
            data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
            android: { priority: 'high', notification: { channel_id: 'atay_calls' } },
          },
        }),
      });
      if (res.ok) sent++;
      else if (res.status === 404 || res.status === 400) dropToken(deviceToken); // dead token
    }
  } catch (e) {
    console.error('push failed', e.message);
  }
  return { sent };
}
