// Language coverage: a Turkish string may not reach a screen without its four translations.
// Four checks:
//   1. every Turkish text node in the web app has an entry in ar, en, de and ru (or a rule)
//   2. no Turkish user-facing text left in the server data the client renders
//   3. no hardcoded Turkish date/number locale in the web app
//   4. (optional) the rendered screens show no Turkish text in English, compared to Turkish
// The fourth check needs a browser, so it runs only when puppeteer is reachable.
import fs from 'node:fs';
import { spawn } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname;
const read = (p) => fs.readFileSync(ROOT + p, 'utf8');

let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 1200)); }
};

const CODES = ['ar', 'en', 'de', 'ru'];
const dict = {};
for (const c of CODES) dict[c] = (await import(new URL(`../public/lang/${c}.js`, import.meta.url))).default;

// ---- 1. every Turkish text node has a translation ----
// A tiny string reader: enough for this file's source, and it keeps the test dependency-free.
function strings(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (ch === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      let j = i + 1, buf = '';
      while (j < src.length) {
        const c = src[j];
        if (c === '\\') { buf += src[j + 1] || ''; j += 2; continue; }
        if (c === quote) break;
        if (quote === '`' && c === '$' && src[j + 1] === '{') {
          buf += '\u0001';
          let depth = 1; j += 2;
          while (j < src.length && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
          continue;
        }
        if (quote !== '`' && c === '\n') break;
        buf += c; j++;
      }
      out.push({ text: buf, quote });
      i = j + 1;
      continue;
    }
    i++;
  }
  return out;
}

// what the language layer sees: text nodes and the four translated attributes
function nodes(text) {
  const res = [];
  for (const m of text.matchAll(/\b(placeholder|aria-label|title|alt)="([^"]*)"/g)) if (m[2].trim()) res.push(m[2].trim());
  if (/<[a-z!/]/i.test(text)) {
    for (const line of text.replace(/<[^>]*>/g, '\n').split('\n')) {
      const t = line.replace(/\s+/g, ' ').trim();
      if (t) res.push(t);
    }
  } else {
    const t = text.replace(/\s+/g, ' ').trim();
    if (t) res.push(t);
  }
  return res;
}

const TRCH = /[çğışöüÇĞİŞÖÜ]/;
const vocab = new Set();
for (const k of Object.keys(dict.en)) for (const w of k.toLowerCase().split(/[^\p{L}]+/u)) if (w.length > 1) vocab.add(w);
const SUF = ['ları', 'leri', 'lar', 'ler', 'ında', 'inde', 'unda', 'ünde', 'dan', 'den', 'tan', 'ten', 'nin', 'nın', 'nun', 'nün', 'ya', 'ye', 'yı', 'yi', 'yu', 'yü', 'ın', 'in', 'un', 'ün', 'ı', 'i', 'u', 'ü', 'a', 'e', 'da', 'de', 'ta', 'te', 'ki', 'ce', 'ca'];
const stem = (w) => { for (const s of SUF) if (w.length > s.length + 2 && w.endsWith(s)) return w.slice(0, -s.length); return w; };
const turkish = (s) => {
  if (TRCH.test(s)) return true;
  const words = s.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 2);
  if (!words.length) return false;
  let hit = 0;
  for (const w of words) if (vocab.has(w) || vocab.has(stem(w))) hit++;
  return hit / words.length >= 0.6;
};

