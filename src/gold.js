import { config } from './config.js';
import { all, one, run, id, now } from './db.js';
import { publicUser } from './auth.js';
import { send } from './server.js';

// Atay Gold: the subscription layer. Coins keep paying for calls, gifts and bookings;
// Gold only unlocks the app-side perks and stops messages from costing coins.
const ok = (ctx, obj = {}) => send(ctx.res, 200, { ok: true, ...obj });
const err = (ctx, code, message, extra = {}) => send(ctx.res, code, { error: message, ...extra });

function auth(ctx, { profile = false } = {}) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (ctx.user.banned) { err(ctx, 403, 'banned', { reason: ctx.user.banned_reason || '' }); return null; }
  if (profile && !ctx.user.profile_done) { err(ctx, 409, 'profile_incomplete'); return null; }
  return ctx.user;
}

const planOf = (key) => config.gold.plans.find((p) => p.key === key) || null;
const planByProduct = (productId) => config.gold.plans.find((p) => p.product === productId) || null;

export function isGold(u) {
  return !!(u && u.gold_until && new Date(u.gold_until).getTime() > Date.now());
}

export function activeBoost(u) {
  const b = one('SELECT * FROM boosts WHERE user_id=? AND ends_at>? ORDER BY ends_at DESC LIMIT 1', u.id, now());
  return b ? { until: b.ends_at } : null;
}

// Weekly super likes: 5 more each week, never stacked above 5. Runs on every read of
// the state, so a member who opens the app after a quiet week still gets them.
export function refillSuperLikes(u) {
  if (!isGold(u)) return u.super_likes || 0;
  const anchor = u.super_likes_at ? new Date(u.super_likes_at).getTime() : 0;
  if (Date.now() - anchor < 7 * 864e5) return u.super_likes || 0;
  const next = Math.min(config.gold.superLikeCap, (u.super_likes || 0) + config.gold.superLikesPerWeek);
  run('UPDATE users SET super_likes=?, super_likes_at=? WHERE id=?', next, now(), u.id);
  u.super_likes = next; u.super_likes_at = now();
  return next;
}

// The monthly free boost is tracked by its last use, not by a calendar month.
export function freeBoostReady(u) {
  if (!isGold(u)) return false;
  const last = u.free_boost_at ? new Date(u.free_boost_at).getTime() : 0;
  return Date.now() - last >= 30 * 864e5;
}

export function goldState(u) {
  const fresh = one('SELECT * FROM users WHERE id=?', u.id) || u;
  const likes = refillSuperLikes(fresh);
  return {
    active: isGold(fresh),
    until: isGold(fresh) ? fresh.gold_until : null,
    super_likes: likes,
    super_like_cap: config.gold.superLikeCap,
    boost: activeBoost(fresh),
    free_boost_ready: freeBoostReady(fresh),
    incognito: !!fresh.incognito,
    browse_city: fresh.browse_city || null,
    unlimited_messages: isGold(fresh) && config.gold.unlimitedMessages,
  };
}

function grantBoost(u, source) {
  const starts = now();
  const ends = new Date(Date.now() + config.gold.boostMinutes * 60_000).toISOString();
  run('INSERT INTO boosts(id,user_id,source,starts_at,ends_at) VALUES(?,?,?,?,?)', id('bo_'), u.id, source, starts, ends);
  if (source === 'gold') run('UPDATE users SET free_boost_at=? WHERE id=?', starts, u.id);
  return ends;
}

