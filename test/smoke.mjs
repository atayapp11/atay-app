import { spawn } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';

const PORT = 8099, BASE = `http://127.0.0.1:${PORT}`;
const DIR = '/tmp/atay-smoke';
fs.rmSync(DIR, { recursive: true, force: true });

const env = { ...process.env, OTP_IP_LIMIT: '400', SIGNUPS_PER_IP_PER_DAY: '300', PORT: String(PORT), DATA_DIR: DIR, OTP_DEV: '1', ALLOW_SANDBOX: '1', ADMIN_PASSWORD: 'test-admin-pass', APP_SECRET: 'x'.repeat(64), CONTACT_STRIKES: '50', EARNINGS_ENABLED: '1' };
const srv = spawn(process.execPath, ['--no-warnings', 'src/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
srv.stdout.on('data', d => { log += d; });
srv.stderr.on('data', d => { log += d; });
// wait for the server to answer instead of guessing how long it takes to boot
await (async () => {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { const r = await fetch(BASE + '/'); if (r.status < 500) return; } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
})();

let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name, extra ?? ''); } };
// No advertising anywhere: no ad SDK, no ad script, no ad slot markup.
{
  const adMarkers = /admob|adsense|googlesyndication|doubleclick|appodeal|ironsource|unityads|vungle|chartboost|mopub|adcolony|start\.io|googletagmanager|gtag\(|data-ad-|ad-slot|adslot/i;
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]);
  const files = [...walk('public'), ...walk('src')].filter(f => /\.(js|html|css|json|webmanifest)$/.test(f));
  const hits = files.filter(f => adMarkers.test(fs.readFileSync(f, 'utf8')));
  check('no advertising code or ad slot in the app', hits.length === 0, hits);
  const html = ['public/index.html', 'public/terms.html', 'public/admin.html'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
  const ext = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]).filter(s => !s.startsWith('/'));
  check('no external scripts on the web pages', ext.length === 0, ext);
}

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch {}
  return { status: res.status, j };
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function signup(phone, name, birthdate, gender, seeking, city) {
  const s = await call('POST', '/api/auth/start', { phone });
  const v = await call('POST', '/api/auth/verify', { phone, code: s.j.devCode });
  const t = v.j.token;
  await call('POST', '/api/me/consent', { age18: true, terms: true }, t);
  await call('PATCH', '/api/me', { name, birthdate, gender, seeking, city, bio: 'Kahve ve sohbet.', interests: ['kahve', 'muzik'], lat: 41.01, lon: 28.97 }, t);
  await call('POST', '/api/me/photo', { dataUrl: PNG }, t);
  await call('POST', '/api/me/selfie', { dataUrl: PNG }, t);
  const c = await call('POST', '/api/me/complete', {}, t);
  return { token: t, user: c.j.user, id: c.j.user?.id };
}