// names, places and brands are data, not copy
const ALLOW = new Set([
  'Atay', 'Atay Gold', 'Atay v1', 'Kadıköy', 'İstanbul', 'Ankara', 'İzmir', 'Antalya', 'Alaçatı',
  'Eskişehir', 'Diyarbakır', 'Türkiye', 'Türkçe', 'Gold', 'Passport', 'Google Play', 'Apple', 'iPhone',
  'Krem', 'Gece', 'Okyanus', 'Orman', 'kahve', 'parfum', 'pasta', 'rozet', 'gul', 'buket', 'altin',
  'araba', 'tac', 'yat', 'saray', 'muzik', 'kitap', 'yürüyüş', 'Kadıköy gibi', 'İstanbul gibi',
  'Atay v1', 'Atay v1 ·', 'reşit_değil', 'diğer', 'Geri',
]);
const extra = read('public/i18n.js');
const ruleSources = [...extra.matchAll(/\[\s*\/((?:\\.|[^/])+)\//g)].map((m) => m[1]);
const hasRule = (s) => {
  const plain = s.split('\u0001').join('1');
  return ruleSources.some((src) => { try { return new RegExp('^(?:' + src + ')$').test(plain); } catch { return false; } });
};

const ui = strings(read('public/app.js'));
const seen = new Map();
for (const item of ui) for (const n of nodes(item.text)) {
  if (!n || n.length < 2 || n.length > 240) continue;
  if (/^[a-z0-9_\-./:#@%]+$/i.test(n)) continue;
  if (ALLOW.has(n)) continue;
  if (!turkish(n)) continue;
  seen.set(n, true);
}
// A template may put an icon before its label, so a node with a placeholder also passes when
// every text fragment in it is translated on its own.
const fragmentsDone = (s) => s.split('\u0001').map((x) => x.trim()).filter((x) => x.length > 1)
  .every((x) => ALLOW.has(x) || CODES.every((c) => dict[c][x]));
const missing = [...seen.keys()].filter((s) => CODES.some((c) => !dict[c][s]) && !hasRule(s) && !fragmentsDone(s));
check(`every Turkish screen string has all four translations (${seen.size} strings)`, missing.length === 0, missing);

// ---- 2. server-side text the client renders ----
const config = read('src/config.js');
const goldBlock = config.slice(config.indexOf('perks: ['), config.indexOf(']', config.indexOf('perks: [')));
const planBlock = config.slice(config.indexOf('plans: ['), config.indexOf('],', config.indexOf('plans: [')));
const serverStrings = [
  ...[...goldBlock.matchAll(/'([^']*[çğışöüÇĞİŞÖÜ][^']*)'/g)].map((m) => m[1]),
  ...[...planBlock.matchAll(/title: '([^']*)'/g)].map((m) => m[1]),
  ...[...read('src/routes.js').matchAll(/notice: '([^']+)'/g)].map((m) => m[1]),
  ...[...read('src/routes.js').matchAll(/\? '([^']*[çğışöüÇĞİŞÖÜ][^']*)' : '([^']*[çğışöüÇĞİŞÖÜ][^']*)'/g)].flatMap((m) => [m[1], m[2]]),
];
const serverMissing = [...new Set(serverStrings)].filter((s) => CODES.some((c) => !dict[c][s]));
check(`server text the client renders is translated (${new Set(serverStrings).size} strings)`, serverMissing.length === 0, serverMissing);

// push and sms text: every key in all five languages
const i18n = read('src/i18n.js');
const blocks = [...i18n.matchAll(/^  '([^']+)': \{([\s\S]*?)\n  \},/gm)];
const badKeys = blocks.filter(([, , body]) => !['tr', 'ar', 'en', 'de', 'ru'].every((c) => new RegExp('\\b' + c + ':').test(body))).map((m) => m[1]);
check(`push and SMS text exists in all five languages (${blocks.length} keys)`, badKeys.length === 0, badKeys);

// ---- 3. no hardcoded Turkish locale ----
// the admin panel is Turkish only, by design, so only the user app follows the language
const localeHits = ['public/app.js'].filter((f) => /toLocale[A-Za-z]*\('tr-TR'/.test(read(f)));
check('dates and numbers follow the chosen language', localeHits.length === 0, localeHits);

// ---- 4. rendered screens: nothing stays Turkish in English ----
const puppeteerPath = process.env.PUPPETEER_PATH || '';
let puppeteer = null;
if (puppeteerPath) {
  try { const mod = await import(puppeteerPath); puppeteer = mod.default ?? mod; } catch { puppeteer = null; }
}
if (!puppeteer) {
  console.log('  skip the rendered comparison (no browser here; set PUPPETEER_PATH to run it)');
} else {
  const PORT = 8097, BASE = `http://127.0.0.1:${PORT}`, DIR = '/tmp/atay-lang-test';
  fs.rmSync(DIR, { recursive: true, force: true });
  const env = { ...process.env, PORT: String(PORT), DATA_DIR: DIR, OTP_DEV: '1', ALLOW_SANDBOX: '1', ALLOW_EPHEMERAL_DATA: '1', ADMIN_PASSWORD: 'test-admin-pass', APP_SECRET: 'y'.repeat(64), SEED_DEMO: '1' };
  const srv = spawn(process.execPath, ['--no-warnings', 'src/server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  srv.stdout.on('data', (d) => { log += d; });
  srv.stderr.on('data', (d) => { log += d; });
  try {
    const deadline = Date.now() + 20000;
    let up = false;
    while (Date.now() < deadline) {
      try { const r = await fetch(BASE + '/'); if (r.status < 500) { up = true; break; } } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!up) throw new Error('server did not start: ' + log.slice(-400));
    const signup = await fetch(BASE + '/api/auth/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '+905550001122' }) });
    const sj = await signup.json();
    const verify = await fetch(BASE + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '+905550001122', code: sj.devCode }) });
    const vj = await verify.json();
    const me = vj.token;
    if (!me) throw new Error('no session: ' + JSON.stringify(vj).slice(0, 200));
    // a finished profile, so the tab screens exist
    const api = (method, path, body) => fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${me}` }, body: body ? JSON.stringify(body) : undefined });
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await api('POST', '/api/me/consent', { age18: true, terms: true });
    await api('PATCH', '/api/me', { name: 'Deniz', birthdate: '1996-04-04', gender: 'erkek', seeking: 'kadin', city: 'İstanbul', district: 'Kadıköy', bio: 'Kahve ve sohbet.', interests: ['kahve', 'muzik'], lat: 41.01, lon: 28.97 });
    await api('POST', '/api/me/photo', { dataUrl: PNG });
    await api('POST', '/api/me/selfie', { dataUrl: PNG });
    await api('POST', '/api/me/complete', {});
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(BASE, { waitUntil: 'networkidle2' });
    await page.evaluate((t) => { localStorage.setItem('atay_token', t); localStorage.setItem('atay_lang', 'tr'); }, me);
    await page.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 2000));
    const snap = () => page.evaluate(() => {
      const out = [];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        const t = (n.nodeValue || '').replace(/\s+/g, ' ').trim();
        if (!t || !/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(t)) continue;
        const el = n.parentElement;
        if (!el || el.closest('script,style,noscript')) continue;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        out.push(t);
      }
      return [...new Set(out)];
    });
    const go = async (view) => { await page.evaluate((v) => { const b = document.querySelector(`[data-act="go"][data-view="${v}"]`); if (b) b.click(); }, view); await new Promise((r) => setTimeout(r, 900)); };
    const setLang = async (l) => { await page.evaluate((x) => window.AtayI18n.setLang(x), l); await new Promise((r) => setTimeout(r, 600)); };
    const leftovers = [];
    for (const view of ['discover', 'matches', 'coins', 'me']) {
      await setLang('tr'); await go(view);
      const tr = await snap();
      await setLang('en'); await go(view);
      const en = await snap();
      // user content (names, city and district, bios, messages) is not copy
      const dataLike = (t) => ALLOW.has(t) || /^\d/.test(t) || t.length > 70 || / · /.test(t) ||
        /^[\p{Lu}][\p{L}]+(, \d+)?$/u.test(t);
      for (const t of en) if (tr.includes(t) && !dataLike(t) && turkish(t)) leftovers.push(`${view}: ${t}`);
    }
    await browser.close();
    check('no Turkish text stays on an English screen', leftovers.length === 0, leftovers);
  } catch (e) {
    check('no Turkish text stays on an English screen', false, String(e.message || e));
  } finally {
    srv.kill();
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
