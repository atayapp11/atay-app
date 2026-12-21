import crypto from 'node:crypto';
import { config } from './config.js';
import { resetTermCache } from './filter.js';
import { all, one, run, now, id } from './db.js';
import { ageOf, audit, createSession, destroySession, normPhone, publicUser, validPhone } from './auth.js';
import { send, rate } from './server.js';
import { scryptHash, scryptVerify, backupNow } from './security.js';
import { allInterests, customList, addSuggestion, updateSuggestion, resolveCustom } from './interests.js';
import { maskId } from './verify.js';
import { followupRows } from './followup.js';

const ok = (ctx, obj = {}) => send(ctx.res, 200, { ok: true, ...obj });
const err = (ctx, code, message) => send(ctx.res, code, { error: message });

// scrypt hash preferred; a plain ADMIN_PASSWORD is hashed once at boot and compared against that
const bootHash = config.adminPasswordHash || (config.adminPassword ? scryptHash(config.adminPassword) : '');
function same(a) { return scryptVerify(String(a), bootHash); }

function adminOnly(ctx) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (!ctx.user.is_admin_session && !ctx.user.is_admin) { err(ctx, 403, 'forbidden'); return null; }
  return ctx.user;
}

export const adminRoutes = [
  { method: 'POST', path: '/api/admin/login', handler: (ctx) => {
    if (!config.adminPassword) return err(ctx, 503, 'admin_disabled');
    if (!rate(`admin:${ctx.ip}`, 8, 10 * 60_000)) return err(ctx, 429, 'too_many_attempts');
    const user = String(ctx.body.user || '').trim();
    const pass = String(ctx.body.password || '');
    if (user !== config.adminUser || !bootHash || !same(pass)) return err(ctx, 401, 'bad_credentials');
    let u = one('SELECT * FROM users WHERE is_admin=1 LIMIT 1');
    if (!u) {
      const uid = id('u_admin_');
      run('INSERT INTO users(id,phone,name,is_admin,age18,profile_done,created_at) VALUES(?,?,?,1,1,1,?)', uid, '+900000000000', 'Admin', now());
      u = one('SELECT * FROM users WHERE id=?', uid);
    }
    const token = createSession(u.id, true);
    audit(u.id, 'admin.login', null, { ip: ctx.ip });
    return ok(ctx, { token, admin: { id: u.id, name: u.name } });
  }},

  { method: 'POST', path: '/api/admin/logout', handler: (ctx) => { destroySession(ctx.token); return ok(ctx); } },

  { method: 'GET', path: '/api/admin/overview', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const q = (sql, ...args) => one(sql, ...args);
    const day = new Date(Date.now() - 864e5).toISOString();
    const week = new Date(Date.now() - 7 * 864e5).toISOString();
    return ok(ctx, {
      stats: {
        users: q('SELECT COUNT(*) AS n FROM users WHERE is_admin=0').n,
        profiles: q('SELECT COUNT(*) AS n FROM users WHERE profile_done=1 AND is_admin=0').n,
        new_24h: q('SELECT COUNT(*) AS n FROM users WHERE created_at>?', day).n,
        new_7d: q('SELECT COUNT(*) AS n FROM users WHERE created_at>?', week).n,
        matches: q('SELECT COUNT(*) AS n FROM matches').n,
        messages: q('SELECT COUNT(*) AS n FROM messages').n,
        messages_24h: q('SELECT COUNT(*) AS n FROM messages WHERE created_at>?', day).n,
        gifts_sent: q("SELECT COUNT(*) AS n FROM messages WHERE gift_key IS NOT NULL").n,
        coins_spent: q('SELECT COALESCE(SUM(coins),0) AS n FROM purchases').n,
        revenue_try: q("SELECT COALESCE(SUM(p.price_try),0) AS n FROM purchases pu JOIN coin_packs p ON p.play_product_id=pu.product_id").n,
        open_reports: q("SELECT COUNT(*) AS n FROM reports WHERE status='open'").n,
        banned: q('SELECT COUNT(*) AS n FROM users WHERE banned=1').n,
        contact_blocks_24h: q('SELECT COUNT(*) AS n FROM contact_blocks WHERE created_at>?', day).n,
      },
      reports: all("SELECT r.*, u.name AS target_name, u.photos AS target_photos FROM reports r LEFT JOIN users u ON u.id=r.target WHERE r.status='open' ORDER BY r.created_at DESC LIMIT 25")
        .map(r => ({ ...r, target_photos: JSON.parse(r.target_photos || '[]') })),
      recent_users: all('SELECT id,name,phone,city,created_at,banned,profile_done FROM users WHERE is_admin=0 ORDER BY created_at DESC LIMIT 10'),
      // the post-meetup loop: did both say it went well, and did a second meeting follow
      followups: followupRows(20).map(r => ({
        id: r.id, place: r.place, at: r.at,
        a_verdict: r.a_verdict, b_verdict: r.b_verdict,
        both_good: r.a_verdict === 'good' && r.b_verdict === 'good',
        answered: (r.a_verdict ? 1 : 0) + (r.b_verdict ? 1 : 0),
        second: r.second_count > 0,
      })),
      followup_stats: (() => {
        const rows = followupRows(500);
        return {
          asked: rows.length,
          answered: rows.filter(r => r.a_verdict && r.b_verdict).length,
          both_good: rows.filter(r => r.a_verdict === 'good' && r.b_verdict === 'good').length,
          second: rows.filter(r => r.second_count > 0).length,
        };
      })(),
      selfies: all(`SELECT id, name, phone, selfie_status, verify_id_no, verify_bill_holder, verify_submitted_at, created_at,
                           verify_selfie, verify_id, verify_bill
                    FROM users WHERE selfie_status='pending'
                    ORDER BY COALESCE(verify_submitted_at, created_at) DESC LIMIT 20`).map(r => ({
        id: r.id, name: r.name, phone: r.phone, selfie_status: r.selfie_status,
        bill_holder: r.verify_bill_holder, id_no_masked: maskId(r.verify_id_no),
        submitted_at: r.verify_submitted_at, created_at: r.created_at,
        has: { selfie: !!r.verify_selfie, id: !!r.verify_id, bill: !!r.verify_bill },
      })),
      // every refused message, kept so an admin can see what was attempted (nobody received it)
      contact_log: all(`SELECT cb.id, cb.kind, cb.body, cb.created_at, cb.match_id, u.id AS user_id, u.name, u.phone, u.banned, u.banned_reason
                        FROM contact_blocks cb JOIN users u ON u.id=cb.user_id
                        ORDER BY cb.created_at DESC LIMIT 40`),
      contact_offenders: all(`SELECT u.id, u.name, u.phone, COUNT(*) AS n, MAX(cb.created_at) AS last
                              FROM contact_blocks cb JOIN users u ON u.id=cb.user_id
                              WHERE cb.created_at > ? GROUP BY u.id ORDER BY n DESC LIMIT 10`, week),
    });
  }},

  { method: 'GET', path: '/api/admin/users', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const q = String(ctx.url.searchParams.get('q') || '').trim();
    const like = `%${q}%`;
    const rows = all(`SELECT * FROM users WHERE is_admin=0 AND (name LIKE ? OR phone LIKE ? OR city LIKE ?)
                      ORDER BY created_at DESC LIMIT 100`, like, like, like);
    return ok(ctx, { users: rows.map(r => ({ ...publicUser(r, { self: true }), last_seen: r.last_seen, hidden: !!r.hidden, messages: one('SELECT COUNT(*) AS n FROM messages WHERE from_user=?', r.id).n, reports: one('SELECT COUNT(*) AS n FROM reports WHERE target=?', r.id).n })) });
  }},

  { method: 'POST', path: '/api/admin/users/:id/reset-deck', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const target = one('SELECT * FROM users WHERE id=?', ctx.params.id);
    if (!target) return err(ctx, 404, 'not_found');
    const n = one("SELECT COUNT(*) AS n FROM likes WHERE from_user=? AND kind='pass'", target.id).n;
    run("DELETE FROM likes WHERE from_user=? AND kind='pass'", target.id);
    audit(a.id, 'user.deck_reset', target.id, { cleared: n });
    return ok(ctx, { cleared: n });
  }},

  { method: 'POST', path: '/api/admin/users/:id/ban', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const reason = String(ctx.body.reason || 'Topluluk kurallari').slice(0, 200);
    const ban = ctx.body.ban !== false;
    run('UPDATE users SET banned=?, banned_reason=? WHERE id=?', ban ? 1 : 0, ban ? reason : null, ctx.params.id);
    audit(a.id, ban ? 'user.ban' : 'user.unban', ctx.params.id, { reason });
    return ok(ctx, { banned: ban });
  }},

  // Coins by hand, for the owner and his testers: by phone number, with a reason, on the audit log.
  { method: 'POST', path: '/api/admin/coins', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const phone = normPhone(ctx.body.phone || '');
    const amount = Math.trunc(Number(ctx.body.amount));
    const reason = String(ctx.body.reason || '').trim().slice(0, 200);
    if (!validPhone(phone)) return err(ctx, 400, 'invalid_phone');
    if (!Number.isFinite(amount) || amount === 0) return err(ctx, 400, 'invalid_amount');
    if (Math.abs(amount) > 100000) return err(ctx, 400, 'amount_too_large');
    if (reason.length < 3) return err(ctx, 400, 'reason_required');
    const target = one('SELECT * FROM users WHERE phone=?', phone);
    if (!target) return err(ctx, 404, 'user_not_found');
    const balance = one('SELECT coins FROM users WHERE id=?', target.id).coins;
    const after = balance + amount;
    if (after < 0) return err(ctx, 400, 'balance_would_go_negative', { coins: balance });
    run('UPDATE users SET coins=? WHERE id=?', after, target.id);
    const gid = id('cg_');
    run('INSERT INTO coin_grants(id,user_id,admin_id,amount,reason,balance_after,source,created_at) VALUES(?,?,?,?,?,?,?,?)',
      gid, target.id, a.id, amount, reason, after, 'admin', now());
    audit(a.id, 'user.coins', target.id, { amount, reason, balance_after: after, grant_id: gid });
    return ok(ctx, { grant_id: gid, coins: after, user: { id: target.id, name: target.name || '', phone: target.phone } });
  }},

  { method: 'GET', path: '/api/admin/coins', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const rows = all(`SELECT g.*, u.name AS user_name, u.phone AS user_phone
                      FROM coin_grants g LEFT JOIN users u ON u.id = g.user_id
                      ORDER BY g.created_at DESC LIMIT 100`);
    return ok(ctx, { grants: rows });
  }},

  { method: 'GET', path: '/api/admin/reports', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const status = String(ctx.url.searchParams.get('status') || 'open');
    const rows = all(`SELECT r.*, t.name AS target_name, t.photos AS target_photos, rp.name AS reporter_name,
                        (SELECT m.id FROM matches m
                          WHERE (m.user_a=r.reporter AND m.user_b=r.target) OR (m.user_a=r.target AND m.user_b=r.reporter)
                          ORDER BY m.created_at DESC LIMIT 1) AS match_id
                      FROM reports r LEFT JOIN users t ON t.id=r.target LEFT JOIN users rp ON rp.id=r.reporter
                      WHERE (?='all' OR r.status=?) ORDER BY r.created_at DESC LIMIT 200`, status, status);
    return ok(ctx, { reports: rows.map(r => ({ ...r, target_photos: JSON.parse(r.target_photos || '[]') })) });
  }},

  { method: 'POST', path: '/api/admin/reports/:id', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const status = ctx.body.status === 'dismissed' ? 'dismissed' : 'resolved';
    run('UPDATE reports SET status=?, resolved_at=?, resolved_by=? WHERE id=?', status, now(), a.id, ctx.params.id);
    if (ctx.body.ban === true) {
      const r = one('SELECT * FROM reports WHERE id=?', ctx.params.id);
      if (r) { run('UPDATE users SET banned=1, banned_reason=? WHERE id=?', `Rapor: ${r.reason}`, r.target); audit(a.id, 'user.ban', r.target, { via: 'report', report: r.id }); }
    }
    audit(a.id, 'report.' + status, ctx.params.id, { ban: ctx.body.ban === true });
    return ok(ctx, { status });
  }},

  { method: 'GET', path: '/api/admin/matches', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const rows = all(`SELECT m.id, m.created_at, ua.name AS a_name, ub.name AS b_name,
                        (SELECT COUNT(*) FROM messages WHERE match_id=m.id) AS n
                      FROM matches m JOIN users ua ON ua.id=m.user_a JOIN users ub ON ub.id=m.user_b
                      ORDER BY m.created_at DESC LIMIT 50`);
    return ok(ctx, { matches: rows });
  }},

  // The full conversation between two people, read-only, for a report or a suspicion.
  // Every view is written to the audit log: who, when, which pair.
  { method: 'GET', path: '/api/admin/matches/:id/messages', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const m = one('SELECT * FROM matches WHERE id=?', ctx.params.id);
    if (!m) return err(ctx, 404, 'not_found');
    const ua = one('SELECT id,name,phone,city,photos FROM users WHERE id=?', m.user_a);
    const ub = one('SELECT id,name,phone,city,photos FROM users WHERE id=?', m.user_b);
    const rows = all('SELECT id, from_user, body, gift_key, created_at, read_at FROM messages WHERE match_id=? ORDER BY created_at ASC LIMIT 1000', m.id);
    const nameOf = (uid) => (uid === ua?.id ? ua?.name : ub?.name) || '—';
    audit(a.id, 'admin.conversation.view', m.id, {
      pair: [m.user_a, m.user_b], messages: rows.length, via: String(ctx.url.searchParams.get('via') || 'chats').slice(0, 20),
    });
    return ok(ctx, {
      match: { id: m.id, created_at: m.created_at, accepted: !!m.accepted, kind: m.kind, closed: !!m.closed },
      users: [ua, ub].map(u => u ? { id: u.id, name: u.name, phone: u.phone, city: u.city } : null),
      messages: rows.map(r => ({
        id: r.id, from: r.from_user, from_name: nameOf(r.from_user),
        body: r.body, gift_key: r.gift_key, created_at: r.created_at, read_at: r.read_at,
      })),
    });
  }},

  // --- moderation: hidden accounts and the editable message filter ---
  { method: 'POST', path: '/api/admin/users/:id/hidden', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const hidden = ctx.body.hidden !== false;
    run('UPDATE users SET hidden=? WHERE id=?', hidden ? 1 : 0, ctx.params.id);
    audit(a.id, hidden ? 'user.hide' : 'user.unhide', ctx.params.id, {});
    return ok(ctx, { hidden });
  }},

  { method: 'GET', path: '/api/admin/filter', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const mode = one("SELECT value FROM settings WHERE key='filter_mode'");
    return ok(ctx, {
      mode: (mode && mode.value) || 'ban',
      terms: all('SELECT * FROM filter_terms ORDER BY category, term'),
      categories: ['insult', 'venue', 'phone', 'link', 'address', 'street'],
      windowHours: config.filter.windowHours,
      reportHide: config.moderation.reportHide,
      reportBan: config.moderation.reportBan,
    });
  }},

  { method: 'POST', path: '/api/admin/filter/mode', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const mode = ctx.body.mode === 'escalate' ? 'escalate' : 'ban';
    run("INSERT INTO settings(key,value) VALUES('filter_mode',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", mode);
    audit(a.id, 'filter.mode', null, { mode });
    return ok(ctx, { mode });
  }},

  { method: 'POST', path: '/api/admin/filter/term', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const category = String(ctx.body.category || 'insult').slice(0, 20);
    const kind = ctx.body.kind === 'regex' ? 'regex' : 'word';
    const term = String(ctx.body.term || '').trim().slice(0, 160);
    const lang = ['tr', 'ar', 'en', 'ru'].includes(ctx.body.lang) ? ctx.body.lang : 'tr';
    if (!term) return err(ctx, 400, 'missing_term');
    if (kind === 'regex') { try { new RegExp(term, 'u'); } catch { return err(ctx, 400, 'bad_regex'); } }
    if (one('SELECT 1 AS v FROM filter_terms WHERE category=? AND term=?', category, term)) return err(ctx, 409, 'exists');
    run('INSERT INTO filter_terms(id,category,kind,term,lang,active,created_at) VALUES(?,?,?,?,?,1,?)', id('ft_'), category, kind, term, lang, now());
    audit(a.id, 'filter.add', null, { category, kind, term, lang });
    resetTermCache();
    return ok(ctx, { terms: all('SELECT * FROM filter_terms ORDER BY category, term') });
  }},

  { method: 'POST', path: '/api/admin/filter/term/:id', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const active = ctx.body.active !== false;
    run('UPDATE filter_terms SET active=? WHERE id=?', active ? 1 : 0, ctx.params.id);
    audit(a.id, active ? 'filter.on' : 'filter.off', ctx.params.id, {});
    resetTermCache();
    return ok(ctx, { terms: all('SELECT * FROM filter_terms ORDER BY category, term') });
  }},

  { method: 'DELETE', path: '/api/admin/filter/term/:id', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    run('DELETE FROM filter_terms WHERE id=?', ctx.params.id);
    audit(a.id, 'filter.delete', ctx.params.id, {});
    resetTermCache();
    return ok(ctx, { terms: all('SELECT * FROM filter_terms ORDER BY category, term') });
  }},

  { method: 'POST', path: '/api/admin/backup', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    try {
      const r = backupNow(undefined, config.backupsToKeep);
      audit(a.id, 'backup.run', null, { file: r.file, bytes: r.bytes });
      return ok(ctx, r);
    } catch (e) { return err(ctx, 500, e.message); }
  }},

  { method: 'GET', path: '/api/admin/audit', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    return ok(ctx, { audit: all('SELECT * FROM admin_audit ORDER BY created_at DESC LIMIT 100') });
  }},

  // --- suggested interests: the list the user sees, managed here ---
  { method: 'GET', path: '/api/admin/interests', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    return ok(ctx, { interests: allInterests(), custom: customList(), limits: config.interest });
  }},
  { method: 'POST', path: '/api/admin/interests', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const r = addSuggestion(ctx.body?.label);
    if (r.error) return err(ctx, 400, r.error);
    audit(a.id, 'interest.add', r.id, { label: String(ctx.body?.label || '').slice(0, 40) });
    return ok(ctx, { interests: allInterests(), custom: customList(), limits: config.interest });
  }},
  { method: 'POST', path: '/api/admin/interests/custom/:id', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const action = String(ctx.body?.action || '');
    const r = resolveCustom(ctx.params.id, action);
    if (r.error) return err(ctx, 400, r.error);
    audit(a.id, 'interest.custom.' + action, ctx.params.id, {});
    return ok(ctx, { interests: allInterests(), custom: customList(), limits: config.interest });
  }},
  { method: 'POST', path: '/api/admin/interests/:id', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const b = ctx.body || {};
    const r = updateSuggestion(ctx.params.id, { label: b.label, active: b.active, sort: b.sort, remove: b.remove === true });
    if (r.error) return err(ctx, 400, r.error);
    audit(a.id, b.remove === true ? 'interest.remove' : 'interest.update', ctx.params.id, {});
    return ok(ctx, { interests: allInterests(), custom: customList(), limits: config.interest });
  }},
];
