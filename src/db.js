import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { config } from './config.js';

export const db = new DatabaseSync(config.dbPath);
globalThis.__atayDb = db;
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  birthdate TEXT,
  gender TEXT,
  seeking TEXT,
  city TEXT,
  district TEXT,
  bio TEXT NOT NULL DEFAULT '',
  photos TEXT NOT NULL DEFAULT '[]',
  interests TEXT NOT NULL DEFAULT '[]',
  lat REAL, lon REAL, location_at TEXT,
  coins INTEGER NOT NULL DEFAULT 0,
  age18 INTEGER NOT NULL DEFAULT 0,
  terms_version TEXT,
  terms_accepted_at TEXT,
  profile_done INTEGER NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0,
  banned_reason TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  email TEXT,
  selfie_status TEXT NOT NULL DEFAULT 'none',
  allow_calls INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_seen TEXT
);
CREATE TABLE IF NOT EXISTS otp (
  phone TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sends INTEGER NOT NULL DEFAULT 1,
  window_start INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS likes (
  from_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (from_user, to_user)
);
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'match',
  accepted INTEGER NOT NULL DEFAULT 1,
  requested_by TEXT,
  UNIQUE (user_a, user_b)
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  from_user TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  gift_key TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE TABLE IF NOT EXISTS gifts (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '',
  coins INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS coin_packs (
  key TEXT PRIMARY KEY,
  coins INTEGER NOT NULL,
  bonus INTEGER NOT NULL DEFAULT 0,
  price_try REAL NOT NULL,
  play_product_id TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  purchase_token TEXT NOT NULL,
  coins INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  raw TEXT,
  UNIQUE (purchase_token)
);
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  caller TEXT NOT NULL,
  callee TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'audio',
  status TEXT NOT NULL DEFAULT 'ringing',
  created_at TEXT NOT NULL,
  answered_at TEXT,
  ended_at TEXT,
  ended_reason TEXT,
  free_seconds INTEGER NOT NULL DEFAULT 0,
  free_used INTEGER NOT NULL DEFAULT 0,
  coins_charged INTEGER NOT NULL DEFAULT 0,
  billed_minutes INTEGER NOT NULL DEFAULT 0,
  rate INTEGER NOT NULL DEFAULT 10
);
CREATE INDEX IF NOT EXISTS idx_calls_match ON calls(match_id, created_at);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter TEXT NOT NULL,
  target TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT
);
CREATE TABLE IF NOT EXISTS blocks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, blocked_user)
);
CREATE TABLE IF NOT EXISTS call_gifts (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  from_user TEXT NOT NULL,
  to_user TEXT NOT NULL,
  gift_key TEXT NOT NULL,
  coins INTEGER NOT NULL,
  receiver_coins INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_call_gifts_call ON call_gifts(call_id);
CREATE TABLE IF NOT EXISTS device_tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'android',
  created_at TEXT NOT NULL,
  last_seen TEXT
);
CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id);
CREATE TABLE IF NOT EXISTS contact_blocks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  match_id TEXT,
  kind TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contact_blocks_user ON contact_blocks(user_id, created_at);
