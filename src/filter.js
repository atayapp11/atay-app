import crypto from 'node:crypto';
import { config } from './config.js';
import { one, run, all, id, now } from './db.js';

// One source for the message filter: every message is checked here, on the server,
// before it is stored or pushed to the other side. The client only shows the warning.

const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
const TR_WORDS = { sifir: '0', 'sıfır': '0', bir: '1', iki: '2', uc: '3', 'üc': '3', 'üç': '3', dört: '4', dort: '4', bes: '5', 'beş': '5', alti: '6', 'altı': '6', yedi: '7', sekiz: '8', dokuz: '9' };
const AR_WORDS = { 'صفر': '0', 'واحد': '1', 'اثنين': '2', 'ثلاثة': '3', 'اربعة': '4', 'أربعة': '4', 'خمسة': '5', 'ستة': '6', 'سبعة': '7', 'ثمانية': '8', 'تسعة': '9' };

// Social apps by name. Matched on word boundaries so Turkish words that merely contain
// the letters ("sigara" holds "ig", "online" holds "line") are left alone.
const SOCIAL_WORDS = [
  'whatsapp', 'whats app', 'whatsap', 'watsap', 'wp', 'wapp', 'telegram', 'telegramm', 'instagram', 'insta', 'instgram',
  'snapchat', 'snap', 'tiktok', 'twitter', 'facebook', 'fb', 'discord', 'viber', 'signal', 'skype', 'onlyfans',
  'واتساب', 'واتس', 'تلجرام', 'تلغرام', 'تليجرام', 'انستقرام', 'انستغرام', 'انستا', 'سناب', 'سنابشات', 'تويتر', 'فيسبوك', 'فيس بوك', 'تيك توك', 'ديسكورد',
];

// A phone word on its own is fine ("telefonunu kaybettim"); a phone word next to digits is not.
const PHONE_WORDS = ['numara', 'telefon', 'tel no', 'tel:', 'ceptel', 'gsm', 'no:', 'رقم', 'جوال', 'هاتف', 'تلفون', 'nokta', 'dot com'];

// Address markers. Public place names (mahalle/neighbourhood, kafe, restoran, park, meydan,
// iskele, otel, avm) are deliberately NOT here: "Moda'da Kahve Dünyası" is allowed.
const STREET_WORDS = ['sokak', 'sok.', 'sokagi', 'sokag', 'caddesi', 'cadde', 'cad.', 'bulvar', 'bulvari', 'apartman', 'apt.', 'daire', 'blok', 'plaza', 'adres', 'adresi', 'address', 'شارع', 'عنوان'];

// Words, regexes and the café list come from the database so the panel owns them.
let TERMS = { at: 0, words: [], regex: [], venues: [] };
export function resetTermCache() { TERMS = { at: 0, words: [], regex: [], venues: [] }; }
function loadTerms() {
  if (Date.now() - TERMS.at < 5000) return TERMS;
  const rows = all('SELECT category, kind, term FROM filter_terms WHERE active=1');
  TERMS = {
    at: Date.now(),
    words: rows.filter(r => r.kind !== 'regex').map(r => ({ category: r.category, term: normalise(r.term).trim() })).filter(r => r.term),
    regex: rows.filter(r => r.kind === 'regex').map(r => { try { return { category: r.category, re: new RegExp(r.term, 'u') }; } catch { return null; } }).filter(Boolean),
    venues: all('SELECT name FROM places WHERE active=1').map(p => normalise(p.name).trim()).filter(Boolean),
  };
  return TERMS;
}

// Street and address words only count when a number sits in the message: "sokakta
// yürüyelim" is chat, "Moda sokak 12" is an address.
const NEEDS_DIGIT = new Set(['street', 'address']);

export function inspectTerms(text) {
  const raw = String(text || '');
  const s = normalise(raw);
  const hasDigit = /\d/.test(s);
  const { words, regex, venues } = loadTerms();

  for (const r of regex) {
    if (r.category === 'venue') { if (r.re.test(raw)) return { blocked: true, kind: 'venue', match: 'mekân adı' }; continue; }
    if (r.category === 'social' && !r.re.test(raw)) continue;
    if (r.re.test(raw)) return { blocked: true, kind: r.category, match: r.category };
  }
  for (const v of venues) if (v.length > 3 && s.includes(v)) return { blocked: true, kind: 'venue', match: v };
  for (const w of words) {
    if (NEEDS_DIGIT.has(w.category) && !hasDigit) continue;
    if (wordHit(s, w.term)) return { blocked: true, kind: w.category === 'insult' ? 'insult' : w.category, match: w.term };
  }
  return { blocked: false };
}

