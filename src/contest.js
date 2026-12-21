import { config } from './config.js';
import { all, one, run, now, id } from './db.js';
import { audit } from './auth.js';
import { send } from './server.js';
import { earningsOn, setEarnings } from './earnings.js';

const ok = (ctx, obj = {}) => send(ctx.res, 200, { ok: true, ...obj });
const err = (ctx, code, message, extra = {}) => send(ctx.res, code, { error: message, ...extra });

function adminOnly(ctx) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (!ctx.user.is_admin_session && !ctx.user.is_admin) { err(ctx, 403, 'forbidden'); return null; }
  return ctx.user;
}

// The week is the one the people using the app live in: Istanbul time, Monday 00:00 to Sunday
// 23:59, whatever the server clock says.
const IST_MS = 3 * 3600 * 1000;
const DAY_MS = 86400e3;
const istParts = (ms) => new Date(ms + IST_MS); // read the UTC fields as Istanbul fields
const ymd = (d) => d.toISOString().slice(0, 10);

// The key of a week is the Istanbul date of its Monday: 2026-12-21 means Mon 21 to Sun 27.
function weekKeyOf(iso) {
  const d = istParts(new Date(iso).getTime());
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - sinceMonday));
  return ymd(monday);
}
const currentWeek = () => weekKeyOf(new Date().toISOString());
function weekBounds(key) {
  const start = new Date(`${key}T00:00:00+03:00`);
  const end = new Date(start.getTime() + 7 * DAY_MS);
  // the Sunday label has to be read in Istanbul time too, or it lands a day early
  return { startIso: start.toISOString(), endIso: end.toISOString(), start: key, end: ymd(istParts(end.getTime() - DAY_MS)) };
}

// The ranking is the same number the call ticker writes to the account: the cents she earned
// from video call minutes that week. Nothing else counts, and nothing here changes how coins
// are credited.
function ranking(key, limit = 50) {
  const b = weekBounds(key);
  return all(`SELECT c.callee AS user_id, u.name, u.phone, u.created_at,
                     SUM(c.callee_earned_cent) AS cent
              FROM calls c JOIN users u ON u.id = c.callee
              WHERE c.callee_earned_cent > 0 AND c.kind = 'video'
                AND c.created_at >= ? AND c.created_at < ?
              GROUP BY c.callee
              ORDER BY cent DESC, u.created_at ASC
              LIMIT ?`, b.startIso, b.endIso, limit)
    .map((r, i) => ({ rank: i + 1, user_id: r.user_id, name: r.name, phone: r.phone, earned_cent: r.cent }));
}

function weeksWithData() {
  const days = all(`SELECT DISTINCT date(created_at, '+3 hours') AS d
                    FROM calls WHERE callee_earned_cent > 0 AND kind = 'video'
                    ORDER BY d DESC`).map(r => r.d).filter(Boolean);
  const keys = [...new Set(days.map(d => weekKeyOf(`${d}T09:00:00Z`)))];
  const current = currentWeek();
  if (!keys.includes(current)) keys.unshift(current);
  return keys.sort().reverse();
}

const label = (key) => { const b = weekBounds(key); return `${b.start} – ${b.end}`; };

// Every place gets the same amount, so there is no ladder to keep in step.
const prizeTable = () => Array.from({ length: config.contest.places }, (_, i) => ({ rank: i + 1, tl: config.contest.prizeTl }));

export const contestRoutes = [
  // The one switch he controls: it turns her earnings screen and the weekly prize on together.
  { method: 'POST', path: '/api/admin/earnings', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const on = ctx.body.enabled === true || ctx.body.enabled === 'true' || ctx.body.enabled === 1;
    const now_ = setEarnings(on);
    audit(a.id, 'earnings.switch', 'settings', { enabled: now_ });
    return ok(ctx, { enabled: now_ });
  }},


  // A weekly prize, not pay for time: the admin reads the ranking and marks a place paid once.
  { method: 'GET', path: '/api/admin/contest', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const asked = String(ctx.url.searchParams.get('week') || '');
    const key = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : currentWeek();
    const bounds = weekBounds(key);
    const rows = ranking(key);
    const paid = all('SELECT * FROM contest_prizes WHERE period=?', key);
    const enabled = earningsOn();
    // while the programme is off nothing is owed and nobody is a winner: the ranking is still
    // there to watch, the prizes are not
    const table = enabled ? prizeTable() : [];
    const prizes = table.map(p => {
      const row = rows.find(r => r.rank === p.rank) || null;
      const record = paid.find(x => x.rank === p.rank) || null;
      return {
        rank: p.rank, prize_tl: p.tl,
        user_id: record ? record.user_id : row?.user_id || null,
        name: record ? record.user_name : row?.name || null,
        phone: record ? record.user_phone : row?.phone || null,
        earned_cent: row?.earned_cent ?? null,
        // a paid prize keeps the account it was paid to, even if the ranking has moved since
        paid_at: record?.paid_at || null, paid_by: record?.paid_by || null,
        paid_user_name: record?.user_name || null,
        changed_since_paid: !!record && row?.user_id !== record.user_id,
      };
    });
    return ok(ctx, {
      enabled, week: key, week_start: bounds.start, week_end: bounds.end, week_label: label(key),
      current_week: currentWeek(),
      weeks: weeksWithData().map(k => ({ key: k, label: label(k) })),
      rows, prizes, support_email: config.brand.supportEmail,
      ranking_rule: 'video call minutes only: calls.callee_earned_cent for the Istanbul week',
    });
  }},

  { method: 'POST', path: '/api/admin/contest/prize', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const key = String(ctx.body.week || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return err(ctx, 400, 'invalid_week');
    if (!earningsOn()) return err(ctx, 403, 'earnings_disabled');
    const rank = Number(ctx.body.rank);
    const prize = prizeTable().find(p => p.rank === rank);
    if (!prize) return err(ctx, 400, 'invalid_rank');
    // one prize per place per week, forever: a second tick can never pay again
    const already = one('SELECT * FROM contest_prizes WHERE period=? AND rank=?', key, rank);
    if (already) return err(ctx, 409, 'already_paid', { paid_at: already.paid_at, user_name: already.user_name });
    const row = ranking(key).find(r => r.rank === rank);
    if (!row) return err(ctx, 404, 'no_winner');
    run('INSERT INTO contest_prizes(id,period,rank,user_id,user_name,user_phone,prize_tl,paid_at,paid_by) VALUES(?,?,?,?,?,?,?,?,?)',
      id('cp_'), key, rank, row.user_id, row.name || '', row.phone || '', prize.tl, now(), a.id);
    audit(a.id, 'contest.prize_paid', row.user_id, { week: key, rank, prize_tl: prize.tl });
    return ok(ctx, { week: key, rank, prize_tl: prize.tl, user_id: row.user_id, user_name: row.name });
  }},
];
