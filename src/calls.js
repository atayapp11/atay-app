import { config } from './config.js';
import { t as tr, langOf } from './i18n.js';
import { db, all, one, run, id, now } from './db.js';
import { ageOf, blockedBetween, matchFor, publicUser } from './auth.js';
import { send } from './server.js';
import { pushToUser } from './push.js';
import { canEarn } from './verify.js';
import { creditCent, shareCent } from './wallet.js';
import { earningsOn } from './earnings.js';

const ok = (ctx, obj = {}) => send(ctx.res, 200, { ok: true, ...obj });
const err = (ctx, code, message, extra = {}) => send(ctx.res, code, { error: message, ...extra });

function auth(ctx, { profile = false } = {}) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (ctx.user.banned) { err(ctx, 403, 'banned'); return null; }
  if (profile && !ctx.user.profile_done) { err(ctx, 409, 'profile_incomplete'); return null; }
  return ctx.user;
}

// A call needs: an accepted chat, no block, the other side allowing calls, and a confirmed
// cafe booking between the two. Nothing to call before the booking: no button, no route.
export function callGate(match, viewer) {
  const otherId = match.user_a === viewer.id ? match.user_b : match.user_a;
  const other = one('SELECT * FROM users WHERE id=?', otherId);
  if (!match.accepted) return { can: false, reason: 'request_pending', other };
  if (match.closed) return { can: false, reason: 'chat_closed', other };
  if (!other || other.banned) return { can: false, reason: 'unavailable', other };
  if (blockedBetween(match.user_a, match.user_b)) return { can: false, reason: 'blocked', other };
  if (!other.allow_calls) return { can: false, reason: 'calls_off', other };
  // an account that has not been verified cannot collect money from calls, so there is nothing
  // to call yet. The reason stays neutral: the caller never learns why she is unavailable.
  if (!canEarn(other)) return { can: false, reason: 'calls_off', other };
  const booking = one("SELECT b.*, p.name AS place_name FROM bookings b JOIN places p ON p.id=b.place_id WHERE b.match_id=? AND b.status='confirmed' ORDER BY b.created_at DESC LIMIT 1", match.id);
  if (!booking) return { can: false, reason: 'needs_booking', other };
  return { can: true, other, booking };
}

// Every voice call between a mutual-like pair starts with one free minute.
// Video never has a free window, and an accepted request (no mutual like) has none either.
export function freeSecondsFor(match, kind = 'audio') {
  if (kind === 'video') return config.calls.freeSecondsVideo;
  if (match.kind !== 'match') return 0;
  return config.calls.freeSecondsVoice;
}

export const rateFor = (kind) => (kind === 'video' ? config.calls.videoCoinsPerMinute : config.calls.voiceCoinsPerMinute);

function callView(c, viewerId) {
  const otherId = c.caller === viewerId ? c.callee : c.caller;
  const other = one('SELECT * FROM users WHERE id=?', otherId);
  return {
    id: c.id, match_id: c.match_id, kind: c.kind, status: c.status, caller: c.caller === viewerId,
    created_at: c.created_at, answered_at: c.answered_at, ended_at: c.ended_at, ended_reason: c.ended_reason,
    free_seconds: c.free_seconds, coins_charged: c.coins_charged, billed_minutes: c.billed_minutes,
    earned_cent: c.callee_earned_cent || 0,
    user: publicUser(other), coins: one('SELECT coins FROM users WHERE id=?', viewerId)?.coins ?? 0,
    coins_per_minute: c.rate,
  };
}

// A decline or an expired request both reach the caller as one neutral reason,
// so a decline can never be used to pester someone.
function endCall(c, reason, ctx, callerReason) {
  if (['ended', 'declined', 'expired'].includes(c.status)) return c;
  const status = reason === 'declined' ? 'declined' : reason === 'expired' ? 'expired' : 'ended';
  run('UPDATE calls SET status=?, ended_at=?, ended_reason=? WHERE id=?', status, now(), reason, c.id);
  const fresh = one('SELECT * FROM calls WHERE id=?', c.id);
  ctx.push(c.caller, 'call:ended', { callId: c.id, reason: callerReason || reason, call: callView(fresh, c.caller) });
  ctx.push(c.callee, 'call:ended', { callId: c.id, reason, call: callView(fresh, c.callee) });
  return fresh;
}