export function normalise(raw) {
  let s = String(raw || '');
  s = s.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => AR_DIGITS[d] || d);
  s = s.toLowerCase();
  s = s.replace(/[àáâä]/g, 'a').replace(/[èéêë]/g, 'e').replace(/[ìíîï]/g, 'i').replace(/[òóôö]/g, 'o').replace(/[ùúûü]/g, 'u').replace(/ç/g, 'c').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ı/g, 'i');
  // spelled-out digits become digits so "sıfır beş üç..." is caught
  s = s.replace(/[a-zçğıöşü]+/g, (w) => TR_WORDS[w] || AR_WORDS[w] || w);
  // squeeze separators between digits: 0 5 3 2 1 2 3 4 5 6 7 -> 05321234567
  s = s.replace(/(\d)[\s.\-_()\[\]{},/\\*·•]+(?=\d)/g, '$1');
  return s;
}

// Left boundary only: Turkish glues suffixes on ("instagramdan", "whatsapptan"), so the
// stem has to match with anything after it.
const wordHit = (s, w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(s);

export function inspectMessage(text) {
  const raw = String(text || '').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => AR_DIGITS[d] || d);
  // coordinates and grouped numbers are checked on the raw text, before separators are squeezed
  if (/(^|[^\d])\d{1,3}[.,]\d{3,}\s*[,;]\s*\d{1,3}[.,]\d{3,}/.test(raw)) return { blocked: true, kind: 'address', match: 'koordinat' };
  if (/\d{3}[\s.\-]\d{3}[\s.\-]\d{2}[\s.\-]\d{2}/.test(raw)) return { blocked: true, kind: 'phone', match: 'grup' };

  const s = normalise(text);
  const digits = (s.match(/\d/g) || []).length;
  const runs = s.match(/\d+/g) || [];
  const longest = runs.reduce((m, r) => Math.max(m, r.length), 0);

  // ---- e-mail ----
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/.test(s)) return { blocked: true, kind: 'email', match: '@' };
  if (/(gmail|hotmail|outlook|icloud|yahoo|proton|yandex|mail)\s*(nokta|dot)\s*[a-z]{2,}/.test(s)) return { blocked: true, kind: 'email', match: 'e-posta' };
  if (/\b(gmail|hotmail|outlook|icloud|yahoo|protonmail)\b/.test(s)) return { blocked: true, kind: 'email', match: 'e-posta' };

  // ---- links, map links, what3words ----
  if (/(https?:\/\/|www\.|wa\.me|t\.me|bit\.ly|linktr|maps\.google|goo\.gl|maps\.app\.goo\.gl|yandex\.[a-z.]+\/maps|apple\.co\/maps|maps\.apple|what3words|w3w\.co)/.test(s)) return { blocked: true, kind: 'link', match: 'link' };
  if (/(^|[^a-z0-9])[a-z0-9-]{2,}\.(com|net|org|tr|ly|me|io|co|app|link|xyz|gg|tv|info|site)([^a-z0-9]|$)/.test(s)) return { blocked: true, kind: 'link', match: 'alan adı' };

  // ---- social accounts ----
  if (/(^|[\s(])@[a-z0-9._]{2,}/.test(s)) return { blocked: true, kind: 'social', match: '@kullanıcı adı' };
  for (const p of SOCIAL_WORDS) if (wordHit(s, p)) return { blocked: true, kind: 'social', match: p };

  // ---- phone numbers, any format ----
  if (longest >= 10) return { blocked: true, kind: 'phone', match: 'numara' };
  if (longest >= 7 && /(\+|00)\s?\d/.test(s)) return { blocked: true, kind: 'phone', match: 'ülke kodlu numara' };
  if (longest >= 7 && PHONE_WORDS.some((w) => s.includes(w))) return { blocked: true, kind: 'phone', match: 'numara' };

  // ---- detailed address ----
  if (/(^|[^a-z0-9])(adres|address)([^a-z0-9]|$)/.test(s) || s.includes('adres')) return { blocked: true, kind: 'address', match: 'adres' };
  if (/(^|[^a-z0-9])no[:.]?\s*\d+/.test(s)) return { blocked: true, kind: 'address', match: 'no' };
  if (/\b(daire|blok|kat|kapi|kapı|postakodu)\s*[:.]?\s*\d+/.test(s)) return { blocked: true, kind: 'address', match: 'daire/kat' };
  for (const w of STREET_WORDS) if (s.includes(w) && /\d/.test(s)) return { blocked: true, kind: 'address', match: w };

  // ---- owner-editable list: insults, venue names, extra address words ----
  const byTerm = inspectTerms(text);
  if (byTerm.blocked) return byTerm;

  return { blocked: false };
}