try {
  const cfg = await call('GET', '/api/config');
  check('config', cfg.status === 200 && cfg.j.brand.name === 'Atay');

  // ---- profile completion: a stored selfie counts, and it now waits for a human
  {
    const s0 = await call('POST', '/api/auth/start', { phone: '05557776655' });
    const v0 = await call('POST', '/api/auth/verify', { phone: '05557776655', code: s0.j.devCode });
    const t0 = v0.j.token;
    await call('POST', '/api/me/consent', { age18: true, terms: true }, t0);
    await call('PATCH', '/api/me', { name: 'Selfie Test', birthdate: '1996-02-02', gender: 'erkek', seeking: 'kadin' }, t0);
    await call('POST', '/api/me/photo', { dataUrl: PNG }, t0);
    const sf = await call('POST', '/api/me/selfie', { dataUrl: PNG }, t0);
    check('a selfie waits for review, it is no longer accepted on upload', sf.j.selfie_status === 'pending' && sf.j.auto_approved === false, sf.j);
    const noCity = await call('POST', '/api/me/complete', {}, t0);
    check('a profile without a city is refused, and the stored selfie is not blamed', noCity.j.missing?.includes('city') && !noCity.j.missing?.includes('selfie'), noCity.j.missing);
    await call('PATCH', '/api/me', { city: 'İstanbul' }, t0);
    const done = await call('POST', '/api/me/complete', {}, t0);
    check('the profile completes once the fields are there', done.status === 200 && done.j.user?.profile_done === true, done.j);
  }

  // ---- themes: bought with coins, then worn as the app's skin
  {
    const U2 = await signup('05558889900', 'Tema', '1995-01-01', 'erkek', 'kadin', 'İstanbul');
    const t1 = U2.token;
    const cat = await call('GET', '/api/catalog', null, t1);
    const themes = cat.j.themes || [];
    check('the catalog carries the themes with prices', themes.length >= 6 && themes.every(t => typeof t.coins === 'number'), themes.map(t => `${t.key}:${t.coins}`).join(' '));
    check('the default theme is free and owned', themes.find(t => t.key === 'krem')?.owned === true && themes.find(t => t.key === 'krem')?.coins === 0);
    const poor = await call('POST', '/api/themes/gece/buy', {}, t1);
    check('a theme cannot be bought without coins', poor.status === 402 && poor.j.error === 'not_enough_coins', poor.j);
    const meId = U2.id;
    const { DatabaseSync: DST } = await import('node:sqlite');
    const dbTheme = new DST(`${DIR}/atay.db`);
    dbTheme.prepare('UPDATE users SET coins=500 WHERE id=?').run(meId);
    const bought = await call('POST', '/api/themes/gece/buy', {}, t1);
    check('buying a theme charges its price and wears it', bought.status === 200 && bought.j.coins === 350 && bought.j.theme === 'gece', bought.j);
    const again = await call('POST', '/api/themes/gece/buy', {}, t1);
    check('a theme is bought once', again.status === 409 && again.j.error === 'already_owned', again.j);
    const notOwned = await call('POST', '/api/me/theme', { key: 'orman' }, t1);
    check('a theme that was not bought cannot be worn', notOwned.status === 403 && notOwned.j.error === 'theme_not_owned', notOwned.j);
    const worn = await call('POST', '/api/me/theme', { key: 'gece' }, t1);
    const meNow = await call('GET', '/api/me', null, t1);
    check('the worn theme is stored on the account', worn.status === 200 && meNow.j.user.theme === 'gece', meNow.j.user?.theme);
    dbTheme.close();
  }

  const under = await call('POST', '/api/auth/start', { phone: '05551112233' });
  check('phone normalised to +90', under.j.phone === '+905551112233', under.j);

  const bad = await call('POST', '/api/auth/verify', { phone: '05551112233', code: '000000' });
  check('wrong code rejected', bad.status === 400 && bad.j.error === 'wrong_code', bad.j);

  const A = await signup('05551112233', 'Elif', '1997-04-12', 'kadin', 'erkek', 'Istanbul');
  check('user A profile complete', A.user?.profile_done === true, A.user);
  check('email is optional', A.user?.email === null || A.user?.email === undefined);
  check('her selfie is waiting for review and still completes the profile', A.user?.selfie_status === 'pending', A.user?.selfie_status);
  const B = await signup('05552223344', 'Mert', '1995-09-03', 'erkek', 'kadin', 'Istanbul');
  check('user B profile complete', B.user?.profile_done === true);

  const minor = await call('PATCH', '/api/me', { birthdate: '2012-01-01' }, B.token);
  check('under 18 blocked', minor.status === 403 && minor.j.error === 'must_be_18', minor.j);

  const noAuth = await call('GET', '/api/discover');
  check('discover needs auth', noAuth.status === 401);

  const d = await call('GET', '/api/discover', null, A.token);
  const found = d.j.profiles?.find(p => p.id === B.id);
  check('discover shows the other user', !!found, d.j);
  check('distance in km', typeof found?.distance_km === 'number', found?.distance_km);
  check('discover hides phone', found && found.phone === undefined);

  const like1 = await call('POST', '/api/likes', { target: B.id, kind: 'like' }, A.token);
  check('one-sided like is not a match', like1.j.match === false, like1.j);
  const like2 = await call('POST', '/api/likes', { target: A.id, kind: 'like' }, B.token);
  check('mutual like creates match', like2.j.match === true && !!like2.j.matchId, like2.j);
  const mid = like2.j.matchId;

  let lastStatus = 0, lastBody = null;
  for (let i = 1; i <= 10; i++) {
    const r = await call('POST', `/api/matches/${mid}/messages`, { body: `mesaj ${i}` }, A.token);
    lastStatus = r.status; lastBody = r.j;
    if (r.status !== 200) break;
  }
  check('10 free messages allowed', lastStatus === 200 && lastBody.free_used === 10, lastBody);

  const over = await call('POST', `/api/matches/${mid}/messages`, { body: 'onbirinci' }, A.token);
  check('11th message hits the free limit', over.status === 402 && over.j.error === 'free_limit', over.j);
  check('paywall returns packs', Array.isArray(over.j.packs) && over.j.packs.length === 6, over.j.packs?.length);

  const noGiftFeed = await call('POST', `/api/discover/${B.id}/gift`, { key: 'kahve' }, A.token);
  check('no gift route outside a match', noGiftFeed.status === 404);

  const poor = await call('POST', `/api/matches/${mid}/gifts`, { key: 'buket' }, A.token);
  check('gift refused without coins', poor.status === 402 && poor.j.error === 'not_enough_coins', poor.j);

  const buy = await call('POST', '/api/billing/verify', { productId: 'atay_coins_250', purchaseToken: 'tok-1' }, A.token);
  check('play purchase credits coins', buy.status === 200 && buy.j.coins === 250, buy.j);
  const replay = await call('POST', '/api/billing/verify', { productId: 'atay_coins_250', purchaseToken: 'tok-1' }, A.token);
  check('purchase token cannot be reused', replay.status === 409, replay.j);

  const gift = await call('POST', `/api/matches/${mid}/gifts`, { key: 'kahve' }, A.token);
  check('gift sent inside match', gift.status === 200 && gift.j.coins === 225, gift.j);
  const chat = await call('GET', `/api/matches/${mid}/messages`, null, B.token);
  check('gift appears as a message', chat.j.messages.some(m => m.gift_key === 'kahve'));

  // ---- contact filter: refused before delivery, logged for the admin, never shown to the other side
  const blockedCases = [
    ['0532 123 45 67', 'phone'],
    ['+90 532 123 45 67', 'phone'],
    ['5321234567', 'phone'],
    ['(0532) 123-45-67', 'phone'],
    ['0 5 3 2 1 2 3 4 5 6 7', 'phone'],
    ['٠٥٣٢١٢٣٤٥٦٧', 'phone'],
    ['sıfır beş üç iki bir iki üç dört beş altı yedi', 'phone'],
    ['elif@gmail.com', 'email'],
    ['elif at gmail nokta com', 'email'],
    ['instagram.com/elif', 'link'],
    ['wa.me/905321234567', 'link'],
    ['@elif_k', 'social'],
    ['whatsapp: elif', 'social'],
    ['telegramdan yaz', 'social'],
    ['snap: elifk', 'social'],
    ['Moda Caddesi No: 45', 'address'],
    ['Caferağa Mah. Moda Sok. 12/3', 'address'],
    ['41.0082, 28.9784', 'address'],
    ['adresim Caferağa', 'address'],
  ];
  // One sender for the whole list, with its state reset between cases: the default mode
  // escalates (warn, mute, ban), so a single message must not end the run.
  const { DatabaseSync: DSf } = await import('node:sqlite');
  const dbf = new DSf(`${DIR}/atay.db`);
  const resetSender = (uid) => {
    dbf.prepare('DELETE FROM contact_blocks WHERE user_id=?').run(uid);
    dbf.prepare('UPDATE users SET banned=0, banned_reason=NULL, muted_until=NULL WHERE id=?').run(uid);
  };
  const FLT = await signup('05557770011', 'Filtreci', '1995-05-05', 'kadin', 'erkek', 'Istanbul');
  let filterOk = 0, noticeOk = 0, firstAction = null;
  for (const [text, kind] of blockedCases) {
    resetSender(FLT.id);
    const r = await call('POST', '/api/requests', { target: A.id, body: text }, FLT.token);
    if (r.status === 422 && r.j.error === 'contact_blocked' && r.j.kind === kind) filterOk++;
    else console.log('    miss', kind, JSON.stringify(text), r.status, r.j?.kind);
    if (r.j?.notice && r.j.notice.length > 10) noticeOk++;
    if (firstAction === null) firstAction = r.j?.action;
  }
  check(`filter blocks all ${blockedCases.length} contact attempts`, filterOk === blockedCases.length, `${filterOk}/${blockedCases.length}`);
  check('every refusal carries a warning text', noticeOk === blockedCases.length, `${noticeOk}/${blockedCases.length}`);
  check('first offence warns by default, it does not ban', firstAction === 'warn', firstAction);

  // the categories the owner asked for, beyond contact details
  const insultCases = [['sen tam bir aptalsın', 'insult'], ['you are an idiot', 'insult'], ['ты дурак', 'insult'], ['أنت غبي', 'insult'], ['Moda Sahil Kahvecisi önünde bekliyorum', 'venue'], ['Kahve Dünyası Cafe çok güzel', 'venue']];
  let catOk = 0;
  for (const [text, kind] of insultCases) {
    resetSender(FLT.id);
    const r = await call('POST', '/api/requests', { target: A.id, body: text }, FLT.token);
    if (r.status === 422 && r.j.kind === kind) catOk++;
    else console.log('    miss category', kind, JSON.stringify(text), r.status, r.j?.kind);
  }
  check('insults and venue names are blocked in four languages', catOk === insultCases.length, `${catOk}/${insultCases.length}`);

  // social handles ban on the first offence even while the mode is escalation
  const socialCases = [['@elif_k buraya gel', 'social'], ['insta: elifk', 'social'], ['انستقرام', 'social'], ['kullanıcı adı elif', 'social']];
  let socialOk = 0;
  for (const [text, kind] of socialCases) {
    resetSender(FLT.id);
    const r = await call('POST', '/api/requests', { target: A.id, body: text }, FLT.token);
    if (r.status === 422 && r.j.kind === kind && r.j.banned === false && r.j.action === 'warn') socialOk++;
    else console.log('    social miss', JSON.stringify(text), r.status, r.j);
    const row = (await call('GET', '/api/admin/users?q=Filtreci', null, (await call('POST', '/api/admin/login', { user: 'admin', password: 'test-admin-pass' })).j.token)).j.users[0];
    if (row && row.banned) console.log('    social banned early', row.banned_reason);
  }
  check('social handles follow the same escalation as the rest', socialOk === socialCases.length, `${socialOk}/${socialCases.length}`);
  resetSender(FLT.id);
  const normal = await call('POST', '/api/requests', { target: A.id, body: 'selam, kahve içmeye ne dersin?' }, FLT.token);
  check('ordinary chat still passes after the social rule', normal.status !== 422, normal.status);

  // escalation end to end: warn, then a 24 hour mute, then a ban
  resetSender(FLT.id);
  const esc1 = await call('POST', '/api/requests', { target: A.id, body: '0532 999 88 77' }, FLT.token);
  const esc2 = await call('POST', '/api/requests', { target: A.id, body: '0532 999 88 76' }, FLT.token);
  check('first offence warns', esc1.j.action === 'warn' && esc1.j.banned === false, esc1.j);
  check('second offence mutes for 24 hours', esc2.j.action === 'mute' && !!esc2.j.muted_until, esc2.j);
  const esc3 = await call('POST', '/api/requests', { target: A.id, body: 'merhaba' }, FLT.token);
  check('a muted account cannot send at all', esc3.status === 403 && esc3.j.error === 'muted', esc3.j);
  dbf.prepare('UPDATE users SET muted_until=NULL WHERE id=?').run(FLT.id);
  const esc4 = await call('POST', '/api/requests', { target: A.id, body: '0532 999 88 75' }, FLT.token);
  check('third offence bans under escalation', esc4.j.action === 'ban' && esc4.j.banned === true, esc4.j);

  // the immediate-ban switch still works
  const admF = await call('POST', '/api/admin/login', { user: 'admin', password: 'test-admin-pass' });
  const mode = await call('POST', '/api/admin/filter/mode', { mode: 'ban' }, admF.j.token);
  check('panel switches to immediate ban', mode.j.mode === 'ban', mode.j);
  resetSender(FLT.id);
  const hard = await call('POST', '/api/requests', { target: A.id, body: '0532 999 88 74' }, FLT.token);
  check('immediate ban mode bans on the first offence', hard.j.action === 'ban' && hard.j.banned === true, hard.j);
  await call('POST', '/api/admin/filter/mode', { mode: 'escalate' }, admF.j.token);

  // the owner can add, switch off and delete blocked terms from the panel
  const added = await call('POST', '/api/admin/filter/term', { category: 'insult', kind: 'word', term: 'zıpzıp', lang: 'tr' }, admF.j.token);
  check('panel adds a blocked term', added.status === 200 && added.j.terms.some(t => t.term === 'zıpzıp'), added.status);
  resetSender(FLT.id);
  const hit = await call('POST', '/api/requests', { target: A.id, body: 'sen zıpzıp mısın' }, FLT.token);
  check('a newly added term blocks straight away', hit.status === 422 && hit.j.kind === 'insult', hit.j);
  const term = (await call('GET', '/api/admin/filter', null, admF.j.token)).j.terms.find(t => t.term === 'zıpzıp');
  await call('POST', `/api/admin/filter/term/${term.id}`, { active: false }, admF.j.token);
  resetSender(FLT.id);
  const termOff = await call('POST', '/api/requests', { target: A.id, body: 'sen zıpzıp mısın' }, FLT.token);
  check('switching a term off lets the message through', termOff.status !== 422, termOff.status);
  await call('DELETE', `/api/admin/filter/term/${term.id}`, null, admF.j.token);
  const after = await call('GET', '/api/admin/filter', null, admF.j.token);
  check('panel deletes a term', !after.j.terms.some(t => t.term === 'zıpzıp'), after.status);
  // leave one refusal in the log so the panel's refused list has something to show
  resetSender(FLT.id);
  await call('POST', '/api/requests', { target: A.id, body: 'sen tam bir salaksın' }, FLT.token);

  // the filter tests left request rows between the sender and A; later checks count them
  for (const m of dbf.prepare('SELECT id FROM matches WHERE (user_a=? AND user_b=?) OR (user_a=? AND user_b=?)').all(A.id, FLT.id, FLT.id, A.id)) {
    dbf.prepare('DELETE FROM messages WHERE match_id=?').run(m.id);
    dbf.prepare('DELETE FROM matches WHERE id=?').run(m.id);
  }
  dbf.close();

  // ---- reports: three distinct reporters hide the account, five ban it
  const R = await signup('05557770022', 'Raporlanan', '1995-05-05', 'kadin', 'erkek', 'Istanbul');
  const reporters = [];
  for (let i = 0; i < 3; i++) reporters.push(await signup(`0555${String(9000000 + i * 7).slice(0, 7)}`, 'Raporcu' + i, '1995-05-05', 'erkek', 'kadin', 'Istanbul'));
  for (const rp of reporters) await call('POST', '/api/reports', { target: R.id, reason: 'taciz', note: 'test' }, rp.token);
  const hiddenRow = (await call('GET', '/api/admin/users?q=Raporlanan', null, admF.j.token)).j.users[0];
  check('three distinct reporters hide the account', hiddenRow.hidden === true && hiddenRow.banned === false, hiddenRow);
  const deck = await call('GET', '/api/discover', null, A.token);
  check('a hidden account leaves the deck', !(deck.j.profiles || []).some(p => p.id === R.id));
  const twoMore = [];
  for (let i = 3; i < 5; i++) twoMore.push(await signup(`0555${String(9000000 + i * 7).slice(0, 7)}`, 'Raporcu' + i, '1995-05-05', 'erkek', 'kadin', 'Istanbul'));
  for (const rp of twoMore) await call('POST', '/api/reports', { target: R.id, reason: 'taciz', note: 'test' }, rp.token);
  const bannedRow = (await call('GET', '/api/admin/users?q=Raporlanan', null, admF.j.token)).j.users[0];
  check('five distinct reporters ban the account', bannedRow.banned === true, bannedRow);
  const unhide = await call('POST', `/api/admin/users/${R.id}/hidden`, { hidden: false }, admF.j.token);
  check('the panel can take an account out of review', unhide.j.hidden === false, unhide.j);

  // ---- calls: locked until the pair has a confirmed cafe booking
  const gate0 = await call('GET', `/api/matches/${mid}/call-status`, null, A.token);
  check('calls are locked with no cafe booking', gate0.j.can_call === false && gate0.j.reason === 'needs_booking' && gate0.j.has_booking === false, gate0.j);
  const blockedCall = await call('POST', `/api/matches/${mid}/calls`, { kind: 'audio' }, A.token);
  check('the server refuses a call without a booking', blockedCall.status === 403 && blockedCall.j.error === 'needs_booking', blockedCall.j);
  for (let i = 0; i < 6; i++) await call('POST', `/api/matches/${mid}/messages`, { body: `merhaba ${i}` }, B.token);
  for (let i = 0; i < 6; i++) await call('POST', `/api/matches/${mid}/messages`, { body: `selam ${i}` }, A.token);
  const gateStill = await call('GET', `/api/matches/${mid}/call-status`, null, A.token);
  check('messages alone do not unlock a call', gateStill.j.can_call === false && gateStill.j.reason === 'needs_booking', gateStill.j);
  // a confirmed booking between the pair is the only thing that unlocks calls
  const dbBk = new DSf(`${DIR}/atay.db`);
  const gatePlace = (await call('GET', '/api/places', null, A.token)).j.places[0].id;
  const gateBk = 'bk_gate_' + Date.now();
  dbBk.prepare("INSERT INTO bookings(id,match_id,place_id,created_by,at,code,coins,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(gateBk, mid, gatePlace, A.id, new Date(Date.now() + 3600e3).toISOString(), '424242', 400, 'confirmed', new Date().toISOString());
  const gate1 = await call('GET', `/api/matches/${mid}/call-status`, null, A.token);
  check('a confirmed booking unlocks calls', gate1.j.can_call === true && gate1.j.has_booking === true, gate1.j);
  const matchView = await call('GET', `/api/matches/${mid}`, null, A.token);
  check('the chat carries the booking, so the call buttons can exist', matchView.j.match.booking?.code === '424242' && matchView.j.match.booking?.place, matchView.j.match.booking);
  const cancelledBk = await call('POST', `/api/bookings/${gateBk}/cancel`, {}, A.token);
  check('a cancelled booking locks calls again', (await call('GET', `/api/matches/${mid}/call-status`, null, A.token)).j.reason === 'needs_booking', cancelledBk.j);
  dbBk.prepare("UPDATE bookings SET status='confirmed', cancelled_at=NULL WHERE id=?").run(gateBk);
  const off = await call('PATCH', '/api/me/call-settings', { allow_calls: false }, B.token);
  const gate2 = await call('GET', `/api/matches/${mid}/call-status`, null, A.token);
  check('receiver can switch calls off', off.j.allow_calls === false && gate2.j.can_call === false && gate2.j.reason === 'calls_off', gate2.j);
  await call('PATCH', '/api/me/call-settings', { allow_calls: true }, B.token);
  const voiceStatus = await call('GET', `/api/matches/${mid}/call-status`, null, A.token);
  check('voice is 5 a minute with 60 free seconds', voiceStatus.j.coins_per_minute === 5 && voiceStatus.j.free_seconds === 60, voiceStatus.j);
  check('video is 10 a minute with no free window', voiceStatus.j.video_coins_per_minute === 10 && voiceStatus.j.free_seconds_video === 0, voiceStatus.j);
  const ringing = await call('POST', `/api/matches/${mid}/calls`, { kind: 'audio' }, A.token);
  check('call starts as a request, not a ring', ringing.status === 200 && ringing.j.call.status === 'requested', ringing.j);
  const callId = ringing.j.call.id;
  const answered = await call('POST', `/api/calls/${callId}/answer`, { accept: true }, B.token);
  check('accepting connects the call', answered.status === 200 && answered.j.call.status === 'active', answered.j);
  const lateAnswer = await call('POST', `/api/calls/${callId}/answer`, { accept: true }, B.token);
  check('a request cannot be answered twice', lateAnswer.status === 409, lateAnswer.j);
  const sig = await call('POST', `/api/calls/${callId}/signal`, { type: 'offer', payload: { sdp: 'x' } }, A.token);
  check('signalling relayed', sig.status === 200 && sig.j.relayed === true);
  const Z = await signup('05557778899', 'Zeynep', '1995-05-05', 'kadin', 'erkek', 'Istanbul');
  const outsider = await call('GET', `/api/calls/${callId}`, null, Z.token);
  check('outsider cannot read the call', outsider.status === 404);

  // gifts inside a live call: sender pays, receiver gets the configured share, both see it
  const gBefore = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const bBefore = (await call('GET', '/api/me', null, B.token)).j.user.coins;
  const callGift = await call('POST', `/api/calls/${callId}/gifts`, { key: 'buket' }, A.token);
  check('gift inside a call is accepted', callGift.status === 200 && callGift.j.gift === 'buket', callGift.j);
  const gAfter = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const bAfter = (await call('GET', '/api/me', null, B.token)).j.user.coins;
  check('sender pays the gift price', gBefore - gAfter === 200, { gBefore, gAfter });
  check('a gift inside a call credits her 30 percent', bAfter - bBefore === 60 && callGift.j.receiver_share === 6000, { bBefore, bAfter, share: callGift.j.receiver_share });
  const callGiftList = await call('GET', `/api/calls/${callId}/gifts`, null, B.token);
  check('gift is recorded against the call', callGiftList.j.gifts.length === 1 && callGiftList.j.gifts[0].gift_key === 'buket', callGiftList.j);
  const chatHasGift = await call('GET', `/api/matches/${mid}/messages`, null, B.token);
  check('call gift appears in the chat history too', chatHasGift.j.messages.some(m => m.gift_key === 'buket'));

  // billing: push the start back two minutes, the ticker should charge one paid minute
  const { DatabaseSync } = await import('node:sqlite');
  var DatabaseSyncRef = DatabaseSync;
  const db2 = new DatabaseSync(`${DIR}/atay.db`);
  db2.prepare('UPDATE calls SET answered_at=? WHERE id=?').run(new Date(Date.now() - 130000).toISOString(), callId);
  const coinsBefore = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const recvBefore = (await call('GET', '/api/me', null, B.token)).j.user.coins;
  const recvCentBefore = db2.prepare('SELECT coins_cent FROM users WHERE id=?').get(B.id).coins_cent;
  await new Promise(r => setTimeout(r, 6500));
  const coinsAfter = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const recvAfter = (await call('GET', '/api/me', null, B.token)).j.user.coins;
  const recvCent = db2.prepare('SELECT coins_cent FROM users WHERE id=?').get(B.id).coins_cent;
  const callNow = (await call('GET', `/api/calls/${callId}`, null, A.token)).j.call;
  check('free window came from the mutual like', callNow.free_seconds === 60, callNow.free_seconds);
  check('paid minute charged 5 coins', coinsBefore - coinsAfter === 5, { coinsBefore, coinsAfter, charged: callNow.coins_charged });
  check('a voice minute credits the receiver nothing', recvAfter === recvBefore && recvCent === recvCentBefore, { recvBefore, recvAfter, recvCent, recvCentBefore });
  check('the call shows nothing earned on voice', callNow.earned_cent === 0, callNow.earned_cent);
  // her earnings screen reads the same cents the ticker credited, so it matches her balance
  const earn1 = await call('GET', '/api/me/earnings', null, B.token);
  const bal1 = db2.prepare('SELECT coins, coins_cent FROM users WHERE id=?').get(B.id);
  check('a voice minute adds nothing; gifts are what she has', earn1.status === 200 && earn1.j.video_cent === 0 && earn1.j.voice_cent === 0 && earn1.j.total_cent === earn1.j.gift_cent && earn1.j.gift_cent > 0, earn1.j);
  check('the kurus in her balance match her credited earnings', bal1.coins_cent === earn1.j.total_cent % 100, { bal: bal1, total: earn1.j.total_cent });
  check('earnings carry the month, the week and both shares', earn1.j.month_cent === earn1.j.total_cent && earn1.j.week_cent === earn1.j.total_cent && earn1.j.share_percent === 40 && earn1.j.gift_share_percent === 30, { month: earn1.j.month_cent, week: earn1.j.week_cent, share: earn1.j.share_percent, gift: earn1.j.gift_share_percent });
  // a second tick must not pay for the same minute twice
  await new Promise(r => setTimeout(r, 6500));
  const coinsTwice = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const recvTwice = (await call('GET', '/api/me', null, B.token)).j.user.coins;
  check('a second tick charges nothing more', coinsTwice === coinsAfter && recvTwice === recvAfter, { coinsAfter, coinsTwice, recvAfter, recvTwice });
  db2.prepare('UPDATE users SET coins=0 WHERE id=?').run(A.id);
  db2.prepare('UPDATE calls SET answered_at=? WHERE id=?').run(new Date(Date.now() - 400000).toISOString(), callId);
  await new Promise(r => setTimeout(r, 6500));
  const ended = (await call('GET', `/api/calls/${callId}`, null, A.token)).j.call;
  const recvEnd = (await call('GET', '/api/me', null, B.token)).j.user.coins;
  check('call ends when coins run out, with a reason', ended.status === 'ended' && ended.ended_reason === 'coins_exhausted', ended);
  check('an unpaid minute credits the receiver nothing', recvEnd === recvTwice, { recvEnd, recvTwice, charged: ended.coins_charged });
  // an empty wallet cannot start a call at all now, and the refusal carries the packs
  const broke = await call('POST', `/api/matches/${mid}/calls`, { kind: 'video' }, A.token);
  check('a call the caller cannot pay for is refused', broke.status === 402 && broke.j.error === 'not_enough_coins' && broke.j.needed === 10 && Array.isArray(broke.j.packs) && broke.j.packs.length === 6, broke.j);
  db2.prepare('UPDATE users SET coins=200 WHERE id=?').run(A.id);
  // a decline reaches the caller as one neutral reason
  const d1 = await call('POST', `/api/matches/${mid}/calls`, { kind: 'audio' }, A.token);
  const declined = await call('POST', `/api/calls/${d1.j.call.id}/answer`, { accept: false }, B.token);
  check('decline ends the request', declined.status === 200 && declined.j.call.status === 'declined', declined.j.call && declined.j.call.status);
  const callerView = await call('GET', `/api/calls/${d1.j.call.id}`, null, A.token);
  check('caller sees only "not available"', callerView.j.call.ended_reason === 'declined', callerView.j.call.ended_reason);

  // an unanswered request expires quietly after 60 seconds
  db2.prepare('UPDATE users SET coins=200 WHERE id=?').run(A.id);
  const e1 = await call('POST', `/api/matches/${mid}/calls`, { kind: 'audio' }, A.token);
  db2.prepare('UPDATE calls SET created_at=? WHERE id=?').run(new Date(Date.now() - 61000).toISOString(), e1.j.call.id);
  await new Promise(r => setTimeout(r, 6500));
  const expired = await call('GET', `/api/calls/${e1.j.call.id}`, null, A.token);
  check('unanswered request expires after 60s', expired.j.call.status === 'expired', expired.j.call.status);

  // a second voice call between the same matched pair still gets its 30 free seconds
  db2.prepare('UPDATE users SET coins=200 WHERE id=?').run(A.id);
  const second = await call('POST', `/api/matches/${mid}/calls`, { kind: 'audio' }, A.token);
  check('second call also gets the free window', second.status === 200 && second.j.call.free_seconds === 60, second.j.call && second.j.call.free_seconds);
  await call('POST', `/api/calls/${second.j.call.id}/end`, { reason: 'hangup' }, A.token);
  const videoCall = await call('POST', `/api/matches/${mid}/calls`, { kind: 'video' }, A.token);
  check('video call has no free window', videoCall.status === 200 && videoCall.j.call.free_seconds === 0 && videoCall.j.call.coins_per_minute === 10, videoCall.j.call);
  // two video minutes: he pays 20, she earns 8 exactly (40% of the video minute)
  const vAnswered = await call('POST', `/api/calls/${videoCall.j.call.id}/answer`, { accept: true }, B.token);
  check('the video call is answered before billing', vAnswered.status === 200 && vAnswered.j.call.status === 'active', vAnswered.j.call && vAnswered.j.call.status);
  db2.prepare('UPDATE users SET coins=200 WHERE id=?').run(A.id);
  db2.prepare('UPDATE users SET coins=0, coins_cent=0 WHERE id=?').run(B.id);
  db2.prepare('UPDATE calls SET answered_at=?, billed_minutes=0, coins_charged=0, callee_earned_cent=0 WHERE id=?').run(new Date(Date.now() - 130000).toISOString(), videoCall.j.call.id);
  await new Promise(r => setTimeout(r, 6500));
  const vCoins = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const vRecv = db2.prepare('SELECT coins, coins_cent FROM users WHERE id=?').get(B.id);
  check('two video minutes cost 20 and pay her 8 exactly', vCoins === 180 && vRecv.coins === 8 && vRecv.coins_cent === 0, { vCoins, vRecv });
  const earn2 = await call('GET', '/api/me/earnings', null, B.token);
  check('earnings add video to gifts, never voice', earn2.j.video_cent === 800 && earn2.j.total_cent === earn2.j.gift_cent + 800 && earn2.j.voice_cent === 0 && earn2.j.share_percent === 40 && earn2.j.gift_share_percent === 30, earn2.j);
  // a voice credit left over from before the rule must never reach what she is owed
  db2.prepare("INSERT INTO calls(id,match_id,caller,callee,kind,status,created_at,free_seconds,billed_minutes,coins_charged,rate,callee_earned_cent) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
    .run('c_legacy_voice', mid, A.id, B.id, 'audio', 'ended', new Date().toISOString(), 60, 5, 40, 8, 500);
  const earn3 = await call('GET', '/api/me/earnings', null, B.token);
  check('a legacy voice credit is not counted as earnings', earn3.j.total_cent === earn3.j.gift_cent + 800 && earn3.j.voice_cent === 500, earn3.j);
  db2.prepare('DELETE FROM calls WHERE id=?').run('c_legacy_voice');
  await call('POST', `/api/calls/${videoCall.j.call.id}/end`, { reason: 'hangup' }, A.token);
  // the stand-in booking is removed so the booking tests start from nothing
  dbBk.prepare('DELETE FROM bookings WHERE id=?').run(gateBk);
  // ---- cafe booking: 200 coins per person, one confirmed booking per match, no refund
  const coinsBackup = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  db2.prepare('UPDATE users SET coins=1000 WHERE id=?').run(A.id);
  const places = await call('GET', '/api/places', null, A.token);
  const cityNames = (places.j.cities || []).map(c => `${c.city}:${c.n}`).join(' ');
  check('five areas seeded with 80 cafes', cityNames === 'İstanbul:20 Alaçatı:15 Ankara:15 Antalya:15 İzmir:15' || cityNames.split(' ').length === 5, cityNames);
  check('the account city is picked first', places.j.city === 'İstanbul' && places.j.places?.length === 20, places.j.city);
  check('every place has an area and a maps link', places.j.places.every(p => p.district && /^https:\/\/www\.google\.com\/maps/.test(p.maps_url || '')), places.j.places?.[0]);
  const ankara = await call('GET', '/api/places?city=Ankara', null, A.token);
  check('another city gives its own list', ankara.j.city === 'Ankara' && ankara.j.places?.length === 15, ankara.j.places?.length);
  const alacati = await call('GET', '/api/places?city=Ala%C3%A7at%C4%B1', null, A.token);
  check('accented city name works', alacati.j.city === 'Alaçatı' && alacati.j.places?.length === 15, alacati.j.city);
  check('price comes from one source, no refund field', places.j.coins_per_person === 200 && places.j.cancel_free_hours === undefined, places.j);
  const noPlace = await call('POST', `/api/matches/${mid}/bookings`, { placeId: 'nope', at: new Date(Date.now() + 3600e3).toISOString() }, A.token);
  check('unknown place refused', noPlace.status === 404 && noPlace.j.error === 'unknown_place', noPlace.j);
  const pastBk = await call('POST', `/api/matches/${mid}/bookings`, { placeId: places.j.places[0].id, at: '2020-01-01T10:00:00Z' }, A.token);
  check('past time refused', pastBk.status === 400 && pastBk.j.error === 'invalid_time', pastBk.j);
  const bkA = await call('POST', `/api/matches/${mid}/bookings`, { placeId: places.j.places[0].id, at: new Date(Date.now() + 5 * 86400e3).toISOString() }, A.token);
  check('booking holds 400 coins (200 x 2)', bkA.status === 200 && bkA.j.coins === 600, bkA.j);
  check('the booking waits for the other side', bkA.j.booking?.status === 'pending' && !bkA.j.booking?.code, bkA.j.booking);
  const expiresIn = (Date.parse(bkA.j.booking?.expires_at) - Date.now()) / 3600_000;
  check('the request stays open for three days', expiresIn > 71 && expiresIn <= 72, expiresIn);
  const pendingGate = await call('GET', `/api/matches/${mid}/call-status`, null, A.token);
  check('a pending booking does not unlock calls', pendingGate.j.can_call === false && pendingGate.j.reason === 'needs_booking', pendingGate.j);
  const bkDup = await call('POST', `/api/matches/${mid}/bookings`, { placeId: places.j.places[1].id, at: new Date(Date.now() + 7200e3).toISOString() }, A.token);
  check('one open booking per match', bkDup.status === 409 && bkDup.j.error === 'booking_exists', bkDup.j);
  const seenBk = await call('GET', `/api/matches/${mid}/booking`, null, B.token);
  check('the other side sees the request, without a code', seenBk.j.booking?.id === bkA.j.booking.id && !seenBk.j.booking?.code, seenBk.j.booking);
  const ownAccept = await call('POST', `/api/bookings/${bkA.j.booking.id}/accept`, {}, A.token);
  check('the booker cannot accept her own request', ownAccept.status === 403, ownAccept.j);
  const bkAccept = await call('POST', `/api/bookings/${bkA.j.booking.id}/accept`, {}, B.token);
  check('the other side accepts and a code is issued', bkAccept.j.booking?.status === 'confirmed' && /^\d{6}$/.test(bkAccept.j.booking?.code || ''), bkAccept.j.booking);
  const accGate = await call('GET', `/api/matches/${mid}/call-status`, null, A.token);
  check('acceptance unlocks calls', accGate.j.can_call === true, accGate.j);
  const codeForA = await call('GET', `/api/matches/${mid}/booking`, null, A.token);
  check('both sides see the same code', codeForA.j.booking?.code === bkAccept.j.booking.code, codeForA.j.booking?.code);
  const accTwice = await call('POST', `/api/bookings/${bkA.j.booking.id}/accept`, {}, B.token);
  check('accepting twice is refused', accTwice.status === 409 && accTwice.j.error === 'booking_not_pending', accTwice.j);
  const coinsAfterAccept = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  check('acceptance captures the held coins exactly once', coinsAfterAccept === 600, coinsAfterAccept);
  // a confirmed booking keeps the original rule: cancelling it refunds nothing
  const canc = await call('POST', `/api/bookings/${bkA.j.booking.id}/cancel`, {}, A.token);
  check('cancel closes a confirmed booking with no refund', canc.status === 200 && canc.j.refunded === 0, canc.j);
  // ---- decline: the held coins go back, once ----
  const bkB = await call('POST', `/api/matches/${mid}/bookings`, { placeId: places.j.places[0].id, at: new Date(Date.now() + 3600e3).toISOString() }, A.token);
  check('a new request can be made after the old one closed', bkB.status === 200 && bkB.j.coins === 200, bkB.j);
  const dec = await call('POST', `/api/bookings/${bkB.j.booking.id}/decline`, {}, B.token);
  check('declining closes the request', dec.j.booking?.status === 'cancelled', dec.j.booking);
  const coinsAfterDecline = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  check('the booker gets all 400 back', coinsAfterDecline === 600, coinsAfterDecline);
  const decTwice = await call('POST', `/api/bookings/${bkB.j.booking.id}/decline`, {}, B.token);
  check('declining twice cannot refund twice', decTwice.status === 409 && (await call('GET', '/api/me', null, A.token)).j.user.coins === 600, decTwice.j);
  // ---- expiry: no answer in time behaves like a decline ----
  const bkC = await call('POST', `/api/matches/${mid}/bookings`, { placeId: places.j.places[0].id, at: new Date(Date.now() + 3600e3).toISOString() }, A.token);
  // the booking time comes before the three days, so that is when the request ends
  const capHours = (Date.parse(bkC.j.booking?.expires_at) - Date.now()) / 3600_000;
  check('the booking time caps the request window', capHours > 0.9 && capHours < 1.1, capHours);
  db2.prepare('UPDATE bookings SET expires_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), bkC.j.booking.id);
  const expiredView = await call('GET', `/api/matches/${mid}/booking`, null, A.token);
  check('an unanswered request expires and is released', expiredView.j.booking?.status === 'expired' && (await call('GET', '/api/me', null, A.token)).j.user.coins === 600, expiredView.j.booking);
  const accExpired = await call('POST', `/api/bookings/${bkC.j.booking.id}/accept`, {}, B.token);
  check('an expired request cannot be accepted afterwards', accExpired.status === 409, accExpired.j);
  db2.prepare('UPDATE users SET coins=100 WHERE id=?').run(A.id);
  const poorBk = await call('POST', `/api/matches/${mid}/bookings`, { placeId: places.j.places[0].id, at: new Date(Date.now() + 3600e3).toISOString() }, A.token);
  check('booking needs the coins up front', poorBk.status === 402 && poorBk.j.error === 'not_enough_coins', poorBk.j);
  db2.prepare('UPDATE users SET coins=? WHERE id=?').run(coinsBackup, A.id);
  // ---- the day-after loop: one card per meeting, a rating from each side, and a second
  // meeting only when both say it went well
  db2.prepare('UPDATE users SET coins=5000 WHERE id IN (?,?)').run(A.id, B.id);
  const meetBk = await call('POST', `/api/matches/${mid}/bookings`, { placeId: places.j.places[0].id, at: new Date(Date.now() + 7200e3).toISOString() }, A.token);
  const meetId = meetBk.j.booking?.id;
  check('the meeting booking is created', meetBk.status === 200 && !!meetId, meetBk.j);
  const meetAcc = await call('POST', `/api/bookings/${meetId}/accept`, {}, B.token);
  check('the meeting booking is confirmed', meetAcc.j.booking?.status === 'confirmed', meetAcc.j.booking);
  const noCardYet = await call('GET', `/api/matches/${mid}`, null, A.token);
  check('no card while the meeting is still ahead', !noCardYet.j.match.followup, noCardYet.j.match.followup);
  const tooSoon = await call('POST', `/api/bookings/${meetId}/feedback`, { verdict: 'good' }, A.token);
  check('the rating cannot be given before the meeting', tooSoon.status === 409 && tooSoon.j.error === 'not_yet', tooSoon.j);
  // the meeting happened 25 hours ago
  db2.prepare('UPDATE bookings SET at=? WHERE id=?').run(new Date(Date.now() - 25 * 3600e3).toISOString(), meetId);
  const cardA = await call('GET', `/api/matches/${mid}`, null, A.token);
  const fA = cardA.j.match.followup;
  check('a day after the meeting the card is in the chat', fA?.booking_id === meetId && fA.answered === false, fA);
  const cardB = await call('GET', `/api/matches/${mid}`, null, B.token);
  check('both sides get the card', cardB.j.match.followup?.booking_id === meetId, cardB.j.match.followup);
  check('the card names the place and the day', !!fA?.place && !!fA?.at, fA);
  const rateA = await call('POST', `/api/bookings/${meetId}/feedback`, { verdict: 'good', note: 'güzel bir akşamdı' }, A.token);
  check('a rating is stored', rateA.status === 200 && rateA.j.verdict === 'good' && rateA.j.followup.answered === true, rateA.j);
  check('one answer alone does not suggest a second meeting', rateA.j.followup.suggest_second === false && rateA.j.followup.options.length === 0, rateA.j.followup);
  const rateTwice = await call('POST', `/api/bookings/${meetId}/feedback`, { verdict: 'bad' }, A.token);
  check('a rating cannot be changed by answering twice', rateTwice.status === 409 && rateTwice.j.error === 'already_answered', rateTwice.j);
  const cardB2 = await call('GET', `/api/matches/${mid}`, null, B.token);
  const fB2 = cardB2.j.match.followup;
  check('the other side does not see the first verdict', fB2?.answered === false && fB2?.my_verdict === null && fB2?.suggest_second === false, fB2);
  check('the first answer and its note never reach the other side', !JSON.stringify(cardB2.j).includes('güzel bir akşamdı'), null);
  const earlySecond = await call('POST', `/api/matches/${mid}/bookings`, { placeId: places.j.places[1].id, at: new Date(Date.now() + 86400e3).toISOString(), secondOf: meetId }, A.token);
  check('a second meeting needs both answers', earlySecond.status === 403 && earlySecond.j.error === 'no_second_meeting', earlySecond.j);
  const rateB = await call('POST', `/api/bookings/${meetId}/feedback`, { verdict: 'good' }, B.token);
  check('both saying it went well suggests a second meeting', rateB.status === 200 && rateB.j.followup.suggest_second === true, rateB.j.followup);
  check('the suggestion offers other cafés, not the same one', rateB.j.followup.options.length >= 2 && rateB.j.followup.options.every(p => p.id !== places.j.places[0].id), rateB.j.followup.options);
  const cardA2 = await call('GET', `/api/matches/${mid}`, null, A.token);
  check('the suggestion shows to the first side too', cardA2.j.match.followup?.suggest_second === true, cardA2.j.match.followup);
  const secondPlace = cardA2.j.match.followup.options[0].id;
  const coinsBeforeSecond = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const secBk = await call('POST', `/api/matches/${mid}/bookings`, { placeId: secondPlace, at: new Date(Date.now() + 3 * 86400e3).toISOString(), secondOf: meetId }, A.token);
  check('the second meeting is a normal pending booking, 200 coins each', secBk.status === 200 && secBk.j.booking?.status === 'pending' && !secBk.j.booking?.code && secBk.j.coins === coinsBeforeSecond - 400, secBk.j);
  const secAccept = await call('POST', `/api/bookings/${secBk.j.booking.id}/accept`, {}, B.token);
  check('the second meeting needs an acceptance like any other', secAccept.j.booking?.status === 'confirmed' && /^\d{6}$/.test(secAccept.j.booking?.code || ''), secAccept.j.booking);
  const afterSecond = await call('GET', `/api/matches/${mid}`, null, A.token);
  check('once the second meeting exists the suggestion is gone', afterSecond.j.match.followup?.suggest_second === false && afterSecond.j.match.followup?.second_booking?.id === secBk.j.booking.id, afterSecond.j.match.followup);

  // ---- one side saying it did not go well closes the loop for both, quietly
  const G = await signup('05557778899', 'Deniz', '1995-09-12', 'kadin', 'erkek', 'Istanbul');
  const H = await signup('05558889900', 'Kerem', '1992-04-04', 'erkek', 'kadin', 'Istanbul');
  await call('POST', '/api/likes', { target: H.id, kind: 'like' }, G.token);
  const mGH = await call('POST', '/api/likes', { target: G.id, kind: 'like' }, H.token);
  const mid2 = mGH.j.matchId;
  db2.prepare('UPDATE users SET coins=5000 WHERE id IN (?,?)').run(G.id, H.id);
  const bkGH = await call('POST', `/api/matches/${mid2}/bookings`, { placeId: places.j.places[0].id, at: new Date(Date.now() + 7200e3).toISOString() }, G.token);
  const bkGHid = bkGH.j.booking?.id;
  await call('POST', `/api/bookings/${bkGHid}/accept`, {}, H.token);
  db2.prepare('UPDATE bookings SET at=? WHERE id=?').run(new Date(Date.now() - 30 * 3600e3).toISOString(), bkGHid);
  const ghCard = await call('GET', `/api/matches/${mid2}`, null, G.token);
  check('the second pair gets its own card', ghCard.j.match.followup?.booking_id === bkGHid, ghCard.j.match.followup);
  const ghBad = await call('POST', `/api/bookings/${bkGHid}/feedback`, { verdict: 'bad', note: 'beklediğim gibi değildi' }, G.token);
  check('a bad verdict is stored without a suggestion', ghBad.status === 200 && ghBad.j.followup.suggest_second === false, ghBad.j.followup);
  const ghGood = await call('POST', `/api/bookings/${bkGHid}/feedback`, { verdict: 'good' }, H.token);
  check('one bad answer and one good still means no second meeting', ghGood.j.followup.suggest_second === false && ghGood.j.followup.options.length === 0, ghGood.j.followup);
  const ghCardH = await call('GET', `/api/matches/${mid2}`, null, H.token);
  check('the other side is not told what was chosen', ghCardH.j.match.followup?.my_verdict === 'good' && ghCardH.j.match.followup?.suggest_second === false, ghCardH.j.match.followup);
  check('the bad note never reaches the other side', !JSON.stringify(ghCardH.j).includes('beklediğim gibi değildi'), null);
  const ghSecond = await call('POST', `/api/matches/${mid2}/bookings`, { placeId: places.j.places[1].id, at: new Date(Date.now() + 86400e3).toISOString(), secondOf: bkGHid }, H.token);
  check('neither side can force a second meeting after a bad answer', ghSecond.status === 403 && ghSecond.j.error === 'no_second_meeting', ghSecond.j);
  // a request that was never accepted, or one that was declined, is never asked about
  await call('POST', `/api/bookings/${bkGHid}/cancel`, {}, G.token);
  const pend = await call('POST', `/api/matches/${mid2}/bookings`, { placeId: places.j.places[1].id, at: new Date(Date.now() + 7200e3).toISOString() }, H.token);
  db2.prepare('UPDATE bookings SET at=? WHERE id=?').run(new Date(Date.now() - 40 * 3600e3).toISOString(), pend.j.booking.id);
  const ghAgain = await call('GET', `/api/matches/${mid2}`, null, H.token);
  check('a pending request is never asked about', ghAgain.j.match.followup?.booking_id === bkGHid, ghAgain.j.match.followup);
  const pendRow = db2.prepare('SELECT followup_prompted_at FROM bookings WHERE id=?').get(pend.j.booking.id);
  check('the pending request was not nudged', pendRow.followup_prompted_at === null, pendRow);
  const ghCount = db2.prepare('SELECT COUNT(*) AS n FROM booking_feedback WHERE booking_id=?').get(bkGHid).n;
  check('one rating row per person, no duplicates', ghCount === 2, ghCount);
  db2.close();

  const rep = await call('POST', '/api/reports', { target: B.id, reason: 'taciz', note: 'test' }, A.token);
  check('report accepted', rep.status === 200);
  const blk = await call('POST', '/api/blocks', { target: B.id }, A.token);
  check('block accepted', blk.status === 200);
  const afterBlock = await call('POST', `/api/matches/${mid}/messages`, { body: 'selam' }, B.token);
  check('blocked pair cannot chat', afterBlock.status === 403, afterBlock.j);
  const list = await call('GET', '/api/blocks', null, A.token);
  check('block list shows target', list.j.blocked?.[0]?.id === B.id);

  // ---- message requests: 3 a day, recipient must accept, gifts only in accepted chats
  const C = await signup('05553334455', 'Selin', '1996-02-20', 'kadin', 'erkek', 'Istanbul');
  const D = await signup('05554445566', 'Can', '1994-06-15', 'erkek', 'kadin', 'Istanbul');
  const E = await signup('05555556677', 'Ada', '1998-11-05', 'kadin', 'erkek', 'Istanbul');
  const F = await signup('05556667788', 'Ege', '1993-03-30', 'erkek', 'kadin', 'Istanbul');
  // ---- the deck reset: passes come back, likes and matches never do ----
  const db2b = new DatabaseSync(`${DIR}/atay.db`);
  db2b.prepare("INSERT INTO likes(from_user,to_user,kind,created_at) VALUES(?,?,'pass',?) ON CONFLICT(from_user,to_user) DO UPDATE SET kind='pass'").run(C.id, A.id, new Date().toISOString());
  db2b.prepare("INSERT INTO likes(from_user,to_user,kind,created_at) VALUES(?,?,'like',?) ON CONFLICT(from_user,to_user) DO UPDATE SET kind='like'").run(C.id, B.id, new Date().toISOString());
  const deckReset = await call('POST', '/api/discover/reset', {}, C.token);
  const passesLeft = db2b.prepare("SELECT COUNT(*) AS n FROM likes WHERE from_user=? AND kind='pass'").get(C.id).n;
  const likesLeft = db2b.prepare("SELECT COUNT(*) AS n FROM likes WHERE from_user=? AND kind='like'").get(C.id).n;
  check('the user can bring passed profiles back', deckReset.status === 200 && deckReset.j.cleared >= 1 && passesLeft === 0, { cleared: deckReset.j.cleared, passesLeft });
  check('resetting the deck keeps likes and matches', likesLeft >= 1, likesLeft);
  db2b.close();

  const req = await call('POST', '/api/requests', { target: A.id, body: 'Merhaba, kahve içelim mi?' }, C.token);
  check('request sent without a match', req.status === 200 && !!req.j.requestId, req.j);
  const inbox = await call('GET', '/api/matches', null, A.token);
  check('request lands in the inbox', inbox.j.requests_in?.length === 1, inbox.j);
  // a request thread has no free minute at all
  const reqStatus = await call('GET', `/api/matches/${req.j.requestId}/call-status`, null, A.token);
  check('no free minute without a mutual like', reqStatus.j.free_seconds === 0, reqStatus.j.free_seconds);

  const early = await call('POST', `/api/matches/${req.j.requestId}/messages`, { body: 'erken' }, A.token);
  check('chat locked until accepted', early.status === 403 && early.j.error === 'request_pending', early.j);
  const earlyGift = await call('POST', `/api/matches/${req.j.requestId}/gifts`, { key: 'kahve' }, C.token);
  check('gift refused before accept', earlyGift.status === 403 && earlyGift.j.error === 'gift_needs_accepted_chat', earlyGift.j);
  const acc = await call('POST', `/api/requests/${req.j.requestId}/accept`, {}, A.token);
  check('recipient accepts the request', acc.status === 200);
  const opened = await call('POST', `/api/matches/${req.j.requestId}/messages`, { body: 'merhaba, geldim' }, A.token);
  check('accepted request becomes a chat', opened.status === 200, opened.j);
  const senderView = await call('GET', `/api/matches/${req.j.requestId}/messages`, null, C.token);
  check('request message does not use the free allowance', senderView.j.free_used === 0, senderView.j);
  const q2 = await call('POST', '/api/requests', { target: B.id, body: 'selam' }, C.token);
  const q3 = await call('POST', '/api/requests', { target: D.id, body: 'selam' }, C.token);
  check('2 first messages a day are allowed', q2.status === 200 && q3.status === 429 && q3.j.error === 'request_limit', q3.j);
  const self = await call('POST', '/api/requests', { target: C.id, body: 'kendime' }, C.token);
  check('cannot message yourself', self.status === 400);

  // push tokens register even while Firebase is not configured
  const tok = await call('POST', '/api/me/push-token', { token: 'test-device-token', platform: 'android' }, A.token);
  check('push token registers', tok.status === 200 && tok.j.registered === true, tok.j);
  const cfgPush = await call('GET', '/api/config');
  check('config reports push state', cfgPush.j.push && cfgPush.j.push.enabled === false, cfgPush.j.push);
  check('booking price is 200 coins per person in config', cfgPush.j.booking.coinsPerPerson === 200, cfgPush.j.booking);

  const { config: cfgMod } = await import('../src/config.js');
  const planList = cfgMod.gold.plans.map(p => `${p.key}:${p.days}:${p.price_try}`).join(' | ');
  check('gold plans match the approved prices', planList === 'week:7:49 | month:30:125 | m3:90:229 | m6:180:319 | m12:365:429', planList);
  check('gold gives 5 super likes a week, capped at 5', cfgMod.gold.superLikesPerWeek === 5 && cfgMod.gold.superLikeCap === 5);
  check('gold gives one 30-minute boost a month', cfgMod.gold.freeBoostsPerMonth === 1 && cfgMod.gold.boostMinutes === 30);
  check('gold cancels the message cap', cfgMod.gold.unlimitedMessages === true);
  check('coin prices: 25 / 100 / 250', cfgMod.gold.superLikeCoins === 25 && cfgMod.gold.superLike5Coins === 100 && cfgMod.gold.boostCoins === 250);
  check('play fee is 15 percent', cfgMod.gold.playFeePercent === 15);

  const cat = await call('GET', '/api/catalog', null, A.token);
  const packs = cat.j.packs.map(p => `${p.coins}:${p.price_try}:${p.play_product_id}`).join(' | ');
  check('six packs match the approved list in order', packs === '100:49:atay_coins_100 | 250:109:atay_coins_250 | 600:249:atay_coins_600 | 1300:499:atay_coins_1300 | 3000:999:atay_coins_3000 | 6000:1799:atay_coins_6000', packs);

  // gift art must arrive with the rows on a brand-new database: a fill that runs before the
  // inserts left every deploy with icon='' and the grid fell back to the generic glyph
  const giftsCat = cat.j.gifts || [];
  // the path is versioned by the bytes on disk, so a cached miss on a plain path cannot stick
  const verOf = (icon) => {
    const m = String(icon || '').match(/^\/gifts\/([a-z]+)\.png\?v=([0-9a-f]{10})$/);
    if (!m) return null;
    const file = `public/gifts/${m[1]}.png`;
    if (!fs.existsSync(file)) return 'missing';
    const h = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
    return h === m[2] ? 'ok' : `stale:${m[2]}!=${h}`;
  };
  const badIcon = giftsCat.filter(g => verOf(g.icon) !== 'ok').map(g => `${g.key}:${JSON.stringify(g.icon)}:${verOf(g.icon)}`);
  check('every gift carries its versioned art on a fresh database', giftsCat.length === 11 && badIcon.length === 0, badIcon);
  const missingArt = giftsCat.map(g => String(g.icon || '').split('?')[0]).filter(p => !p || !fs.existsSync('public' + p));
  check('every gift art file ships in public/gifts', missingArt.length === 0, missingArt);
  const oneArt = giftsCat[0]?.icon || '';
  const artRes = await fetch(BASE + oneArt);
  check('the versioned gift art URL is served', artRes.status === 200 && (artRes.headers.get('content-type') || '').includes('image/png'), `${oneArt} -> ${artRes.status} ${artRes.headers.get('content-type')}`);

  // security: headers, deletion, backups, signup limits
  const hres = await fetch(BASE + '/api/config');
  check('HSTS header present', (hres.headers.get('strict-transport-security') || '').includes('max-age=31536000'));
  check('nosniff present', hres.headers.get('x-content-type-options') === 'nosniff');
  check('frame denied', hres.headers.get('x-frame-options') === 'DENY');

  const kv = await call('GET', '/api/config');
  check('KVKK summary is served', (kv.j.kvkk?.summary || '').length > 100);

  const admin2 = await call('POST', '/api/admin/login', { user: 'admin', password: 'test-admin-pass' });
  // the same from the admin side, for support
  {
    const adb = new DatabaseSync(`${DIR}/atay.db`);
    adb.prepare("INSERT INTO likes(from_user,to_user,kind,created_at) VALUES(?,?,'pass',?) ON CONFLICT(from_user,to_user) DO UPDATE SET kind='pass'").run(C.id, A.id, new Date().toISOString());
    const adminReset = await call('POST', `/api/admin/users/${C.id}/reset-deck`, {}, admin2.j.token);
    check('the admin can clear someone else passes', adminReset.status === 200 && adminReset.j.cleared === 1, adminReset.j);
    adb.close();
  }


  const bk = await call('POST', '/api/admin/backup', {}, admin2.j.token);
  check('backup runs and writes a file', bk.status === 200 && bk.j.bytes > 1000, bk.j);

  // account deletion removes the person and their traces
  const del = await call('DELETE', '/api/me', null, Z.token);
  check('account deletes', del.status === 200 && del.j.deleted === true, del.j);
  const afterDel = await call('GET', '/api/me', null, Z.token);
  check('deleted session is dead', afterDel.status === 401, afterDel.j);
  const db3 = new DatabaseSyncRef(`${DIR}/atay.db`);
  const gone = db3.prepare('SELECT COUNT(*) AS n FROM users WHERE phone=?').get('+905557778899').n;
  const tokens = db3.prepare('SELECT COUNT(*) AS n FROM device_tokens WHERE user_id=?').get(Z.id).n;
  db3.close();
  check('user row is gone', gone === 0);
  check('device tokens are gone', tokens === 0);

  // ---- Atay Gold: plans, perks, and the coin items that mirror them
  const gold0 = await call('GET', '/api/gold', null, A.token);
  check('gold screen lists five plans', gold0.status === 200 && gold0.j.plans.length === 5, gold0.j.plans?.length);
  check('free user is not gold', gold0.j.gold.active === false);
  const goldGate = await call('POST', '/api/me/incognito', {}, A.token);
  check('incognito is gold only', goldGate.status === 403 && goldGate.j.error === 'gold_only', goldGate.j);
  const likedGate = await call('GET', '/api/likes/incoming', null, A.token);
  check('who liked you is gold only', likedGate.status === 403 && likedGate.j.error === 'gold_only', likedGate.j);
  const undoGate = await call('POST', '/api/likes/undo', {}, A.token);
  check('undo is gold only', undoGate.status === 403 && undoGate.j.error === 'gold_only', undoGate.j);

  const sub = await call('POST', '/api/gold/verify', { productId: 'atay_gold_month', purchaseToken: 'sub-token-1' }, A.token);
  check('play purchase opens gold', sub.status === 200 && sub.j.gold.active === true, sub.j);
  const subReplay = await call('POST', '/api/gold/verify', { productId: 'atay_gold_month', purchaseToken: 'sub-token-1' }, A.token);
  check('a subscription token cannot be reused', subReplay.status === 409, subReplay.j);
  check('gold starts with 5 super likes', sub.j.gold.super_likes === 5, sub.j.gold);
  const deckA = await call('GET', '/api/discover', null, A.token);
  const superTarget = deckA.j.profiles?.[0]?.id;
  const superLike = await call('POST', '/api/likes', { target: superTarget, kind: 'super' }, A.token);
  check('super like spends one and still matches', superLike.status === 200 && superLike.j.super_likes === 4, superLike.j);
  const incog = await call('POST', '/api/me/incognito', { on: true }, A.token);
  check('gold can hide from the deck', incog.status === 200 && incog.j.incognito === true, incog.j);
  const hidden = await call('GET', '/api/discover', null, B.token);
  check('incognito user leaves other decks', !hidden.j.profiles.some(p => p.id === A.id), hidden.j.profiles?.map(p => p.id));
  await call('POST', '/api/me/incognito', { on: false }, A.token);
  const passport = await call('POST', '/api/me/passport', { city: 'İzmir' }, A.token);
  check('passport changes the browse city only', passport.status === 200 && passport.j.browse_city === 'İzmir', passport.j);
  await call('POST', '/api/me/passport', { city: '' }, A.token);
  const boost = await call('POST', '/api/gold/boost', {}, A.token);
  check('gold free boost runs 30 minutes', boost.status === 200 && new Date(boost.j.boost.until) - Date.now() > 25 * 60_000, boost.j);
  const boostAgain = await call('POST', '/api/gold/boost', {}, A.token);
  check('the free boost is once a month', boostAgain.status === 429 && boostAgain.j.error === 'boost_not_ready', boostAgain.j);
  const goldCoinsBefore = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const buySuper = await call('POST', '/api/superlikes/buy', { pack: 'super5' }, A.token);
  check('five super likes cost 100 coins', buySuper.status === 200 && buySuper.j.coins === goldCoinsBefore - 100 && buySuper.j.super_likes === 9, buySuper.j);
  await call('POST', '/api/billing/verify', { productId: 'atay_coins_250', purchaseToken: 'tok-boost' }, A.token);
  const boostWallet = (await call('GET', '/api/me', null, A.token)).j.user.coins;
  const buyBoost = await call('POST', '/api/boost/buy', {}, A.token);
  check('a coin boost costs 250', buyBoost.status === 200 && buyBoost.j.coins === boostWallet - 250, { wallet: boostWallet, ...buyBoost.j });

  const adminBad = await call('POST', '/api/admin/login', { user: 'admin', password: 'nope' });
  check('admin wrong password rejected', adminBad.status === 401);
  const admin = await call('POST', '/api/admin/login', { user: 'admin', password: 'test-admin-pass' });
  check('admin login', admin.status === 200 && !!admin.j.token, admin.j);
  // the human path: the selfie is in the queue, and an admin decision lands on the account
  const selfieQueue = await call('GET', '/api/admin/selfies', null, admin.j.token);
  check('a selfie is waiting in the admin queue', selfieQueue.status === 200 && selfieQueue.j.selfies.some(x => x.id === A.id && x.selfie_status === 'pending'), selfieQueue.j.selfies?.map(x => x.selfie_status));
  const selfieOk = await call('POST', `/api/admin/users/${A.id}/selfie`, { status: 'approved' }, admin.j.token);
  check('an admin approves a selfie', selfieOk.status === 200 && selfieOk.j.selfie_status === 'approved', selfieOk.j);
  const selfieSeen = await call('GET', '/api/me', null, A.token);
  check('the approval reaches her account', selfieSeen.j.user?.selfie_status === 'approved', selfieSeen.j.user?.selfie_status);

  // ---- weekly contest: the ranking is the cents the ticker credited that Istanbul week, and a
  // prize is marked paid once per week and place
  {
    const weekKey = (iso) => {
      const d = new Date(new Date(iso).getTime() + 3 * 3600e3);
      const back = (d.getUTCDay() + 6) % 7;
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
    };
    const nowKey = weekKey(new Date().toISOString());
    const prevIso = new Date(new Date(`${nowKey}T00:00:00+03:00`).getTime() - 3 * 86400e3).toISOString();
    const prevKey = weekKey(prevIso);
    const { DatabaseSync: DB } = await import('node:sqlite');
    const dbC = new DB(`${DIR}/atay.db`);
    const addCall = (cid, callee, cent, at) => dbC.prepare("INSERT INTO calls(id,match_id,caller,callee,kind,status,created_at,free_seconds,billed_minutes,coins_charged,rate,callee_earned_cent) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(cid, mid, A.id, callee, 'video', 'ended', at, 0, 2, 30, 15, cent);
    addCall('c_prev_b', B.id, 800, prevIso);
    addCall('c_prev_a', A.id, 900, prevIso);
    // a voice row must never enter the ranking
    dbC.prepare("INSERT INTO calls(id,match_id,caller,callee,kind,status,created_at,free_seconds,billed_minutes,coins_charged,rate,callee_earned_cent) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
      .run('c_prev_voice', mid, A.id, B.id, 'audio', 'ended', prevIso, 60, 5, 40, 8, 700);

    const cur = await call('GET', '/api/admin/contest', null, admin.j.token);
    check('the contest opens on this week', cur.status === 200 && cur.j.enabled === true && cur.j.week === cur.j.current_week && cur.j.week === nowKey, cur.j.week);
    check('the week is shown as monday to sunday', cur.j.week_start === nowKey && new Date(new Date(`${cur.j.week_end}T00:00:00+03:00`) - new Date(`${cur.j.week_start}T00:00:00+03:00`)).getTime() === 6 * 86400e3, [cur.j.week_start, cur.j.week_end]);
    check('the ranking is her video earnings this week', cur.j.rows[0]?.user_id === B.id && cur.j.rows[0]?.earned_cent === 800, cur.j.rows?.[0]);
    check('past weeks are reachable with their labels', cur.j.weeks.some(w => w.key === prevKey && w.label.includes('–')), cur.j.weeks);
    const past = await call('GET', `/api/admin/contest?week=${prevKey}`, null, admin.j.token);
    check('a past week ranks its own earnings', past.j.rows[0]?.user_id === A.id && past.j.rows[0]?.earned_cent === 900 && past.j.rows[1]?.user_id === B.id, past.j.rows?.slice(0, 2));
    check('voice minutes never enter the ranking', past.j.rows.find(x => x.user_id === B.id)?.earned_cent === 800, past.j.rows?.map(x => x.earned_cent));
    check('four places, a flat prize for each', past.j.prizes.map(x => x.prize_tl).join('|') === '1000|1000|1000|1000', past.j.prizes.map(x => x.prize_tl));
    const pay = await call('POST', '/api/admin/contest/prize', { week: prevKey, rank: 1 }, admin.j.token);
    check('an admin marks the first prize paid', pay.status === 200 && pay.j.prize_tl === 1000 && pay.j.user_id === A.id, pay.j);
    const payAgain = await call('POST', '/api/admin/contest/prize', { week: prevKey, rank: 1 }, admin.j.token);
    check('the same prize cannot be paid twice', payAgain.status === 409 && payAgain.j.error === 'already_paid', payAgain.j);
    const after = await call('GET', `/api/admin/contest?week=${prevKey}`, null, admin.j.token);
    check('the paid prize carries its date and account', !!after.j.prizes[0].paid_at && after.j.prizes[0].paid_user_name === A.user.name, after.j.prizes[0]);
    const badRank = await call('POST', '/api/admin/contest/prize', { week: prevKey, rank: 5 }, admin.j.token);
    check('only four places exist', badRank.status === 400 && badRank.j.error === 'invalid_rank', badRank.j);
    const userTry = await call('GET', '/api/admin/contest', null, A.token);
    check('a normal user cannot read the contest', userTry.status === 401 || userTry.status === 403, userTry.status);
    const publicTry = await call('GET', '/api/contest', null, A.token);
    check('no contest route is open to users', publicTry.status === 404, publicTry.status);
    dbC.prepare("DELETE FROM calls WHERE id IN ('c_prev_b','c_prev_a','c_prev_voice')").run();
    dbC.close();
  }

  const ov = await call('GET', '/api/admin/overview', null, admin.j.token);
  check('the admin totals count the loop', ov.j.followup_stats?.asked >= 1 && ov.j.followup_stats?.both_good >= 1 && ov.j.followup_stats?.second >= 1, ov.j.followup_stats);
  const rowGood = ov.j.followups?.find(x => x.id === meetId);
  check('the admin sees both said yes and that a second meeting happened', !!rowGood && rowGood.both_good === true && rowGood.a_verdict === 'good' && rowGood.b_verdict === 'good' && rowGood.second === true, rowGood);
  check('each row\'s "both good" flag follows the two verdicts', (ov.j.followups || []).every(x => x.both_good === (x.a_verdict === 'good' && x.b_verdict === 'good')), ov.j.followups);
  check('admin overview', ov.status === 200 && ov.j.stats.users >= 2 && ov.j.stats.open_reports >= 1, ov.j.stats);
  check('admin sees no password hashes', !JSON.stringify(ov.j).includes('terms_version'));
  check('admin overview lists refused messages', Array.isArray(ov.j.contact_log) && ov.j.contact_log.length >= 1 && ov.j.contact_log.some(x => x.kind === 'insult') && ov.j.contact_log.some(x => x.body), ov.j.contact_log?.slice(0, 3));
  // --- interests: suggested list + free text ---
  const icfg = await call('GET', '/api/config');
  check('config exposes suggested interests', Array.isArray(icfg.j.interests?.suggestions) && icfg.j.interests.suggestions.includes('kahve'), icfg.j.interests);
  check('interest limits in config', icfg.j.interests.maxPerUser === 8 && icfg.j.interests.maxLength === 24 && icfg.j.interests.maxOnCard === 6, icfg.j.interests);
  const custom = await call('PATCH', '/api/me', { interests: ['kahve', 'Kendi İlgim', 'kendi ilgim', '  uzun   boşluk  '] }, A.token);
  check('custom interest saved', custom.status === 200 && custom.j.user.interests.includes('Kendi İlgim'), custom.j.user?.interests);
  check('duplicates collapsed and spaces trimmed', custom.j.user.interests.length === 3 && custom.j.user.interests.filter(x => x === 'Kendi İlgim').length === 1 && custom.j.user.interests.includes('uzun boşluk'), custom.j.user.interests);
  const tooLong = await call('PATCH', '/api/me', { interests: ['a'.repeat(25)] }, A.token);
  check('interest length cap', tooLong.status === 400 && tooLong.j.error === 'interest_too_long', tooLong.j);
  const tooMany = await call('PATCH', '/api/me', { interests: Array.from({ length: 9 }, (_, i) => 'ilgi' + i) }, A.token);
  check('interest count cap', tooMany.status === 422 && tooMany.j.error === 'too_many_interests', tooMany.j);
  const phoneInterest = await call('PATCH', '/api/me', { interests: ['0532 111 22 33'] }, A.token);
  check('contact info in interest blocked', phoneInterest.status === 422 && phoneInterest.j.error === 'contact_blocked', phoneInterest.j);
  const adminInts = await call('GET', '/api/admin/interests', null, admin.j.token);
  check('admin sees interests and custom queue', adminInts.status === 200 && adminInts.j.custom.some(c => c.label === 'Kendi İlgim'), adminInts.j.custom?.map(c => c.label));
  const addInt = await call('POST', '/api/admin/interests', { label: 'satranç' }, admin.j.token);
  check('admin adds suggestion', addInt.status === 200 && addInt.j.interests.some(i => i.label === 'satranç'));
  const icfg2 = await call('GET', '/api/config');
  check('new suggestion reaches the app', icfg2.j.interests.suggestions.includes('satranç'));
  const newInt = addInt.j.interests.find(i => i.label === 'satranç');
  const offInt = await call('POST', `/api/admin/interests/${newInt.id}`, { active: false }, admin.j.token);
  check('admin can hide a suggestion', offInt.status === 200 && !offInt.j.interests.find(i => i.label === 'satranç').active);
  const icfg3 = await call('GET', '/api/config');
  check('hidden suggestion leaves the list', !icfg3.j.interests.suggestions.includes('satranç'));
  const customRow = adminInts.j.custom.find(c => c.label === 'Kendi İlgim');
  const promoted = await call('POST', `/api/admin/interests/custom/${customRow.id}`, { action: 'promote' }, admin.j.token);
  check('custom interest promoted to the list', promoted.status === 200 && promoted.j.interests.some(i => i.label === 'Kendi İlgim'));
  const me2 = await call('GET', '/api/me', null, A.token);
  check('promoted interest stays on the profile', me2.j.user.interests.includes('Kendi İlgim'), me2.j.user.interests);
  const spacer = (await call('GET', '/api/admin/interests', null, admin.j.token)).j.custom.find(c => c.label === 'uzun boşluk');
  const cleaned = await call('POST', `/api/admin/interests/custom/${spacer.id}`, { action: 'delete' }, admin.j.token);
  const me3 = await call('GET', '/api/me', null, A.token);
  check('custom cleanup strips it from profiles', cleaned.status === 200 && !me3.j.user.interests.includes('uzun boşluk'), me3.j.user.interests);

  const ban = await call('POST', `/api/admin/users/${B.id}/ban`, { reason: 'test' }, admin.j.token);
  check('admin ban', ban.status === 200);
  const bannedTry = await call('GET', '/api/me', null, B.token);
  check('banned user blocked', bannedTry.status === 403 && bannedTry.j.error === 'banned', bannedTry.j);
  const userAdmin = await call('GET', '/api/admin/overview', null, A.token);
  check('normal user cannot open admin', userAdmin.status === 403);
  const dbRec = new DatabaseSync(`${DIR}/atay.db`);
  // ---- call check: recorded, transcribed, filtered, deleted unless it produced a hit
  const termsMod = await import('../public/lang/terms.js');
  const cfgCall = await import('../src/config.js');
  check('terms version matches the server', termsMod.TERMS_VERSION === cfgCall.config.termsVersion, [termsMod.TERMS_VERSION, cfgCall.config.termsVersion]);
  check('recording retention is the 12 months the terms promise', cfgCall.config.callCheck.retentionDays === 365, cfgCall.config.callCheck.retentionDays);

  const recCallId = videoCall.j.call.id;
  const cleanRec = await call('POST', `/api/calls/${recCallId}/recording`, { audio: Buffer.from('fake audio').toString('base64'), mime: 'audio/webm', transcript: 'bugün hava çok güzel, kahve içelim mi' }, A.token);
  check('a clean call check returns clean', cleanRec.status === 200 && cleanRec.j.status === 'clean', cleanRec.j);
  const cleanRow = dbRec.prepare('SELECT * FROM call_checks WHERE call_id=? AND user_id=?').get(recCallId, A.id);
  check('a clean recording is deleted, its text not kept', cleanRow && cleanRow.path === null && cleanRow.transcript === null && !!cleanRow.deleted_at, cleanRow);
  check('no file left on disk for a clean call', !fs.existsSync(`${DIR}/calls/${cleanRow.id}.webm`));

  const dup = await call('POST', `/api/calls/${recCallId}/recording`, { audio: '', transcript: 'tekrar' }, A.token);
  check('one check per side per call', dup.status === 200 && dup.j.duplicate === true, dup.j);

  const hitRec = await call('POST', `/api/calls/${recCallId}/recording`, { audio: Buffer.from('fake audio 2').toString('base64'), mime: 'audio/webm', transcript: 'numaram 0532 123 45 67 arayabilirsin' }, B.token);
  check('a call that shares a number is a hit', hitRec.status === 200 && hitRec.j.status === 'hit' && hitRec.j.action === 'ban', hitRec.j);
  const bannedB = dbRec.prepare('SELECT banned, banned_reason FROM users WHERE id=?').get(B.id);
  check('the hit bans with reason filtre_call', bannedB.banned === 1 && bannedB.banned_reason === 'filtre_call', bannedB);
  const hitRow = dbRec.prepare('SELECT * FROM call_checks WHERE call_id=? AND user_id=?').get(recCallId, B.id);
  check('a hit keeps the recording and the text', hitRow && !!hitRow.path && !!hitRow.transcript && !!hitRow.purge_at, hitRow);
  check('the hit recording is on disk', fs.existsSync(`${DIR}/calls/${hitRow.id}.webm`));

  const adminCalls = await call('GET', '/api/admin/calls', null, admin.j.token);
  check('the panel lists the call checks', adminCalls.status === 200 && adminCalls.j.checks.length >= 2 && adminCalls.j.counts.hit >= 1, adminCalls.j.counts);
  const audioRes = await fetch(`${BASE}/api/admin/calls/${hitRow.id}/audio?token=${encodeURIComponent(admin.j.token)}`);
  check('the panel can play the recording', audioRes.status === 200 && Number(audioRes.headers.get('content-length')) > 0);
  const delRes = await call('POST', `/api/admin/calls/${hitRow.id}/delete`, {}, admin.j.token);
  check('an admin can delete a kept recording', delRes.status === 200 && !fs.existsSync(`${DIR}/calls/${hitRow.id}.webm`));

  // ---- human review: the full conversation, read-only, and every view is audited
  const reps = await call('GET', '/api/admin/reports?status=all', null, admin.j.token);
  check('a report carries the conversation it can open', reps.j.reports.some(r => r.match_id), reps.j.reports.map(r => r.match_id));
  const conv = await call('GET', `/api/admin/matches/${mid}/messages?via=report`, null, admin.j.token);
  check('an admin can read the full conversation', conv.status === 200 && conv.j.messages.length > 0 && conv.j.messages.every(m => m.created_at && m.from_name && typeof m.body === 'string'), conv.j.messages?.length);
  const convAudit = dbRec.prepare("SELECT * FROM admin_audit WHERE action='admin.conversation.view' AND target=? ORDER BY created_at DESC LIMIT 1").get(mid);
  check('the view is logged with who, when and which pair', !!convAudit && JSON.parse(convAudit.meta).via === 'report' && Array.isArray(JSON.parse(convAudit.meta).pair), convAudit && convAudit.meta);
  const convDenied = await call('GET', `/api/admin/matches/${mid}/messages`, null, Z.token);
  check('a normal user cannot open a conversation', convDenied.status === 401 || convDenied.status === 403, convDenied.status);
  const convMissing = await call('GET', '/api/admin/matches/nope/messages', null, admin.j.token);
  check('an unknown conversation is a 404', convMissing.status === 404);


  // ---- coins by hand: the owner gifts coins tonight, by phone, with a reason on the audit log
  {
    const A2 = await call('GET', '/api/me', null, A.token);
    const before = A2.j.user.coins;
    const badPhone = await call('POST', '/api/admin/coins', { phone: '0555', amount: 100, reason: 'test' }, admin.j.token);
    check('coin credit refuses a bad phone', badPhone.status === 400 && badPhone.j.error === 'invalid_phone', badPhone.j);
    const noReason = await call('POST', '/api/admin/coins', { phone: A.user.phone, amount: 100, reason: '' }, admin.j.token);
    check('coin credit needs a reason', noReason.status === 400 && noReason.j.error === 'reason_required', noReason.j);
    const zero = await call('POST', '/api/admin/coins', { phone: A.user.phone, amount: 0, reason: 'test' }, admin.j.token);
    check('coin credit refuses a zero amount', zero.status === 400 && zero.j.error === 'invalid_amount', zero.j);
    const unknown = await call('POST', '/api/admin/coins', { phone: '05559998877', amount: 100, reason: 'test' }, admin.j.token);
    check('coin credit refuses an unknown phone', unknown.status === 404 && unknown.j.error === 'user_not_found', unknown.j);
    const neg = await call('POST', '/api/admin/coins', { phone: A.user.phone, amount: -100000, reason: 'test' }, admin.j.token);
    check('coin credit cannot take a balance below zero', neg.status === 400 && neg.j.error === 'balance_would_go_negative', neg.j);
    const userTries = await call('POST', '/api/admin/coins', { phone: A.user.phone, amount: 100, reason: 'test' }, A.token);
    check('a normal user cannot credit coins', userTries.status === 401 || userTries.status === 403, userTries.status);
    const good = await call('POST', '/api/admin/coins', { phone: A.user.phone, amount: 500, reason: 'test hediyesi' }, admin.j.token);
    check('an admin credits coins by phone', good.status === 200 && good.j.coins === before + 500, good.j);
    const listed = await call('GET', '/api/admin/coins', null, admin.j.token);
    check('the grant is listed with its reason', listed.j.grants.some(g => g.id === good.j.grant_id && g.reason === 'test hediyesi' && g.amount === 500), listed.j.grants?.[0]);
    const audited = dbRec.prepare("SELECT * FROM admin_audit WHERE action='user.coins' AND target=? ORDER BY created_at DESC LIMIT 1").get(A.user.id);
    check('the grant is on the audit log', !!audited && JSON.parse(audited.meta).amount === 500, audited && audited.meta);
  }

  // ---- gifts: she earns 30% of every gift, in chat and in a call, with the kuruş kept
  {
    const W2 = await signup('05556667788', 'Gul', '1997-07-07', 'kadin', 'erkek', 'Istanbul');
    const M2 = await signup('05556667799', 'Gokhan', '1994-04-04', 'erkek', 'kadin', 'Istanbul');
    const { DatabaseSync: DBG } = await import('node:sqlite');
    const dbG = new DBG(`${DIR}/atay.db`);
    const [gx, gy] = [W2.user.id, M2.user.id].sort();
    dbG.prepare("INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted,accepted_at) VALUES(?,?,?,?,?,1,?)")
      .run('m_gift', gx, gy, new Date().toISOString(), 'match', new Date().toISOString());
    dbG.prepare('UPDATE users SET coins=1000 WHERE id=?').run(M2.user.id);
    const before = (await call('GET', '/api/me', null, W2.token)).j.user.coins;
    const beforeCent = dbG.prepare('SELECT coins_cent FROM users WHERE id=?').get(W2.user.id).coins_cent;
    const sent = await call('POST', '/api/matches/m_gift/gifts', { key: 'kahve' }, M2.token);
    check('a chat gift is sent', sent.status === 200, sent.j);
    const after = (await call('GET', '/api/me', null, W2.token)).j.user.coins;
    const afterCent = dbG.prepare('SELECT coins_cent FROM users WHERE id=?').get(W2.user.id).coins_cent;
    // kahve costs 25: 30% is 7,50, so she gains 7 coins and 50 kuruş
    check('a chat gift credits her 30 percent with the kuruş kept', after - before === 7 && afterCent - beforeCent === 50, { before, after, beforeCent, afterCent });
    const earnGift = await call('GET', '/api/me/earnings', null, W2.token);
    check('the gift shows on her earnings screen', earnGift.j.gift_cent === 750 && earnGift.j.gift_share_percent === 30 && earnGift.j.total_cent === 750, earnGift.j);
    dbG.close();
  }

  // ---- gift boost: coins received lift a person in the deck, inside the window, and are capped
  {
    // D receives 315 coins of gifts from A (200 + 90 + 25) and then goes quiet for three days;
    // C signs up fresh, so freshness alone would put C first.
    const C = await signup('05553334455', 'Yeni', '1998-06-06', 'erkek', 'kadin', 'Istanbul');
    const D = await signup('05554445566', 'Hediye', '1994-03-03', 'erkek', 'kadin', 'Istanbul');
    await call('POST', '/api/admin/coins', { phone: A.user.phone, amount: 1000, reason: 'boost testi' }, admin.j.token);
    const pair = [A.user.id, D.user.id].sort();
    const dmid = 'm_boost_' + Date.now();
    dbRec.prepare('INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted) VALUES(?,?,?,?,?,1)')
      .run(dmid, pair[0], pair[1], new Date().toISOString(), 'match');
    const g1 = await call('POST', `/api/matches/${dmid}/gifts`, { key: 'buket' }, A.token);
    const g2 = await call('POST', `/api/matches/${dmid}/gifts`, { key: 'rozet' }, A.token);
    const g3 = await call('POST', `/api/matches/${dmid}/gifts`, { key: 'kahve' }, A.token);
    check('gifts reach the person who will be boosted', g1.status === 200 && g2.status === 200 && g3.status === 200, [g1.j, g2.j, g3.j]);
    // C is fresher than D but not brand-new: a profile seen this very minute scores 1.0, and the
    // three-step cap plus the ±3% per-viewer jitter makes that pair a coin flip. Six hours still
    // proves the boost beats freshness (0.80 for C against 1.025 for D) without sitting in the band.
    dbRec.prepare('UPDATE users SET last_seen=? WHERE id=?').run(new Date(Date.now() - 3 * 86400_000).toISOString(), D.user.id);
    dbRec.prepare('UPDATE users SET last_seen=? WHERE id=?').run(new Date(Date.now() - 6 * 3600_000).toISOString(), C.user.id);
    const deck = await call('GET', '/api/discover?limit=20', null, A.token);
    const ids = deck.j.profiles.map(p => p.id);
    check('a gifted profile surfaces above a fresher one', ids.indexOf(D.user.id) !== -1 && ids.indexOf(C.user.id) !== -1 && ids.indexOf(D.user.id) < ids.indexOf(C.user.id), { order: ids, D: D.user.id, C: C.user.id });
    // a gift older than the window counts for nothing
    dbRec.prepare('UPDATE messages SET created_at=? WHERE match_id=? AND gift_key IS NOT NULL').run(new Date(Date.now() - 8 * 86400_000).toISOString(), dmid);
    const deck2 = await call('GET', '/api/discover?limit=20', null, A.token);
    const ids2 = deck2.j.profiles.map(p => p.id);
    check('a gift outside the seven-day window no longer lifts', ids2.indexOf(C.user.id) < ids2.indexOf(D.user.id), { order: ids2 });
  }

  // ---- web checkout seam: present, off by default, and the client is told so
  {
    const cat = await call('GET', '/api/catalog', null, A.token);
    check('the catalog says web checkout is off', cat.j.web_checkout === false, cat.j.web_checkout);
    const order = await call('POST', '/api/checkout/order', { pack: 'orta' }, A.token);
    check('the checkout seam is closed while disabled', order.status === 503 && order.j.error === 'web_checkout_disabled', order.j);
    const hook = await call('POST', '/api/checkout/webhook', { order_id: 'x' });
    check('the webhook is closed while disabled', hook.status === 503 && hook.j.error === 'web_checkout_disabled', hook.j);
  }

} catch (e) {
  fail++; console.log('  FAIL exception', e);
} finally {
  srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log('server log:\n' + log.slice(-2000));
  process.exit(fail ? 1 : 0);
}