CREATE TABLE IF NOT EXISTS filter_terms (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'word',
  term TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'tr',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_filter_terms_uniq ON filter_terms(category, term);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  ua TEXT,
  created_at TEXT,
  last_seen TEXT
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS places (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  district TEXT,
  city TEXT NOT NULL DEFAULT 'İstanbul',
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  place_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  at TEXT NOT NULL,
  code TEXT NOT NULL,
  coins INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed',
  created_at TEXT NOT NULL,
  cancelled_at TEXT,
  cancelled_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_bookings_match ON bookings(match_id, created_at);
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_key TEXT NOT NULL,
  product_id TEXT NOT NULL,
  purchase_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id, ends_at);
CREATE TABLE IF NOT EXISTS boosts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_boosts_user ON boosts(user_id, ends_at);
CREATE TABLE IF NOT EXISTS admin_audit (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  meta TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS coin_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  admin_id TEXT,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  balance_after INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coin_grants_user ON coin_grants(user_id, created_at);
CREATE TABLE IF NOT EXISTS web_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pack TEXT NOT NULL,
  coins INTEGER NOT NULL,
  amount_try REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'TRY',
  provider TEXT NOT NULL,
  provider_ref TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  paid_at TEXT,
  raw TEXT
);
CREATE INDEX IF NOT EXISTS idx_web_orders_status ON web_orders(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_web_orders_ref ON web_orders(provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE TABLE IF NOT EXISTS themes (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  coins INTEGER NOT NULL DEFAULT 0,
  vars TEXT NOT NULL DEFAULT '{}',
  sort INTEGER DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS user_themes (
  user_id TEXT NOT NULL,
  theme_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, theme_key)
);
CREATE TABLE IF NOT EXISTS call_checks (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  match_id TEXT,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL,
  mime TEXT,
  bytes INTEGER DEFAULT 0,
  seconds INTEGER DEFAULT 0,
  transcript_source TEXT,
  transcript TEXT,
  hit_kind TEXT,
  hit_term TEXT,
  action TEXT,
  path TEXT,
  created_at TEXT NOT NULL,
  checked_at TEXT,
  deleted_at TEXT,
  purge_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_call_checks_call ON call_checks(call_id, user_id);
CREATE INDEX IF NOT EXISTS idx_call_checks_status ON call_checks(status, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_match ON messages(match_id, created_at);
CREATE INDEX IF NOT EXISTS idx_likes_to ON likes(to_user);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at);
CREATE TABLE IF NOT EXISTS interests (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  norm TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS custom_interests (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  norm TEXT NOT NULL UNIQUE,
  uses INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_custom_interests_uses ON custom_interests(uses DESC);
`);

// additive migrations for databases created before these columns existed
for (const stmt of [
  "ALTER TABLE matches ADD COLUMN kind TEXT NOT NULL DEFAULT 'match'",
  "ALTER TABLE matches ADD COLUMN accepted INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE matches ADD COLUMN requested_by TEXT",
  "ALTER TABLE matches ADD COLUMN accepted_at TEXT",
  "ALTER TABLE users ADD COLUMN allow_calls INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE calls ADD COLUMN rate INTEGER NOT NULL DEFAULT 10",
  "ALTER TABLE users ADD COLUMN email TEXT",
  "ALTER TABLE users ADD COLUMN selfie_status TEXT NOT NULL DEFAULT 'none'",
  "ALTER TABLE users ADD COLUMN selfie_photo TEXT",
  "ALTER TABLE gifts ADD COLUMN icon TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'krem'",
  "ALTER TABLE contact_blocks ADD COLUMN body TEXT",
  "ALTER TABLE users ADD COLUMN marital TEXT",
  "ALTER TABLE users ADD COLUMN tap_sound INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE users ADD COLUMN show_marital INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN gold_until TEXT",
  "ALTER TABLE users ADD COLUMN super_likes INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN super_likes_at TEXT",
  "ALTER TABLE users ADD COLUMN incognito INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN browse_city TEXT",
  "ALTER TABLE users ADD COLUMN free_boost_at TEXT",
  "ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE places ADD COLUMN lat REAL",
  "ALTER TABLE places ADD COLUMN lng REAL",
  "ALTER TABLE places ADD COLUMN maps_url TEXT",
  "ALTER TABLE users ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN coins_cent INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE calls ADD COLUMN callee_earned_cent INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE bookings ADD COLUMN held_coins INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE bookings ADD COLUMN expires_at TEXT",
  "ALTER TABLE bookings ADD COLUMN decided_at TEXT",
  "ALTER TABLE bookings ADD COLUMN decided_by TEXT",
  "ALTER TABLE users ADD COLUMN muted_until TEXT",
  "ALTER TABLE users ADD COLUMN verify_selfie TEXT",
  "ALTER TABLE users ADD COLUMN verify_id TEXT",
  "ALTER TABLE users ADD COLUMN verify_bill TEXT",
  "ALTER TABLE users ADD COLUMN verify_id_no TEXT",
  "ALTER TABLE users ADD COLUMN verify_bill_holder TEXT",
  "ALTER TABLE users ADD COLUMN verify_reason TEXT",
  "ALTER TABLE users ADD COLUMN verify_decided_at TEXT",
  "ALTER TABLE users ADD COLUMN verify_submitted_at TEXT",
  "ALTER TABLE users ADD COLUMN demo INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE bookings ADD COLUMN followup_prompted_at TEXT",
  "ALTER TABLE bookings ADD COLUMN second_of TEXT",
]) { try { db.exec(stmt); } catch {} }

// The prize record moved from a month key to a week key. An old table is kept aside rather than
// dropped, so a record can never be lost to a schema change.
try {
  const cols = db.prepare('PRAGMA table_info(contest_prizes)').all();
  if (cols.length && !cols.some(c => c.name === 'period')) db.exec('ALTER TABLE contest_prizes RENAME TO contest_prizes_month');
} catch {}
// Every gift that pays the receiver is written down here: that is what the earnings screen reads,
// so what she sees is what was actually credited, to the kuruş.
// How the meeting went, from each side separately: one row per person per booking.
db.exec(`CREATE TABLE IF NOT EXISTS booking_feedback (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  verdict TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(booking_id, user_id)
)`);

db.exec(`CREATE TABLE IF NOT EXISTS gift_credits (
  id TEXT PRIMARY KEY,
  to_user TEXT NOT NULL,
  from_user TEXT,
  gift_key TEXT,
  coins INTEGER NOT NULL,
  credit_cent INTEGER NOT NULL,
  call_id TEXT,
  created_at TEXT NOT NULL
)`);

db.exec(`CREATE TABLE IF NOT EXISTS contest_prizes (
  id TEXT PRIMARY KEY,
  period TEXT NOT NULL,
  rank INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  user_name TEXT,
  user_phone TEXT,
  prize_tl INTEGER NOT NULL,
  paid_at TEXT NOT NULL,
  paid_by TEXT,
  UNIQUE(period, rank)
)`);

export const now = () => new Date().toISOString();
export const id = (p = '') => p + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function one(sql, ...args) { return db.prepare(sql).get(...args); }
export function all(sql, ...args) { return db.prepare(sql).all(...args); }
export function run(sql, ...args) { return db.prepare(sql).run(...args); }

// one normal form for interest labels: turkish-aware lowercase, single spaces
export const normInterest = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');

// seed the suggested interest list once, from config
if (!one('SELECT COUNT(*) AS n FROM interests').n) {
  let i = 0;
  for (const label of config.defaultInterests) {
    try {
      run('INSERT INTO interests(id,label,norm,active,sort,created_at) VALUES(?,?,?,1,?,?)', `int_seed_${i}`, label, normInterest(label), i, now());
    } catch {}
    i++;
  }
}

// --- seed catalogs (idempotent) -------------------------------------------
// 11 gifts, all from the user's own 3D art (public/gifts/<key>.png). Price ladder ascends.
const GIFTS = [
  ['kahve', 'Kahve', '☕', 25],
  ['parfum', 'Parfüm', '🧴', 40],
  ['pasta', 'Pasta', '🧁', 60],
  ['rozet', 'Rozet', '🎖️', 90],
  ['gul', 'Gül', '🌹', 120],
  ['buket', 'Buket', '💐', 200],
  ['altin', 'Altın Yıldız', '⭐', 350],
  ['araba', 'Araba', '🚗', 500],
  ['tac', 'Taç', '👑', 650],
  ['yat', 'Yat', '🛥️', 800],
  ['saray', 'Saray', '🏰', 1000],
];
// keys that no longer exist in the catalog (their art was replaced)
const RETIRED_GIFTS = ['cay', 'cikolata', 'kalp', 'yildiz', 'ayicik', 'atay'];
const PACKS = [
  ['kucuk', 100, 0, 49, 'atay_coins_100'],
  ['orta', 250, 0, 109, 'atay_coins_250'],
  ['buyuk', 600, 0, 249, 'atay_coins_600'],
  ['mega', 1300, 0, 499, 'atay_coins_1300'],
  // the two large packs approved on 21 Dec. The Play products atay_coins_3000 and
  // atay_coins_6000 have to exist with these coin amounts before any store build ships.
  ['dev', 3000, 0, 999, 'atay_coins_3000'],
  ['ultra', 6000, 0, 1799, 'atay_coins_6000'],
];
// gift art lives in public/gifts/<key>.png. The icon ships with the row, not in a later pass:
// a separate fill ran before these inserts and left a brand-new database with icon=''.
// The URL carries a short hash of the file itself: Safari keeps a failed image load for a plain
// path, so a tile stayed blank after the art had shipped. A new build changes the URL, and a
// cached miss cannot follow it.
const giftIcon = (key) => {
  const rel = `/gifts/${key}.png`;
  try {
    const bytes = fs.readFileSync(new URL(`../public${rel}`, import.meta.url));
    return `${rel}?v=${crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 10)}`;
  } catch { return rel; }
};
const GIFT_ART = new Map(GIFTS.map(g => [g[0], giftIcon(g[0])]));
for (const [i, g] of GIFTS.entries()) {
  run('INSERT INTO gifts(key,name,emoji,coins,sort,icon) VALUES(?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET name=excluded.name, emoji=excluded.emoji, coins=excluded.coins, sort=excluded.sort, icon=excluded.icon', ...g, i, GIFT_ART.get(g[0]));
}
// rows written before the art existed, any row the insert above could not reach, and rows still
// carrying an unversioned path from an older deploy
for (const g of GIFTS) {
  const icon = GIFT_ART.get(g[0]);
  try { run("UPDATE gifts SET icon=? WHERE key=? AND (icon IS NULL OR icon='' OR icon<>?)", icon, g[0], icon); } catch {}
}
for (const k of RETIRED_GIFTS) { try { run('DELETE FROM gifts WHERE key=?', k); } catch {} }
for (const [i, p] of PACKS.entries()) {
  run('INSERT INTO coin_packs(key,coins,bonus,price_try,play_product_id,sort) VALUES(?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET coins=excluded.coins, bonus=excluded.bonus, price_try=excluded.price_try, play_product_id=excluded.play_product_id, sort=excluded.sort', ...p, i);
}

// Profile themes: a real skin, not a badge. The palette lives here so the app only applies it.
// A theme carries the surface, text, brand and shadow tokens together: a dark theme that kept the
// light rim and warm shadow would look broken, so those come with the palette too.
// 'krem' is the default look and is free; the rest are bought once with coins.
const palette = (p) => {
  const dark = !!p.dark;
  const tint = (a) => `rgba(${p.tint}, ${a})`;
  const out = {
    '--bg': p.bg, '--surface': p.surface, '--surface-2': p.surface2,
    '--ink': p.ink, '--muted': p.muted, '--line': p.line,
    '--brand': p.brand, '--brand-hi': p.brandHi, '--brand-lo': p.brandLo,
    '--brand-ink': p.brandInk, '--brand-text': p.brandText,
    '--accent': p.accent, '--accent-hi': p.accentHi, '--accent-soft': p.accentSoft,
    '--sheen': dark ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.46)',
    '--surface-rim': dark
      ? 'inset 0 2px 0 rgba(255,255,255,.10), inset 0 -10px 18px rgba(0,0,0,.30)'
      : 'inset 0 2px 0 rgba(255,255,255,1), inset 0 1px 1px rgba(255,255,255,.9), inset 0 -10px 18px rgba(150,96,61,.045)',
    '--warm-shadow': dark ? '0 14px 30px rgba(0,0,0,.5), 0 3px 8px rgba(0,0,0,.32)' : `0 14px 30px ${tint(.13)}, 0 3px 8px ${tint(.07)}`,
    '--glow': dark ? '0 12px 26px rgba(0,0,0,.5), 0 3px 8px rgba(0,0,0,.32)' : `0 12px 26px ${tint(.28)}, 0 3px 8px ${tint(.18)}`,
    '--shadow': dark ? '0 14px 34px rgba(0,0,0,.5)' : `0 14px 34px ${tint(.12)}`,
    '--shadow-sm': dark ? '0 3px 10px rgba(0,0,0,.42)' : `0 3px 10px ${tint(.07)}`,
  };
  if (dark) Object.assign(out, { '--gold-hi': '#F7EBD2', '--gold': '#EBD8AC', '--gold-lo': '#D6BE86', '--gold-ink': '#2A1E0A' });
  return out;
};

const THEMES = [
  ['krem', 'Krem', 0, {}, 0],
  ['gece', 'Gece', 150, palette({ dark: true, tint: '0,0,0',
    bg: '#14100D', surface: '#1E1813', surface2: '#241C16',
    ink: '#F6EDE2', muted: '#C0AE9B', line: '#33291F',
    brand: '#D9BFA6', brandHi: '#EBD8C2', brandLo: '#C0A188', brandInk: '#231710', brandText: '#E7C9A6',
    accent: '#D8A46F', accentHi: '#EFC596', accentSoft: '#3A2A1C' }), 1],
  ['gul', 'Gül', 150, palette({ tint: '176,92,86',
    bg: '#FFF6F5', surface: '#FFFFFF', surface2: '#FDECEA',
    ink: '#2E1B1A', muted: '#8B6B68', line: '#F6DCD8',
    brand: '#D9A7A0', brandHi: '#E8BEB8', brandLo: '#C68C84', brandInk: '#3A1A17', brandText: '#8C4A42',
    accent: '#E28B80', accentHi: '#F2B3AA', accentSoft: '#FCE4E0' }), 2],
  ['okyanus', 'Okyanus', 200, palette({ tint: '66,110,146',
    bg: '#F4F8FB', surface: '#FFFFFF', surface2: '#E7F0F7',
    ink: '#182530', muted: '#63798A', line: '#D6E4EF',
    brand: '#9DBBD1', brandHi: '#B6CEDF', brandLo: '#7F9FB8', brandInk: '#122430', brandText: '#2F5570',
    accent: '#5B9BC4', accentHi: '#8CBEDD', accentSoft: '#E1EEF6' }), 3],
  ['orman', 'Orman', 200, palette({ tint: '76,116,66',
    bg: '#F5F9F4', surface: '#FFFFFF', surface2: '#E8F1E6',
    ink: '#1D2A1B', muted: '#657A62', line: '#D8E6D4',
    brand: '#A6C29C', brandHi: '#BDD4B5', brandLo: '#87A67D', brandInk: '#15250F', brandText: '#33582B',
    accent: '#6BA46B', accentHi: '#94C294', accentSoft: '#E4F0E1' }), 4],
  ['altin', 'Altın', 300, palette({ tint: '160,118,36',
    bg: '#FDF5E2', surface: '#FFFCF4', surface2: '#F7E9C6',
    ink: '#2C2314', muted: '#7C6742', line: '#E7D2A0',
    brand: '#D8B878', brandHi: '#EACF9C', brandLo: '#BF9A56', brandInk: '#2A1E08', brandText: '#6B4E17',
    accent: '#C8952F', accentHi: '#E6BC62', accentSoft: '#F8ECCB' }), 5],
];
for (const [key, name, coins, vars, sort] of THEMES) {
  run('INSERT INTO themes(key,name,coins,vars,sort,active) VALUES(?,?,?,?,?,1) ON CONFLICT(key) DO UPDATE SET name=excluded.name, coins=excluded.coins, vars=excluded.vars, sort=excluded.sort', key, name, coins, JSON.stringify(vars), sort);
}

// Word lists for the message filter, editable from the admin panel afterwards.
try {
  const TERMS = JSON.parse(fs.readFileSync(new URL('./filter-terms.json', import.meta.url), 'utf8'));
  const have = new Set(all("SELECT category || '|' || term AS k FROM filter_terms").map(r => r.k));
  for (const t of TERMS) {
    if (have.has(t.category + '|' + t.term)) continue;
    try { run('INSERT INTO filter_terms(id,category,kind,term,lang,active,created_at) VALUES(?,?,?,?,?,1,?)', id('ft_'), t.category, t.kind || 'word', t.term, t.lang || 'tr', now()); } catch {}
  }
} catch (e) { console.log('filter terms seed skipped: ' + e.message); }
// generic venue words ("kafe", "restoran") would block ordinary chat, so only the
// place names and the capitalised-name pattern do venue checks
try { run("UPDATE filter_terms SET active=0 WHERE category='venue' AND kind='word'"); } catch {}
// moderation mode: 'ban' = first offence bans, 'escalate' = warn, 24h mute, then ban
// default is the escalation the owner chose: warn, then a 24 hour mute, then a ban
if (!one("SELECT 1 AS v FROM settings WHERE key='filter_mode'")) run("INSERT INTO settings(key,value) VALUES('filter_mode','escalate')");

// Cafe list: 65 verified places in four cities (src/places.json).
// The old placeholder rows have no maps link, so they are switched off rather than
// deleted (an existing booking may still point at one of them).
try {
  run("UPDATE places SET active=0 WHERE maps_url IS NULL OR maps_url=''");
  const PLACES = JSON.parse(fs.readFileSync(new URL('./places.json', import.meta.url), 'utf8'));
  const have = new Set(all("SELECT name || '|' || city AS k FROM places").map(r => r.k));
  PLACES.forEach((p, i) => {
    const key = p.name + '|' + p.city;
    if (have.has(key)) return;
    run('INSERT INTO places(id,name,district,city,note,lat,lng,maps_url,sort) VALUES(?,?,?,?,?,?,?,?,?)',
      id('pl_'), p.name, p.area, p.city, p.note || null, p.lat, p.lng, p.maps_url, i);
  });
} catch (e) { console.log('places seed skipped: ' + e.message); }