// One warning text per kind, so the sender knows exactly what was refused.
export const NOTICES = {
  insult: 'Hakaret veya küfür içeren mesaj gönderilemez.',
  venue: 'Mekân adı paylaşılamaz. Buluşma yeri Atay içinden seçilir.',
  phone: 'Telefon numarası paylaşılamaz.',
  email: 'E-posta adresi paylaşılamaz.',
  link: 'Link paylaşılamaz.',
  social: 'Sosyal medya hesabı paylaşılamaz.',
  address: 'Açık adres paylaşılamaz. Buluşma yeri Atay içinden seçilir.',
};
export const CONTACT_NOTICE = 'İletişim bilgisi (telefon, sosyal medya, link, adres) paylaşılamaz. Sohbet ve buluşma Atay içinde kalır.';
export const noticeFor = (kind) => NOTICES[kind] || CONTACT_NOTICE;

// Every refused message is kept for the admin panel (nobody receives it), and the
// sender is counted. The strike limit comes from config so it lives in one place.
// Every category follows the same escalation: the message is blocked and the sender is
// warned, then 24 hours, then a ban. Only the immediate-ban switch in the panel changes
// that, and it changes it for all of them.
const ALWAYS_BAN = new Set();

export function registerViolation(userId, matchId, kind, text) {
  const body = String(text || '').slice(0, 600);
  const hash = crypto.createHmac('sha256', config.secret).update(String(text || '')).digest('hex').slice(0, 32);
  run('INSERT INTO contact_blocks(id,user_id,match_id,kind,hash,body,created_at) VALUES(?,?,?,?,?,?,?)', id('cb_'), userId, matchId || null, kind, hash, body, now());

  const since = new Date(Date.now() - config.filter.windowHours * 3600e3).toISOString();
  const repeats = one('SELECT COUNT(*) AS n FROM contact_blocks WHERE user_id=? AND created_at>=?', userId, since).n;
  const modeRow = one("SELECT value FROM settings WHERE key='filter_mode'");
  const mode = (modeRow && modeRow.value) || 'ban';
  const u = one('SELECT id, banned FROM users WHERE id=?', userId);
  const out = { repeats, mode, action: 'warn', banned: false, muted_until: null };

  if (!u || u.banned) return out;

  if (ALWAYS_BAN.has(kind)) {
    run('UPDATE users SET banned=1, banned_reason=? WHERE id=?', `filtre_${kind}`, userId);
    run('INSERT INTO admin_audit(id,admin_id,action,target,meta,created_at) VALUES(?,?,?,?,?,?)', id('aa_'), 'system', 'user.auto_ban_filter', userId, JSON.stringify({ repeats, kind, mode: 'always' }), now());
    out.action = 'ban'; out.banned = true;
    return out;
  }

  if (mode === 'escalate') {
    if (repeats >= 3) {
      run('UPDATE users SET banned=1, banned_reason=? WHERE id=?', `filtre_${kind}_x${repeats}`, userId);
      run('INSERT INTO admin_audit(id,admin_id,action,target,meta,created_at) VALUES(?,?,?,?,?,?)', id('aa_'), 'system', 'user.auto_ban_filter', userId, JSON.stringify({ repeats, kind }), now());
      out.action = 'ban'; out.banned = true;
    } else if (repeats === 2) {
      const until = new Date(Date.now() + 24 * 3600e3).toISOString();
      run('UPDATE users SET muted_until=? WHERE id=?', until, userId);
      out.action = 'mute'; out.muted_until = until;
    }
  } else {
    run('UPDATE users SET banned=1, banned_reason=? WHERE id=?', `filtre_${kind}`, userId);
    run('INSERT INTO admin_audit(id,admin_id,action,target,meta,created_at) VALUES(?,?,?,?,?,?)', id('aa_'), 'system', 'user.auto_ban_filter', userId, JSON.stringify({ repeats, kind, mode }), now());
    out.action = 'ban'; out.banned = true;
  }
  return out;
}
