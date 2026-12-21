import { config } from './config.js';
import { all, one, run, id, now } from './db.js';
import { send } from './server.js';
import { pushToUser } from './push.js';
import { pushWebToUser } from './webpush.js';
import { t, langOf } from './i18n.js';

const ok = (ctx, obj = {}) => send(ctx.res, 200, { ok: true, ...obj });
const err = (ctx, code, message, extra = {}) => send(ctx.res, code, { error: message, ...extra });

function auth(ctx) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (ctx.user.banned) { err(ctx, 403, 'banned'); return null; }
  return ctx.user;
}

const DAY = 86400e3;

// The card fires once, a day after a confirmed meeting whose time has passed. A request that was
// never accepted, or one that was declined, never asks how it went: there was no meeting.
export function runFollowupSweep(ssePush) {
  const cutoff = new Date(Date.now() - DAY).toISOString();
  const due = all("SELECT * FROM bookings WHERE status='confirmed' AND followup_prompted_at IS NULL AND at <= ?", cutoff);
  for (const b of due) {
    run('UPDATE bookings SET followup_prompted_at=? WHERE id=?', now(), b.id);
    const m = one('SELECT * FROM matches WHERE id=?', b.match_id);
    if (!m) continue;
    for (const uid of [m.user_a, m.user_b]) {
      try { ssePush?.(uid, 'followup:ask', { matchId: b.match_id, bookingId: b.id }); } catch {}
      // one nudge only: the card is in the chat from now on, so nothing is sent twice
      try {
        const u = one('SELECT * FROM users WHERE id=?', uid);
        const other = one('SELECT * FROM users WHERE id=?', uid === m.user_a ? m.user_b : m.user_a);
        const L = langOf(u);
        const name = other?.name || t(L, 'push.anon');
        pushToUser(uid, { title: t(L, 'push.followup.title'), body: t(L, 'push.followup.body', { name }), data: { type: 'followup', matchId: b.match_id, bookingId: b.id } }).catch(() => {});
        pushWebToUser(uid, { title: t(L, 'push.followup.title'), body: t(L, 'push.followup.body', { name }), data: { type: 'followup', matchId: b.match_id } }).catch(() => {});
      } catch {}
    }
  }
  return due.length;
}

function placeOf(id) { return one('SELECT * FROM places WHERE id=?', id); }

// Three other cafés in the same city, so the second meeting is a real choice and not the same
// table again.
function otherPlaces(placeId) {
  const first = placeOf(placeId);
  if (!first) return [];
  return all('SELECT id, name, district, city, maps_url FROM places WHERE city=? AND id<>? AND active=1 ORDER BY sort, name LIMIT 3', first.city, placeId);
}

// What the chat shows for this pair. The other person's answer is never included: the only thing
// that can be inferred is that a second meeting is on the table, which takes both saying yes.
export function followupFor(matchId, userId) {
  const b = one("SELECT * FROM bookings WHERE match_id=? AND followup_prompted_at IS NOT NULL ORDER BY at DESC LIMIT 1", matchId);
  if (!b) return null;
  const place = placeOf(b.place_id);
  const second = one('SELECT id, status, at FROM bookings WHERE second_of=? ORDER BY created_at DESC LIMIT 1', b.id);
  const mine = one('SELECT * FROM booking_feedback WHERE booking_id=? AND user_id=?', b.id, userId);
  const answers = all('SELECT user_id, verdict FROM booking_feedback WHERE booking_id=?', b.id);
  const bothGood = answers.length === 2 && answers.every(a => a.verdict === 'good');
  return {
    booking_id: b.id,
    place: place?.name || '',
    at: b.at,
    answered: !!mine,
    my_verdict: mine?.verdict || null,
    // nothing more is said about the other side; this flag is the only shared fact
    suggest_second: bothGood && !second,
    second_booking: second ? { id: second.id, status: second.status, at: second.at } : null,
    options: bothGood && !second ? otherPlaces(b.place_id) : [],
  };
}

// His number: per past meeting, did both say it went well, and did a second meeting happen.
export function followupRows(limit = 20) {
  return all(`SELECT b.id, b.at, b.match_id, b.followup_prompted_at, p.name AS place,
                     m.user_a, m.user_b,
                     (SELECT verdict FROM booking_feedback f WHERE f.booking_id=b.id AND f.user_id=m.user_a) AS a_verdict,
                     (SELECT verdict FROM booking_feedback f WHERE f.booking_id=b.id AND f.user_id=m.user_b) AS b_verdict,
                     (SELECT COUNT(*) FROM bookings s WHERE s.second_of=b.id) AS second_count
              FROM bookings b
              JOIN places p ON p.id=b.place_id
              JOIN matches m ON m.id=b.match_id
              WHERE b.followup_prompted_at IS NOT NULL
              ORDER BY b.at DESC LIMIT ?`, limit);
}

export const followupRoutes = [
  { method: 'POST', path: '/api/bookings/:id/feedback', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    const b = one('SELECT * FROM bookings WHERE id=?', ctx.params.id);
    if (!b) return err(ctx, 404, 'not_found');
    const m = one('SELECT * FROM matches WHERE id=?', b.match_id);
    if (!m || (m.user_a !== u.id && m.user_b !== u.id)) return err(ctx, 404, 'not_found');
    if (!b.followup_prompted_at) return err(ctx, 409, 'not_yet');
    const verdict = ctx.body.verdict === 'good' ? 'good' : ctx.body.verdict === 'bad' ? 'bad' : null;
    if (!verdict) return err(ctx, 400, 'invalid_verdict');
    const note = String(ctx.body.note || '').trim().slice(0, 200);
    if (one('SELECT 1 AS v FROM booking_feedback WHERE booking_id=? AND user_id=?', b.id, u.id)) return err(ctx, 409, 'already_answered');
    run('INSERT INTO booking_feedback(id,booking_id,user_id,verdict,note,created_at) VALUES(?,?,?,?,?,?)', id('bf_'), b.id, u.id, verdict, note, now());
    const other = m.user_a === u.id ? m.user_b : m.user_a;
    const answers = all('SELECT user_id, verdict FROM booking_feedback WHERE booking_id=?', b.id);
    if (answers.length === 2 && answers.every(a => a.verdict === 'good')) {
      for (const uid of [m.user_a, m.user_b]) { try { ctx.push(uid, 'followup:second', { matchId: m.id, bookingId: b.id }); } catch {} }
    }
    return ok(ctx, { verdict, followup: followupFor(m.id, u.id) });
  }},
];
