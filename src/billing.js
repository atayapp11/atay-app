import crypto from 'node:crypto';
import { config } from './config.js';

let cachedToken = null; // { token, exp }

async function accessToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.token;
  const raw = config.play.serviceAccountJson;
  if (!raw) throw new Error('play_not_configured');
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600,
  }));
  const sig = crypto.createSign('RSA-SHA256').update(`${header}.${claim}`).sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claim}.${sig}` }),
  });
  if (!res.ok) throw new Error(`google_token: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  cachedToken = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cachedToken.token;
}

// Verifies a Google Play purchase and consumes it so it cannot be replayed.
// Returns { ok, coins, orderId } or throws.
export async function verifyPlayPurchase({ productId, purchaseToken, pack }) {
  if (!config.play.serviceAccountJson) {
    if (!config.allowSandbox) throw new Error('play_not_configured');
    return { ok: true, sandbox: true, coins: pack.coins + pack.bonus, orderId: 'SANDBOX' };
  }
  const token = await accessToken();
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(config.play.packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
  const res = await fetch(base, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`play_verify: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const v = await res.json();
  // purchaseState: 0 purchased, 1 canceled, 2 pending
  if (v.purchaseState !== 0) throw new Error(`play_purchase_state_${v.purchaseState}`);
  if (v.consumptionState === 1) throw new Error('play_already_consumed');
  const consume = await fetch(`${base}:consume`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  if (!consume.ok) throw new Error(`play_consume: ${consume.status}`);
  return { ok: true, coins: pack.coins + pack.bonus, orderId: v.orderId || '' };
}

function b64url(s) { return Buffer.from(s).toString('base64url'); }
