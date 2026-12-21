// Screen-to-screen movement: the pager has to slide, mirror in Arabic, and never eat the deck's
// own swipe or a vertical scroll. Needs a browser, so it runs only when one is reachable.
import fs from 'node:fs';
import { spawn } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); }
};

const path = process.env.PUPPETEER_PATH || '';
let puppeteer = null;
if (path) { try { const m = await import(path); puppeteer = m.default ?? m; } catch { puppeteer = null; } }
if (!puppeteer) {
  console.log('  skip the screen-transition checks (no browser here; set PUPPETEER_PATH to run them)');
  console.log('\n0 passed, 0 failed');
  process.exit(0);
}

const PORT = 8096, BASE = `http://127.0.0.1:${PORT}`, DIR = '/tmp/atay-ui-test';
fs.rmSync(DIR, { recursive: true, force: true });
const env = { ...process.env, PORT: String(PORT), DATA_DIR: DIR, OTP_DEV: '1', ALLOW_SANDBOX: '1', ALLOW_EPHEMERAL_DATA: '1', APP_SECRET: 'z'.repeat(64) };
const srv = spawn(process.execPath, ['--no-warnings', 'src/server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
srv.stdout.on('data', (d) => { log += d; });
srv.stderr.on('data', (d) => { log += d; });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
try {
  const deadline = Date.now() + 20000;
  let up = false;
  while (Date.now() < deadline) {
    try { const r = await fetch(BASE + '/'); if (r.status < 500) { up = true; break; } } catch {}
    await wait(150);
  }
  if (!up) throw new Error('server did not start: ' + log.slice(-300));

  // a finished account, plus one other person so the deck has a card
  const signup = async (phone, name, gender, seeking) => {
    const s = await (await fetch(BASE + '/api/auth/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) })).json();
    const v = await (await fetch(BASE + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, code: s.devCode }) })).json();
    const t = v.token;
    const api = (method, p, body) => fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: body ? JSON.stringify(body) : undefined });
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await api('POST', '/api/me/consent', { age18: true, terms: true });
    await api('PATCH', '/api/me', { name, birthdate: '1996-04-04', gender, seeking, city: 'İstanbul', district: 'Kadıköy', bio: 'Kahve.', interests: ['kahve'], lat: 41.01, lon: 28.97 });
    await api('POST', '/api/me/photo', { dataUrl: PNG });
    await api('POST', '/api/me/selfie', { dataUrl: PNG });
    await api('POST', '/api/me/complete', {});
    return { t, api };
  };
  const me = await signup('+905550007711', 'Deniz', 'erkek', 'kadin');
  const her = await signup('+905550007722', 'Esra', 'kadin', 'erkek');
  // a mutual like, so the matches screen has a chat to open
  await me.api('POST', '/api/likes', { target: (await (await her.api('GET', '/api/me')).json()).user.id, kind: 'like' });
  await her.api('POST', '/api/likes', { target: (await (await me.api('GET', '/api/me')).json()).user.id, kind: 'like' });
  // one more person who has not been liked, so the deck still has a card to swipe
  await signup('+905550007733', 'Selin', 'kadin', 'erkek');

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const cdp = await page.createCDPSession();
  await page.goto(BASE, { waitUntil: 'networkidle2' });
  await page.evaluate((t) => { localStorage.setItem('atay_token', t); localStorage.setItem('atay_lang', 'tr'); }, me.t);
  await page.reload({ waitUntil: 'networkidle2' });
  await wait(2600);

  const stageCls = () => page.evaluate(() => document.querySelector('.stage')?.className || '');
  const currentTab = () => page.evaluate(() => document.querySelector('.tabbar .tab[aria-current="page"]')?.textContent?.trim() || '');
  const tapTab = (v) => page.evaluate((x) => { const el = document.querySelector(`[data-act="go"][data-view="${x}"]`); if (el) el.click(); }, v);
  const swipe = async (x0, x1, y = 500) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= 6; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 6, y }] });
      await wait(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  check('the screen sits in an animated stage', (await stageCls()).startsWith('stage'));

  await tapTab('coins');
  check('a tab change slides in the direction of travel', (await stageCls()).includes('nav-next'), await stageCls());
  await wait(400);

  const before = await currentTab();
  await swipe(330, 120);
  await wait(500);
  const after = await currentTab();
  check('a swipe turns to the next tab', before !== after, { before, after });

  await tapTab('matches'); await wait(1400);
  const opened = await page.evaluate(() => { const r = document.querySelector('[data-act="openChat"]'); if (!r) return false; r.click(); return true; });
  await wait(40);
  check('a sub-screen pushes in', opened && (await stageCls()).includes('nav-push'), await stageCls());
  await wait(700);
  await page.evaluate(() => { const b = document.querySelector('[data-act="go"][data-view="matches"]'); if (b) b.click(); });
  await wait(40);
  check('going back pops out', (await stageCls()).includes('nav-pop'), await stageCls());

  await page.evaluate(() => window.AtayI18n.setLang('ar'));
  await wait(600);
  const dir = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--nav-dir').trim());
  check('Arabic flips the travel direction', dir === '-1', dir);
  await tapTab('coins'); await wait(300);
  check('the Arabic slide still animates', (await stageCls()).includes('nav-'), await stageCls());

  await page.evaluate(() => window.AtayI18n.setLang('tr'));
  await wait(500);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await tapTab('me'); await wait(60);
  check('reduced motion turns the animation off', !(await stageCls()).includes('nav-'), await stageCls());
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);

  // the deck keeps its own swipe, and a vertical drag is not a page turn
  await tapTab('discover'); await wait(1600);
  const card = await page.evaluate(() => document.querySelector('.swipe-card')?.dataset.card || null);
  const tabBefore = await currentTab();
  if (card) {
    const box = await page.evaluate(() => { const c = document.querySelector('.swipe-card'); const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + i * 20, y: box.y }] }); await wait(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(900);
    const afterCard = await page.evaluate(() => document.querySelector('.swipe-card')?.dataset.card || null);
    check('swiping the deck still likes, it does not turn the page', afterCard !== card && (await currentTab()) === tabBefore, { card, afterCard, tab: await currentTab() });
  } else {
    console.log('  skip the deck check (no card in the deck)');
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 620 }] });
  for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 202 + i * 2, y: 620 - i * 30 }] }); await wait(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait(500);
  check('a vertical drag does not turn the page', (await currentTab()) === tabBefore, await currentTab());
} catch (e) {
  check('the transition checks ran', false, String(e.message || e));
} finally {
  if (browser) await browser.close();
  srv.kill();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