export const goldRoutes = [
  { method: 'GET', path: '/api/gold', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    return ok(ctx, {
      gold: goldState(u),
      plans: config.gold.plans,
      perks: config.gold.perks,
      items: [
        { key: 'super1', title: '1 süper beğeni', coins: config.gold.superLikeCoins },
        { key: 'super5', title: '5 süper beğeni', coins: config.gold.superLike5Coins },
        { key: 'boost', title: `${config.gold.boostMinutes} dakika öne çıkarma`, coins: config.gold.boostCoins },
      ],
    });
  }},

  // Play holds the real price; the server only records what the store confirmed.
  { method: 'POST', path: '/api/gold/verify', handler: async (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const productId = String(ctx.body.productId || '');
    const purchaseToken = String(ctx.body.purchaseToken || '');
    if (!productId || !purchaseToken) return err(ctx, 400, 'missing_purchase');
    const plan = planByProduct(productId);
    if (!plan) return err(ctx, 404, 'unknown_product');
    if (one('SELECT 1 AS v FROM subscriptions WHERE purchase_token=?', purchaseToken)) return err(ctx, 409, 'already_used');
    if (!config.play.serviceAccountJson && !config.allowSandbox) return err(ctx, 400, 'play_not_configured');
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    const from = Math.max(Date.now(), fresh.gold_until ? new Date(fresh.gold_until).getTime() : 0);
    const until = new Date(from + plan.days * 864e5).toISOString();
    run('INSERT INTO subscriptions(id,user_id,plan_key,product_id,purchase_token,status,starts_at,ends_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      id('sub_'), u.id, plan.key, productId, purchaseToken, 'active', now(), until, now());
    // no super_likes_at yet: the first read of the state hands out the first 5
    run('UPDATE users SET gold_until=? WHERE id=?', until, u.id);
    refillSuperLikes(one('SELECT * FROM users WHERE id=?', u.id));
    return ok(ctx, { gold: goldState(one('SELECT * FROM users WHERE id=?', u.id)) });
  }},

  { method: 'POST', path: '/api/gold/boost', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if (!isGold(fresh)) return err(ctx, 403, 'gold_only');
    if (!freeBoostReady(fresh)) return err(ctx, 429, 'boost_not_ready', { gold: goldState(fresh) });
    const until = grantBoost(fresh, 'gold');
    return ok(ctx, { boost: { until }, gold: goldState(one('SELECT * FROM users WHERE id=?', u.id)) });
  }},

  { method: 'POST', path: '/api/boost/buy', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if (fresh.coins < config.gold.boostCoins) return err(ctx, 402, 'not_enough_coins', { coins: fresh.coins, needed: config.gold.boostCoins });
    run('UPDATE users SET coins=coins-? WHERE id=?', config.gold.boostCoins, u.id);
    const until = grantBoost(fresh, 'coins');
    return ok(ctx, { boost: { until }, coins: one('SELECT coins FROM users WHERE id=?', u.id).coins });
  }},

  { method: 'POST', path: '/api/superlikes/buy', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const pack = String(ctx.body.pack || 'super1');
    const price = pack === 'super5' ? config.gold.superLike5Coins : config.gold.superLikeCoins;
    const add = pack === 'super5' ? 5 : 1;
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if (fresh.coins < price) return err(ctx, 402, 'not_enough_coins', { coins: fresh.coins, needed: price });
    run('UPDATE users SET coins=coins-?, super_likes=super_likes+? WHERE id=?', price, add, u.id);
    const after = one('SELECT coins, super_likes FROM users WHERE id=?', u.id);
    return ok(ctx, { coins: after.coins, super_likes: after.super_likes });
  }},

  // Who liked you: Gold only, and only people you have not answered yet.
  { method: 'GET', path: '/api/likes/incoming', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if (!isGold(fresh)) return err(ctx, 403, 'gold_only');
    const rows = all(`SELECT l.from_user, l.kind, l.created_at, u.* FROM likes l JOIN users u ON u.id=l.from_user
                      WHERE l.to_user=? AND l.kind IN ('like','super') AND u.banned=0
                        AND l.from_user NOT IN (SELECT to_user FROM likes WHERE from_user=?)
                        AND l.from_user NOT IN (SELECT blocked_user FROM blocks WHERE user_id=?)
                      ORDER BY CASE l.kind WHEN 'super' THEN 0 ELSE 1 END, l.created_at DESC LIMIT 40`,
      u.id, u.id, u.id);
    return ok(ctx, { likes: rows.map((r) => ({ ...publicUser(r), kind: r.kind, liked_at: r.created_at })) });
  }},

  // Passport: browse another city. Gold only; the profile city is left alone.
  { method: 'POST', path: '/api/me/passport', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if (!isGold(fresh)) return err(ctx, 403, 'gold_only');
    const city = String(ctx.body.city || '').trim().slice(0, 60);
    run('UPDATE users SET browse_city=? WHERE id=?', city || null, u.id);
    return ok(ctx, { browse_city: city || null, gold: goldState(one('SELECT * FROM users WHERE id=?', u.id)) });
  }},

  { method: 'POST', path: '/api/me/incognito', handler: (ctx) => {
    const u = auth(ctx, { profile: true }); if (!u) return;
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if (!isGold(fresh)) return err(ctx, 403, 'gold_only');
    const on = ctx.body.on === undefined ? !fresh.incognito : !!ctx.body.on;
    run('UPDATE users SET incognito=? WHERE id=?', on ? 1 : 0, u.id);
    return ok(ctx, { incognito: on, gold: goldState(one('SELECT * FROM users WHERE id=?', u.id)) });
  }},
];
