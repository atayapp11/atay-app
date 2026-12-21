import crypto from 'node:crypto';
import { config } from './config.js';
import { one, run, all } from './db.js';

const h = (s) => crypto.createHmac('sha256', config.secret).update(String(s)).digest('hex');

export const hashOtp = (phone, code) => h(`otp:${phone}:${code}`);
export const hashToken = (t) => h(`tok:${t}`);
export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const otpCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

// One phone normaliser for the whole server: signup, admin lookup and receipts all agree.
export const normPhone = (raw) => {
  const d = String(raw || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+90')) return d;
  if (d.startsWith('90') && d.length === 12) return `+${d}`;
  if (d.startsWith('0') && d.length === 11) return `+90${d.slice(1)}`;
  if (d.length === 10) return `+90${d}`;
  return d.startsWith('+') ? d : `+${d}`;
};
export const validPhone = (p) => /^\+[1-9]\d{8,14}$/.test(p);

export function createSession(userId, isAdmin = false) {
  const token = newToken();
  const t = Date.now();
  run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at,is_admin) VALUES(?,?,?,?,?)',
    hashToken(token), userId, t, t + 30 * 864e5, isAdmin ? 1 : 0);
  return token;
}

export function destroySession(token) {
  if (token) run('DELETE FROM sessions WHERE token_hash=?', hashToken(token));
}

export function userFromToken(token) {
  if (!token) return null;
  const s = one('SELECT * FROM sessions WHERE token_hash=?', hashToken(token));
  if (!s || s.expires_at < Date.now()) return null;
  const u = one('SELECT * FROM users WHERE id=?', s.user_id);
  if (!u) return null;
  return { ...u, is_admin_session: s.is_admin };
}

export function publicUser(u, { self = false } = {}) {
  if (!u) return null;
  const base = {
    id: u.id, name: u.name, age: ageOf(u.birthdate), gender: u.gender, seeking: u.seeking,
    city: u.city, district: u.district, bio: u.bio,
    // only shown to others when the person switched it on; the owner always sees their own value
    marital: (u.show_marital && u.marital) ? u.marital : null,
    photos: JSON.parse(u.photos || '[]'), interests: JSON.parse(u.interests || '[]'),
    coins: u.coins, profile_done: !!u.profile_done, banned: !!u.banned,
  };
  if (self) Object.assign(base, {
    phone: u.phone, email: u.email || null, selfie_status: u.selfie_status || 'none',
    birthdate: u.birthdate, age18: !!u.age18, terms_version: u.terms_version,
    terms_accepted_at: u.terms_accepted_at, is_admin: !!u.is_admin, created_at: u.created_at,
    tap_sound: u.tap_sound === 0 ? 0 : 1, marital: u.marital || null, show_marital: u.show_marital ? 1 : 0,
    gold_until: u.gold_until || null, super_likes: u.super_likes || 0, incognito: !!u.incognito,
    browse_city: u.browse_city || null, free_boost_at: u.free_boost_at || null, lang: u.lang || '',
    theme: u.theme || 'krem',
  });
  return base;
}

export function ageOf(birthdate) {
  if (!birthdate) return null;
  const b = new Date(birthdate);
  if (Number.isNaN(b.getTime())) return null;
  const t = new Date();
  let a = t.getUTCFullYear() - b.getUTCFullYear();
  const m = t.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && t.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

export function distanceKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(s)) * 10) / 10;
}

export function blockedBetween(x, y) {
  return !!one('SELECT 1 AS v FROM blocks WHERE (user_id=? AND blocked_user=?) OR (user_id=? AND blocked_user=?) LIMIT 1', x, y, y, x);
}

export function audit(adminId, action, target, meta) {
  run('INSERT INTO admin_audit(id,admin_id,action,target,meta,created_at) VALUES(?,?,?,?,?,?)',
    crypto.randomUUID(), adminId, action, target || null, meta ? JSON.stringify(meta) : null, new Date().toISOString());
}

// Free-message allowance starts only after the chat is accepted; the opening
// request message never counts against it.
export const freeUsed = (m, userId) => {
  const since = m.accepted_at || m.created_at;
  return one('SELECT COUNT(*) AS n FROM messages WHERE match_id=? AND from_user=? AND created_at>=?', m.id, userId, since).n;
};

export function matchFor(matchId, userId) {
  const m = one('SELECT * FROM matches WHERE id=?', matchId);
  if (!m) return null;
  if (m.user_a !== userId && m.user_b !== userId) return null;
  return m;
}
