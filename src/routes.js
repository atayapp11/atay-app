import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, KVKK_I18N } from './config.js';
import { t as tr, langOf } from './i18n.js';
import { db, all, one, run, id, now } from './db.js';
import {
  ageOf, audit, blockedBetween, createSession, destroySession, distanceKm, freeUsed,
  hashOtp, matchFor, normPhone, otpCode, publicUser, userFromToken, validPhone,
} from './auth.js';
import { createWebOrder, confirmWebOrder, webCheckoutState } from './payments.js';
import { sendSms } from './sms.js';
import { vapid, saveSubscription, dropSubscription, pushWebToUser } from './webpush.js';
import { verifyPlayPurchase } from './billing.js';
import { send, rate } from './server.js';
import { adminRoutes } from './admin.js';
import { callRoutes } from './calls.js';
import { verifyRoutes, saveImage, dropVerifyFiles, verifyView } from './verify.js';
import { contestRoutes } from './contest.js';
import { earningsOn } from './earnings.js';
import { followupRoutes, followupFor, runFollowupSweep, followupRows } from './followup.js';
import { creditCent, shareCent } from './wallet.js';
import { callCheckRoutes } from './callcheck.js';
import { inspectMessage, registerViolation, noticeFor } from './filter.js';
import { pushToUser, registerToken, dropToken } from './push.js';
import { listSuggestions, sanitizeInterests, trackCustom } from './interests.js';
import { goldRoutes, isGold, goldState, refillSuperLikes, activeBoost } from './gold.js';

const ok = (ctx, obj = {}) => send(ctx.res, 200, { ok: true, ...obj });
const err = (ctx, code, message, extra = {}) => send(ctx.res, code, { error: message, ...extra });

function auth(ctx, { profile = false } = {}) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (ctx.user.banned) { err(ctx, 403, 'banned', { reason: ctx.user.banned_reason || '' }); return null; }
  if (profile && !ctx.user.profile_done) { err(ctx, 409, 'profile_incomplete'); return null; }
  run('UPDATE users SET last_seen=? WHERE id=?', now(), ctx.user.id);
  return ctx.user;
}


// Web Push runs beside the in-app stream: the stream is for an open tab, this is for a
// phone with the app closed. Both are best effort, so neither can fail a request.
const webPush = (userId, payload) => { try { pushWebToUser(userId, payload).catch(() => {}); } catch {} };

// A request nobody answered is not a booking: the held coins go back and the booking is closed.
// Every transition is guarded inside its own transaction, so a double accept, a double decline
// or a sweep that races a click can never refund or capture twice.
export function expireBookings(push) {
  const due = all("SELECT * FROM bookings WHERE status='pending' AND expires_at IS NOT NULL AND expires_at<=?", now());
  let closed = 0;
  for (const b of due) {
    try {
      db.exec('BEGIN IMMEDIATE');
      const g = one('SELECT status, held_coins, created_by, match_id FROM bookings WHERE id=?', b.id);
      if (!g || g.status !== 'pending') { db.exec('ROLLBACK'); continue; }
      run("UPDATE bookings SET status='expired', cancelled_at=? WHERE id=?", now(), b.id);
      run('UPDATE users SET coins=coins+? WHERE id=?', g.held_coins || 0, g.created_by);
      db.exec('COMMIT');
      closed++;
      if (push) {
        push(g.created_by, 'booking:expired', { matchId: g.match_id, bookingId: b.id });
        const L = langOf(one('SELECT * FROM users WHERE id=?', g.created_by));
        webPush(g.created_by, { title: tr(L, 'push.booking.expired.title'), body: tr(L, 'push.booking.expired.body'), data: { type: 'booking', matchId: g.match_id } });
      }
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch {}
      console.error('booking expiry failed', e.message);
    }
  }
  return closed;
}