// Runs every few seconds: charges the caller per started minute and ends the call when coins run out.
export function startCallTicker(push) {
  setInterval(() => {
    const active = all("SELECT * FROM calls WHERE status='active'");
    for (const c of active) {
      const started = new Date(c.answered_at || c.created_at).getTime();
      const elapsed = Math.floor((Date.now() - started) / 1000);
      const billable = Math.max(0, elapsed - c.free_seconds);
      if (c.free_seconds > 0 && elapsed >= c.free_seconds && !c.free_used) {
        run('UPDATE calls SET free_used=1 WHERE id=?', c.id);
        c.free_used = 1;
      }
      const minutes = Math.floor(billable / 60);
      if (minutes > c.billed_minutes) {
        const rate = c.rate || config.calls.voiceCoinsPerMinute;
        const newMinutes = minutes - c.billed_minutes;
        const due = newMinutes * rate;
        // the receiver's share in hundredths of a coin, video only: 10 a minute pays her 4. A voice
        // minute credits her nothing, the whole 5 stays with the platform. The remainder is kept
        // rather than rounded away.
        const shareCent = c.kind === 'video' ? newMinutes * Math.round(rate * 100 * config.calls.receiverSharePercent / 100) : 0;
        const caller = one('SELECT coins FROM users WHERE id=?', c.caller);
        if (!caller || caller.coins < due) {
          run('UPDATE calls SET status=?, ended_at=?, ended_reason=? WHERE id=?', 'ended', now(), 'coins_exhausted', c.id);
          const fresh = one('SELECT * FROM calls WHERE id=?', c.id);
          push(c.caller, 'call:ended', { callId: c.id, reason: 'coins_exhausted', call: callView(fresh, c.caller) });
          push(c.callee, 'call:ended', { callId: c.id, reason: 'coins_exhausted', call: callView(fresh, c.callee) });
          continue;
        }
        // charge and credit land together or not at all, and a second tick cannot pay for the
        // same minute again: the call row is re-read inside the transaction
        try {
          db.exec('BEGIN IMMEDIATE');
          const guard = one('SELECT billed_minutes, status FROM calls WHERE id=?', c.id);
          if (!guard || guard.status !== 'active' || guard.billed_minutes >= minutes) { db.exec('ROLLBACK'); continue; }
          run('UPDATE users SET coins=coins-? WHERE id=?', due, c.caller);
          creditCent(c.callee, shareCent);
          run('UPDATE calls SET billed_minutes=?, coins_charged=coins_charged+?, callee_earned_cent=callee_earned_cent+? WHERE id=?', minutes, due, shareCent, c.id);
          db.exec('COMMIT');
          push(c.caller, 'call:charged', { callId: c.id, minutes, charged: due, coins: caller.coins - due });
          push(c.callee, 'call:earned', { callId: c.id, earned_cent: one('SELECT callee_earned_cent FROM calls WHERE id=?', c.id)?.callee_earned_cent || 0, coins: one('SELECT coins FROM users WHERE id=?', c.callee)?.coins ?? 0 });
        } catch (e) {
          try { db.exec('ROLLBACK'); } catch {}
          console.error('call billing failed', e.message);
        }
      }
    }
    // unanswered rings expire
    for (const c of all("SELECT * FROM calls WHERE status='requested'")) {
      const age = (Date.now() - new Date(c.created_at).getTime()) / 1000;
      if (age > config.calls.requestSeconds) {
        run('UPDATE calls SET status=?, ended_at=?, ended_reason=? WHERE id=?', 'expired', now(), 'expired', c.id);
        push(c.caller, 'call:ended', { callId: c.id, reason: 'unavailable' });
        push(c.callee, 'call:ended', { callId: c.id, reason: 'expired' });
      }
    }
  }, 5000);
}

