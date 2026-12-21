import { config } from './config.js';
import { one, run, now, id } from './db.js';

// Web payment seam. A provider is dropped in by writing one adapter here: the client already
// asks /api/checkout/order for a URL and never talks to the provider itself.
// An adapter gets { order, user, pack, config } and returns { checkout_url, provider_ref },
// and gets { headers, body, raw, config } on the webhook and returns
// { order_id, provider_ref, paid, amount_try }.
// No merchant credentials live in the repo: the iyzico adapter stays unconfigured until the
// owner adds them, and until then it refuses every call instead of pretending to charge.
const adapters = {
  iyzico: {
    async createOrder() { throw Object.assign(new Error('provider_not_configured'), { status: 503 }); },
    async verify() { throw Object.assign(new Error('provider_not_configured'), { status: 503 }); },
  },
};

export const webCheckoutState = () => ({
  enabled: config.webCheckout.enabled,
  provider: config.webCheckout.provider,
  ready: !!(config.webCheckout.enabled && adapters[config.webCheckout.provider]),
  currency: config.webCheckout.currency,
});

export async function createWebOrder({ user, pack }) {
  const provider = config.webCheckout.provider;
  const adapter = adapters[provider];
  if (!adapter) throw Object.assign(new Error('unknown_provider'), { status: 503 });
  const oid = id('wo_');
  run(`INSERT INTO web_orders(id,user_id,pack,coins,amount_try,currency,provider,status,created_at)
       VALUES(?,?,?,?,?,?,?,?,?)`,
    oid, user.id, pack.key, pack.coins + pack.bonus, pack.price_try, config.webCheckout.currency, provider, 'pending', now());
  let created = {};
  try {
    created = await adapter.createOrder({ order: one('SELECT * FROM web_orders WHERE id=?', oid), user, pack, config: config.webCheckout }) || {};
  } catch (e) {
    run('UPDATE web_orders SET status=? WHERE id=?', 'failed', oid);
    throw e;
  }
  if (created.provider_ref) run('UPDATE web_orders SET provider_ref=? WHERE id=?', String(created.provider_ref), oid);
  const o = one('SELECT * FROM web_orders WHERE id=?', oid);
  return {
    id: o.id, pack: o.pack, coins: o.coins, amount_try: o.amount_try, currency: o.currency,
    provider: o.provider, status: o.status, checkout_url: created.checkout_url || null, created_at: o.created_at,
  };
}

// The webhook is the only thing that credits coins on this path, and it credits once per order.
export async function confirmWebOrder({ headers, body, raw }) {
  const provider = config.webCheckout.provider;
  const adapter = adapters[provider];
  if (!adapter) throw Object.assign(new Error('unknown_provider'), { status: 503 });
  const v = await adapter.verify({ headers, body, raw, config: config.webCheckout });
  const o = one('SELECT * FROM web_orders WHERE id=?', String(v?.order_id || ''));
  if (!o) throw Object.assign(new Error('unknown_order'), { status: 404 });
  if (o.status === 'paid') return { order_id: o.id, credited: 0, status: 'paid' };
  if (!v.paid) throw Object.assign(new Error('not_paid'), { status: 400 });
  if (v.amount_try != null && Number(v.amount_try) + 0.01 < Number(o.amount_try)) {
    throw Object.assign(new Error('amount_mismatch'), { status: 400 });
  }
  run('UPDATE web_orders SET status=?, provider_ref=COALESCE(provider_ref,?), paid_at=?, raw=? WHERE id=?',
    'paid', v.provider_ref ? String(v.provider_ref) : null, now(), JSON.stringify(v).slice(0, 4000), o.id);
  run('UPDATE users SET coins=coins+? WHERE id=?', o.coins, o.user_id);
  return { order_id: o.id, credited: o.coins, status: 'paid' };
}