export const routes = [
  // ---- web push: the key a browser subscribes with, and the subscription itself ----
  { method: 'GET', path: '/api/push/key', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    return ok(ctx, { key: vapid().publicKey });
  }},

  { method: 'POST', path: '/api/push/subscribe', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    try { saveSubscription(u.id, ctx.body.subscription || {}, String(ctx.req?.headers?.['user-agent'] || '')); }
    catch { return err(ctx, 400, 'bad_subscription'); }
    return ok(ctx, { subscribed: true });
  }},

  { method: 'POST', path: '/api/push/unsubscribe', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    dropSubscription(String(ctx.body.endpoint || ''), u.id);
    return ok(ctx, { subscribed: false });
  }},

  ...adminRoutes,
  ...callRoutes,
  ...verifyRoutes,
  ...contestRoutes,
  ...followupRoutes,
  ...callCheckRoutes,

  { method: 'GET', path: '/api/config', handler: (ctx) => ok(ctx, {
    brand: config.brand, termsVersion: config.termsVersion, freeMessages: config.freeMessages,
    packages: { android: config.play.packageName }, sandbox: config.allowSandbox, firstMessageLimit: config.firstMessageLimit,
    kvkk: {
      version: config.termsVersion,
      summary_i18n: KVKK_I18N,
      summary: 'Atay hesabını açmak için telefon numaranı, adını, doğum tarihini, cinsiyetini, şehrini, biyografini ve fotoğraflarını toplar. Yaklaşık konumun yalnızca mesafe hesabı için kullanılır, tam adresin gösterilmez. Mesajlar, hediyeler ve aramalar hizmeti sunmak için saklanır. Aramalardan kazanç elde etmek isteyen hesap için üç belge toplanır: selfie, kimlik ya da ehliyet fotoğrafı ve elektrik, su ya da internet faturası (fatura anne ya da baba adına olabilir) ile birlikte yazdığın kimlik numarası. Bu belgeler yalnızca sen ve yönetici tarafından görülür, herkese açık bir adreste yayınlanmaz; amaç yalnızca hesabın gerçek kişiye ait olduğunu kontrol etmektir. Karar verilir verilmez belgeler ve kimlik numarası silinir; yalnızca kararın kendisi, tarihi ve ret ise sebebi kalır. Hesabını sildiğinde kalan belgeler de silinir. Mesajlar otomatik olarak taranır; bir şikâyet ya da otomatik kontrolün işareti olduğunda bir yönetici mesajları okuyabilir. Verilerin Türkiye ve AB sınırları içindeki sunucularda tutulur, reklam amacıyla üçüncü taraflarla paylaşılmaz. Ücretsiz ilk dakika bittiğinde aramanın ses kaydı metne çevrilip kontrol edilir; ihlal yoksa kayıt silinir, ihlal varsa 12 ay saklanır. Hesabını Profil > Hesabımı sil ile sildiğinde profil, fotoğraf, mesaj, hediye ve arama kayıtların silinir; yalnızca vergi mevzuatı gereği satın alma kayıtları kimliğinle ilişkilendirilmeden saklanır. Sorular için: ' + config.brand.supportEmail,
    },
    booking: {
      coinsPerPerson: config.booking.coinsPerPerson,
      codeLength: config.booking.codeLength,
    },
    push: { enabled: !!config.push.serviceAccountJson },
    interests: {
      suggestions: listSuggestions(),
      maxPerUser: config.interest.maxPerUser,
      maxLength: config.interest.maxLength,
      maxOnCard: config.interest.maxOnCard,
    },
    gifts: { receiverSharePercent: config.gifts.receiverSharePercent },
    verify: { enabled: config.verify.enabled },
    earnings: { enabled: earningsOn() },
    calls: {
      voiceCoinsPerMinute: config.calls.voiceCoinsPerMinute,
      videoCoinsPerMinute: config.calls.videoCoinsPerMinute,
      freeSecondsVoice: config.calls.freeSecondsVoice,
      freeSecondsVideo: config.calls.freeSecondsVideo,
      needsBooking: true,
    },
    iceServers: [
      { urls: config.calls.ice.stun },
      ...(config.calls.ice.turnUrl ? [{ urls: [config.calls.ice.turnUrl], username: config.calls.ice.turnUsername, credential: config.calls.ice.turnCredential }] : []),
    ],
  })},

  // ---- auth -------------------------------------------------------------
  { method: 'POST', path: '/api/auth/start', handler: async (ctx) => {
    const phone = normPhone(ctx.body.phone);
    if (!validPhone(phone)) return err(ctx, 400, 'invalid_phone');
    if (!rate(`otp:${phone}`, config.auth.codesPerPhone, 10 * 60_000)) return err(ctx, 429, 'too_many_codes');
    if (!rate(`otp-ip:${ctx.ip}`, config.auth.codesPerIp, 10 * 60_000)) return err(ctx, 429, 'too_many_requests');
    const code = otpCode();
    const t = Date.now();
    run(`INSERT INTO otp(phone,code_hash,expires_at,attempts,sends,window_start) VALUES(?,?,?,0,1,?)
         ON CONFLICT(phone) DO UPDATE SET code_hash=excluded.code_hash, expires_at=excluded.expires_at, attempts=0, sends=sends+1`,
      phone, hashOtp(phone, code), t + 5 * 60_000, t);
    try {
      // the code arrives before anyone signs in, so the language comes from the account if there is one
      const smsUser = one('SELECT * FROM users WHERE phone=?', phone);
      await sendSms(phone, tr(langOf(smsUser || {}), 'sms.code', { code }));
    } catch (e) {
      console.error('sms failed', e.message);
      if (!config.otpDev) return err(ctx, 502, 'sms_failed');
    }
    return ok(ctx, { sent: true, phone, ...(config.otpDev ? { devCode: code } : {}) });
  }},

  { method: 'POST', path: '/api/auth/verify', handler: (ctx) => {
    const phone = normPhone(ctx.body.phone);
    const code = String(ctx.body.code || '').replace(/\D/g, '');
    const testNumbers = String(config.reviewPhone || '').split(',').map(x => normPhone(x.trim())).filter(Boolean);
    const isReviewer = testNumbers.includes(phone) && config.reviewCode && code === config.reviewCode;
    if (isReviewer) {
      let ru = one('SELECT * FROM users WHERE phone=?', phone);
      if (!ru) {
        const rid = id('u_');
        run('INSERT INTO users(id,phone,created_at) VALUES(?,?,?)', rid, phone, now());
        ru = one('SELECT * FROM users WHERE id=?', rid);
      }
      const rtoken = createSession(ru.id);
      return ok(ctx, { token: rtoken, user: publicUser(ru, { self: true }), needsProfile: !ru.profile_done });
    }
    const rec = one('SELECT * FROM otp WHERE phone=?', phone);
    if (!rec) return err(ctx, 400, 'code_expired');
    if (rec.expires_at < Date.now()) return err(ctx, 400, 'code_expired');
    if (rec.attempts >= 5) return err(ctx, 429, 'too_many_attempts');
    if (hashOtp(phone, code) !== rec.code_hash) {
      run('UPDATE otp SET attempts=attempts+1 WHERE phone=?', phone);
      return err(ctx, 400, 'wrong_code', { attempts_left: 4 - rec.attempts });
    }
    run('DELETE FROM otp WHERE phone=?', phone);
    let user = one('SELECT * FROM users WHERE phone=?', phone);
    if (!user) {
      if (!rate(`signup:${ctx.ip}`, config.signupsPerIpPerDay, 24 * 3600_000)) {
        return err(ctx, 429, 'signup_limit', { notice: 'Bu bağlantıdan bugün çok fazla hesap açıldı.' });
      }
      const uid = id('u_');
      run('INSERT INTO users(id,phone,created_at) VALUES(?,?,?)', uid, phone, now());
      user = one('SELECT * FROM users WHERE id=?', uid);
    }
    const token = createSession(user.id);
    return ok(ctx, { token, user: publicUser(user, { self: true }), needsProfile: !user.profile_done });
  }},

  { method: 'POST', path: '/api/auth/logout', handler: (ctx) => { destroySession(ctx.token); return ok(ctx); } },

  // ---- me ---------------------------------------------------------------
  { method: 'GET', path: '/api/me', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    // gold members get their weekly super likes topped up on any read of their own profile
    if (isGold(u)) refillSuperLikes(u);
    return ok(ctx, { user: publicUser(one('SELECT * FROM users WHERE id=?', u.id), { self: true }) });
  }},

  { method: 'PATCH', path: '/api/me', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const b = ctx.body || {};
    const sets = [], vals = [];
    const put = (col, v) => { sets.push(`${col}=?`); vals.push(v); };
    if (typeof b.name === 'string') put('name', b.name.trim().slice(0, 40));
    if (typeof b.bio === 'string') put('bio', b.bio.trim().slice(0, 400));
    if (typeof b.city === 'string') put('city', b.city.trim().slice(0, 60));
    if (typeof b.email === 'string') {
      const email = b.email.trim().slice(0, 120);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return err(ctx, 400, 'invalid_email');
      put('email', email || null);
    }
    if (typeof b.district === 'string') put('district', b.district.trim().slice(0, 60));
    if (typeof b.marital === 'string' && ['bekar', 'evli'].includes(b.marital)) put('marital', b.marital);
    if (typeof b.lang === 'string' && ['tr', 'ar', 'en', 'de', 'ru'].includes(b.lang)) put('lang', b.lang);
    if (b.tap_sound !== undefined) put('tap_sound', b.tap_sound ? 1 : 0);
    if (b.show_marital !== undefined) put('show_marital', b.show_marital ? 1 : 0);
    if (typeof b.gender === 'string' && ['kadin', 'erkek', 'diger'].includes(b.gender)) put('gender', b.gender);
    if (typeof b.seeking === 'string' && ['kadin', 'erkek', 'herkes'].includes(b.seeking)) put('seeking', b.seeking);
    if (Array.isArray(b.interests)) {
      const clean = sanitizeInterests(b.interests);
      if (clean.error === 'contact_blocked') {
        const v = registerViolation(u.id, null, clean.kind || 'contact', String(b.interests.join(' ')));
        return err(ctx, 422, 'contact_blocked', { kind: clean.kind || 'contact', notice: noticeFor(clean.kind), repeats: v.repeats, limit: v.limit, banned: v.banned });
      }
      if (clean.error) return err(ctx, clean.error === 'interest_too_long' ? 400 : 422, clean.error);
      put('interests', JSON.stringify(clean.list));
      trackCustom(clean.list);
    }
    if (b.birthdate) {
      const a = ageOf(b.birthdate);
      if (a == null || a < 18) return err(ctx, 403, 'must_be_18');
      if (a > 99) return err(ctx, 400, 'invalid_birthdate');
      put('birthdate', String(b.birthdate).slice(0, 10));
    }
    if (typeof b.lat === 'number' && typeof b.lon === 'number') {
      put('lat', b.lat); put('lon', b.lon); put('location_at', now());
    }
    if (!sets.length) return err(ctx, 400, 'nothing_to_update');
    run(`UPDATE users SET ${sets.join(',')} WHERE id=?`, ...vals, u.id);
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    return ok(ctx, { user: publicUser(fresh, { self: true }) });
  }},

  { method: 'POST', path: '/api/me/consent', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const b = ctx.body || {};
    if (b.age18 !== true) return err(ctx, 403, 'must_be_18');
    if (b.terms !== true) return err(ctx, 400, 'terms_required');
    run('UPDATE users SET age18=1, terms_version=?, terms_accepted_at=? WHERE id=?', config.termsVersion, now(), u.id);
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    return ok(ctx, { user: publicUser(fresh, { self: true }) });
  }},

  { method: 'POST', path: '/api/me/complete', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const missing = [];
    if (!u.name) missing.push('name');
    if (!u.birthdate) missing.push('birthdate');
    if (!u.gender) missing.push('gender');
    if (!u.seeking) missing.push('seeking');
    if (!u.city) missing.push('city');
    if (JSON.parse(u.photos || '[]').length === 0) missing.push('photo');
    if (!u.age18) missing.push('age18');
    // a stored selfie counts even while it waits for review: the person did their part
    if ((!u.selfie_status || u.selfie_status === 'none') && !u.selfie_photo && !u.verify_selfie) missing.push('selfie');
    if (missing.length) return err(ctx, 400, 'profile_incomplete', { missing });
    run('UPDATE users SET profile_done=1 WHERE id=?', u.id);
    return ok(ctx, { user: publicUser(one('SELECT * FROM users WHERE id=?', u.id), { self: true }) });
  }},

  // Selfie upload. The file is kept in the private verification directory, never in public/:
  // only she and an admin can read it back. With auto-approve off it waits for a person.
  { method: 'POST', path: '/api/me/selfie', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const saved = saveImage(ctx.body.dataUrl, 'selfie', u.id);
    if (saved.error) return err(ctx, saved.error === 'image_too_large' ? 413 : 400, saved.error);
    const old = u.verify_selfie;
    if (old && old !== saved.name) { try { fs.unlinkSync(path.join(config.verify.dir, path.basename(old))); } catch {} }
    // With verification on, a selfie alone is not a submission: she sends all three documents
    // together. With it off, the selfie is what the admin queue reviews.
    const status = config.selfie.autoApprove ? 'approved'
      : (u.selfie_status === 'approved' ? 'approved' : (config.verify.enabled ? 'none' : 'pending'));
    run('UPDATE users SET verify_selfie=?, selfie_status=? WHERE id=?', saved.name, status, u.id);
    audit(u.id, 'selfie.upload', u.id, { status, auto: config.selfie.autoApprove });
    return ok(ctx, { selfie_status: status, auto_approved: config.selfie.autoApprove });
  }},

  { method: 'POST', path: '/api/me/photo', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const dataUrl = String(ctx.body.dataUrl || '');
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) return err(ctx, 400, 'invalid_image');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 3 * 1024 * 1024) return err(ctx, 413, 'image_too_large');
    const photos = JSON.parse(u.photos || '[]');
    if (photos.length >= 4) return err(ctx, 400, 'photo_limit');
    const name = `${u.id}-${crypto.randomBytes(6).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
    fs.writeFileSync(path.join(config.dataDir, 'uploads', name), buf);
    photos.push(`/uploads/${name}`);
    run('UPDATE users SET photos=? WHERE id=?', JSON.stringify(photos), u.id);
    return ok(ctx, { photos });
  }},

  { method: 'POST', path: '/api/me/photo/delete', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const i = Number(ctx.body.index);
    const photos = JSON.parse(u.photos || '[]');
    if (i >= 0 && i < photos.length) photos.splice(i, 1);
    run('UPDATE users SET photos=? WHERE id=?', JSON.stringify(photos), u.id);
    return ok(ctx, { photos });
  }},

  { method: 'POST', path: '/api/me/push-token', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const token = String(ctx.body.token || '').slice(0, 400);
    if (!token) return err(ctx, 400, 'missing_token');
    registerToken(u.id, token, ctx.body.platform === 'ios' ? 'ios' : 'android');
    return ok(ctx, { registered: true });
  }},

  { method: 'DELETE', path: '/api/me/push-token', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    dropToken(String(ctx.body.token || ''));
    return ok(ctx, { removed: true });
  }},

  // Deletes the person and everything that identifies them. Purchase records are kept for
  // accounting, with the account link replaced by a random reference (Turkish tax law requires
  // the invoice trail to survive; it does not require the name).
  { method: 'DELETE', path: '/api/me', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const photos = JSON.parse(u.photos || '[]');
    for (const p of photos) {
      try { fs.unlinkSync(path.join(config.dataDir, p.replace(/^\/uploads\//, 'uploads/'))); } catch {}
    }
    dropVerifyFiles(u);
    const anonRef = 'deleted-' + crypto.randomBytes(8).toString('hex');
    run('UPDATE purchases SET user_id=? WHERE user_id=?', anonRef, u.id);
    run('DELETE FROM device_tokens WHERE user_id=?', u.id);
    run('DELETE FROM contact_blocks WHERE user_id=?', u.id);
    run('DELETE FROM reports WHERE reporter=?', u.id);
    run('UPDATE reports SET note=? WHERE target=?', '[hesap silindi]', u.id);
    run('DELETE FROM otp WHERE phone=?', u.phone);
    run('DELETE FROM sessions WHERE user_id=?', u.id);
    run('DELETE FROM users WHERE id=?', u.id);
    destroySession(ctx.token);
    return ok(ctx, { deleted: true, kept: 'purchase records without the account link' });
  }},

  // ---- discover ---------------------------------------------------------
  { method: 'GET', path: '/api/discover', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const limit = Math.min(Number(ctx.url.searchParams.get('limit') || 20), 40);
    const gb = config.discover.giftBoost;
    // Candidate pool, wider than the page so the ranking has something to work with.
    // People in incognito never enter someone else's deck.
    const pool = all(`SELECT * FROM users WHERE id<>? AND banned=0 AND hidden=0 AND profile_done=1 AND incognito=0
        AND id NOT IN (SELECT to_user FROM likes WHERE from_user=?)
        AND id NOT IN (SELECT blocked_user FROM blocks WHERE user_id=?)
        AND id NOT IN (SELECT user_id FROM blocks WHERE blocked_user=?)
        ORDER BY last_seen DESC LIMIT ?`,
      u.id, u.id, u.id, u.id, Math.min(limit * 6, 240));

    // Gift boost: coins each person received in gifts inside the window, each gift decayed by its age,
    // 100 coins received = one step, steps capped so the deck never collapses onto a few people.
    const windowMs = gb.windowHours * 3600_000;
    const since = new Date(Date.now() - windowMs).toISOString();
    const giftRows = all(`SELECT CASE WHEN mt.user_a = m.from_user THEN mt.user_b ELSE mt.user_a END AS to_user,
                                 g.coins AS coins, m.created_at AS created_at
                          FROM messages m
                          JOIN matches mt ON mt.id = m.match_id
                          JOIN gifts g ON g.key = m.gift_key
                          WHERE m.gift_key IS NOT NULL AND m.created_at >= ?`, since);
    const received = new Map();
    for (const g of giftRows) {
      const age = Math.max(0, Date.now() - Date.parse(g.created_at || 0));
      const decay = Math.max(0, 1 - age / windowMs);
      received.set(g.to_user, (received.get(g.to_user) || 0) + g.coins * decay);
    }
    const stepsOf = (uid) => Math.min(gb.maxSteps, (received.get(uid) || 0) / gb.coinsPerStep);
    // Stable per-pair jitter, +-3%: it breaks ties differently for each viewer without
    // letting chance outrank the boost.
    const jitter = (uid) => {
      let h = 2166136261;
      const key = `${u.id}:${uid}`;
      for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
      return 0.97 + 0.06 * ((h >>> 0) / 4294967296);
    };
    const hoursSince = (t) => Math.max(0, (Date.now() - Date.parse(t || 0)) / 3600_000);
    const paid = new Set(all('SELECT user_id FROM boosts WHERE ends_at>?', now()).map(r => r.user_id));

    const out = pool
      .filter(r => !u.seeking || u.seeking === 'herkes' || r.gender === u.seeking)
      .filter(r => !r.seeking || r.seeking === 'herkes' || r.seeking === u.gender)
      .filter(r => !(isGold(u) && u.browse_city) || r.city === u.browse_city)
      .map(r => ({
        row: r,
        paid: paid.has(r.id) ? 1 : 0,
        // freshness: 1 for someone online now, 0.5 at one day, 0.25 at three days.
        // The gift boost is added on that scale, so a fully boosted profile can climb about nine
        // days of inactivity but never more, and the cap keeps the top of the deck moving.
        rank: (1 / (1 + hoursSince(r.last_seen) / 24) + gb.weight * stepsOf(r.id)) * jitter(r.id),
      }))
      .sort((a, b) => (b.paid - a.paid) || (b.rank - a.rank)
        || (Date.parse(b.row.last_seen || 0) - Date.parse(a.row.last_seen || 0)))
      .slice(0, limit)
      .map(x => ({ ...publicUser(x.row), distance_km: distanceKm(u, x.row) }));
    return ok(ctx, { profiles: out, me: { lat: u.lat, lon: u.lon } });
  }},

  // passes are permanent by design, so the empty deck offers a way back: this clears only
  // the passes, never the likes, so a match and a chat can never be lost by resetting
  { method: 'POST', path: '/api/discover/reset', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const n = one("SELECT COUNT(*) AS n FROM likes WHERE from_user=? AND kind='pass'", u.id).n;
    run("DELETE FROM likes WHERE from_user=? AND kind='pass'", u.id);
    return ok(ctx, { cleared: n });
  }},

  { method: 'POST', path: '/api/likes', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const target = String(ctx.body.target || '');
    const kind = ctx.body.kind === 'pass' ? 'pass' : ctx.body.kind === 'super' ? 'super' : 'like';
    if (kind === 'super') {
      const fresh = one('SELECT * FROM users WHERE id=?', u.id);
      if ((fresh.super_likes || 0) <= 0) return err(ctx, 402, 'no_super_likes', { super_likes: 0, price: config.gold.superLikeCoins });
      run('UPDATE users SET super_likes=super_likes-1 WHERE id=?', u.id);
    }
    if (!target || target === u.id) return err(ctx, 400, 'invalid_target');
    if (!one('SELECT 1 AS v FROM users WHERE id=? AND banned=0', target)) return err(ctx, 404, 'not_found');
    if (blockedBetween(u.id, target)) return err(ctx, 403, 'blocked');
    run('INSERT INTO likes(from_user,to_user,kind,created_at) VALUES(?,?,?,?) ON CONFLICT(from_user,to_user) DO UPDATE SET kind=excluded.kind',
      u.id, target, kind, now());
    if (kind === 'pass') return ok(ctx, { match: false });
    if (kind === 'super') {
      const targetUser = one('SELECT * FROM users WHERE id=?', target);
      const L = langOf(targetUser);
      pushToUser(targetUser, { title: tr(L, 'push.super.title'), body: tr(L, 'push.super.body', { name: u.name || tr(L, 'push.anon') }), data: { type: 'superlike' } }).catch(() => {});
    }
    const back = one('SELECT kind FROM likes WHERE from_user=? AND to_user=?', target, u.id);
    if (back?.kind !== 'like' && back?.kind !== 'super') return ok(ctx, { match: false, super_likes: one('SELECT super_likes FROM users WHERE id=?', u.id).super_likes });
    const [a, b] = [u.id, target].sort();
    let m = one('SELECT * FROM matches WHERE user_a=? AND user_b=?', a, b);
    if (!m) {
      const mid = id('m_');
      run("INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted,accepted_at) VALUES(?,?,?,?,'match',1,?)", mid, a, b, now(), now());
      m = one('SELECT * FROM matches WHERE id=?', mid);
    }
    const other = one('SELECT * FROM users WHERE id=?', target);
    ctx.push(target, 'match', { matchId: m.id, user: publicUser(u) });
    ctx.push(u.id, 'match', { matchId: m.id, user: publicUser(other) });
    const targetLang = langOf(one('SELECT * FROM users WHERE id=?', target));
    webPush(target, { title: tr(targetLang, 'push.match.title'), body: tr(targetLang, 'push.match.body', { name: u.name || tr(targetLang, 'push.anon') }), data: { type: 'match', matchId: m.id } });
    webPush(u.id, { title: tr(langOf(u), 'push.match.title'), body: tr(langOf(u), 'push.match.body', { name: other.name || 'Atay' }), data: { type: 'match', matchId: m.id } });
    return ok(ctx, { match: true, matchId: m.id, user: publicUser(other) });
  }},

  // ---- matches and chat -------------------------------------------------
  { method: 'GET', path: '/api/matches', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const rows = all('SELECT * FROM matches WHERE (user_a=? OR user_b=?) AND closed=0 ORDER BY created_at DESC', u.id, u.id);
    const shape = (m) => {
      const otherId = m.user_a === u.id ? m.user_b : m.user_a;
      const other = one('SELECT * FROM users WHERE id=?', otherId);
      const last = one('SELECT * FROM messages WHERE match_id=? ORDER BY created_at DESC LIMIT 1', m.id);
      const unread = one('SELECT COUNT(*) AS n FROM messages WHERE match_id=? AND from_user<>? AND read_at IS NULL', m.id, u.id).n;
      return {
        id: m.id, created_at: m.created_at, kind: m.kind, accepted: !!m.accepted, user: publicUser(other),
        last_message: last ? { body: last.body, gift_key: last.gift_key, from_me: last.from_user === u.id, created_at: last.created_at } : null,
        unread, free_used: freeUsed(m, u.id), free_limit: config.freeMessages,
        incoming: m.kind === 'request' && m.requested_by !== u.id,
      };
    };
    const all_ = rows.map(shape);
    return ok(ctx, {
      matches: all_.filter(m => m.accepted),
      requests_in: all_.filter(m => !m.accepted && m.incoming),
      requests_out: all_.filter(m => !m.accepted && !m.incoming),
      requests_left_today: Math.max(0, config.firstMessageLimit - one("SELECT COUNT(*) AS n FROM matches WHERE requested_by=? AND kind='request' AND created_at>=?", u.id, new Date(new Date().setHours(0, 0, 0, 0)).toISOString()).n),
    });
  }},

  // ---- message requests: anyone may open a chat, 3 a day, recipient accepts ----
  { method: 'POST', path: '/api/requests', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const target = String(ctx.body.target || '');
    const body = String(ctx.body.body || '').trim().slice(0, 500);
    if (!target || target === u.id) return err(ctx, 400, 'invalid_target');
    if (!body) return err(ctx, 400, 'empty_message');
    if (u.muted_until && new Date(u.muted_until) > new Date()) return err(ctx, 403, 'muted', { until: u.muted_until });
    const verdict = inspectMessage(body);
    if (verdict.blocked) {
      const v = registerViolation(u.id, null, verdict.kind, body);
      return err(ctx, 422, 'contact_blocked', { kind: verdict.kind, match: verdict.match || null, notice: noticeFor(verdict.kind), repeats: v.repeats, mode: v.mode, action: v.action, muted_until: v.muted_until, banned: v.banned });
    }
    if (!one('SELECT 1 AS v FROM users WHERE id=? AND banned=0 AND profile_done=1', target)) return err(ctx, 404, 'not_found');
    if (blockedBetween(u.id, target)) return err(ctx, 403, 'blocked');
    const [a, b] = [u.id, target].sort();
    const existing = one('SELECT * FROM matches WHERE user_a=? AND user_b=?', a, b);
    if (existing) {
      if (!existing.accepted && existing.requested_by === u.id) return err(ctx, 409, 'request_pending');
      if (existing.accepted) return err(ctx, 409, 'chat_exists', { matchId: existing.id });
      return err(ctx, 409, 'declined_before');
    }
    const since = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
    const today = one("SELECT COUNT(*) AS n FROM matches WHERE requested_by=? AND kind='request' AND created_at>=?", u.id, since).n;
    if (today >= config.firstMessageLimit) return err(ctx, 429, 'request_limit', { used: today, limit: config.firstMessageLimit });
    const mid = id('m_');
    run("INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted,requested_by) VALUES(?,?,?,?,'request',0,?)", mid, a, b, now(), u.id);
    const msgId = id('msg_');
    run('INSERT INTO messages(id,match_id,from_user,body,created_at) VALUES(?,?,?,?,?)', msgId, mid, u.id, body, now());
    ctx.push(target, 'request', { matchId: mid, user: publicUser(u), body });
    return ok(ctx, { requestId: mid, requests_left_today: Math.max(0, config.firstMessageLimit - 1 - today) });
  }},

  { method: 'POST', path: '/api/requests/:id/accept', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    if (m.accepted) return ok(ctx, { accepted: true });
    if (m.requested_by === u.id) return err(ctx, 403, 'own_request');
    if (blockedBetween(m.user_a, m.user_b)) return err(ctx, 403, 'blocked');
    run('UPDATE matches SET accepted=1, accepted_at=? WHERE id=?', now(), m.id);
    run('UPDATE messages SET read_at=? WHERE match_id=? AND read_at IS NULL', now(), m.id);
    ctx.push(m.requested_by, 'accepted', { matchId: m.id });
    return ok(ctx, { accepted: true, matchId: m.id });
  }},

  { method: 'POST', path: '/api/requests/:id/decline', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    if (m.requested_by === u.id) return err(ctx, 403, 'own_request');
    run('UPDATE matches SET closed=1 WHERE id=?', m.id);
    return ok(ctx, { declined: true });
  }},

  { method: 'GET', path: '/api/matches/:id', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    const otherId = m.user_a === u.id ? m.user_b : m.user_a;
    const other = one('SELECT * FROM users WHERE id=?', otherId);
    // the day-after card fires here, so it appears the first time either of them opens the chat
    runFollowupSweep(ctx.push);
    return ok(ctx, {
      match: {
        followup: followupFor(m.id, u.id),
        id: m.id, created_at: m.created_at, user: publicUser(other), free_used: freeUsed(m, u.id), free_limit: config.freeMessages,
        // calls exist only after a confirmed cafe booking between the pair
        booking: (() => {
          // the newest booking whatever its state, so the chat can show a waiting request,
          // a confirmed reservation or a closed one; the code only exists once confirmed
          const b = one("SELECT b.id, b.at, b.code, b.status, b.created_by, b.coins, b.expires_at, p.name AS place_name FROM bookings b JOIN places p ON p.id=b.place_id WHERE b.match_id=? ORDER BY b.created_at DESC LIMIT 1", m.id);
          if (b && b.status !== 'confirmed') b.code = '';
          return b ? { id: b.id, at: b.at, code: b.code, place: b.place_name, place_name: b.place_name, status: b.status, created_by: b.created_by, coins: b.coins, expires_at: b.expires_at } : null;
        })(),
      },
    });
  }},

  { method: 'GET', path: '/api/matches/:id/messages', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    run('UPDATE messages SET read_at=? WHERE match_id=? AND from_user<>? AND read_at IS NULL', now(), m.id, u.id);
    const rows = all('SELECT * FROM messages WHERE match_id=? ORDER BY created_at ASC LIMIT 500', m.id);
    return ok(ctx, {
      messages: rows.map(r => ({ id: r.id, body: r.body, gift_key: r.gift_key, from_me: r.from_user === u.id, created_at: r.created_at })),
      free_used: freeUsed(m, u.id), free_limit: config.freeMessages, coins: u.coins,
    });
  }},

  { method: 'POST', path: '/api/matches/:id/messages', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    if (blockedBetween(m.user_a, m.user_b)) return err(ctx, 403, 'blocked');
    if (!m.accepted) return err(ctx, 403, 'request_pending');
    const body = String(ctx.body.body || '').trim().slice(0, 1000);
    if (!body) return err(ctx, 400, 'empty_message');
    const verdict = inspectMessage(body);
    if (verdict.blocked) {
      const v = registerViolation(u.id, m.id, verdict.kind, body);
      return err(ctx, 422, 'contact_blocked', { kind: verdict.kind, match: verdict.match || null, notice: noticeFor(verdict.kind), repeats: v.repeats, limit: v.limit, banned: v.banned });
    }
    const used = freeUsed(m, u.id);
    const member = isGold(u) && config.gold.unlimitedMessages;
    if (!member && used >= config.freeMessages && u.coins <= 0) {
      return err(ctx, 402, 'free_limit', { free_used: used, free_limit: config.freeMessages, coins: u.coins, packs: all('SELECT * FROM coin_packs ORDER BY sort') });
    }
    if (!member && used >= config.freeMessages) run('UPDATE users SET coins=coins-1 WHERE id=?', u.id);
    const mid = id('msg_');
    run('INSERT INTO messages(id,match_id,from_user,body,created_at) VALUES(?,?,?,?,?)', mid, m.id, u.id, body, now());
    const other = m.user_a === u.id ? m.user_b : m.user_a;
    const msg = { id: mid, body, from_me: false, created_at: now() };
    ctx.push(other, 'message', { matchId: m.id, message: msg });
    pushToUser(other, { title: u.name || 'Atay', body: body.slice(0, 120), data: { type: 'message', matchId: m.id } }).catch(() => {});
    const otherLang = langOf(one('SELECT * FROM users WHERE id=?', other));
    webPush(other, { title: u.name || tr(otherLang, 'push.anon'), body: body.slice(0, 120), data: { type: 'message', matchId: m.id } });
    return ok(ctx, { message: { ...msg, from_me: true }, free_used: used + 1, free_limit: config.freeMessages, coins: one('SELECT coins FROM users WHERE id=?', u.id).coins });
  }},

  { method: 'POST', path: '/api/matches/:id/gifts', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    if (blockedBetween(m.user_a, m.user_b)) return err(ctx, 403, 'blocked');
    if (!m.accepted) return err(ctx, 403, 'gift_needs_accepted_chat');
    const gift = one('SELECT * FROM gifts WHERE key=?', String(ctx.body.key || ''));
    if (!gift) return err(ctx, 404, 'unknown_gift');
    const fresh = one('SELECT coins FROM users WHERE id=?', u.id);
    if (fresh.coins < gift.coins) return err(ctx, 402, 'not_enough_coins', { coins: fresh.coins, needed: gift.coins, packs: all('SELECT * FROM coin_packs ORDER BY sort') });
    run('UPDATE users SET coins=coins-? WHERE id=?', gift.coins, u.id);
    const mid = id('msg_');
    const text = `${gift.emoji} ${gift.name}`;
    run('INSERT INTO messages(id,match_id,from_user,body,gift_key,created_at) VALUES(?,?,?,?,?,?)', mid, m.id, u.id, text, gift.key, now());
    const other = m.user_a === u.id ? m.user_b : m.user_a;
    // the receiver earns the same share here as inside a call, to the hundredth
    creditCent(other, shareCent(gift.coins, config.gifts.receiverSharePercent));
    run('INSERT INTO gift_credits(id,to_user,from_user,gift_key,coins,credit_cent,call_id,created_at) VALUES(?,?,?,?,?,?,?,?)',
      id('gc_'), other, u.id, gift.key, gift.coins, shareCent(gift.coins, config.gifts.receiverSharePercent), null, now());
    ctx.push(other, 'message', { matchId: m.id, message: { id: mid, body: text, gift_key: gift.key, from_me: false, created_at: now() } });
    webPush(other, { title: u.name || 'Atay', body: tr(langOf(one('SELECT * FROM users WHERE id=?', other)), 'push.gift.body'), data: { type: 'message', matchId: m.id } });
    return ok(ctx, { gift: gift.key, coins: one('SELECT coins FROM users WHERE id=?', u.id).coins, message: { id: mid, body: text, gift_key: gift.key, from_me: true, created_at: now() } });
  }},

  // ---- coins ------------------------------------------------------------
  { method: 'GET', path: '/api/catalog', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const owned = new Set(all('SELECT theme_key FROM user_themes WHERE user_id=?', u.id).map(r => r.theme_key));
    return ok(ctx, {
      gifts: all('SELECT * FROM gifts ORDER BY sort'),
      packs: all('SELECT * FROM coin_packs ORDER BY sort'),
      themes: all('SELECT key,name,coins,vars,sort FROM themes WHERE active=1 ORDER BY sort').map(t => ({
        key: t.key, name: t.name, coins: t.coins, vars: JSON.parse(t.vars || '{}'),
        owned: t.coins === 0 || owned.has(t.key),
      })),
      theme: u.theme || 'krem',
      coins: u.coins, free_messages: config.freeMessages,
      web_checkout: webCheckoutState().enabled,
    });
  }},

  // A theme is bought once with coins and then applied as the app's skin.
  { method: 'POST', path: '/api/themes/:key/buy', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const t = one('SELECT * FROM themes WHERE key=? AND active=1', String(ctx.params.key));
    if (!t) return err(ctx, 404, 'unknown_theme');
    if (one('SELECT 1 AS v FROM user_themes WHERE user_id=? AND theme_key=?', u.id, t.key)) return err(ctx, 409, 'already_owned');
    if (u.coins < t.coins) return err(ctx, 402, 'not_enough_coins', { coins: u.coins, needed: t.coins });
    run('UPDATE users SET coins=coins-? WHERE id=?', t.coins, u.id);
    run('INSERT INTO user_themes(user_id,theme_key,created_at) VALUES(?,?,?)', u.id, t.key, now());
    run('UPDATE users SET theme=? WHERE id=?', t.key, u.id);
    return ok(ctx, { theme: t.key, coins: one('SELECT coins FROM users WHERE id=?', u.id).coins });
  }},

  { method: 'POST', path: '/api/me/theme', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const t = one('SELECT * FROM themes WHERE key=? AND active=1', String(ctx.body.key || ''));
    if (!t) return err(ctx, 404, 'unknown_theme');
    const owns = t.coins === 0 || one('SELECT 1 AS v FROM user_themes WHERE user_id=? AND theme_key=?', u.id, t.key);
    if (!owns) return err(ctx, 403, 'theme_not_owned');
    run('UPDATE users SET theme=? WHERE id=?', t.key, u.id);
    return ok(ctx, { theme: t.key });
  }},

  { method: 'POST', path: '/api/billing/verify', handler: async (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const productId = String(ctx.body.productId || '');
    const purchaseToken = String(ctx.body.purchaseToken || '');
    if (!productId || !purchaseToken) return err(ctx, 400, 'missing_purchase');
    const pack = one('SELECT * FROM coin_packs WHERE play_product_id=?', productId);
    if (!pack) return err(ctx, 404, 'unknown_product');
    if (one('SELECT 1 AS v FROM purchases WHERE purchase_token=?', purchaseToken)) return err(ctx, 409, 'already_used');
    try {
      const res = await verifyPlayPurchase({ productId, purchaseToken, pack });
      run('INSERT INTO purchases(id,user_id,product_id,purchase_token,coins,status,created_at,raw) VALUES(?,?,?,?,?,?,?,?)',
        id('p_'), u.id, productId, purchaseToken, res.coins, res.sandbox ? 'sandbox' : 'verified', now(), JSON.stringify(res).slice(0, 4000));
      run('UPDATE users SET coins=coins+? WHERE id=?', res.coins, u.id);
      return ok(ctx, { coins: one('SELECT coins FROM users WHERE id=?', u.id).coins, credited: res.coins });
    } catch (e) {
      console.error('billing', e.message);
      return err(ctx, 400, e.message);
    }
  }},

  // ---- safety -----------------------------------------------------------
  // ---- web checkout seam: off unless WEB_CHECKOUT=1, no provider credentials ship in the repo ----
  { method: 'POST', path: '/api/checkout/order', handler: async (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    if (!config.webCheckout.enabled) return err(ctx, 503, 'web_checkout_disabled');
    const pack = one('SELECT * FROM coin_packs WHERE key=?', String(ctx.body.pack || ''));
    if (!pack) return err(ctx, 404, 'unknown_pack');
    try {
      const order = await createWebOrder({ user: u, pack });
      return ok(ctx, { order });
    } catch (e) { return err(ctx, e.status || 502, e.message); }
  }},

  { method: 'POST', path: '/api/checkout/webhook', handler: async (ctx) => {
    if (!config.webCheckout.enabled) return err(ctx, 503, 'web_checkout_disabled');
    try {
      const r = await confirmWebOrder({ headers: ctx.req.headers, body: ctx.body, raw: ctx.rawBody });
      return ok(ctx, r);
    } catch (e) { return err(ctx, e.status || 400, e.message); }
  }},

  { method: 'POST', path: '/api/reports', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const target = String(ctx.body.target || '');
    const reason = String(ctx.body.reason || '').slice(0, 40);
    const note = String(ctx.body.note || '').slice(0, 500);
    if (!target || !reason) return err(ctx, 400, 'missing_fields');
    if (!one('SELECT 1 AS v FROM users WHERE id=?', target)) return err(ctx, 404, 'not_found');
    if (!rate(`report:${u.id}`, 10, 24 * 3600_000)) return err(ctx, 429, 'too_many_reports');
    run('INSERT INTO reports(id,reporter,target,reason,note,created_at) VALUES(?,?,?,?,?,?)', id('r_'), u.id, target, reason, note, now());
    // distinct reporters, not report count: one person pressing twice changes nothing
    const reporters = one('SELECT COUNT(DISTINCT reporter) AS n FROM reports WHERE target=?', target).n;
    const t = one('SELECT id, hidden, banned FROM users WHERE id=?', target);
    let hidden = !!t.hidden, banned = !!t.banned;
    if (t && !banned && reporters >= config.moderation.reportBan) {
      run('UPDATE users SET banned=1, banned_reason=? WHERE id=?', `rapor_${reporters}`, target);
      run('INSERT INTO admin_audit(id,admin_id,action,target,meta,created_at) VALUES(?,?,?,?,?,?)', id('aa_'), 'system', 'user.auto_ban_reports', target, JSON.stringify({ reporters }), now());
      banned = true;
    } else if (t && !banned && !hidden && reporters >= config.moderation.reportHide) {
      run('UPDATE users SET hidden=1 WHERE id=?', target);
      run('INSERT INTO admin_audit(id,admin_id,action,target,meta,created_at) VALUES(?,?,?,?,?,?)', id('aa_'), 'system', 'user.hidden_reports', target, JSON.stringify({ reporters }), now());
      hidden = true;
    }
    for (const c of all("SELECT * FROM calls WHERE status IN ('requested','active') AND ((caller=? AND callee=?) OR (caller=? AND callee=?))", u.id, target, target, u.id)) {
      run('UPDATE calls SET status=?, ended_at=?, ended_reason=? WHERE id=?', 'ended', now(), 'reported', c.id);
      ctx.push(c.caller, 'call:ended', { callId: c.id, reason: 'reported' });
      ctx.push(c.callee, 'call:ended', { callId: c.id, reason: 'reported' });
    }
    return ok(ctx, { received: true, hidden, banned, reporters });
  }},

  { method: 'POST', path: '/api/blocks', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const target = String(ctx.body.target || '');
    if (!target || target === u.id) return err(ctx, 400, 'invalid_target');
    run('INSERT INTO blocks(user_id,blocked_user,created_at) VALUES(?,?,?) ON CONFLICT DO NOTHING', u.id, target, now());
    run('UPDATE matches SET closed=1 WHERE (user_a=? AND user_b=?) OR (user_a=? AND user_b=?)', u.id, target, target, u.id);
    for (const c of all("SELECT * FROM calls WHERE status IN ('requested','active') AND ((caller=? AND callee=?) OR (caller=? AND callee=?))", u.id, target, target, u.id)) {
      run('UPDATE calls SET status=?, ended_at=?, ended_reason=? WHERE id=?', 'ended', now(), 'blocked', c.id);
      ctx.push(c.caller, 'call:ended', { callId: c.id, reason: 'blocked' });
      ctx.push(c.callee, 'call:ended', { callId: c.id, reason: 'blocked' });
    }
    return ok(ctx, { blocked: true });
  }},

  { method: 'GET', path: '/api/blocks', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const rows = all('SELECT b.blocked_user, u.name, u.photos FROM blocks b JOIN users u ON u.id=b.blocked_user WHERE b.user_id=?', u.id);
    return ok(ctx, { blocked: rows.map(r => ({ id: r.blocked_user, name: r.name, photos: JSON.parse(r.photos || '[]') })) });
  }},

  { method: 'DELETE', path: '/api/blocks/:id', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    run('DELETE FROM blocks WHERE user_id=? AND blocked_user=?', u.id, ctx.params.id);
    return ok(ctx, { unblocked: true });
  }},

  // ---- cafe booking: 200 coins per person, bought for the booking itself ----
  { method: 'GET', path: '/api/places', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const cities = all('SELECT city, COUNT(*) AS n FROM places WHERE active=1 GROUP BY city ORDER BY n DESC, city');
    const asked = String(ctx.url.searchParams.get('city') || '').trim();
    const known = (c) => cities.some(x => x.city === c);
    // the account's city if we hold one and we have places there, otherwise the first city
    const city = known(asked) ? asked : (known(u.city) ? u.city : (cities[0]?.city || 'İstanbul'));
    return ok(ctx, {
      cities, city,
      places: all('SELECT * FROM places WHERE active=1 AND city=? ORDER BY sort, name', city),
      coins_per_person: config.booking.coinsPerPerson,
    });
  }},

  { method: 'GET', path: '/api/matches/:id/booking', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    expireBookings();
    const b = one("SELECT b.*, p.name AS place_name, p.district AS place_district FROM bookings b JOIN places p ON p.id=b.place_id WHERE b.match_id=? ORDER BY b.created_at DESC LIMIT 1", m.id);
    // the code only exists once the other side accepted: before that there is no reservation
    if (b && b.status !== 'confirmed') b.code = '';
    return ok(ctx, { booking: b || null, coins_per_person: config.booking.coinsPerPerson, accept_minutes: config.booking.acceptMinutes });
  }},

  // ---- the other side answers the booking request ----
  { method: 'POST', path: '/api/bookings/:id/accept', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const b = one('SELECT * FROM bookings WHERE id=?', ctx.params.id);
    if (!b) return err(ctx, 404, 'not_found');
    if (!matchFor(b.match_id, u.id)) return err(ctx, 404, 'not_found');
    if (b.created_by === u.id) return err(ctx, 403, 'own_booking');
    if (b.status !== 'pending') return err(ctx, 409, 'booking_not_pending', { status: b.status });
    if (b.expires_at && Date.parse(b.expires_at) <= Date.now()) { expireBookings(); return err(ctx, 409, 'booking_expired'); }
    // the reservation only exists once she accepts, so the code is made here and nowhere else
    const code = String(Math.floor(Math.random() * 10 ** config.booking.codeLength)).padStart(config.booking.codeLength, '0');
    try {
      db.exec('BEGIN IMMEDIATE');
      const g = one('SELECT status FROM bookings WHERE id=?', b.id);
      if (!g || g.status !== 'pending') { db.exec('ROLLBACK'); return err(ctx, 409, 'booking_not_pending', { status: g?.status }); }
      run("UPDATE bookings SET status='confirmed', decided_at=?, decided_by=?, code=? WHERE id=?", now(), u.id, code, b.id);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch {}
      return err(ctx, 500, 'booking_failed');
    }
    ctx.push(b.created_by, 'booking:accepted', { matchId: b.match_id, bookingId: b.id });
    ctx.push(u.id, 'booking:accepted', { matchId: b.match_id, bookingId: b.id });
    {
      const L = langOf(one('SELECT * FROM users WHERE id=?', b.created_by));
      webPush(b.created_by, { title: tr(L, 'push.booking.accepted.title'), body: tr(L, 'push.booking.accepted.body', { name: u.name || tr(L, 'push.anon') }), data: { type: 'booking', matchId: b.match_id } });
    }
    return ok(ctx, { booking: one('SELECT b.*, p.name AS place_name, p.district AS place_district FROM bookings b JOIN places p ON p.id=b.place_id WHERE b.id=?', b.id), coins: one('SELECT coins FROM users WHERE id=?', u.id).coins });
  }},

  { method: 'POST', path: '/api/bookings/:id/decline', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const b = one('SELECT * FROM bookings WHERE id=?', ctx.params.id);
    if (!b) return err(ctx, 404, 'not_found');
    if (!matchFor(b.match_id, u.id)) return err(ctx, 404, 'not_found');
    if (b.created_by === u.id) return err(ctx, 403, 'own_booking');
    if (b.status !== 'pending') return err(ctx, 409, 'booking_not_pending', { status: b.status });
    try {
      db.exec('BEGIN IMMEDIATE');
      const g = one('SELECT status, held_coins, created_by FROM bookings WHERE id=?', b.id);
      if (!g || g.status !== 'pending') { db.exec('ROLLBACK'); return err(ctx, 409, 'booking_not_pending', { status: g?.status }); }
      run("UPDATE bookings SET status='cancelled', decided_at=?, decided_by=?, cancelled_at=?, cancelled_by=? WHERE id=?", now(), u.id, now(), u.id, b.id);
      run('UPDATE users SET coins=coins+? WHERE id=?', g.held_coins || 0, g.created_by);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch {}
      return err(ctx, 500, 'booking_failed');
    }
    ctx.push(b.created_by, 'booking:declined', { matchId: b.match_id, bookingId: b.id });
    {
      const L = langOf(one('SELECT * FROM users WHERE id=?', b.created_by));
      webPush(b.created_by, { title: tr(L, 'push.booking.declined.title'), body: tr(L, 'push.booking.declined.body', { name: u.name || tr(L, 'push.anon') }), data: { type: 'booking', matchId: b.match_id } });
    }
    return ok(ctx, { booking: one('SELECT b.*, p.name AS place_name, p.district AS place_district FROM bookings b JOIN places p ON p.id=b.place_id WHERE b.id=?', b.id), coins: one('SELECT coins FROM users WHERE id=?', u.id).coins });
  }},

  { method: 'POST', path: '/api/matches/:id/bookings', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    if (!m.accepted) return err(ctx, 403, 'request_pending');
    if (blockedBetween(m.user_a, m.user_b)) return err(ctx, 403, 'blocked');
    // a second meeting is a normal booking; the only difference is the link back to the first one
    let secondOf = null;
    if (ctx.body.secondOf) {
      const first = one('SELECT * FROM bookings WHERE id=? AND match_id=?', String(ctx.body.secondOf), m.id);
      if (!first || first.status !== 'confirmed' || !first.followup_prompted_at) return err(ctx, 400, 'invalid_second_of');
      const answers = all('SELECT verdict FROM booking_feedback WHERE booking_id=?', first.id);
      if (answers.length !== 2 || !answers.every(a => a.verdict === 'good')) return err(ctx, 403, 'no_second_meeting');
      if (one('SELECT 1 AS v FROM bookings WHERE second_of=?', first.id)) return err(ctx, 409, 'second_exists');
      secondOf = first.id;
    }
    const place = one('SELECT * FROM places WHERE id=? AND active=1', String(ctx.body.placeId || ''));
    if (!place) return err(ctx, 404, 'unknown_place');
    const at = String(ctx.body.at || '').trim();
    const when = new Date(at);
    if (!at || Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60_000) return err(ctx, 400, 'invalid_time');
    // One live booking per pair. A meeting whose time has passed no longer counts as live, so the
    // two of them can arrange another one without cancelling the one they already had.
    const existing = one("SELECT id, status, at, expires_at FROM bookings WHERE match_id=? AND status IN ('pending','confirmed') ORDER BY created_at DESC LIMIT 1", m.id);
    const live = existing && (existing.status === 'pending'
      ? Date.parse(existing.expires_at) > Date.now()
      : Date.parse(existing.at) > Date.now() - 3600e3);
    if (live) return err(ctx, 409, 'booking_exists', { bookingId: existing.id });
    const total = config.booking.coinsPerPerson * 2;
    const fresh = one('SELECT coins FROM users WHERE id=?', u.id);
    if (fresh.coins < total) return err(ctx, 402, 'not_enough_coins', { coins: fresh.coins, needed: total, packs: all('SELECT * FROM coin_packs ORDER BY sort') });
    // the coins leave the balance now and are held: they cannot be spent, and they come back
    // whole if the other side declines or the request runs out of time
    const bid = id('bk_');
    const windowEnd = Date.now() + config.booking.acceptMinutes * 60_000;
    const expiresAt = new Date(Math.min(windowEnd, when.getTime())).toISOString();
    try {
      db.exec('BEGIN IMMEDIATE');
      run('UPDATE users SET coins=coins-? WHERE id=?', total, u.id);
      run("INSERT INTO bookings(id,match_id,place_id,created_by,at,code,coins,status,created_at,held_coins,expires_at,second_of) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        bid, m.id, place.id, u.id, when.toISOString(), '', total, 'pending', now(), total, expiresAt, secondOf);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch {}
      return err(ctx, 500, 'booking_failed');
    }
    const other = m.user_a === u.id ? m.user_b : m.user_a;
    ctx.push(other, 'booking', { matchId: m.id, bookingId: bid });
    {
      const otherUser = one('SELECT * FROM users WHERE id=?', other);
      const L = langOf(otherUser);
      pushToUser(otherUser, { title: tr(L, 'push.booking.title'), body: tr(L, 'push.booking.ask.body', { name: u.name || tr(L, 'push.anon'), place: place.name }), data: { type: 'booking', matchId: m.id } }).catch(() => {});
      webPush(other, { title: tr(L, 'push.booking.title'), body: tr(L, 'push.booking.ask.body', { name: u.name || tr(L, 'push.anon'), place: place.name }), data: { type: 'booking', matchId: m.id } });
    }
    return ok(ctx, { booking: one('SELECT b.*, p.name AS place_name, p.district AS place_district FROM bookings b JOIN places p ON p.id=b.place_id WHERE b.id=?', bid), coins: one('SELECT coins FROM users WHERE id=?', u.id).coins });
  }},

  // Cancelling closes the booking. Coins stay: they were paid for the booking, not the drinks.
  { method: 'POST', path: '/api/bookings/:id/cancel', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const b = one('SELECT * FROM bookings WHERE id=?', ctx.params.id);
    if (!b) return err(ctx, 404, 'not_found');
    const m = matchFor(b.match_id, u.id); if (!m) return err(ctx, 404, 'not_found');
    if (!['pending', 'confirmed'].includes(b.status)) return err(ctx, 409, 'already_closed');
    // a request he withdraws himself has no reservation behind it, so the held coins come back;
    // a confirmed booking keeps the original rule and is not refunded
    const refund = b.status === 'pending' ? (b.held_coins || 0) : 0;
    try {
      db.exec('BEGIN IMMEDIATE');
      const g = one('SELECT status, held_coins FROM bookings WHERE id=?', b.id);
      if (!g || !['pending', 'confirmed'].includes(g.status)) { db.exec('ROLLBACK'); return err(ctx, 409, 'already_closed'); }
      run("UPDATE bookings SET status='cancelled', cancelled_at=?, cancelled_by=? WHERE id=?", now(), u.id, b.id);
      if (g.status === 'pending' && g.held_coins) run('UPDATE users SET coins=coins+? WHERE id=?', g.held_coins, b.created_by);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch {}
      return err(ctx, 500, 'booking_failed');
    }
    ctx.push(b.created_by === u.id ? (m.user_a === u.id ? m.user_b : m.user_a) : b.created_by, 'booking:declined', { matchId: b.match_id, bookingId: b.id });
    return ok(ctx, { cancelled: true, refunded: refund, notice: refund ? 'İstek geri çekildi, altın iade edildi.' : 'Rezervasyon kapatıldı. Altın iadesi yapılmaz.' });
  }},

  // ---- gold: undo is unlimited for members, free tier has none ----
  { method: 'POST', path: '/api/likes/undo', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if (!isGold(fresh)) return err(ctx, 403, 'gold_only');
    const last = one('SELECT * FROM likes WHERE from_user=? ORDER BY created_at DESC LIMIT 1', u.id);
    if (!last) return err(ctx, 404, 'nothing_to_undo');
    run('DELETE FROM likes WHERE from_user=? AND to_user=?', u.id, last.to_user);
    return ok(ctx, { undone: last.to_user, kind: last.kind });
  }},

  ...goldRoutes,
];