export const callRoutes = [
  { method: 'GET', path: '/api/matches/:id/call-status', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    const gate = callGate(m, u);
    const live = one("SELECT * FROM calls WHERE match_id=? AND status IN ('requested','active') ORDER BY created_at DESC LIMIT 1", m.id);
    return ok(ctx, {
      can_call: gate.can, reason: gate.reason || null,
      has_booking: !!gate.booking, booking: gate.booking ? { id: gate.booking.id, at: gate.booking.at, place: gate.booking.place_name } : null,
      free_seconds: freeSecondsFor(m, 'audio'), free_seconds_video: freeSecondsFor(m, 'video'),
      coins_per_minute: rateFor('audio'), video_coins_per_minute: rateFor('video'),
      allow_calls: !!u.allow_calls, other_allow_calls: !!gate.other?.allow_calls,
      active_call: live ? callView(live, u.id) : null,
    });
  }},

  { method: 'POST', path: '/api/matches/:id/calls', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const m = matchFor(ctx.params.id, u.id); if (!m) return err(ctx, 404, 'not_found');
    const gate = callGate(m, u);
    if (!gate.can) return err(ctx, 403, gate.reason || 'cannot_call', { has_booking: !!gate.booking });
    if (!u.allow_calls) return err(ctx, 403, 'calls_off_self');
    const busy = one("SELECT 1 AS v FROM calls WHERE (caller=? OR callee=?) AND status IN ('requested','active') LIMIT 1", u.id, u.id);
    if (busy) return err(ctx, 409, 'already_in_call');
    const kind = ctx.body.kind === 'video' ? 'video' : 'audio';
    // no free ride on an empty wallet: a call that cannot pay for its first minute never starts
    const rate = rateFor(kind);
    const wallet = one('SELECT coins FROM users WHERE id=?', u.id)?.coins ?? 0;
    if (wallet < rate) return err(ctx, 402, 'not_enough_coins', { coins: wallet, needed: rate, packs: all('SELECT * FROM coin_packs ORDER BY sort') });
    const cid = id('c_');
    run('INSERT INTO calls(id,match_id,caller,callee,kind,status,created_at,free_seconds,rate) VALUES(?,?,?,?,?,?,?,?,?)',
      cid, m.id, u.id, gate.other.id, kind, 'requested', now(), freeSecondsFor(m, kind), rateFor(kind));
    const c = one('SELECT * FROM calls WHERE id=?', cid);
    ctx.push(gate.other.id, 'call:request', { call: callView(c, gate.other.id) });
    // the phone has to know even when the app is in the background
    {
      const L = langOf(gate.other);
      pushToUser(gate.other.id, {
        title: 'Atay',
        body: tr(L, 'push.call.body', { name: u.name || tr(L, 'push.anon') }),
        data: { type: 'call_request', callId: cid, kind },
      }).catch(() => {});
    }
    return ok(ctx, { call: callView(c, u.id) });
  }},

  { method: 'POST', path: '/api/calls/:id/answer', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const c = one('SELECT * FROM calls WHERE id=?', ctx.params.id);
    if (!c || c.callee !== u.id) return err(ctx, 404, 'not_found');
    if (c.status !== 'requested') return err(ctx, 409, 'not_requested');
    if (ctx.body.accept === false) {
      const ended = endCall(c, 'declined', ctx, 'unavailable');
      return ok(ctx, { call: callView(ended, u.id) });
    }
    // she earns from this call, so she has to be verified first
    if (!canEarn(u)) return err(ctx, 403, 'verification_required');
    run('UPDATE calls SET status=?, answered_at=? WHERE id=?', 'active', now(), c.id);
    const fresh = one('SELECT * FROM calls WHERE id=?', c.id);
    ctx.push(c.caller, 'call:answered', { callId: c.id, call: callView(fresh, c.caller) });
    return ok(ctx, { call: callView(fresh, u.id) });
  }},

  { method: 'POST', path: '/api/calls/:id/signal', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const c = one('SELECT * FROM calls WHERE id=?', ctx.params.id);
    if (!c || (c.caller !== u.id && c.callee !== u.id)) return err(ctx, 404, 'not_found');
    if (c.status !== 'active' && c.status !== 'requested') return err(ctx, 409, 'call_ended');
    const to = c.caller === u.id ? c.callee : c.caller;
    const payload = ctx.body.payload;
    if (!payload) return err(ctx, 400, 'empty_signal');
    ctx.push(to, 'call:signal', { callId: c.id, from: u.id, type: String(ctx.body.type || 'ice').slice(0, 12), payload });
    return ok(ctx, { relayed: true });
  }},

  { method: 'GET', path: '/api/calls/:id', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const c = one('SELECT * FROM calls WHERE id=?', ctx.params.id);
    if (!c || (c.caller !== u.id && c.callee !== u.id)) return err(ctx, 404, 'not_found');
    return ok(ctx, { call: callView(c, u.id) });
  }},

  { method: 'POST', path: '/api/calls/:id/ping', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const c = one('SELECT * FROM calls WHERE id=?', ctx.params.id);
    if (!c || (c.caller !== u.id && c.callee !== u.id)) return err(ctx, 404, 'not_found');
    const elapsed = c.answered_at ? Math.floor((Date.now() - new Date(c.answered_at).getTime()) / 1000) : 0;
    return ok(ctx, { call: callView(c, u.id), elapsed, free_left: Math.max(0, c.free_seconds - elapsed) });
  }},

  { method: 'POST', path: '/api/calls/:id/end', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const c = one('SELECT * FROM calls WHERE id=?', ctx.params.id);
    if (!c || (c.caller !== u.id && c.callee !== u.id)) return err(ctx, 404, 'not_found');
    const reason = ['hangup', 'reported', 'blocked', 'network', 'coins_exhausted'].includes(ctx.body.reason) ? ctx.body.reason : 'hangup';
    const ended = endCall(c, reason, ctx);
    return ok(ctx, { call: callView(ended, u.id) });
  }},

  // gifts inside a live call: the sender pays as in chat, the receiver gets a share back,
  // and the gift lands in the chat history so it reads like any other gift.
  { method: 'POST', path: '/api/calls/:id/gifts', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const c = one('SELECT * FROM calls WHERE id=?', ctx.params.id);
    if (!c || (c.caller !== u.id && c.callee !== u.id)) return err(ctx, 404, 'not_found');
    if (c.status !== 'active') return err(ctx, 409, 'call_not_active');
    const gift = one('SELECT * FROM gifts WHERE key=?', String(ctx.body.key || ''));
    if (!gift) return err(ctx, 404, 'unknown_gift');
    const sender = one('SELECT coins FROM users WHERE id=?', u.id);
    if (sender.coins < gift.coins) return err(ctx, 402, 'not_enough_coins', { coins: sender.coins, needed: gift.coins, packs: all('SELECT * FROM coin_packs ORDER BY sort') });
    const to = c.caller === u.id ? c.callee : c.caller;
    // She earns the same share of a gift inside a call as of one in the chat; the fraction is kept
    // in hundredths and the credit is written down, so the earnings screen can show it exactly.
    const share = shareCent(gift.coins, config.gifts.receiverSharePercent);
    run('UPDATE users SET coins=coins-? WHERE id=?', gift.coins, u.id);
    creditCent(to, share);
    run('INSERT INTO gift_credits(id,to_user,from_user,gift_key,coins,credit_cent,call_id,created_at) VALUES(?,?,?,?,?,?,?,?)',
      id('gc_'), to, u.id, gift.key, gift.coins, share, c.id, now());
    run('INSERT INTO call_gifts(id,call_id,match_id,from_user,to_user,gift_key,coins,receiver_coins,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      id('cg_'), c.id, c.match_id, u.id, to, gift.key, gift.coins, share, now());
    const text = `${gift.emoji} ${gift.name}`;
    const msgId = id('msg_');
    run('INSERT INTO messages(id,match_id,from_user,body,gift_key,created_at) VALUES(?,?,?,?,?,?)', msgId, c.match_id, u.id, text, gift.key, now());
    const payload = { callId: c.id, gift_key: gift.key, emoji: gift.emoji, name: gift.name, from: u.id, from_me: false };
    ctx.push(to, 'call:gift', payload);
    ctx.push(u.id, 'call:gift', { ...payload, from_me: true });
    ctx.push(to, 'message', { matchId: c.match_id, message: { id: msgId, body: text, gift_key: gift.key, from_me: false, created_at: now() } });
    return ok(ctx, {
      gift: gift.key, coins: one('SELECT coins FROM users WHERE id=?', u.id).coins,
      receiver_share: share, message: { id: msgId, body: text, gift_key: gift.key, from_me: true, created_at: now() },
    });
  }},

  { method: 'GET', path: '/api/calls/:id/gifts', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const c = one('SELECT * FROM calls WHERE id=?', ctx.params.id);
    if (!c || (c.caller !== u.id && c.callee !== u.id)) return err(ctx, 404, 'not_found');
    return ok(ctx, { gifts: all('SELECT * FROM call_gifts WHERE call_id=? ORDER BY created_at', c.id) });
  }},

  // Her side of the money: the exact cents credited to her, video minutes and gifts alike, so what
  // she reads here is what landed in her balance, fraction included. Read only.
  { method: 'GET', path: '/api/me/earnings', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    if (!earningsOn()) return err(ctx, 403, 'earnings_disabled');
    // the month is the Istanbul month, the one the people using the app live in
    const monthOf = (iso) => new Date(new Date(iso).getTime() + 3 * 3600 * 1000).toISOString().slice(0, 7);
    const thisMonth = monthOf(new Date().toISOString());
    // the week is the Istanbul one the prize view uses: Monday 00:00 to Sunday 23:59
    const IST = 3 * 3600 * 1000, DAY = 86400e3;
    const weekStartOf = (iso) => {
      const d = new Date(new Date(iso).getTime() + IST);
      const back = (d.getUTCDay() + 6) % 7;
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back, -3, 0, 0)).getTime();
    };
    const weekStart = weekStartOf(new Date().toISOString());
    const inWeek = (iso) => { const t = Date.parse(iso); return t >= weekStart && t < weekStart + 7 * DAY; };
    // Only a video minute pays her from a call. Voice rows are read for the record but never added
    // to the total, so an old credit from before the rule cannot leak into what she is owed.
    const calls = all('SELECT kind, callee_earned_cent AS cent, created_at FROM calls WHERE callee=? AND callee_earned_cent>0', u.id);
    let videoCent = 0, voiceCent = 0, monthVideo = 0, weekVideo = 0;
    for (const r of calls) {
      const cent = r.cent || 0;
      if (r.kind === 'video') {
        videoCent += cent;
        if (monthOf(r.created_at) === thisMonth) monthVideo += cent;
        if (inWeek(r.created_at)) weekVideo += cent;
      } else voiceCent += cent;
    }
    const gifts = all('SELECT credit_cent AS cent, created_at FROM gift_credits WHERE to_user=?', u.id);
    let giftCent = 0, monthGift = 0, weekGift = 0;
    for (const g of gifts) {
      giftCent += g.cent || 0;
      if (monthOf(g.created_at) === thisMonth) monthGift += g.cent || 0;
      if (inWeek(g.created_at)) weekGift += g.cent || 0;
    }
    return ok(ctx, {
      total_cent: videoCent + giftCent,
      video_cent: videoCent, gift_cent: giftCent, voice_cent: voiceCent,
      month_cent: monthVideo + monthGift,
      week_cent: weekVideo + weekGift,
      month: thisMonth, calls: calls.length, gifts: gifts.length,
      share_percent: config.calls.receiverSharePercent,
      gift_share_percent: config.gifts.receiverSharePercent,
      voice_coins_per_minute: rateFor('audio'), video_coins_per_minute: rateFor('video'),
    });
  }},

  { method: 'GET', path: '/api/me/call-settings', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    return ok(ctx, {
      allow_calls: !!u.allow_calls,
      voice_coins_per_minute: rateFor('audio'), video_coins_per_minute: rateFor('video'),
      free_seconds_voice: config.calls.freeSecondsVoice, free_seconds_video: config.calls.freeSecondsVideo,
    });
  }},

  { method: 'PATCH', path: '/api/me/call-settings', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    run('UPDATE users SET allow_calls=? WHERE id=?', ctx.body.allow_calls ? 1 : 0, u.id);
    return ok(ctx, { allow_calls: !!ctx.body.allow_calls });
  }},
];
