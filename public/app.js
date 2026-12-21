// Atay; istemci uygulamasi (tek sayfa, bagimlilik yok)
import { LANGS, setLang, detect, lang, localize, DICT, locale } from './i18n.js';

let $app = null, $sheet = null, $toast = null;
// before the first screen is drawn: the phone's language, or the last one picked here
setLang(detect(), { persist: false });

// localStorage throws inside some sandboxes; fall back to memory.
const store = (() => {
  try { localStorage.setItem('atay_probe', '1'); localStorage.removeItem('atay_probe'); return localStorage; }
  catch {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  }
})();

// Tap feedback: a soft 60 ms tick plus a light haptic. Only on presses of the main
// actions, never on scroll or drag, and never when the phone is on silent (haptic only).
const TAP_ACTS = new Set(['like', 'pass', 'hello', 'sendMessage', 'sendGift', 'sendCallGift', 'buyPack',
  'acceptRequest', 'declineRequest', 'answerCall', 'declineCall', 'startAudio', 'startVideo', 'toggleSound']);
let tickEl = null;

function phoneSilent() {
  try {
    const m = window.AtayNative?.ringerMode?.();
    return m === 'silent' || m === 'vibrate';
  } catch { return false; }
}
function hapticTick() {
  try { if (window.AtayNative?.haptic) { window.AtayNative.haptic('tick'); return; } } catch {}
  try { navigator.vibrate?.(8); } catch {}
}
function tapFeedback() {
  hapticTick(); // the feel is the point: it stays on even when sounds are switched off
  if (S.user?.tap_sound === 0) return;
  if (phoneSilent()) return; // silent or vibrate: feel it, do not play it
  try {
    if (!tickEl) { tickEl = new Audio('/sounds/tick.wav'); tickEl.preload = 'auto'; tickEl.volume = 0.4; }
    tickEl.currentTime = 0;
    const pr = tickEl.play();
    if (pr?.catch) pr.catch(() => {});
  } catch {}
}

const S = {
  token: store.getItem('atay_token') || '',
  user: null, config: null, catalog: null,
  view: { name: 'boot' }, profiles: [], deckIndex: 0, matches: [], match: null, messages: [],
  blocked: [], busy: false, skin: store.getItem('atay_skin') || 'default', contactWarn: null, draft: '', gold: null, goldBusy: false,
};



// --- inline icons (no emoji in the chrome: emoji fonts differ per device) ---
const ICON = {
  coffee: '<path d="M4 9h11v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M15 10h2.5a2.5 2.5 0 0 1 0 5H15"/><path d="M7 6c0-1.2 1-1.5 1-2.7M10.5 6c0-1.2 1-1.5 1-2.7"/>',
  chat: '<path d="M20 12a7 7 0 0 1-7 7H8l-4 3v-4.5A7 7 0 0 1 9 5h4a7 7 0 0 1 7 7z"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.6"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4"/>',
  pin: '<path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M19.5 12H4.8"/><path d="M11 5.5L4.5 12l6.5 6.5"/>',
  hello: '<path d="M7.4 4.5h9.2a4.3 4.3 0 0 1 4.3 4.3v2.7a4.3 4.3 0 0 1-4.3 4.3h-4.9l-3.6 4.4v-4.4h-.7a4.3 4.3 0 0 1-4.3-4.3V8.8a4.3 4.3 0 0 1 4.3-4.3z"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 3C19.5 15.4 12 20 12 20z" fill="currentColor" stroke="none"/>',
  send: '<path d="M4.5 12 20 4.5 14.5 20l-3-6-7-2z"/>',
  gift: '<rect x="3.5" y="9" width="17" height="11" rx="2"/><path d="M3.5 13h17M12 9v11"/><path d="M12 9C10 5.5 6.5 5 6.5 7.2 6.5 9 9.5 9 12 9zM12 9c2-3.5 5.5-4 5.5-1.8C17.5 9 14.5 9 12 9z"/>',
  phone: '<path d="M6.6 3.6h2.6l1.4 3.5-1.9 1.3a10.6 10.6 0 0 0 5.9 5.9l1.3-1.9 3.5 1.4v2.6a2 2 0 0 1-2.2 2A16.4 16.4 0 0 1 4.6 5.8a2 2 0 0 1 2-2.2z"/>',
  video: '<rect x="3.2" y="6.6" width="11.6" height="10.8" rx="2.6"/><path d="M14.8 11.2l5.4-3.1v7.8l-5.4-3.1z"/>',
  videoOff: '<rect x="3.2" y="6.6" width="11.6" height="10.8" rx="2.6"/><path d="M14.8 11.2l5.4-3.1v7.8l-5.4-3.1z"/><path d="M4.2 4.2l15.6 15.6"/>',
  mic: '<rect x="9" y="3.2" width="6" height="10.4" rx="3"/><path d="M5.6 11.4a6.4 6.4 0 0 0 12.8 0M12 17.8V21M9 21h6"/>',
  micOff: '<path d="M9 5.6a3 3 0 0 1 6 0v4.2M9 9v1.6a3 3 0 0 0 4.6 2.5"/><path d="M5.6 11.4a6.4 6.4 0 0 0 9.9 5.4M12 17.8V21M9 21h6"/><path d="M4.4 4.4l15.2 15.2"/>',
  flag: '<path d="M6 21V4M6 4.6h11.4l-2.1 3.5 2.1 3.5H6"/>',
  block: '<circle cx="12" cy="12" r="8.4"/><path d="M6.1 17.9L17.9 6.1"/>',
  check: '<path d="M5 12.7l4.4 4.3L19 7.3"/>',
  star: '<path d="M12 3.6l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.8z"/>',
  dots: '<circle cx="6" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  globe: '<circle cx="12" cy="12" r="8.6"/><path d="M3.6 12h16.8"/><path d="M12 3.4c2.4 2.3 3.6 5.3 3.6 8.6s-1.2 6.3-3.6 8.6c-2.4-2.3-3.6-5.3-3.6-8.6s1.2-6.3 3.6-8.6z"/>',
};

// One coin everywhere: the user's own gold star coin art (public/icons/coin-star-96.png).
const coinImg = (size) => `<img class="coin-ico" src="/icons/coin-star-96.png" alt="" width="${size}" height="${size}" />`;
const ico = (name, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ''}</svg>`;

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (iso) => { const d = new Date(iso); return d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }); };
const fmtDate = (iso) => new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
const km = (n) => (n == null ? null : n < 1 ? '1 km\'den yakın' : `${Math.round(n)} km`);

// A press counts only when the finger goes down and up on the same control without
// scrolling or dragging, so swiping the deck stays silent.
(() => {
  let down = null;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('[data-act]');
    down = el && TAP_ACTS.has(el.dataset.act) ? { el, x: e.clientX, y: e.clientY, sy: window.scrollY } : null;
  }, { passive: true });
  document.addEventListener('pointerup', (e) => {
    const d = down; down = null;
    if (!d || !d.el.isConnected) return;
    if (Math.abs(e.clientX - d.x) > 10 || Math.abs(e.clientY - d.y) > 10) return;
    if (Math.abs(window.scrollY - d.sy) > 4) return;
    if (e.target !== d.el && !d.el.contains(e.target)) return;
    tapFeedback();
  }, { passive: true });
  document.addEventListener('pointercancel', () => { down = null; }, { passive: true });
})();

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  $toast.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = {};
  try { j = await res.json(); } catch {}
  if (!res.ok) { const e = new Error(j.error || `http_${res.status}`); e.status = res.status; e.data = j; throw e; }
  return j;
}

const MSG = {
  unauthorized: 'Oturum kapandı, tekrar giriş yap.',
  invalid_phone: 'Telefon numarası geçersiz.',
  too_many_codes: 'Çok fazla kod istedin. 10 dakika sonra dene.',
  too_many_requests: 'Çok fazla deneme. Biraz bekle.',
  wrong_code: 'Kod yanlış. Tekrar dene.',
  code_expired: 'Kodun süresi doldu, yeni kod iste.',
  too_many_attempts: 'Çok fazla yanlış deneme. Yeni kod iste.',
  must_be_18: 'Atay 18 yaş ve üzeri içindir.',
  terms_required: 'Devam etmek için koşulları kabul et.',
  profile_incomplete: 'Önce profilini tamamla.',
  free_limit: 'Ücretsiz mesaj hakkın doldu.',
  not_enough_coins: 'Yeterli altının yok.',
  blocked: 'Bu sohbet kapandı.',
  sms_failed: 'SMS gönderilemedi. Biraz sonra tekrar dene.',
  admin_disabled: 'Yönetim paneli kapalı (ADMIN_PASSWORD ayarlı değil).',
  bad_credentials: 'Kullanıcı adı veya şifre yanlış.',
};
const msgOf = (e) => MSG[e.message] || 'Bir şeyler ters gitti. Tekrar dene.';

function sheet(html, onMount) {
  $sheet.innerHTML = `<div class="scrim" data-act="closeSheet"><div class="sheet" data-stop>${html}</div></div>`;
  if (onMount) onMount($sheet.querySelector('.sheet'));
  return $sheet;
}
function closeSheet() { $sheet.innerHTML = ''; }

// ---------- actions ----------
const actions = {};
actions.closeSheet = () => closeSheet();
document.addEventListener('click', (e) => {
  // A sandboxed page blocks native form submission, so the submit button runs the handler itself.
  const submitBtn = e.target.closest('button[type=submit], input[type=submit]');
  if (submitBtn) {
    const form = submitBtn.closest('[data-form]');
    if (form) {
      e.preventDefault();
      const fn = actions['form:' + form.dataset.form];
      if (fn) { fn(form, e); return; }
    }
  }
  // a file input inside a label must keep its default behaviour, or the picker never opens
  if (e.target.closest('input[type=file]')) return; // the picker needs the raw tap
  const stop = e.target.closest('[data-stop]');
  const el = e.target.closest('[data-act]');
  if (!el) return;
  // a tap on the sheet's own background does not close it, but a close button inside the
  // sheet must work (the confirmation sheet's "Tamam" is one of them)
  if (el.dataset.act === 'closeSheet' && stop && stop.contains(e.target) && !stop.contains(el)) return;
  const fn = actions[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target?.tagName === 'TEXTAREA') return;
  const form = e.target?.closest?.('[data-form]');
  if (!form) return;
  e.preventDefault();
  const fn = actions['form:' + form.dataset.form];
  if (fn) fn(form, e);
});
document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const fn = actions['form:' + form.dataset.form];
  if (fn) fn(form, e);
});

// ---------- notifications ----------
// In-app badges always work. System notifications use the Notification API where the browser
// has it (Android Chrome, desktop Chrome/Firefox/Safari). iOS Safari does not implement it, so
// there the badge is the whole story until the app is opened from the Home Screen with web push.
// The brand lockup: "Atay" with the heart counter, the wordmark he sent.
// Gradient version on white and on photos; the white version is for a dark or busy ground.
const wordmark = (cls = '') =>
  `<img class="wordmark${cls ? ' ' + cls : ''}" src="/icons/wordmark.png" alt="Atay" width="590" height="247" decoding="async">`;

const BASE_TITLE = typeof document !== 'undefined' ? document.title : 'Atay';
const NOTIFY_KEY = 'atay_notify';
const notifySupported = () => typeof Notification !== 'undefined';
// system notifications are built in JS, so the DOM localiser never sees them
const tstr = (s) => (lang() === 'tr' ? s : (DICT[lang()]?.[s] || s));
const notifyWanted = () => { try { return store.getItem(NOTIFY_KEY) === '1'; } catch { return false; } };
const setNotifyWanted = (v) => { try { v ? store.setItem(NOTIFY_KEY, '1') : store.removeItem(NOTIFY_KEY); } catch {} };
function notifyState() {
  if (!notifySupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (!notifyWanted()) return 'off';
  return Notification.permission === 'granted' ? 'on' : 'off';
}
function updateTitle(n) {
  if (typeof document === 'undefined') return;
  document.title = n > 0 ? `(${n}) ${BASE_TITLE}` : BASE_TITLE;
}
// one system notification per chat (the tag replaces an older one instead of stacking)
function osNotify(title, body, { tag, matchId } = {}) {
  if (notifyState() !== 'on') return;
  if (pushOn) return; // the service worker shows it instead, even when the app is closed
  if (document.visibilityState === 'visible' && S.view.name === 'chat' && S.view.id === matchId) return;
  try {
    const n = new Notification(title, { body, tag, icon: '/icon.svg', badge: '/icons/tab-kesfet-72.png' });
    n.onclick = () => { try { window.focus(); } catch {} if (matchId) openChat({ dataset: { id: matchId } }); n.close(); };
  } catch {}
}
// ---- web push: the only way a notification arrives when the app is closed, and the
// only way it arrives on an iPhone at all (iOS 16.4+, site added to the Home Screen).
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
const isStandalone = () => (navigator.standalone === true) || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
const pushSupported = () => ('serviceWorker' in navigator) && ('PushManager' in window) && typeof Notification !== 'undefined';
let swReg = null, pushOn = false;
const PUSH_KEY = 'atay_push_key';
function b64ToBytes(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
async function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  try { swReg = await navigator.serviceWorker.register('/sw.js'); return swReg; } catch { return null; }
}
async function enablePush() {
  const reg = swReg || await registerSW();
  if (!reg) return 'no_sw';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  let key = '';
  try { key = (await api('GET', '/api/push/key')).key || ''; } catch { return 'no_key'; }
  let sub;
  try {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  } catch (e) {
    // iOS throws here when the site is a Safari tab instead of a Home Screen app
    if (isIOS() && !isStandalone()) return 'ios_needs_home';
    return 'subscribe_failed';
  }
  try { await api('POST', '/api/push/subscribe', { subscription: sub.toJSON() }); } catch { return 'server_failed'; }
  try { store.setItem(PUSH_KEY, key); } catch {}
  pushOn = true;
  return 'ok';
}
async function disablePush() {
  try {
    const reg = swReg || await registerSW();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) { await api('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  } catch {}
  pushOn = false;
  try { store.removeItem(PUSH_KEY); } catch {}
}
// a deploy that wipes the database makes new VAPID keys, so a subscription made against the
// old key is dead: re-subscribe silently when the key we hold differs from the server's
async function syncPush() {
  if (!notifyWanted() || !pushSupported() || Notification.permission !== 'granted') return;
  const reg = swReg || await registerSW();
  if (!reg) return;
  let serverKey = '';
  try { serverKey = (await api('GET', '/api/push/key')).key || ''; } catch { return; }
  let held = ''; try { held = store.getItem(PUSH_KEY) || ''; } catch {}
  const sub = await reg.pushManager.getSubscription().catch(() => null);
  if (sub && held === serverKey) { pushOn = true; return; }
  if (sub) await sub.unsubscribe().catch(() => {});
  try {
    const fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(serverKey) });
    await api('POST', '/api/push/subscribe', { subscription: fresh.toJSON() });
    try { store.setItem(PUSH_KEY, serverKey); } catch {}
    pushOn = true;
  } catch {}
}

actions.toggleNotify = async () => {
  const st = notifyState();
  if (st === 'unsupported') return toast('Bu tarayıcı sistem bildirimi vermiyor; yeni mesajlar uygulama içi rozette görünür.');
  if (st === 'blocked') return toast('Tarayıcı bildirimleri engelledi; site ayarlarından izin vermen gerekiyor.');
  if (st === 'on') { setNotifyWanted(false); await disablePush(); render(); return toast('Bildirimler kapalı.'); }
  if (isIOS() && !isStandalone() && !pushOn) {
    // Safari on iPhone has no Notification API at all: the Home Screen app is the only door
    return toast("iPhone'da bildirim için: Paylaş → Ana Ekrana Ekle, sonra Atay'ı oradan aç.");
  }
  if (pushSupported()) {
    const r = await enablePush();
    if (r === 'ok') { setNotifyWanted(true); render(); return toast('Bildirimler açık.'); }
    if (r === 'denied') { setNotifyWanted(false); render(); return toast('Bildirim izni verilmedi.'); }
    if (r === 'ios_needs_home') { setNotifyWanted(false); render(); return toast("iPhone'da bildirim için: Paylaş → Ana Ekrana Ekle, sonra Atay'ı oradan aç."); }
  }
  const p = await Notification.requestPermission();
  if (p === 'granted') { setNotifyWanted(true); render(); return toast('Bildirimler açık.'); }
  setNotifyWanted(false); render(); toast('Bildirim izni verilmedi.');
};

// ---------- shell ----------
function tabbar() {
  const unread = S.matches.reduce((n, m) => n + (m.unread || 0), 0);
  updateTitle(unread);
  const tabs = [
    ['discover', 'coffee', 'Keşfet'], ['matches', 'chat', 'Sohbet'], ['coins', 'coin', 'Altın'], ['me', 'user', 'Profil'],
  ];
  // Keşfet and Altın carry their own 3D art; Sohbet and Profil stay vector glyphs.
  const tabArt = { discover: '/icons/tab-kesfet-72.png', coins: '/icons/tab-altin-72.png' };
  const tabIcon = (k, icon) => tabArt[k]
    ? `<img class="tab-art" src="${tabArt[k]}" alt="" width="24" height="24" />`
    : ico(icon, 24);
  return `<nav class="tabbar">${tabs.map(([k, icon, label]) => `
    <button class="tab tab-${k}" data-act="go" data-view="${k}" aria-current="${S.view.name === k ? 'page' : 'false'}">
      <b>${tabIcon(k, icon)}</b>${label}${k === 'matches' && unread ? `<span class="dot">${unread}</span>` : ''}
    </button>`).join('')}</nav>`;
}

// ---------- moving between screens ----------
// The tab order decides which way a tab change slides; the same rule mirrors itself in Arabic
// through --nav-dir, so nothing here needs to know about right-to-left.
const TAB_ORDER = ['discover', 'matches', 'coins', 'me'];
const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
let navAnim = null, navLast = null, navStart = 0, navView = null;

function navKind(from, to) {
  if (!from || from === to || reducedMotion()) return null;
  const fi = TAB_ORDER.indexOf(from), ti = TAB_ORDER.indexOf(to);
  if (fi >= 0 && ti >= 0) return ti > fi ? 'next' : 'prev';
  const hist = S.hist || [];
  if (hist[hist.length - 2] === to || (ti >= 0 && fi < 0)) return 'pop';
  return 'push';
}

function beginNav(name) {
  const from = S.view && S.view.name;
  navAnim = navKind(from, name);
  if (navAnim) { navLast = navAnim; navStart = Date.now(); navView = name; }
  S.hist = (S.hist || []).concat(name);
  if (navAnim === 'pop') { const i = S.hist.lastIndexOf(name); if (i >= 0) S.hist = S.hist.slice(0, i + 1); }
  if (S.hist.length > 24) S.hist = S.hist.slice(-24);
}

function stepTab(delta) {
  const i = TAB_ORDER.indexOf(S.view && S.view.name);
  if (i < 0) return;
  const j = Math.max(0, Math.min(TAB_ORDER.length - 1, i + delta));
  if (j !== i) go(TAB_ORDER[j]);
}

// A short horizontal drag on a tab screen turns the page, the way the deck already swipes.
// It never starts on the deck, in a sheet, in a text field or on the call screen, and it is off
// entirely when the phone asks for reduced motion.
function installSwipe() {
  let sx = 0, sy = 0, t0 = 0, tracking = false, dragging = false, dx = 0;
  const stageEl = () => $app.querySelector('.stage');
  const blocked = (el) => !!(el && el.closest && el.closest('input, textarea, select, .deck, [data-card], .sheet, .chat-bar, .call'));
  const reset = (el) => {
    if (!el) return;
    el.style.transition = 'transform .18s ease';
    el.style.transform = '';
    setTimeout(() => { try { el.style.transition = ''; } catch {} }, 220);
  };
  $app.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || $sheet.innerHTML || reducedMotion()) return;
    if (TAB_ORDER.indexOf(S.view && S.view.name) < 0) return;
    if (blocked(e.target)) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; t0 = Date.now();
    tracking = true; dragging = false; dx = 0;
  }, { passive: true });
  $app.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    dx = e.touches[0].clientX - sx;
    const dy = e.touches[0].clientY - sy;
    if (!dragging) {
      if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.5) dragging = true;
      else if (Math.abs(dy) > 12) { tracking = false; return; }
      else return;
    }
    const el = stageEl();
    if (!el) return;
    el.style.transition = 'none';
    el.style.transform = `translateX(${dx * 0.32}px)`;
  }, { passive: true });
  const finish = () => {
    if (!tracking) return;
    tracking = false;
    const el = stageEl();
    const moved = dragging; dragging = false;
    reset(el);
    if (moved && Math.abs(dx) > 64 && Date.now() - t0 < 700) {
      const rtl = document.documentElement.dir === 'rtl';
      stepTab((dx < 0 ? 1 : -1) * (rtl ? -1 : 1));
    }
    dx = 0;
  };
  $app.addEventListener('touchend', finish, { passive: true });
  $app.addEventListener('touchcancel', finish, { passive: true });
}

function render() {
  const v = S.view.name;
  const shell = ['discover', 'matches', 'coins', 'me'].includes(v);
  const body = (views[v] || views.boot)();
  const anim = navAnim; navAnim = null;
  // a screen that loads its data renders twice; the second pass carries on with the same slide
  const elapsed = Date.now() - navStart;
  const resume = !anim && navView === v && elapsed < 300 ? navLast : null;
  const cls = anim || resume;
  const prevStage = $app.querySelector('.stage');
  const prevBody = prevStage ? prevStage.innerHTML : '';
  $app.className = 'app' + (shell ? '' : ' no-tabs');
  $app.innerHTML = `<div class="stage${cls ? ' nav-' + cls : ''}"${resume ? ` style="animation-delay:-${elapsed}ms"` : ''}>${body}</div>` + (shell ? tabbar() : '');
  // the screen being left stays underneath for one beat, so the new one slides over it
  if (cls && prevBody && prevBody !== body) {
    const layer = document.createElement('div');
    layer.className = 'nav-old';
    layer.innerHTML = prevBody;
    $app.appendChild(layer);
    setTimeout(() => layer.remove(), 320);
  }
  // the tab title follows the unread count on every screen, chat included
  updateTitle(S.matches.reduce((n, m) => n + (m.unread || 0), 0));
  if (views[v]?.mount) views[v].mount();
}

// the language switch redraws the current screen through this hook
window.__atayRerender = () => { if ($app) render(); };

function go(name, params = {}) {
  beginNav(name);
  S.view = { name, ...params };
  closeSheet();
  render();
  window.scrollTo(0, 0);
}
actions.go = (el) => go(el.dataset.view);

// ---------- views ----------
const views = {};

views.boot = () => `<div class="splash">${wordmark('splash-mark')}<div class="muted">yükleniyor…</div></div>`;

// --- the way in: one photo, one action per screen -------------------------
// The photo is the one the user picked on Pexels (4698210). It fills the screen, the wordmark
// sits over the calm top of the frame, and all three screens keep the same foot: the 18+ line
// and the language chip never move while the person goes phone -> code -> consent.
const authPhoto = (kind) => `
  <picture class="auth-photo" aria-hidden="true">
    <source type="image/webp" srcset="/auth/${kind}-1440.webp" />
    <img src="/auth/${kind}-1440.jpg" alt="" decoding="async" fetchpriority="high" />
  </picture>`;

const authShell = (o = {}) => `
  <div class="auth">
    ${authPhoto(o.photo || 'hero')}
    <div class="auth-scrim" aria-hidden="true"></div>
    <header class="auth-head">
      ${o.back ? `<button class="auth-back" data-act="go" data-view="${esc(o.back)}" aria-label="Geri">${ico('back', 18)}</button>` : ''}
      <div class="auth-brand">
        ${wordmark('auth-mark')}
      </div>
    </header>
    <div class="auth-body">
      ${o.headline ? `<p class="auth-headline">${o.headline}</p>` : ''}
      ${o.title ? `<div class="auth-lead"><h1 class="auth-title">${o.title}</h1><p class="auth-sub">${o.sub || ''}</p></div>` : ''}
      ${o.body || ''}
    </div>
    <footer class="auth-foot">
      <span class="auth-18"><span class="badge18" dir="ltr">18+</span> 18 yaş ve üzeri</span>
      <button class="auth-lang" data-act="openLang">${ico('globe', 15)}<span>${esc(langShort())}</span></button>
    </footer>
  </div>`;

// --- auth: phone ---
views.auth = () => authShell({
  headline: 'Ekranda başlar, masada biter.',
  body: `
    <form class="auth-card" data-form="phone">
      <div class="field">
        <label for="phone">Telefon numarası</label>
        <div class="row">
          <span class="pill" dir="ltr" style="pointer-events:none">+90</span>
          <input id="phone" name="phone" dir="ltr" inputmode="numeric" autocomplete="tel-national" placeholder="5xx xxx xx xx" required />
        </div>
      </div>
      <button class="btn" type="submit">Kod gönder</button>
      <p class="auth-legal">Devam ederek Kullanım Koşulları ve Gizlilik Politikası'nı kabul edersin.</p>
    </form>`,
});

actions['form:phone'] = async (form) => {
  const phone = form.phone.value.replace(/\D/g, '');
  if (phone.length < 10) return toast('Numarayı tam gir.');
  try {
    const r = await api('POST', '/api/auth/start', { phone });
    S.pendingPhone = r.phone;
    if (r.devCode) toast('Test kodu: ' + r.devCode);
    go('code');
  } catch (e) { toast(msgOf(e)); }
};

// --- auth: code ---
views.code = () => authShell({
  photo: 'detail',
  back: 'auth',
  title: 'Kodu gir',
  sub: `\u2066${esc(S.pendingPhone || '')}\u2069 numarasına 6 haneli kod gönderdik.`,
  body: `
    <form class="auth-card" data-form="code">
      <div class="field">
        <label for="code">Doğrulama kodu</label>
        <input id="code" name="code" class="auth-code" dir="ltr" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required />
      </div>
      <button class="btn" type="submit">Doğrula</button>
      <button class="auth-link" type="button" data-act="resendCode">Kodu tekrar gönder</button>
    </form>`,
});

actions['form:code'] = async (form) => {
  try {
    const r = await api('POST', '/api/auth/verify', { phone: S.pendingPhone, code: form.code.value });
    S.token = r.token; store.setItem('atay_token', r.token); S.user = r.user;
    applyTheme(r.user?.theme || 'krem');
    if (!r.user.age18 || !r.user.terms_accepted_at) return go('consent');
    if (!r.user.profile_done) return go('setup');
    go('discover');
  } catch (e) { toast(msgOf(e)); }
};
actions.resendCode = async () => {
  try { const r = await api('POST', '/api/auth/start', { phone: S.pendingPhone }); if (r.devCode) toast('Test kodu: ' + r.devCode); toast('Kod gönderildi.'); }
  catch (e) { toast(msgOf(e)); }
};

// --- consent: 18+ and terms ---
views.consent = () => authShell({
  photo: 'detail',
  title: 'Başlamadan önce',
  sub: 'Atay 18 yaş ve üzeri içindir. Devam etmek için yaşını ve koşulları onayla.',
  body: `
    <form class="auth-card" data-form="consent">
      <label class="check"><input type="checkbox" name="age18" required /> <span>18 yaşından büyüğüm.</span></label>
      <label class="check"><input type="checkbox" name="terms" required /> <span><a href="/terms.html" target="_blank" rel="noreferrer" style="color:inherit"><b>Kullanım Koşulları</b></a>'nı ve <b>Gizlilik Politikası</b>'nı okudum, kabul ediyorum.</span></label>
      <label class="check"><input type="checkbox" name="rules" required /> <span>Saygılı davranacağım; taciz, tehdit ve uygunsuz içerik hesabımı kapatır.</span></label>
      <button class="btn" type="submit">Kabul et ve devam et</button>
      <button class="auth-link" type="button" data-act="logout">Vazgeç</button>
      <p class="auth-legal">Onayın tarih ve sürüm bilgisiyle birlikte kaydedilir (sürüm ${esc(S.config?.termsVersion || '')}).</p>
    </form>`,
});

actions['form:consent'] = async (form) => {
  try {
    const r = await api('POST', '/api/me/consent', { age18: form.age18.checked, terms: form.terms.checked });
    S.user = r.user;
    go(S.user.profile_done ? 'discover' : 'setup');
  } catch (e) { toast(msgOf(e)); }
};
actions.logout = async () => {
  try { await api('POST', '/api/auth/logout'); } catch {}
  S.token = ''; store.removeItem('atay_token'); S.user = null;
  go('auth');
};

// --- profile setup ---
const INTERESTS = ['kahve', 'çay', 'müzik', 'sinema', 'yürüyüş', 'kitap', 'seyahat', 'spor', 'yemek', 'sanat', 'fotoğraf', 'kedi', 'köpek', 'gece hayatı', 'doğa', 'oyun'];
// limits come from the server config, the list comes from the admin panel
const INT_MAX = () => S.config?.interests?.maxPerUser ?? 8;
const INT_LEN = () => S.config?.interests?.maxLength ?? 24;
const INT_CARD = () => S.config?.interests?.maxOnCard ?? 6;
const intKey = (s) => String(s || '').trim().toLocaleLowerCase('tr');
// gift art: server sends an icon path per gift; emoji is the fallback
const giftOf = (key) => (S.catalog?.gifts || []).find(g => g.key === key) || null;
function ensureCatalog(force = false) {
  if (S.catalog && !force) return Promise.resolve(S.catalog);
  return api('GET', '/api/catalog').then(r => { S.catalog = r; applyTheme(r.theme || S.user?.theme || 'krem'); render(); return r; }).catch(() => null);
}
function giftImg(g, cls = 'gift-ico') {
  if (g?.icon) return `<img class="${cls}" src="${esc(g.icon)}" alt="${esc(g.name || '')}" />`;
  return `<span class="${cls}">${g?.icon ? `<img src="${esc(g.icon)}" alt="" />` : ico('gift', 22)}</span>`;
}
function interestOptions(selected) {
  const out = [], seen = new Set();
  const base = (S.config?.interests?.suggestions?.length ? S.config.interests.suggestions : INTERESTS);
  for (const i of [...base, ...(selected || [])]) {
    const k = intKey(i);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(String(i));
  }
  return out;
}
// Telegram, Instagram, Facebook, TikTok and friends run their own browser: the camera intent
// comes back as a black preview and the gallery can fail too. Detect it and say so instead of
// leaving the person in front of a black screen.
const INAPP = (() => {
  const ua = navigator.userAgent || '';
  if (/Telegram/i.test(ua)) return 'Telegram';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) return 'Facebook';
  if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'TikTok';
  if (/\bLine\//i.test(ua)) return 'LINE';
  if (/Snapchat/i.test(ua)) return 'Snapchat';
  if (/; wv\)/i.test(ua) && /Version\//i.test(ua)) return 'uygulama';
  return '';
})();
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const BROWSER_NAME = IS_IOS ? 'Safari' : 'Chrome';

const CITIES = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Antalya', 'Adana', 'Konya', 'Gaziantep', 'Kayseri', 'Mersin', 'Eskişehir', 'Trabzon', 'Diyarbakır', 'Samsun', 'Denizli'];

const inAppNotice = () => INAPP ? `
  <div class="banner err" style="display:grid;gap:8px">
    <b>Uygulama içi tarayıcı</b> <span class="tag">${esc(INAPP)}</span>
    <span>Bu sayfa bir uygulamanın içinde açıldı. Kamera ve galeri burada çalışmaz; kara ekran görürsün.</span>
    <span>Bağlantıyı kopyala, sayfayı Safari veya Chrome ile aç.</span>
    <button class="btn sm secondary" data-act="copyLink" style="width:auto;justify-self:start">Bağlantıyı kopyala</button>
  </div>` : '';

views.setup = () => {
  const step = S.setupStep || 1;
  const u = S.user || {};
  const interests = new Set(u.interests || []);
  const photos = u.photos || [];
  const head = `<div class="topbar"><h1>Profilini kur</h1><div class="spacer"></div><span class="tiny muted">${step}/4</span></div>
    <div class="steps" style="padding:0 16px">${[1, 2, 3, 4].map(i => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div>`;
  let inner = '';
  if (step === 1) inner = `
    <form class="stack" data-form="setup1">
      <div class="field"><label for="name">Adın</label><input id="name" name="name" value="${esc(u.name || '')}" maxlength="40" required placeholder="Ad" /></div>
      <div class="field"><label for="email">E-posta <span class="tiny muted">(isteğe bağlı, yalnızca hesap kurtarma için)</span></label>
        <input id="email" name="email" type="email" inputmode="email" autocomplete="email" value="${esc(u.email || '')}" placeholder="ornek@eposta.com" /></div>
      <div class="field"><label for="birthdate">Doğum tarihi (18+ zorunlu)</label><input id="birthdate" name="birthdate" type="date" value="${esc(u.birthdate || '')}" required max="${new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10)}" /></div>
      <div class="field"><label>Cinsiyet</label>
        <div class="pill-row" data-pick="gender">
          ${[['kadin', 'Kadın'], ['erkek', 'Erkek'], ['diger', 'Diğer']].map(([v, l]) => `<button type="button" class="pill" data-act="pick" data-group="gender" data-value="${v}" aria-pressed="${u.gender === v}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="field"><label>Medeni durum</label>
        <div class="pill-row" data-pick="marital">
          ${[['bekar', 'Bekâr'], ['evli', 'Evli']].map(([v, l]) => `<button type="button" class="pill" data-act="pick" data-group="marital" data-value="${v}" aria-pressed="${u.marital === v}">${l}</button>`).join('')}
        </div>
        <div class="row" style="gap:10px;align-items:center;margin-top:12px">
          <span style="flex:1;font-size:14.5px">Kartta göster</span>
          <button type="button" class="btn sm ${(S.pending?.show_marital ?? u.show_marital) ? '' : 'off'}" style="width:auto;min-width:92px" data-act="toggleCardMarital" aria-pressed="${!!(S.pending?.show_marital ?? u.show_marital)}">${(S.pending?.show_marital ?? u.show_marital) ? 'Açık' : 'Kapalı'}</button>
        </div>
        <p class="tiny muted" style="margin-top:6px">Kapalıysa medeni durumun Keşfet kartında görünmez. İstediğin zaman açıp kapatabilirsin.</p>
      </div>
      <div class="field"><label>Kimlerle tanışmak istiyorsun?</label>
        <div class="pill-row" data-pick="seeking">
          ${[['kadin', 'Kadın'], ['erkek', 'Erkek'], ['herkes', 'Herkes']].map(([v, l]) => `<button type="button" class="pill" data-act="pick" data-group="seeking" data-value="${v}" aria-pressed="${u.seeking === v}">${l}</button>`).join('')}
        </div>
      </div>
      <button class="btn" type="submit">Devam</button>
    </form>`;
  if (step === 2) inner = `
    <form class="stack" data-form="setup2">
      <div class="field"><label for="city">Şehir</label>
        <select id="city" name="city" required>${CITIES.map(c => `<option ${u.city === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
      </div>
      <div class="field"><label for="district">Semt (isteğe bağlı)</label><input id="district" name="district" value="${esc(u.district || '')}" maxlength="60" placeholder="Kadıköy gibi" /></div>
      <div class="banner warn">Mesafe, yaklaşık konumundan hesaplanır ve yalnızca kilometre olarak gösterilir. Tam adresin kimseye gösterilmez.</div>
      <button class="btn" type="submit">Konumu kullan ve devam</button>
      <p class="tiny muted">Şehir zorunlu: mesafe ve kafe listesi şehre göre çalışıyor.</p>
    </form>`;
  if (step === 3) inner = `
    <form class="stack" data-form="setup3">
      <div class="field"><label for="bio">Kendinden bahset</label><textarea id="bio" name="bio" maxlength="400" placeholder="Kısa bir tanıtım: ne yapıyorsun, neyi seviyorsun?">${esc(u.bio || '')}</textarea></div>
      <div class="field"><label>İlgi alanları (en fazla ${INT_MAX()})</label>
        <div class="pill-row">${interestOptions([...interests]).map(i => `<button type="button" class="pill" data-act="toggleInterest" data-value="${esc(i)}" aria-pressed="${[...interests].some(x => intKey(x) === intKey(i))}">${esc(i)}</button>`).join('')}</div>
        <div class="row" style="gap:8px;margin-top:10px;align-items:stretch">
          <input id="interest-input" maxlength="${INT_LEN()}" placeholder="Kendi ilgi alanını yaz" autocomplete="off" enterkeyhint="done" />
          <button type="button" class="btn sm secondary" data-act="addInterest" style="width:auto;white-space:nowrap">Ekle</button>
        </div>
        <p class="tiny muted">Listede olmayanı yazıp ekleyebilirsin. <span id="int-count">${interests.size}/${INT_MAX()}</span> seçili, kartında ilk ${INT_CARD()} tanesi görünür.</p>
      </div>
      <button class="btn" type="submit">Devam</button>
    </form>`;
  if (step === 4) inner = `
    <div class="stack">
      ${inAppNotice()}
      <div class="field"><label>Fotoğraflar (en az 1)</label>
        <div class="photo-grid">
          ${[0, 1, 2].map(i => photos[i]
            ? `<div class="photo-slot"><img src="${esc(photos[i])}" alt="" /><button class="x" data-act="deletePhoto" data-index="${i}" aria-label="Kaldır">✕</button></div>`
            : `<div class="photo-slot"><span>+ Ekle</span><input type="file" class="file-overlay" accept="image/*" data-photo="${i}" aria-label="Fotoğraf ekle" /></div>`).join('')}
        </div>
      </div>
      <div class="banner warn">Fotoğrafın gerçek olmalı. Başkasının fotoğrafını kullanmak hesabı kapatır.</div>
      <div class="card stack" style="gap:10px">
        <h3 style="font-size:16px">Selfie doğrulama</h3>
        <p class="tiny muted">Yüzünün net göründüğü bir selfie çek. Ekibimiz profilinle karşılaştırır. Bu adım zorunlu.</p>
        ${u.selfie_status === 'pending' ? '<div class="banner warn">Selfie alındı, inceleniyor. Profilini yine de tamamlayabilirsin.</div>' : ''}
        ${u.selfie_status === 'approved' ? '<div class="banner" style="background:var(--accent-soft)">Selfie doğrulandı.</div>' : ''}
        ${u.selfie_status === 'rejected' ? '<div class="banner err">Selfie onaylanmadı, tekrar çek.</div>' : ''}
        <div class="row" style="gap:8px">
          <div class="btn ${INAPP ? 'ghost' : 'secondary'}" style="flex:1"><span>Kamerayı aç</span>
            <input type="file" class="file-overlay" accept="image/*" capture="user" data-selfie="camera" aria-label="Kamerayı aç" /></div>
          <div class="btn ${INAPP ? '' : 'secondary'}" style="flex:1"><span>Galeriden seç</span>
            <input type="file" class="file-overlay" accept="image/*" data-selfie="gallery" aria-label="Galeriden seç" /></div>
        </div>
        <p class="tiny muted" id="selfieHint">${INAPP ? 'Kamera bu tarayıcıda çalışmaz. Galeriden seç ya da sayfayı Safari veya Chrome ile aç.' : 'Kamera açılmazsa galeriden seç. Tarayıcıya kamera iznini bir kez vermen gerekir; izin kapalıysa tarayıcı ayarlarından açabilirsin.'}</p>
      </div>
      <button class="btn" data-act="finishSetup">Profili tamamla</button>
    </div>`;
  return `${head}<div class="screen stack-lg">${inner}</div>`;
};

views.setup.mount = () => {
  document.querySelectorAll('input[data-selfie]').forEach((selfie) => {
    // where the browser tells us the camera is blocked, say it before the tap, not after
    if (selfie.dataset.selfie === 'camera' && navigator.permissions?.query) {
      navigator.permissions.query({ name: 'camera' }).then((st) => {
        if (st.state === 'denied') {
          const hint = document.getElementById('selfieHint');
          if (hint) hint.textContent = 'Tarayıcı kamerayı engelliyor. Galeriden seçebilir ya da tarayıcı ayarlarından kamera iznini açabilirsin.';
        }
      }).catch(() => {});
    }
    selfie.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const hint = document.getElementById('selfieHint');
      try {
        const dataUrl = await shrink(file, 720, 0.78);
        if (await meanLuma(dataUrl) < 10) {
          // the in-app camera handed back a black frame: stop here and send them to the gallery
          if (hint) hint.textContent = 'Kamera siyah görüntü verdi. Galeriden seç.';
          return toast('Kamera siyah görüntü verdi. Galeriden seç.');
        }
        if (hint) hint.textContent = 'Selfie yükleniyor…';
        let r = null, lastErr = null;
        for (let attempt = 0; attempt < 2 && !r; attempt++) {
          try { r = await api('POST', '/api/me/selfie', { dataUrl }); }
          catch (err) { lastErr = err; await new Promise(res => setTimeout(res, 900)); }
        }
        if (!r) throw lastErr || new Error('upload_failed');
        // read the account back: the banner must come from what the server stored, not from hope
        try { const me = await api('GET', '/api/me'); if (me.user) S.user = me.user; } catch {}
        const stored = S.user?.selfie_status;
        if (!stored || stored === 'none') {
          if (hint) hint.textContent = 'Selfie kaydedilemedi. Tekrar dene.';
          toast('Selfie kaydedilemedi. Tekrar dene.');
          return render();
        }
        toast(stored === 'approved' ? 'Selfie doğrulandı.' : 'Selfie alındı, inceleniyor.');
        render();
      } catch (err) {
        if (hint) hint.textContent = 'Selfie yüklenemedi. Tekrar dene.';
        toast('Selfie yüklenemedi: ' + msgOf(err));
      }
    });
  });
  document.querySelectorAll('input[data-photo]').forEach(inp => {
    inp.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await shrink(file);
        if (await meanLuma(dataUrl) < 10) return toast('Fotoğraf siyah geldi. Galeriden seç.');
        const r = await api('POST', '/api/me/photo', { dataUrl });
        S.user.photos = r.photos;
        try { const me = await api('GET', '/api/me'); if (me.user) S.user = me.user; } catch {}
        if (!(S.user?.photos || []).length) return toast('Fotoğraf kaydedilemedi. Tekrar dene.');
        render();
      } catch (err) { toast(msgOf(err)); }
    });
  });
};

// A camera that hands back a black frame is a failed capture, not a photo: average the
// pixels and refuse anything that is essentially black.
function meanLuma(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 32; c.height = 32;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, 32, 32);
        const d = g.getImageData(0, 0, 32, 32).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        resolve(sum / (d.length / 4));
      } catch { resolve(255); }
    };
    img.onerror = () => resolve(255);
    img.src = dataUrl;
  });
}

function shrink(file, max = 1080, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('invalid_image')); };
    img.src = url;
  });
}

actions.copyLink = async () => {
  const url = location.href;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
    else {
      const t = document.createElement('textarea');
      t.value = url; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    toast('Bağlantı kopyalandı. Sayfayı Safari veya Chrome ile aç.');
  } catch { toast('Kopyalanamadı. Adres: ' + url); }
};
actions.noop = () => {};
actions.pick = (el) => {
  const group = el.dataset.group;
  el.parentElement.querySelectorAll('.pill').forEach(p => p.setAttribute('aria-pressed', 'false'));
  el.setAttribute('aria-pressed', 'true');
  S.pending = S.pending || {}; S.pending[group] = el.dataset.value;
};
actions.toggleInterest = (el) => {
  const on = el.getAttribute('aria-pressed') === 'true';
  const list = new Set(S.user.interests || []);
  if (on) { list.delete(el.dataset.value); }
  else if (list.size < INT_MAX()) { list.add(el.dataset.value); }
  else return toast(`En fazla ${INT_MAX()} ilgi alanı.`);
  S.user.interests = [...list];
  el.setAttribute('aria-pressed', String(!on));
  refreshInterestCount();
};
function refreshInterestCount() {
  const el = document.querySelector('#int-count');
  if (el) el.textContent = `${(S.user.interests || []).length}/${INT_MAX()}`;
}
actions.addInterest = () => {
  const inp = document.querySelector('#interest-input');
  const raw = (inp?.value || '').replace(/\s+/g, ' ').trim();
  if (!raw) return;
  if (raw.length > INT_LEN()) return toast(`En fazla ${INT_LEN()} karakter.`);
  const list = new Set(S.user.interests || []);
  if ([...list].some(x => intKey(x) === intKey(raw))) { if (inp) inp.value = ''; return toast('Bu zaten listende.'); }
  if (list.size >= INT_MAX()) return toast(`En fazla ${INT_MAX()} ilgi alanı.`);
  list.add(raw);
  S.user.interests = [...list];
  const row = document.querySelector('.pill-row');
  if (row) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'pill';
    btn.dataset.act = 'toggleInterest'; btn.dataset.value = raw;
    btn.setAttribute('aria-pressed', 'true'); btn.textContent = raw;
    row.appendChild(btn);
  }
  if (inp) inp.value = '';
  refreshInterestCount();
  toast('Eklendi. Kaydetmek için Devam\'a bas.');
};
actions.deletePhoto = async (el) => {
  try { const r = await api('POST', '/api/me/photo/delete', { index: Number(el.dataset.index) }); S.user.photos = r.photos; render(); }
  catch (e) { toast(msgOf(e)); }
};
actions.setupSkipCity = () => { S.setupStep = 3; render(); };

actions['form:setup1'] = async (form) => {
  const p = S.pending || {};
  const gender = p.gender || S.user.gender, seeking = p.seeking || S.user.seeking;
  const marital = p.marital || S.user.marital || '';
  if (!gender || !seeking) return toast('Cinsiyet alanlarını seç.');
  try {
    const showMarital = S.pending?.show_marital ?? (S.user.show_marital ? 1 : 0);
    const r = await api('PATCH', '/api/me', { name: form.name.value, birthdate: form.birthdate.value, gender, seeking, marital, show_marital: showMarital, email: form.email?.value || '' });
    S.user = r.user; S.setupStep = 2; S.pending = {}; render();
  } catch (e) { toast(msgOf(e)); }
};
actions['form:setup2'] = async (form) => {
  const patch = { city: form.city.value, district: form.district.value };
  try {
    if (navigator.geolocation) {
      const pos = await new Promise((res) => navigator.geolocation.getCurrentPosition(res, () => res(null), { timeout: 6000, maximumAge: 600000 }));
      if (pos) { patch.lat = pos.coords.latitude; patch.lon = pos.coords.longitude; }
    }
    const r = await api('PATCH', '/api/me', patch);
    S.user = r.user; S.setupStep = 3; render();
  } catch (e) { toast(msgOf(e)); }
};
actions['form:setup3'] = async (form) => {
  try {
    const r = await api('PATCH', '/api/me', { bio: form.bio.value, interests: S.user.interests || [] });
    S.user = r.user; S.setupStep = 4; render();
  } catch (e) { toast(msgOf(e)); }
};
actions.finishSetup = async () => {
  try {
    // read the account back first: the local copy can be behind what the server stored
    try { const me = await api('GET', '/api/me'); if (me.user) S.user = me.user; } catch {}
    const r = await api('POST', '/api/me/complete', {});
    S.user = r.user; S.setupStep = 1; toast('Profilin hazır. Hoş geldin!');
    await loadDeck(); go('discover');
  } catch (e) {
    if (e.data?.missing) {
      const names = { name: 'ad', birthdate: 'doğum tarihi', gender: 'cinsiyet', seeking: 'kimlerle tanışmak istediğin', city: 'şehir', photo: 'fotoğraf', age18: '18+ onayı', selfie: 'selfie doğrulama' };
      const missing = e.data.missing;
      // send them to the step that is actually missing instead of leaving them on a dead button
      const step = missing.some(k => ['photo', 'selfie'].includes(k)) ? 4
        : missing.includes('city') ? 2
        : ['name', 'birthdate', 'gender', 'seeking', 'age18'].some(k => missing.includes(k)) ? 1 : null;
      if (step) { S.setupStep = step; render(); }
      return toast('Eksik: ' + missing.map(k => names[k] || k).join(', '));
    }
    toast(msgOf(e));
  }
};

// --- discover ---
views.discover = () => {
  const list = S.profiles;
  if (S.loadingDeck) return `<div class="topbar"><h1>Keşfet</h1></div><div class="empty">Yakınındaki kişiler aranıyor…</div>`;
  if (!list.length) return `<div class="topbar"><h1>Keşfet</h1><div class="spacer"></div><button class="icon-btn" data-act="reloadDeck" aria-label="Yenile">↻</button></div>
    <div class="empty"><div style="color:var(--accent)">${ico('coffee', 44)}</div><h3>Şimdilik yeni kimse yok</h3>
    <p class="muted">Filtrelerine uyan herkesi gördün. Geçtiklerin bir daha gösterilmez; onları geri getirebilir ya da yeni biri katıldığında burada görebilirsin.</p>
    <button class="btn secondary sm" data-act="resetDeck">Görülenleri yeniden göster</button>
    <p class="tiny muted">Beğenilerin ve eşleşmelerin silinmez.</p></div>`;
  const p = list[0];
  const dist = km(p.distance_km);
  return `
    <div class="topbar deck-top">${wordmark('top-mark')}<div class="spacer"></div>
      <button class="icon-btn" data-act="reloadDeck" aria-label="Yenile">↻</button></div>
    <div class="screen">
      <div class="deck" id="deck">
        <article class="swipe-card" data-card="${esc(p.id)}">
          ${p.photos?.[0] ? `<img src="${esc(p.photos[0])}" alt="${esc(p.name)}" />` : `<div class="ph">${ico('coffee', 56)}</div>`}
          <div class="grad"></div>
          <div class="badge like">BEĞENDİM</div><div class="badge nope">GEÇ</div>
          <div class="info">
            <h2>${esc(p.name)}${p.age ? `, ${p.age}` : ''}</h2>
            <div class="dist">${ico('pin', 14)} ${dist || esc(p.city || 'Konum yok')}${p.district ? ' · ' + esc(p.district) : ''}${p.marital ? ` · ${p.marital === 'evli' ? 'Evli' : 'Bekâr'}` : ''}</div>
            ${p.bio ? `<p class="bio" dir="auto">${esc(p.bio)}</p>` : ''}
            <div class="pill-row" style="margin-top:10px">${(p.interests || []).slice(0, INT_CARD()).map(i => `<span class="pill" style="background:rgba(255,255,255,.18);border-color:transparent;color:#fff;padding:5px 11px;font-size:12.5px">${esc(i)}</span>`).join('')}</div>
          </div>
        </article>
      </div>
      <div class="super-row">
        <button class="super-btn" data-act="superLike" aria-label="Süper beğeni">${ico('star', 20)}<span>Süper beğeni</span><span class="n">${S.user?.super_likes ?? 0}</span></button>
      </div>
      <div class="deck-actions">
        <button class="no" data-act="pass" aria-label="Geç">${ico('x', 24)}</button>
        <button class="hello" data-act="hello" aria-label="Merhaba de">${ico('hello', 26)}</button>
        <button class="yes" data-act="like" aria-label="Beğen">${ico('heart', 32)}</button>
      </div>
      <p class="deck-hint">Sağa kaydır beğenmek için, sola kaydır geçmek için. İlk mesajın istek olarak gider.</p>
    </div>`;
};

views.discover.mount = () => {
  const card = document.querySelector('.swipe-card');
  if (!card) return;
  let x0 = null, dx = 0, dragging = false;
  const badgeLike = card.querySelector('.badge.like'), badgeNope = card.querySelector('.badge.nope');
  const start = (e) => { x0 = (e.touches ? e.touches[0].clientX : e.clientX); dragging = true; card.style.transition = 'none'; };
  const move = (e) => {
    if (!dragging || x0 == null) return;
    dx = ((e.touches ? e.touches[0].clientX : e.clientX) - x0);
    card.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`;
    if (badgeLike) badgeLike.style.opacity = String(Math.max(0, Math.min(1, dx / 90)));
    if (badgeNope) badgeNope.style.opacity = String(Math.max(0, Math.min(1, -dx / 90)));
  };
  const end = () => {
    if (!dragging) return;
    dragging = false; card.style.transition = '';
    if (dx > 90) return actions.like();
    if (dx < -90) return actions.pass();
    card.style.transform = ''; if (badgeLike) badgeLike.style.opacity = '0'; if (badgeNope) badgeNope.style.opacity = '0';
    dx = 0; x0 = null;
  };
  card.addEventListener('touchstart', start, { passive: true });
  card.addEventListener('touchmove', move, { passive: true });
  card.addEventListener('touchend', end);
  card.addEventListener('mousedown', start);
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end, { once: true });
};

actions.resetDeck = async () => {
  try {
    const r = await api('POST', '/api/discover/reset', {});
    await loadDeck(true);
    toast(r.cleared ? `${r.cleared} profil geri geldi.` : 'Geri getirilecek profil yok.');
  } catch (e) { toast(msgOf(e)); }
};
actions.reloadDeck = () => loadDeck(true);

async function loadDeck(force = false) {
  if (S.loadingDeck) return;
  S.loadingDeck = true; render();
  try {
    const r = await api('GET', '/api/discover?limit=20');
    S.profiles = r.profiles || [];
  } catch (e) { toast(msgOf(e)); S.profiles = []; }
  S.loadingDeck = false; render();
}

async function like(kind) {
  const p = S.profiles[0];
  if (!p || S.busy) return;
  S.busy = true;
  try {
    const r = await api('POST', '/api/likes', { target: p.id, kind });
    if (r.super_likes !== undefined && S.user) S.user.super_likes = r.super_likes;
    S.profiles.shift();
    if (r.match) {
      S.busy = false;
      S.matches = (await api('GET', '/api/matches')).matches || [];
      return matchPopup(r.user, r.matchId);
    }
    render();
  } catch (e) {
    if (e.message === 'no_super_likes') return openSuperSheet();
    toast(msgOf(e));
  }
  finally { S.busy = false; }
}
actions.like = () => like('like');
actions.pass = () => like('pass');
actions.superLike = () => like('super');

function matchPopup(user, matchId) {
  sheet(`
    <div class="grab"></div>
    <div class="match-pop">
      <h2>Eşleştiniz!</h2>
      <div class="pair">
        <div class="avatar lg">${S.user.photos?.[0] ? `<img class="avatar lg" src="${esc(S.user.photos[0])}" alt="" />` : ico('user', 28)}</div>
        <div class="avatar lg">${user.photos?.[0] ? `<img class="avatar lg" src="${esc(user.photos[0])}" alt="" />` : ico('coffee', 22)}</div>
      </div>
      <p class="muted">${esc(user.name)} de seni beğendi. İlk mesajı sen yaz.</p>
      <button class="btn" data-act="openChat" data-id="${esc(matchId)}">Sohbete başla</button>
      <button class="btn ghost" data-act="closeSheet">Sonra</button>
    </div>`);
  render();
}

actions.hello = () => {
  const p = S.profiles[0];
  if (!p) return;
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>${esc(p.name)} kişisine merhaba de</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">✕</button></div>
    <p class="muted">İlk mesajın istek olarak gider. Karşı taraf kabul ederse sohbet açılır. Günde ${S.config?.firstMessageLimit ?? 2} istek hakkın var.</p>
    <form class="stack" data-form="request">
      <textarea name="body" maxlength="500" placeholder="Merhaba, profilin hoşuma gitti. Kahve içmeye ne dersin?" required></textarea>
      <div class="formerr" hidden></div>
      <button class="btn" type="submit">İstek gönder</button>
    </form>`, (el) => { el.querySelector('textarea')?.focus(); });
};

actions['form:request'] = async (form) => {
  const p = S.profiles[0];
  if (!p) return;
  try {
    const r = await api('POST', '/api/requests', { target: p.id, body: form.body.value });
    S.profiles.shift(); closeSheet(); render();
    toast(`İstek gönderildi. Bugün ${r.requests_left_today} istek hakkın kaldı.`);
  } catch (e) {
    if (e.message === 'contact_blocked') {
      const box = form.querySelector('.formerr');
      if (box) {
        box.hidden = false;
        box.innerHTML = `<b>İstek gönderilmedi.</b> <span>${esc(e.data?.notice || 'İletişim bilgisi paylaşılamaz.')}</span> <span class="tiny">Uyarı ${e.data?.repeats ?? 1}/${e.data?.limit ?? 3}</span> <span class="tiny">${e.data?.limit ?? 3}. uyarıda hesap incelemeye alınır.</span>`;
      }
      return;
    }
    if (e.message === 'request_limit') return toast(`Bugünlük ${S.config?.firstMessageLimit ?? 2} istek hakkın doldu.`);
    if (e.message === 'chat_exists') return toast('Bu kişiyle sohbetin zaten var.');
    toast(msgOf(e));
  }
};

// --- matches and requests ---
views.matches = () => {
  const chats = S.matches.filter(m => m.accepted);
  const reqIn = S.matches.filter(m => !m.accepted && m.incoming);
  const reqOut = S.matches.filter(m => !m.accepted && !m.incoming);
  const row = (m, kind) => `
    <button class="item" data-act="${kind === 'request' ? 'openRequest' : 'openChat'}" data-id="${esc(m.id)}">
      <span class="avatar">${m.user?.photos?.[0] ? `<img class="avatar" src="${esc(m.user.photos[0])}" alt="" />` : ico('coffee', 22)}</span>
      <span class="body">
        <span class="name">${esc(m.user?.name || 'Kullanıcı')}${m.user?.age ? `, ${m.user.age}` : ''}</span>
        <span class="preview">${m.last_message ? (m.last_message.gift_key ? 'Hediye gönderildi' : esc(m.last_message.body)) : 'Yeni eşleşme'}</span>
      </span>
      ${m.unread ? `<span class="unread">${m.unread}</span>` : ''}
    </button>`;
  return `
    <div class="topbar"><h1>Sohbet</h1><div class="spacer"></div><span class="tiny muted">${chats.length} sohbet</span></div>
    <div class="screen stack-lg">
      ${reqIn.length ? `<div class="stack">
        <h3>Gelen istekler <span class="tiny muted">(${reqIn.length})</span></h3>
        ${reqIn.map(m => `
          <div class="card stack" style="gap:10px">
            <div class="row"><span class="avatar">${m.user?.photos?.[0] ? `<img class="avatar" src="${esc(m.user.photos[0])}" alt="" />` : ico('coffee', 22)}</span>
              <div class="body"><div class="name"><b>${esc(m.user?.name || '')}${m.user?.age ? `, ${m.user.age}` : ''}</b></div>
              <div class="tiny muted">${esc(m.user?.city || '')}${m.user?.district ? ' · ' + esc(m.user.district) : ''}</div></div></div>
            <p class="muted">“${esc(m.last_message?.body || '')}”</p>
            <div class="row" style="gap:8px">
              <button class="btn sm" style="flex:1" data-act="acceptRequest" data-id="${esc(m.id)}">Kabul et</button>
              <button class="btn sm ghost" style="flex:1" data-act="declineRequest" data-id="${esc(m.id)}">Reddet</button>
            </div>
          </div>`).join('')}
      </div>` : ''}
      <div class="stack">
        <h3>Sohbetler</h3>
        ${chats.length ? `<div class="list">${chats.map(m => row(m, 'chat')).join('')}</div>`
          : `<div class="empty"><div style="color:var(--accent)">${ico('chat', 38)}</div><p class="muted">Henüz sohbet yok. Keşfet'te beğen ya da merhaba de.</p></div>`}
      </div>
      ${reqOut.length ? `<div class="stack">
        <h3 class="tiny muted" style="text-transform:uppercase;letter-spacing:.06em">Yanıt bekleyen isteklerin</h3>
        ${reqOut.map(m => `<div class="item" style="cursor:default"><span class="avatar">${m.user?.photos?.[0] ? `<img class="avatar" src="${esc(m.user.photos[0])}" alt="" />` : ico('coffee', 22)}</span>
          <span class="body"><span class="name">${esc(m.user?.name || '')}</span><span class="preview">İstek gönderildi · yanıt bekleniyor</span></span></div>`).join('')}
      </div>` : ''}
    </div>`;
};

views.matches.mount = () => { loadMatches(); };

async function loadMatches(silent = true) {
  if (S.loadingMatches) return;
  S.loadingMatches = true;
  try {
    const r = await api('GET', '/api/matches');
    const next = [...(r.matches || []), ...(r.requests_in || []), ...(r.requests_out || [])];
    const changed = JSON.stringify(next) !== JSON.stringify(S.matches);
    S.matches = next;
    if (changed && S.view.name === 'matches') render();
  } catch (e) {
    if (e.status === 401) go('auth');
  } finally {
    S.loadingMatches = false;
  }
}

actions.acceptRequest = async (el) => {
  try {
    await api('POST', `/api/requests/${el.dataset.id}/accept`, {});
    toast('Sohbet açıldı.'); await loadMatches(false); openChat({ dataset: { id: el.dataset.id } });
  } catch (e) { toast(msgOf(e)); }
};
actions.declineRequest = async (el) => {
  try { await api('POST', `/api/requests/${el.dataset.id}/decline`, {}); toast('İstek reddedildi.'); await loadMatches(false); }
  catch (e) { toast(msgOf(e)); }
};
actions.openChat = (el) => openChat(el);
actions.openRequest = (el) => openChat(el);

// --- chat ---
async function openChat(el) {
  const id = el.dataset.id;
  S.contactWarn = null; S.draft = '';
  closeSheet();
  beginNav('chat');
  S.view = { name: 'chat', id };
  render();
  try {
    const [info, msgs] = await Promise.all([api('GET', `/api/matches/${id}`), api('GET', `/api/matches/${id}/messages`)]);
    S.match = info.match; S.messages = msgs.messages; S.freeUsed = msgs.free_used; S.freeLimit = msgs.free_limit;
    S.booking = info.match.booking || null;
    const mi = S.matches.find(x => x.id === id); if (mi) mi.unread = 0;
    render(); scrollChat();
    connectStream();
  } catch (e) { toast(msgOf(e)); go('matches'); }
}

let es = null;
// one live connection for the whole session: the badge and the notifications need events
// while he is on Keşfet or Altın, not only inside a chat
function connectStream() {
  if (!S.token) return;
  if (es && es.readyState !== 2) return;
  es = new EventSource(`/api/stream?token=${encodeURIComponent(S.token)}`);
  es.addEventListener('message', (ev) => {
    let d = {}; try { d = JSON.parse(ev.data); } catch { return; }
    if (S.view.name === 'chat' && d.matchId === S.view.id) { S.messages.push(d.message); render(); scrollChat(); return; }
    const m = S.matches.find(x => x.id === d.matchId);
    if (!m) { loadMatches(false); return; }
    m.unread = (m.unread || 0) + 1;
    if (d.message) m.last_message = { body: d.message.body, gift_key: d.message.gift_key || null, from_me: false, created_at: d.message.created_at };
    render();
    const body = d.message?.gift_key ? tstr('Sana bir hediye gönderdi') : (d.message?.body || tstr('Yeni mesaj'));
    osNotify(m.user?.name || 'Atay', body, { tag: 'msg-' + d.matchId, matchId: d.matchId });
  });
  es.addEventListener('match', (ev) => {
    let d = {}; try { d = JSON.parse(ev.data); } catch {}
    loadMatches(false);
    osNotify(tstr('Yeni eşleşme'), `${d.user?.name || tstr('Biri')} ${tstr('ile eşleştin')}`, { tag: 'match-' + (d.matchId || ''), matchId: d.matchId });
  });
  es.addEventListener('call:request', (ev) => { const d = JSON.parse(ev.data); if (!CALL.call) onIncomingCall(d); });
  es.addEventListener('call:answered', (ev) => {
    const d = JSON.parse(ev.data);
    if (CALL.call && d.callId === CALL.call.id) { CALL.call = d.call; CALL.started = Date.now(); renderCall('active'); }
  });
  es.addEventListener('call:signal', (ev) => { const d = JSON.parse(ev.data); if (CALL.call && d.callId === CALL.call.id) handleSignal(d).catch(() => {}); });
  es.addEventListener('call:ended', (ev) => { const d = JSON.parse(ev.data); if (CALL.call && d.callId === CALL.call.id) onCallEnded(d); });
  es.addEventListener('call:charged', (ev) => { const d = JSON.parse(ev.data); if (S.user) S.user.coins = d.coins; });
  es.addEventListener('call:earned', (ev) => {
    const d = JSON.parse(ev.data);
    if (CALL.call && d.callId === CALL.call.id) { CALL.call.earned_cent = d.earned_cent; if (S.user && d.coins != null) S.user.coins = d.coins; }
  });
  es.addEventListener('call:gift', (ev) => {
    const d = JSON.parse(ev.data);
    if (CALL.call && d.callId === CALL.call.id) animateGift(d.gift_key);
  });
  es.addEventListener('booking', (ev) => {
    let d = {}; try { d = JSON.parse(ev.data); } catch {}
    if (S.view.name === 'chat' && S.match && d.matchId === S.match.id) refreshBooking().then(() => {
      if (S.booking?.status === 'pending' && S.booking.created_by !== S.user?.id) bookingRequestSheet(S.booking);
    });
    else loadMatches(false);
  });
  es.addEventListener('booking:accepted', (ev) => {
    let d = {}; try { d = JSON.parse(ev.data); } catch {}
    if (S.view.name === 'chat' && S.match && d.matchId === S.match.id) refreshBooking().then(() => { if (S.booking?.status === 'confirmed') bookingCodeSheet(S.booking); });
    else loadMatches(false);
  });
  es.addEventListener('booking:declined', (ev) => {
    let d = {}; try { d = JSON.parse(ev.data); } catch {}
    if (S.view.name === 'chat' && S.match && d.matchId === S.match.id) refreshBooking();
    toast('Rezervasyon reddedildi, altın iade edildi.');
  });
  es.addEventListener('booking:expired', (ev) => {
    let d = {}; try { d = JSON.parse(ev.data); } catch {}
    if (S.view.name === 'chat' && S.match && d.matchId === S.match.id) refreshBooking();
    toast('Rezervasyon süresi doldu, altın iade edildi.');
  });
  es.addEventListener('accepted', () => loadMatches());
  es.addEventListener('request', () => loadMatches());
  es.onerror = () => { if (es && es.readyState === 2) { es = null; setTimeout(connectStream, 4000); } };
}

function scrollChat() { window.scrollTo(0, document.body.scrollHeight); }

// The refused message never leaves the phone: show the sender exactly why, and how many
// warnings are left before the account goes to review.
function warnBar() {
  const w = S.contactWarn;
  if (!w) return '';
  return `<div class="warnbar" role="alert">
    <span class="wi">${ico('block', 20)}</span>
    <span class="wt"><b>Mesaj gönderilmedi.</b> <span>${esc(w.notice)}</span> <span>${
      w.action === 'ban' ? 'Hesabın kapatıldı.'
      : w.action === 'mute' ? 'Bir sonraki denemede hesabın 24 saat mesaj gönderemez.'
      : w.repeats >= 2 ? 'Bu ikinci uyarı: bir sonraki denemede 24 saat mesaj gönderemezsin.'
      : 'Bu bir uyarı: tekrarında 24 saat mesaj gönderemezsin, sonra hesap kapanır.'}</span></span>
    <button class="icon-btn" data-act="dismissWarn" aria-label="Kapat">${ico('x', 16)}</button>
  </div>`;
}

function followupCard(f) {
  if (!f) return '';
  const day = new Date(f.at).toLocaleDateString(locale(), { day: 'numeric', month: 'long' });
  if (!f.answered) {
    return `<div class="card stack" style="margin:12px 0;gap:8px">
      <h3 style="font-size:15px">Buluşma nasıldı?</h3>
      <p class="tiny muted"><span dir="auto">${esc(f.place)}</span> · <span>${esc(day)}</span></p>
      <div class="row" style="gap:8px;margin:2px 0 4px">
        <button class="btn sm" data-act="followupGood">İyiydi</button>
        <button class="btn sm ghost" data-act="followupBad">Pek iyi değildi</button>
      </div>
      <input id="followupNote" type="text" placeholder="Kısa bir not (isteğe bağlı)" maxlength="200" />
      <p class="tiny muted">Yanıtın ona gösterilmez.</p>
    </div>`;
  }
  if (f.suggest_second) {
    return `<div class="card stack" style="margin:12px 0;gap:8px">
      <h3 style="font-size:15px">Bir daha buluşmak ister misin?</h3>
      <p class="tiny muted">İkiniz de iyi geçtiğini söylediniz. Yeni bir yer seç; rezervasyon isteği ona gider ve o kabul eder.</p>
      ${(f.options || []).map(pl => `<button class="pack" data-act="secondMeeting" data-place="${esc(pl.id)}">
        <span class="coins">${esc(pl.name)}</span><span class="tiny muted">${esc(pl.district || '')}</span></button>`).join('')}
    </div>`;
  }
  if (f.second_booking) {
    const st = f.second_booking.status === 'confirmed' ? 'İkinci buluşma onaylandı.' : f.second_booking.status === 'pending' ? 'İkinci buluşma isteği gönderildi.' : '';
    return st ? `<div class="card stack" style="margin:12px 0;gap:6px"><p class="tiny muted">${st}</p></div>` : '';
  }
  return '';
}

views.chat = () => {
  const m = S.match;
  if (!m) return `<div class="topbar"><button class="icon-btn b" data-act="go" data-view="matches" aria-label="Geri">${ico('back', 20)}</button></div><div class="empty">Yükleniyor…</div>`;
  const left = Math.max(0, (S.freeLimit || 10) - (S.freeUsed || 0));
  const bubbles = S.messages.map(msg => `
    <div class="bubble ${msg.from_me ? 'me' : 'them'} ${msg.gift_key ? 'gift' : ''}">
      ${msg.gift_key ? `<div style="line-height:1.1;margin-bottom:3px">${giftImg(giftOf(msg.gift_key), 'gift-ico-lg')}</div><div dir="auto">${esc(giftOf(msg.gift_key)?.name || msg.body.split(' ').slice(1).join(' '))}</div>` : `<span dir="auto">${esc(msg.body)}</span>`}
      <span class="time">${fmtTime(msg.created_at)}</span>
    </div>`).join('');
  return `
    <div class="topbar">
      <button class="icon-btn b" data-act="go" data-view="matches" aria-label="Geri">${ico('back', 20)}</button>
      <div style="flex:1;min-width:0">
        <h1 style="font-size:17px">${esc(m.user?.name || '')}${m.user?.age ? `, ${m.user.age}` : ''}</h1>
        <div class="tiny muted">${esc(m.user?.city || '')}${m.user?.district ? ' · ' + esc(m.user.district) : ''}</div>
      </div>
      ${S.config?.calls && S.booking?.status === 'confirmed' ? `<button class="icon-btn g" data-act="startAudio" aria-label="Sesli ara">${ico('phone', 20)}</button>
      <button class="icon-btn g" data-act="startVideo" aria-label="Görüntülü ara">${ico('video', 20)}</button>` : ''}
      <button class="icon-btn b" data-act="chatMenu" aria-label="Seçenekler">${ico('dots', 20)}</button>
    </div>
    ${warnBar()}
    ${bookingBar()}
    ${followupCard(m.followup)}
    ${left <= 3 ? `<div class="counter" style="margin-top:12px">${left > 0 ? `<span><b>${left}</b> ücretsiz mesajın kaldı.` : `<span><b>Ücretsiz mesaj hakkın doldu.</b> Her mesaj 1 altın.</span>`}<span style="flex:1"></span><button class="coin-chip" data-act="openStore">${coinImg(15)} ${S.user?.coins ?? 0}</button></div>` : ''}
    <div class="chat" style="padding-bottom:96px">${bubbles || `<div class="empty">İlk mesajı sen yaz.</div>`}</div>
    <div class="chat-bar">
      <button class="gift-btn" data-act="openGifts" aria-label="Hediye">${ico('gift', 20)}</button>
      <textarea id="msgInput" placeholder="Mesaj yaz…" rows="1">${esc(S.draft)}</textarea>
      <button class="send" data-act="sendMessage" aria-label="Gönder">${ico('send', 20)}</button>
    </div>`;
};

views.chat.mount = () => {
  ensureCatalog();
  const input = document.getElementById('msgInput');
  if (!input) return;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); actions.sendMessage(); } });
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(120, input.scrollHeight) + 'px'; });
  if (input.value) { input.style.height = 'auto'; input.style.height = Math.min(120, input.scrollHeight) + 'px'; }
};

actions.sendMessage = async () => {
  const input = document.getElementById('msgInput');
  const body = input?.value.trim();
  if (!body || !S.match) return;
  try {
    const r = await api('POST', `/api/matches/${S.match.id}/messages`, { body });
    input.value = ''; input.style.height = 'auto'; S.contactWarn = null; S.draft = '';
    S.messages.push(r.message); S.freeUsed = r.free_used; S.user.coins = r.coins;
    render(); scrollChat();
  } catch (e) {
    if (e.message === 'contact_blocked') {
      S.draft = body;
      S.contactWarn = {
        notice: e.data?.notice || 'İletişim bilgisi paylaşılamaz. Sohbet Atay içinde kalır.',
        repeats: e.data?.repeats ?? 1, limit: e.data?.limit ?? 3, banned: !!e.data?.banned,
      };
      render();
      return;
    }
    if (e.message === 'free_limit') return paywall('Ücretsiz mesaj hakkın doldu', 'Sohbete devam etmek için altın al ya da hediye gönder.');
    toast(msgOf(e));
  }
};

actions.dismissWarn = () => { S.contactWarn = null; render(); };

actions.openCallGifts = async () => {
  if (!S.catalog) { try { S.catalog = await api('GET', '/api/catalog'); } catch (e) { return toast(msgOf(e)); } }
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Aramada hediye gönder</h2><span class="coin-chip">${coinImg(15)} ${S.user.coins}</span></div>
    <p class="muted">${S.config?.earnings?.enabled ? `Hediye aramayı kesmez. Hediyenin %${S.config?.gifts?.receiverSharePercent ?? 30}'i karşı tarafın kazancına yazılır; hediye ayrıca profilini keşfette öne çıkarır.` : 'Hediye aramayı kesmez. Hediye profilin keşfette öne çıkmasına katkı eder.'}</p>
    <div class="gift-grid">
      ${S.catalog.gifts.map(g => `<button class="gift" data-act="sendCallGift" data-key="${esc(g.key)}"><span class="e">${g.emoji}</span><span>${esc(g.name)}</span><span class="c">${coinImg(12)} ${g.coins}</span></button>`).join('')}
    </div>
    <button class="btn ghost" data-act="openStore">Altın al</button>`);
};

actions.sendCallGift = async (el) => {
  if (!CALL.call) return;
  try {
    const r = await api('POST', `/api/calls/${CALL.call.id}/gifts`, { key: el.dataset.key });
    S.user.coins = r.coins;
    closeSheet();
    animateGift(el.dataset.key);
  } catch (e) {
    if (e.message === 'not_enough_coins') return paywall('Yeterli altının yok', 'Hediye göndermek için altın paketi seç.');
    toast(msgOf(e));
  }
};

function animateGift(key) {
  const g = (S.catalog?.gifts || []).find(x => x.key === key);
  const name = g?.name || '';
  const layer = document.getElementById('call-layer');
  if (!layer) return;
  const el = document.createElement('div');
  el.className = 'call-gift';
  el.innerHTML = `<span class="e">${giftImg(g, 'gift-ico-call')}</span><span class="n">${esc(name)}</span>`;
  layer.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

actions.openGifts = async () => {
  if (!S.catalog) { try { S.catalog = await api('GET', '/api/catalog'); } catch (e) { return toast(msgOf(e)); } }
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Hediye gönder</h2><span class="coin-chip">${coinImg(15)} ${S.user.coins}</span></div>
    <p class="muted">Hediye yalnızca açılmış sohbetlerde gönderilir ve altınla alınır.</p>
    <div class="gift-grid">
      ${S.catalog.gifts.map(g => `<button class="gift" data-act="sendGift" data-key="${esc(g.key)}"><span class="e">${giftImg(g)}</span><span>${esc(g.name)}</span><span class="c">${coinImg(12)} ${g.coins}</span></button>`).join('')}
    </div>
    <button class="btn ghost" data-act="openStore">Altın al</button>`);
};

actions.sendGift = async (el) => {
  try {
    const r = await api('POST', `/api/matches/${S.match.id}/gifts`, { key: el.dataset.key });
    S.messages.push(r.message); S.user.coins = r.coins; closeSheet(); render(); scrollChat(); toast('Hediye gönderildi.');
  } catch (e) {
    if (e.message === 'not_enough_coins') return paywall('Yeterli altının yok', 'Hediye göndermek için altın paketi seç.');
    toast(msgOf(e));
  }
};

function paywall(title, text) {
  const packs = S.catalog?.packs || [];
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">✕</button></div>
    <p class="muted">${esc(text)}</p>
    <div class="stack">${packs.map(p => `
      <button class="pack" data-act="buyPack" data-key="${esc(p.key)}">
        <span class="coins">${coinImg(16)} ${p.coins + p.bonus}</span>
        ${p.bonus ? `<span class="bonus">+${p.bonus}</span>` : ''}
        <span class="price">${p.price_try.toFixed(2)} ₺</span>
      </button>`).join('') || '<p class="muted">Paketler yükleniyor…</p>'}</div>
    <p class="tiny muted">Ödeme Google Play üzerinden alınır. Kart bilgisi Atay'a girilmez.</p>`);
}

// --- coins ---

// --- Atay Gold -------------------------------------------------------------
async function loadGold(force = false) {
  if (S.gold && !force) return;
  if (S.goldBusy) return;
  S.goldBusy = true;
  try { S.gold = await api('GET', '/api/gold'); } catch (e) { toast(msgOf(e)); }
  S.goldBusy = false;
  render();
}

const goldActive = () => {
  const until = S.gold?.gold?.until || S.user?.gold_until;
  return !!(until && new Date(until).getTime() > Date.now());
};

function openSuperSheet() {
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Süper beğeni</h2><span class="coin-chip">${coinImg(15)} ${S.user?.coins ?? 0}</span></div>
    <p class="muted">Süper beğeni, karşı tarafın listede ilk gördüğü beğeni olur. Altınla alınır ya da Gold ile haftada 5 tane gelir.</p>
    <div class="stack">
      <button class="pack" data-act="buySuper" data-pack="super1"><span class="coins">${ico('star', 16)} 1 süper beğeni</span><span class="price">${coinImg(12)} 25</span></button>
      <button class="pack" data-act="buySuper" data-pack="super5"><span class="coins">${ico('star', 16)} 5 süper beğeni</span><span class="price">${coinImg(12)} 100</span></button>
    </div>
    <button class="btn ghost" data-act="openGold">Atay Gold ile haftada 5 tane</button>`);
}

views.gold = () => {
  const g = S.gold || {};
  const st = g.gold || {};
  const plans = g.plans || [];
  const items = g.items || [];
  const active = goldActive();
  return `
    <div class="topbar">
      <button class="icon-btn b" data-act="go" data-view="me" aria-label="Geri">${ico('back', 20)}</button>
      <h1>Atay Gold</h1>
    </div>
    <div class="screen stack-lg">
      <div class="gold-hero">
        <div class="gh-top">${ico('star', 22)}<b>Atay Gold</b>${active ? '<span class="gh-pill">Aktif</span>' : ''}</div>
        <p class="muted tiny">${active ? `Üyelik ${new Date(st.until).toLocaleDateString(locale())} tarihine kadar açık.` : 'Sınırsız beğeni, sınırsız mesaj ve daha fazlası.'}</p>
        ${active ? `<div class="row" style="gap:8px;margin-top:10px"><span class="tiny">Süper beğeni: <b>${st.super_likes ?? 0}</b>/${st.super_like_cap ?? 5}</span><span class="tiny">${st.boost ? 'Öne çıkarma açık' : (st.free_boost_ready ? 'Aylık öne çıkarma hazır' : '')}</span></div>` : ''}
      </div>

      <div class="stack">
        <h3>Planlar</h3>
        ${plans.map(p => `
          <button class="pack" data-act="buyGold" data-key="${esc(p.key)}">
            <span class="coins">${esc(p.title)}</span>
            <span class="price-g">${p.price_try} ₺</span>
          </button>`).join('')}
        <p class="tiny muted">Ödeme Google Play üzerinden alınır, abonelik orada yönetilir.</p>
      </div>

      <div class="stack">
        <h3>Gold ile gelenler</h3>
        <div class="card stack" style="gap:8px">
          ${(g.perks || []).map(x => `<div class="perk">${ico('check', 16)}<span>${esc(x)}</span></div>`).join('')}
        </div>
      </div>

      <div class="stack">
        <h3>Altınla al</h3>
        ${items.map(it => `<button class="pack" data-act="${it.key === 'boost' ? 'buyBoost' : 'buySuper'}" data-pack="${esc(it.key)}">
          <span class="coins">${it.key === 'boost' ? ico('star', 16) : ico('star', 16)} ${esc(it.title)}</span>
          <span class="price">${coinImg(12)} ${it.coins}</span></button>`).join('')}
      </div>

      ${active ? `<div class="stack">
        <h3>Üyelik araçları</h3>
        <div class="card stack" style="gap:0">
          <div class="kv"><span>Gizli mod</span>
            <button class="btn sm ${st.incognito ? '' : 'off'}" data-act="toggleIncognito">${st.incognito ? 'Açık' : 'Kapalı'}</button></div>
          <button class="kv" style="background:none;border:0;width:100%;text-align:left;cursor:pointer" data-act="openPassport">
            <span>Passport · şehir</span><b>${esc(st.browse_city || 'Kendi şehrim')}</b></button>
          <button class="kv" style="background:none;border:0;width:100%;text-align:left;cursor:pointer" data-act="openWhoLiked">
            <span>Kimler beğendi</span><span>›</span></button>
          <div class="kv"><span>Öne çıkarma</span>
            ${st.boost ? `<b class="tiny">${new Date(st.boost.until).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })} kadar</b>`
              : `<button class="btn sm ${st.free_boost_ready ? '' : 'ghost'}" data-act="goldBoost">${st.free_boost_ready ? 'Başlat' : 'Bu ay kullanıldı'}</button>`}</div>
        </div>
      </div>` : ''}
    </div>`;
};
views.gold.mount = () => { loadGold(); };

views.coins = () => {
  const packs = S.catalog?.packs || [];
  const gifts = S.catalog?.gifts || [];
  return `
    <div class="topbar"><h1>Altın</h1><div class="spacer"></div><span class="coin-chip">${coinImg(15)} ${S.user?.coins ?? 0}</span></div>
    <div class="screen stack-lg">
      <div class="card stack">
        <h3>Altını ne yaparım?</h3>
        <p class="muted tiny">Ücretsiz mesaj hakkı bittikten sonra her mesaj 1 altın. Hediyeler sohbet içinde altınla gönderilir.</p>
      </div>
      <div class="stack">
        <h3>Paketler</h3>
        ${packs.map(p => `
          <button class="pack" data-act="buyPack" data-key="${esc(p.key)}">
            <span class="coins">${coinImg(16)} ${p.coins + p.bonus}</span>
            ${p.bonus ? `<span class="bonus">+${p.bonus} bonus</span>` : ''}
            <span class="price">${p.price_try.toFixed(2)} ₺</span>
          </button>`).join('')}
        <p class="tiny muted">Satın alma Android uygulamasında Google Play faturasıyla tamamlanır.</p>
      </div>
      <div class="stack">
        <h3>Süper beğeni ve öne çıkarma</h3>
        <button class="pack" data-act="buySuper" data-pack="super1"><span class="coins">${ico('star', 16)} 1 süper beğeni</span><span class="price">${coinImg(12)} 25</span></button>
        <button class="pack" data-act="buySuper" data-pack="super5"><span class="coins">${ico('star', 16)} 5 süper beğeni</span><span class="price">${coinImg(12)} 100</span></button>
        <button class="pack" data-act="buyBoost" data-pack="boost"><span class="coins">${ico('star', 16)} 30 dakika öne çıkarma</span><span class="price">${coinImg(12)} 250</span></button>
        <p class="tiny muted">Süper beğeni ${S.user?.super_likes ?? 0} tane. Gold üyelerine haftada 5 tane yenilenir.</p>
      </div>
      <div class="stack">
        <h3>Temalar</h3>
        <div class="gift-grid">${(S.catalog?.themes || []).map(t => `
          <button class="gift" data-act="${t.owned ? 'applyTheme' : 'buyTheme'}" data-key="${esc(t.key)}" style="border:0;background:none;padding:0;cursor:pointer">
            <span class="e" style="background:${esc(t.vars['--bg'] || 'var(--surface-2)')};border:1px solid ${esc(t.vars['--line'] || 'var(--line)')};border-radius:12px;width:44px;height:44px;display:grid;place-items:center">
              <span style="width:20px;height:20px;border-radius:999px;background:${esc(t.vars['--brand'] || 'var(--brand)')};display:block"></span>
            </span>
            <span>${esc(t.name)}</span>
            <span class="c${S.user?.theme === t.key ? ' on' : ''}">${t.owned ? (S.user?.theme === t.key ? 'Kullanılıyor' : 'Kullan') : `${coinImg(12)} ${t.coins}`}</span>
          </button>`).join('')}
        </div>
        <p class="tiny muted">Tema bir kez altınla alınır, sonra dilediğin zaman değiştirirsin.</p>
      </div>
      <div class="stack">
        <h3>Hediyeler</h3>
        <div class="gift-grid">${gifts.map(g => `<div class="gift" style="cursor:default"><span class="e">${giftImg(g)}</span><span>${esc(g.name)}</span><span class="c">${coinImg(12)} ${g.coins}</span></div>`).join('')}</div>
      </div>
    </div>`;
};

// The theme is a palette of CSS custom properties kept on the server, so one source of truth
// decides the skin and the app only wears it.
var appliedThemeVars = [];
function applyTheme(key) {
  const themes = S.catalog?.themes || [];
  const t = themes.find(x => x.key === key) || themes.find(x => x.key === 'krem');
  if (!t) return;
  const root = document.documentElement;
  // clear the previous palette first, so a theme never leaves a half-light shadow behind
  for (const name of (appliedThemeVars || [])) root.style.removeProperty(name);
  appliedThemeVars = Object.keys(t.vars || {});
  for (const [name, value] of Object.entries(t.vars || {})) root.style.setProperty(name, value);
  root.dataset.theme = t.key;
  // the older fixed skins would otherwise paint their palette over the theme
  S.skin = 'default';
  root.dataset.skin = 'default';
}
actions.applyTheme = async (el) => {
  const key = el.dataset.key;
  try {
    const r = await api('POST', '/api/me/theme', { key });
    if (S.user) S.user.theme = r.theme;
    applyTheme(r.theme);
    toast('Tema uygulandı.');
    render();
  } catch (e) { toast(msgOf(e)); }
};
actions.buyTheme = async (el) => {
  const key = el.dataset.key;
  try {
    const r = await api('POST', `/api/themes/${encodeURIComponent(key)}/buy`, {});
    if (S.user) { S.user.coins = r.coins; S.user.theme = r.theme; }
    await ensureCatalog(true);
    applyTheme(r.theme);
    toast('Tema satın alındı ve uygulandı.');
    render();
  } catch (e) {
    if (e.message === 'not_enough_coins') return toast('Yeterli altının yok.');
    toast(msgOf(e));
  }
};

actions.openStore = () => { closeSheet(); go('coins'); };

actions.buyPack = async (el) => {
  const key = el.dataset.key;
  const pack = (S.catalog?.packs || []).find(p => p.key === key);
  if (!pack) return;
  try {
    let purchaseToken = null;
    if (window.AtayBilling?.purchase) {
      purchaseToken = await window.AtayBilling.purchase(pack.play_product_id);
    } else if (S.config?.sandbox) {
      purchaseToken = 'sandbox-' + Math.random().toString(36).slice(2);
    } else if (S.catalog?.web_checkout) {
      // the server decides the provider; the app only follows the URL it gets back
      const r = await api('POST', '/api/checkout/order', { pack: key });
      if (r.order?.checkout_url) { window.location.href = r.order.checkout_url; return; }
      return toast('Ödeme sayfası hazır değil.');
    } else {
      return toast('Satın alma yalnızca Android uygulamasında çalışır.');
    }
    const r = await api('POST', '/api/billing/verify', { productId: pack.play_product_id, purchaseToken });
    S.user.coins = r.coins; closeSheet(); render();
    toast(`+${r.credited} altın hesabına eklendi.`);
  } catch (e) { toast(msgOf(e)); }
};


// --- gold actions ----------------------------------------------------------
actions.openGold = () => { S.gold = null; go('gold'); };

actions.buyGold = async (el) => {
  const key = el.dataset.key;
  const plan = (S.gold?.plans || []).find(p => p.key === key);
  if (!plan) return;
  try {
    let purchaseToken = null;
    if (window.AtayBilling?.purchase) purchaseToken = await window.AtayBilling.purchase(plan.product);
    else if (S.config?.sandbox) purchaseToken = 'sandbox-' + Math.random().toString(36).slice(2);
    else return toast('Abonelik yalnızca Android uygulamasında alınır.');
    const r = await api('POST', '/api/gold/verify', { productId: plan.product, purchaseToken });
    if (S.gold) S.gold.gold = r.gold;
    if (S.user) { S.user.gold_until = r.gold.until; S.user.super_likes = r.gold.super_likes; }
    render(); toast('Atay Gold açıldı.');
  } catch (e) { toast(msgOf(e)); }
};

actions.buySuper = async (el) => {
  const pack = el.dataset.pack || 'super1';
  try {
    const r = await api('POST', '/api/superlikes/buy', { pack });
    S.user.coins = r.coins; S.user.super_likes = r.super_likes;
    if (S.gold?.gold) S.gold.gold.super_likes = r.super_likes;
    closeSheet(); render(); toast(`Süper beğeni: ${r.super_likes}`);
  } catch (e) {
    if (e.message === 'not_enough_coins') return paywall('Yeterli altının yok', 'Süper beğeni için altın paketi seç.');
    toast(msgOf(e));
  }
};

actions.buyBoost = async () => {
  try {
    const r = await api('POST', '/api/boost/buy');
    if (S.gold?.gold) S.gold.gold.boost = r.boost;
    S.user.coins = r.coins;
    render(); toast('Öne çıkarma başladı: 30 dakika.');
  } catch (e) {
    if (e.message === 'not_enough_coins') return paywall('Yeterli altının yok', 'Öne çıkarma için altın paketi seç.');
    toast(msgOf(e));
  }
};

actions.goldBoost = async () => {
  try {
    const r = await api('POST', '/api/gold/boost');
    if (S.gold) S.gold.gold = r.gold;
    render(); toast('Öne çıkarma başladı: 30 dakika.');
  } catch (e) {
    if (e.message === 'boost_not_ready') return toast('Bu ayki ücretsiz öne çıkarmanı kullandın.');
    if (e.message === 'gold_only') return toast('Öne çıkarma Gold üyelerine özel.');
    toast(msgOf(e));
  }
};

actions.toggleIncognito = async () => {
  try {
    const r = await api('POST', '/api/me/incognito', {});
    if (S.gold) S.gold.gold = r.gold;
    render();
  } catch (e) { toast(e.message === 'gold_only' ? 'Gizli mod Gold üyelerine özel.' : msgOf(e)); }
};

actions.openPassport = () => {
  const cur = S.gold?.gold?.browse_city || '';
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Passport · şehir</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">${ico('x', 16)}</button></div>
    <p class="muted">Keşfet'te hangi şehri göreceğini seç. Profil şehrin değişmez.</p>
    <div class="pill-row">
      <button class="pill" data-act="setPassport" data-city="" aria-pressed="${!cur}">Kendi şehrim</button>
      ${CITIES.map(c => `<button class="pill" data-act="setPassport" data-city="${esc(c)}" aria-pressed="${cur === c}">${esc(c)}</button>`).join('')}
    </div>`);
};

actions.setPassport = async (el) => {
  try {
    const r = await api('POST', '/api/me/passport', { city: el.dataset.city || '' });
    if (S.gold) S.gold.gold = r.gold;
    closeSheet();
    await loadDeck(true);
    render();
    toast(r.browse_city ? `Keşfet: ${r.browse_city}` : 'Keşfet: kendi şehrin');
  } catch (e) { toast(e.message === 'gold_only' ? 'Passport Gold üyelerine özel.' : msgOf(e)); }
};

actions.openWhoLiked = async () => {
  try {
    const r = await api('GET', '/api/likes/incoming');
    const list = r.likes || [];
    sheet(`
      <div class="grab"></div>
      <div class="sheet-head"><h2>Seni beğenenler</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">${ico('x', 16)}</button></div>
      ${list.length ? `<div class="stack">${list.map(x => `
        <div class="item" style="cursor:default">
          <span class="avatar">${x.photos?.[0] ? `<img class="avatar" src="${esc(x.photos[0])}" alt="" />` : ico('user', 20)}</span>
          <span class="body"><span class="name">${esc(x.name || 'Kullanıcı')}${x.age ? `, ${x.age}` : ''}${x.kind === 'super' ? ' · süper' : ''}</span>
          <span class="preview">${esc(x.city || '')}${x.district ? ' · ' + esc(x.district) : ''}</span></span>
        </div>`).join('')}</div>` : '<p class="muted">Henüz seni beğenen yok.</p>'}
      <button class="btn ghost" data-act="closeSheet">Kapat</button>`);
  } catch (e) { toast(e.message === 'gold_only' ? 'Bu liste Gold üyelerine özel.' : msgOf(e)); }
};

// --- me ---
views.coins.mount = () => ensureCatalog();

function langShort() {
  const l = LANGS.find(x => x.code === lang()) || LANGS[0];
  return l.short;
}
function langLabel() {
  const l = LANGS.find(x => x.code === lang()) || LANGS[0];
  return l.label;
}
actions.openLang = () => {
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Dil · Language</h2><span class="icon-btn" data-act="closeSheet">${ico('x', 18)}</span></div>
    <div class="stack">
      ${LANGS.map(l => `<button class="pack" data-act="pickLang" data-lang="${l.code}" ${l.code === lang() ? 'aria-current="true"' : ''}>
        <span class="row" style="justify-content:space-between;align-items:center;width:100%">
          <span>${l.label}</span>${l.code === lang() ? `<span class="tiny muted">${ico('check', 16)}</span>` : ''}
        </span></button>`).join('')}
    </div>
    <p class="tiny muted">Türkçe metin geçerlidir; diğer diller çeviridir.</p>`);
};
actions.pickLang = async (el) => {
  const code = el.dataset.lang;
  if (!LANGS.some(l => l.code === code)) return;
  setLang(code, { persist: true });
  closeSheet();
  render();
  try { await api('PATCH', '/api/me', { lang: code }); if (S.user) S.user.lang = code; } catch {}
};

views.me = () => {
  const u = S.user || {};
  return `
    <div class="topbar"><h1>Profil</h1></div>
    <div class="screen stack-lg profile-screen">
      <div class="card row" style="gap:14px">
        <span class="avatar lg">${u.photos?.[0] ? `<img class="avatar lg" src="${esc(u.photos[0])}" alt="" />` : ico('user', 28)}</span>
        <div style="flex:1">
          <h3>${esc(u.name || 'İsimsiz')}${u.age ? `, ${u.age}` : ''}</h3>
          <div class="tiny muted">${esc(u.city || '')}${u.district ? ' · ' + esc(u.district) : ''}</div>
          <div class="row" style="gap:6px;margin-top:6px"><span class="badge18">18+</span><span class="tiny muted" dir="ltr">${esc(u.phone || '')}</span></div>
        </div>
      </div>
      <button class="btn secondary" data-act="editProfile">Profili düzenle</button>
      <div class="card stack" style="gap:0">
        <div class="kv"><span>Altın</span><b>${coinImg(15)} ${u.coins ?? 0}</b></div>
        ${S.config?.earnings?.enabled ? `<button class="kv" style="background:none;border:0;width:100%;text-align:left;cursor:pointer" data-act="openEarnings"><span>Kazançlarım</span><span>›</span></button>` : ''}
        ${S.config?.verify?.enabled ? `<button class="kv" style="background:none;border:0;width:100%;text-align:left;cursor:pointer" data-act="openVerify"><span>Doğrulama</span><b>${verifyLabel(u.selfie_status)}</b></button>` : ''}
        <button class="kv" style="background:none;border:0;width:100%;text-align:left;cursor:pointer" data-act="openGold">
          <span class="row" style="gap:8px;align-items:center"><span class="gold-star">${ico('star', 16)}</span>Atay Gold</span><b>${goldActive() ? 'Aktif' : 'Yükselt'}</b></button>
        <div class="kv"><span>Medeni durum</span><b>${u.marital === 'evli' ? 'Evli' : u.marital === 'bekar' ? 'Bekâr' : '-'}</b></div>
        <div class="kv"><span>Kartta göster</span>
          <button class="btn sm ${u.show_marital ? '' : 'off'}" data-act="toggleShowMarital">${u.show_marital ? 'Açık' : 'Kapalı'}</button></div>
        <div class="kv"><span>Ücretsiz mesaj hakkı</span><b>${S.config?.freeMessages ?? 10} / sohbet</b></div>
        <div class="kv"><span>Günlük ilk mesaj isteği</span><b>${S.config?.firstMessageLimit ?? 2}</b></div>
        <div class="kv"><span>Dil</span>
          <button class="btn sm" data-act="openLang">${langLabel()}</button></div>
        <div class="kv"><span>Dokunma sesleri</span>
          <button class="btn sm ${u.tap_sound === 0 ? 'off' : ''}" data-act="toggleSound">${u.tap_sound === 0 ? 'Kapalı' : 'Açık'}</button></div>
        ${S.config?.calls ? `<div class="kv"><span>Arama isteği al</span>
          <button class="btn sm ${u.allow_calls === false ? 'off' : ''}" data-act="toggleCalls">${u.allow_calls === false ? 'Kapalı' : 'Açık'}</button></div>` : ''}
        <div class="kv"><span>Bildirimler</span>
          <button class="btn sm ${notifyState() === 'on' ? '' : 'off'}" data-act="toggleNotify">${notifyState() === 'on' ? 'Açık' : 'Kapalı'}</button></div>
        ${notifyState() === 'unsupported' || (isIOS() && !isStandalone()) ? `<p class="tiny muted" style="padding:0 0 10px">${isIOS() && !isStandalone() ? 'iPhone\'da bildirim için siteyi Ana Ekrana ekle (Paylaş → Ana Ekrana Ekle) ve Atay\'ı oradan aç. Şimdilik yeni mesajlar uygulama içi rozette görünür.' : 'Bu tarayıcı sistem bildirimi vermiyor. Yeni mesaj ve eşleşmeler uygulama içi rozette görünür.'}</p>` : ''}
      </div>
      <div class="card stack" style="gap:0">
        <button class="kv" style="background:none;border:0;width:100%;text-align:left;cursor:pointer" data-act="openBlocked"><span>Engellenenler</span><span>›</span></button>
        <button class="kv" style="background:none;border:0;width:100%;text-align:left;cursor:pointer" data-act="openKvkk"><span>Verilerim ve KVKK</span><span>›</span></button>
        <a class="kv" style="text-decoration:none;color:inherit" href="${esc(S.config?.brand?.privacyUrl || '#')}" ${S.config?.brand?.privacyUrl ? 'target="_blank" rel="noreferrer"' : ''}><span>Gizlilik politikası</span><span>›</span></a>
        <a class="kv" style="text-decoration:none;color:inherit" href="${esc((S.config?.brand?.termsUrl || '/terms.html')) + (lang() === 'tr' ? '' : '?lang=' + lang())}" target="_blank" rel="noreferrer"><span>Kullanım koşulları</span><span>›</span></a>
        <div class="kv"><span>Koşullar sürümü</span><span class="tiny muted">${esc(u.terms_version || '-')}</span></div>
      </div>
      <div class="stack" style="gap:8px">
        <button class="btn ghost" data-act="logout">Çıkış yap</button>
        <button class="btn danger" data-act="deleteAccount">Hesabımı sil</button>
      </div>
      <p class="tiny muted center">Atay v1 · ${esc(S.config?.brand?.supportEmail || '')}</p>
    </div>`;
};

views.me.mount = () => ensureCatalog();

const verifyLabel = (status) => ({ approved: 'Doğrulandı', pending: 'İnceleniyor', rejected: 'Reddedildi' }[status] || 'Gerekli');

// Her documents: a selfie, an ID or licence, and a utility bill. Readable by her and by an admin
// only, deleted as soon as the decision is made. Nothing here is automated; a person decides.
actions.openVerify = async () => {
  let v;
  try { v = (await api('GET', '/api/me/verify')).verify; } catch (e) { return toast(msgOf(e)); }
  S.verifyDraft = S.verifyDraft || { holder: 'self', idNo: '' };
  const done = v.status === 'approved';
  // while the documents are with the admin there is nothing to change: the slots come back only
  // when she is approved (nothing to do) or rejected (fix and resend)
  const locked = done || v.status === 'pending';
  const holderOf = { self: 'Kendi adıma', anne: 'Annem adına', baba: 'Babam adına' };
  const slot = (kind, title, hint) => `
    <div class="stack" style="gap:8px">
      <div class="kv"><span>${title}</span><b>${v.has[kind] ? 'Yüklendi' : 'Yok'}</b></div>
      ${v.has[kind] ? `<img src="/api/me/verify/photo/${kind}?token=${encodeURIComponent(S.token || '')}" alt="" style="width:76px;height:76px;object-fit:cover;border-radius:10px" />` : ''}
      ${locked ? '' : `<div class="btn secondary"><span>${v.has[kind] ? 'Değiştir' : 'Yükle'}</span>
        <input type="file" class="file-overlay" accept="image/*" data-verify="${kind}" aria-label="${title}" /></div>`}
      <p class="tiny muted">${hint}</p>
    </div>`;
  const statusLine = done
    ? '<div class="banner" style="background:var(--accent-soft)">Doğrulandın. Aramalardan kazanabilirsin.</div>'
    : v.status === 'pending'
      ? '<div class="banner warn">Belgelerin inceleniyor. Onaylanınca aramalardan kazanmaya başlarsın.</div>'
      : v.status === 'rejected'
        ? `<div class="banner err"><span>Doğrulama reddedildi${v.reason ? ': ' + esc(v.reason) : ''}.</span> <span>Belgeleri yenileyip tekrar gönder.</span></div>`
        : '<div class="banner warn">Aramalardan kazanmak için doğrulama gerekli. Onaylanana kadar sohbet ve kafe rezervasyonu açık.</div>';
  const html = `<div class="stack">
    <h3>Doğrulama</h3>
    ${statusLine}
    <p class="tiny muted">Belgeleri yalnızca sen ve yönetici görebilir. Karar verilir verilmez belgeler silinir; karar ve tarihi kalır.</p>
    ${locked ? '' : `
      ${slot('selfie', 'Selfie', 'Yüzün net görünsün, tek kişi olsun.')}
      ${slot('id', 'Kimlik ya da ehliyet', 'İkisi de olur. Bilgiler okunur olsun.')}
      ${slot('bill', 'Fatura', 'Elektrik, su ya da internet faturası. İsim ve adres görünsün. Kendi adına olmak zorunda değil; anne ya da baba adına olabilir.')}
      <div class="field"><label>Fatura kimin adına?</label>
        <select data-verify-holder>
          ${['self', 'anne', 'baba'].map(k => `<option value="${k}" ${S.verifyDraft.holder === k ? 'selected' : ''}>${holderOf[k]}</option>`).join('')}
        </select></div>
      <div class="field"><label>Kimlik ya da ehliyet numarası</label>
        <input type="text" data-verify-idno value="${esc(S.verifyDraft.idNo || '')}" placeholder="11 haneli kimlik no ya da ehliyet no" /></div>
      <button class="btn" data-act="submitVerify">İncelemeye gönder</button>`}
    <button class="btn secondary" data-act="closeSheet">Kapat</button>
  </div>`;
  sheet(html, (root) => {
    root.querySelectorAll('input[data-verify]').forEach((inp) => {
      inp.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const kind = inp.dataset.verify;
        try {
          const dataUrl = await shrink(file, 1280, 0.82);
          await api('POST', '/api/me/verify/' + kind, { dataUrl });
          toast('Yüklendi.');
          actions.openVerify();
        } catch (err) { toast(msgOf(err)); }
      });
    });
    const holderSel = root.querySelector('[data-verify-holder]');
    if (holderSel) holderSel.addEventListener('change', () => { S.verifyDraft.holder = holderSel.value; });
    const idInput = root.querySelector('[data-verify-idno]');
    if (idInput) idInput.addEventListener('input', () => { S.verifyDraft.idNo = idInput.value; });
  });
};

actions.submitVerify = async (el) => {
  const root = el.closest('.sheet');
  const holder = root?.querySelector('[data-verify-holder]')?.value || 'self';
  const idNo = root?.querySelector('[data-verify-idno]')?.value || '';
  try {
    await api('POST', '/api/me/verify/submit', { bill_holder: holder, id_no: idNo });
    try { const me = await api('GET', '/api/me'); if (me.user) S.user = me.user; } catch {}
    closeSheet();
    toast('İncelemeye gönderildi.');
    render();
  } catch (e) { toast(msgOf(e)); }
};

actions.openEarnings = async () => {
  const money = (cent) => (cent / 100).toFixed(2).replace('.', ',');
  sheet(`<div class="stack"><h3>Kazançlarım</h3><p class="muted tiny">yükleniyor…</p></div>`);
  try {
    const e = await api('GET', '/api/me/earnings');
    sheet(`<div class="stack">
      <h3>Kazançlarım</h3>
      <div class="card stack" style="gap:0">
        <div class="kv"><span>Görüntülü arama · %${e.share_percent}</span><b>${money(e.video_cent)} altın</b></div>
        <div class="kv"><span>Hediye · %${e.gift_share_percent}</span><b>${money(e.gift_cent)} altın</b></div>
        <div class="kv"><span>Toplam</span><b>${money(e.total_cent)} altın</b></div>
        <div class="kv"><span>Bu hafta</span><b>${money(e.week_cent)} altın</b></div>
        <div class="kv"><span>Bu ay</span><b>${money(e.month_cent)} altın</b></div>
      </div>
      <p class="tiny muted">${e.total_cent ? 'Kuruşlar biriktikçe altına eklenir.' : 'Henüz arama kazancın yok.'}</p>
      <p class="tiny muted">Kazanç görüntülü aramadan ve hediyelerden gelir; sesli aramada pay yok.</p>
      <p class="tiny muted">Kazançların aylık olarak aktarılır.</p>
      <button class="btn secondary" data-act="closeSheet">Kapat</button>
    </div>`);
  } catch (err) { closeSheet(); toast(msgOf(err)); }
};

actions.toggleCardMarital = (el) => {
  S.pending = S.pending || {};
  const cur = S.pending.show_marital ?? (S.user?.show_marital ? 1 : 0);
  S.pending.show_marital = cur ? 0 : 1;
  const on = !!S.pending.show_marital;
  el?.setAttribute('aria-pressed', String(on));
  if (el) { el.textContent = on ? 'Açık' : 'Kapalı'; el.classList.toggle('ghost', !on); }
};

actions.toggleShowMarital = async () => {
  const next = S.user?.show_marital ? 0 : 1;
  try {
    const r = await api('PATCH', '/api/me', { show_marital: next });
    S.user = r.user; render();
  } catch (e) { toast(msgOf(e)); }
};

actions.toggleSound = async () => {
  const next = S.user?.tap_sound === 0 ? 1 : 0;
  try {
    const r = await api('PATCH', '/api/me', { tap_sound: next });
    S.user = r.user;
    render();
    if (next) tapFeedback(); // let him hear it the moment he switches it on
  } catch (e) { toast(msgOf(e)); }
};
actions.editProfile = () => { S.setupStep = 1; go('setup'); };
actions.toggleCalls = async () => {
  try {
    const next = S.user.allow_calls === false;
    const r = await api('PATCH', '/api/me/call-settings', { allow_calls: next });
    S.user.allow_calls = r.allow_calls;
    render();
    toast(r.allow_calls ? 'Aramalar açık.' : 'Aramalar kapalı. Seni kimse arayamaz.');
  } catch (e) { toast(msgOf(e)); }
};
actions.deleteAccount = () => {
  sheet(`
    <div class="grab"></div>
    <h2>Hesabını sil</h2>
    <p class="muted">Profilin, fotoğrafların, sohbetlerin ve altının silinir. Bu işlem geri alınamaz.</p>
    <button class="btn danger" data-act="confirmDelete">Evet, hesabımı sil</button>
    <button class="btn ghost" data-act="closeSheet">Vazgeç</button>`);
};
actions.confirmDelete = async () => {
  try { await api('DELETE', '/api/me'); S.token = ''; store.removeItem('atay_token'); S.user = null; closeSheet(); go('auth'); toast('Hesabın silindi.'); }
  catch (e) { toast(msgOf(e)); }
};

actions.openKvkk = () => {
  const k = S.config?.kvkk || {};
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Verilerim ve KVKK</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">✕</button></div>
    <p class="muted">${esc((lang() !== 'tr' && k.summary_i18n?.[lang()]) || k.summary || '')}</p>
    <div class="kv"><span>Koşullar sürümü</span><b>${esc(k.version || '')}</b></div>
    <button class="btn danger" data-act="deleteAccount">Hesabımı ve verilerimi sil</button>
    <button class="btn ghost" data-act="closeSheet">Kapat</button>`);
};

actions.openBlocked = async () => {
  try {
    const r = await api('GET', '/api/blocks');
    sheet(`
      <div class="grab"></div>
      <div class="sheet-head"><h2>Engellenenler</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">✕</button></div>
      ${r.blocked.length ? `<div class="list">${r.blocked.map(b => `<div class="item" style="cursor:default"><span class="avatar">${b.photos?.[0] ? `<img class="avatar" src="${esc(b.photos[0])}" alt="" />` : ico('coffee', 22)}</span><span class="body"><span class="name">${esc(b.name || '')}</span></span><button class="btn sm ghost" data-act="unblock" data-id="${esc(b.id)}">Kaldır</button></div>`).join('')}</div>`
        : '<p class="muted">Engellediğin kimse yok.</p>'}`);
  } catch (e) { toast(msgOf(e)); }
};
actions.unblock = async (el) => {
  try { await api('DELETE', `/api/blocks/${el.dataset.id}`); toast('Engel kaldırıldı.'); actions.openBlocked(); }
  catch (e) { toast(msgOf(e)); }
};

// --- chat menu: report and block ---
const REPORT_REASONS = [['taciz', 'Taciz veya rahatsız etme'], ['uygunsuz', 'Uygunsuz fotoğraf veya içerik'], ['sahte', 'Sahte profil / dolandırıcılık'], ['reşit_değil', '18 yaşından küçük olduğunu düşünüyorum'], ['spam', 'Reklam veya spam'], ['diğer', 'Diğer']];

// --- cafe booking ----------------------------------------------------------
function bookingWaitSheet(b, mins) {
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Onay bekleniyor</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">${ico('x', 16)}</button></div>
    <div class="card stack" style="gap:6px;text-align:center">
      <div class="tiny muted">${esc(b.place_name || '')}${b.place_district ? ' · ' + esc(b.place_district) : ''}</div>
      <div class="tiny">${new Date(b.at).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</div>
      <div class="tiny">${b.coins} altın emanette</div>
    </div>
    <p class="tiny muted">Karşı taraf kabul edince rezervasyon kodu ikinizde de görünecek. Süre dolarsa rezervasyon iptal olur ve altın iade edilir.</p>
    <button class="btn secondary" data-act="closeSheet">Tamam</button>`);
}

function bookingRequestSheet(b) {
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Kafe buluşması isteği</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">${ico('x', 16)}</button></div>
    <div class="card stack" style="gap:6px;text-align:center">
      <div class="coins">${esc(b.place_name || '')}</div>
      <div class="tiny muted">${esc(b.place_district || '')}</div>
      <div class="tiny">${new Date(b.at).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</div>
    </div>
    <button class="btn" data-act="acceptBooking" data-id="${esc(b.id)}">Kabul et</button>
    <button class="btn ghost" data-act="declineBooking" data-id="${esc(b.id)}">Reddet</button>
    <p class="tiny muted">Kabul edince kod ikinizde de görünür ve aramalar açılır. Reddedersen altın ona iade edilir.</p>`);
}

// the same request as a card in the chat, so it is not lost when the sheet was missed
function bookingBar() {
  const b = S.booking;
  if (!b || b.status !== 'pending') return '';
  const mine = b.created_by === S.user?.id;
  return `<div class="card stack" style="gap:8px;margin:12px 16px 0">
    <div class="tiny muted">${mine ? 'Onay bekleniyor' : 'Kafe buluşması isteği'}</div>
    <div><b dir="auto">${esc(b.place_name || '')}</b><div class="tiny muted">${new Date(b.at).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · ${b.coins} altın</div></div>
    ${mine ? '<div class="tiny muted">Kabul edilince kod ikinizde de görünecek.</div>'
      : `<div class="row" style="gap:8px"><button class="btn sm" data-act="acceptBooking" data-id="${esc(b.id)}">Kabul et</button>
         <button class="btn sm ghost" data-act="declineBooking" data-id="${esc(b.id)}">Reddet</button></div>`}
  </div>`;
}

actions.acceptBooking = async (el) => {
  try {
    const r = await api('POST', `/api/bookings/${el.dataset.id}/accept`, {});
    S.booking = r.booking; render(); bookingCodeSheet(r.booking);
  } catch (e) { toast(msgOf(e)); refreshBooking(); }
};
actions.declineBooking = async (el) => {
  try {
    const r = await api('POST', `/api/bookings/${el.dataset.id}/decline`, {});
    S.booking = r.booking; render(); closeSheet(); toast('Rezervasyon reddedildi, altın iade edildi.');
  } catch (e) { toast(msgOf(e)); refreshBooking(); }
};
async function refreshBooking() {
  if (!S.match) return;
  try {
    const r = await api('GET', `/api/matches/${S.match.id}/booking`);
    S.booking = r.booking || null;
    if (S.view.name === 'chat') render();
  } catch {}
}

function bookingCodeSheet(b) {
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Rezervasyon hazır</h2><span class="icon-btn" style="cursor:default">${ico('check', 18)}</span></div>
    <div class="card stack" style="gap:6px;text-align:center">
      <div class="tiny muted">${esc(b.place_name || '')}${b.place_district ? ' · ' + esc(b.place_district) : ''}</div>
      <div style="font-size:30px;font-weight:800;letter-spacing:.16em">${esc(b.code)}</div>
      <div class="tiny muted">${new Date(b.at).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</div>
      <div class="tiny">${b.coins} altın (kişi başı 200)</div>
    </div>
    <p class="tiny muted">Kod, ikiniz arasındaki randevunun teyidi; saklayın. Altın rezervasyon için alındı; buluşmaya gidilmezse ya da başka yere gidilirse iade edilmez.</p>
    <button class="btn secondary" data-act="closeSheet">Tamam</button>`);
}

// The cafe list is grouped by city: the account's city first when we have places there.
const CITY_NAMES = ['İstanbul', 'Ankara', 'İzmir', 'Antalya'];
function cityLabel(c) { return CITY_NAMES.includes(c) ? c : c; }

actions.followupAnswer = async (verdict) => {
  const f = S.match?.followup;
  if (!f) return;
  const note = document.getElementById('followupNote')?.value || '';
  try {
    await api('POST', `/api/bookings/${f.booking_id}/feedback`, { verdict, note });
    const r = await api('GET', `/api/matches/${S.match.id}`);
    S.match = r.match;
    toast('Yanıtın kaydedildi.');
    render();
  } catch (e) { toast(e.message === 'already_answered' ? 'Yanıtını zaten verdin.' : msgOf(e)); }
};
actions.followupGood = () => actions.followupAnswer('good');
actions.followupBad = () => actions.followupAnswer('bad');
actions.secondMeeting = (el) => {
  const f = S.match?.followup;
  if (!f) return;
  S.secondOf = f.booking_id;
  actions.pickPlace({ dataset: { id: el.dataset.place } });
};

actions.openBooking = async (city) => {
  if (!S.match) return toast('Önce bir sohbet aç.');
  if (typeof city !== 'string') city = '';
  try {
    const cur = await api('GET', `/api/matches/${S.match.id}/booking`);
    if (cur.booking) {
      const b = cur.booking;
      if (b.status === 'confirmed') return bookingCodeSheet(b);
      if (b.status === 'pending') return b.created_by === S.user?.id ? bookingWaitSheet(b, cur.accept_minutes ?? 60) : bookingRequestSheet(b);
      // cancelled or expired: a fresh booking is allowed, the coins are back
    }
    const r = await api('GET', '/api/places' + (city ? `?city=${encodeURIComponent(city)}` : ''));
    S.places = r.places || [];
    const per = r.coins_per_person || 0, total = per * 2, bal = S.user?.coins ?? 0, short = Math.max(0, total - bal);
    S.bookingTotals = { per, total, bal, short };
    sheet(`
      <div class="grab"></div>
      <div class="sheet-head"><h2>Kafe buluşması</h2><span class="coin-chip">${coinImg(15)} ${bal}</span></div>
      <p class="muted">Yer seç, saatini belirle. Rezervasyon kişi başı ${per} altın; toplam ${total} altın şimdi düşer.</p>
      ${short ? `<p class="note-warn"><b>${short} altın eksik · rezervasyon ${total} altın</b></p>
      <button class="btn sm" type="button" data-act="openPacks" style="width:auto">Altın al</button>` : ''}
      <div class="row" style="gap:8px;flex-wrap:wrap">
        ${(r.cities || []).map(c => `<button class="btn sm ${c.city === r.city ? '' : 'ghost'}" data-act="pickCity" data-city="${esc(c.city)}">${esc(cityLabel(c.city))}</button>`).join('')}
      </div>
      <div class="stack">
        ${S.places.map(pl => `<div class="pack place-row">
          <button class="place-main" type="button" data-act="pickPlace" data-id="${esc(pl.id)}">
            <span class="place-text"><span class="coins">${esc(pl.name)}</span><span class="tiny muted">${esc(pl.district || '')}</span></span>
            <span class="price-g">${per} ${ico('star', 12)}</span>
          </button>
          ${pl.maps_url ? `<button class="map-pin" type="button" data-act="openMaps" data-url="${esc(pl.maps_url)}" aria-label="Yol tarifi">${ico('pin', 15)}</button>` : ''}
        </div>`).join('') || '<p class="muted">Bu şehirde kafe yok.</p>'}
      </div>`);
  } catch (e) { toast(msgOf(e)); }
};

// the whole café row is the tap target, so the coin pill opens the booking too;
// the pin is its own button because a link cannot live inside a button
actions.openMaps = (el) => {
  const url = el?.dataset?.url;
  if (!url) return toast('Yer bulunamadı, listeyi yenile.');
  window.open(url, '_blank', 'noopener');
};
actions.openPacks = () => {
  const t = S.bookingTotals || {};
  paywall('Yeterli altının yok', t.short ? `${t.short} altın eksik · rezervasyon ${t.total} altın` : 'Altın paketi seç.');
};

actions.pickCity = (el) => actions.openBooking(el.dataset.city);

actions.pickPlace = async (el) => {
  const id = el.dataset.id;
  try {
    const r = await api('GET', '/api/places');
    const place = (S.places || []).find(p => p.id === id) || (r.places || []).find(p => p.id === id);
    if (!place) return toast('Yer bulunamadı, listeyi yenile.');
    const per = r.coins_per_person || 0, total = per * 2, bal = S.user?.coins ?? 0, short = Math.max(0, total - bal);
    S.bookingTotals = { per, total, bal, short };
    const t = new Date(Date.now() + 864e5); t.setHours(19, 0, 0, 0);
    const iso = new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    sheet(`
      <div class="grab"></div>
      <div class="sheet-head"><h2>${esc(place.name)}</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">${ico('x', 16)}</button></div>
      <p class="muted">${esc(place.city || '')}${place.district ? ' · ' + esc(place.district) : ''}</p>
      ${place.maps_url ? `<a class="tiny" style="color:var(--brand-text);text-decoration:none" href="${esc(place.maps_url)}" target="_blank" rel="noreferrer">${ico('pin', 12)} Yol tarifi</a>` : ''}
      <form class="stack" data-form="booking">
        <input type="hidden" name="placeId" value="${esc(place.id)}" />
        <div class="field"><label for="bkAt">Tarih ve saat</label><input id="bkAt" name="at" type="datetime-local" value="${iso}" required /></div>
        <div class="kv"><span>Kişi başı</span><b>${per} altın</b></div>
        <div class="kv"><span>Toplam (2 kişi)</span><b>${total} altın</b></div>
        <div class="kv"><span>Bakiyen</span><b>${bal} altın</b></div>
        ${short ? `<p class="note-warn"><b>${short} altın eksik · rezervasyon ${total} altın</b></p>` : ''}
        <p class="tiny muted">Altın rezervasyon için alınır, içecek bedeli değildir. Buluşmaya gidilmezse, başka yere gidilirse ya da taraflardan biri rezervasyonu iptal ederse iade edilmez; yalnızca sistem rezervasyonu oluşturamazsa veya Atay iptal ederse geri döner.</p>
        <p class="tiny muted"><b>${total} altın</b> senin bakiyenden düşer; karşı tarafa ücret yansımaz.</p>
        ${short ? `<button class="btn" type="button" data-act="openPacks">Altın al</button>`
                : `<button class="btn" type="submit">Rezervasyonu tamamla</button>`}
      </form>`);
  } catch (e) { toast(msgOf(e)); }
};

actions['form:booking'] = async (form) => {
  if (!S.match) return;
  try {
    const at = new Date(form.at.value).toISOString();
    const r = await api('POST', `/api/matches/${S.match.id}/bookings`, { placeId: form.placeId.value, at, ...(S.secondOf ? { secondOf: S.secondOf } : {}) });
    S.secondOf = null;
    S.user.coins = r.coins;
    S.booking = r.booking || { id: r.booking?.id };
    if (r.booking?.status === 'pending') bookingWaitSheet(r.booking, 60); else bookingCodeSheet(r.booking);
    render();
  } catch (e) {
    if (e.message === 'not_enough_coins') {
      const need = Number(e.data?.needed || (S.bookingTotals?.total ?? 400));
      const have = S.user?.coins ?? 0;
      return paywall('Yeterli altının yok', `${Math.max(0, need - have)} altın eksik · rezervasyon ${need} altın`);
    }
    if (e.message === 'booking_exists') return toast('Bu sohbette zaten bir rezervasyon var.');
    toast(msgOf(e));
  }
};

actions.chatMenu = () => {
  const m = S.match;
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>${esc(m.user?.name || '')}</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">✕</button></div>
    <button class="btn" data-act="openBooking">Kafe buluşması · rezervasyon</button>
    <button class="btn secondary" data-act="reportUser">Şikayet et</button>
    <button class="btn danger" data-act="blockUser">Engelle ve sohbeti kapat</button>
    <p class="tiny muted">Şikayetler yönetim ekibine düşer. Engellediğinde karşı taraf seni göremez.</p>`);
};
actions.reportUser = () => {
  sheet(`
    <div class="grab"></div>
    <div class="sheet-head"><h2>Şikayet et</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">✕</button></div>
    <form class="stack" data-form="report">
      <div class="stack" style="gap:8px">
        ${REPORT_REASONS.map(([v, l], i) => `<label class="check"><input type="radio" name="reason" value="${v}" ${i === 0 ? 'checked' : ''} /> <span>${l}</span></label>`).join('')}
      </div>
      <textarea name="note" maxlength="500" placeholder="Kısaca ne oldu? (isteğe bağlı)"></textarea>
      <button class="btn danger" type="submit">Şikayeti gönder</button>
    </form>`);
};
actions['form:report'] = async (form) => {
  try {
    await api('POST', '/api/reports', { target: S.match.user.id, reason: form.reason.value, note: form.note.value });
    closeSheet(); toast('Şikayetin alındı. Ekibimiz inceleyecek.');
  } catch (e) { toast(msgOf(e)); }
};
actions.blockUser = async () => {
  try {
    await api('POST', '/api/blocks', { target: S.match.user.id });
    closeSheet(); toast('Kullanıcı engellendi.'); S.match = null; go('matches');
  } catch (e) { toast(msgOf(e)); }
};

// --- mount ---
export function mountAtay(root, opts = {}) {
  $app = root;
  $sheet = root.querySelector('#sheet-root') || document.getElementById('sheet-root');
  $toast = root.querySelector('#toast-root') || document.getElementById('toast-root');
  if (opts.skin) S.skin = opts.skin;
  document.documentElement.dataset.skin = S.skin;
  installSwipe();
  boot();
}

async function boot() {
  try { S.config = await api('GET', '/api/config'); } catch { S.config = { brand: { name: 'Atay' }, freeMessages: 10 }; }
  if (!S.token) return go('auth');
  try {
    const r = await api('GET', '/api/me');
    S.user = r.user;
    if (S.user.lang) setLang(S.user.lang, { persist: false });
    try { const cs = await api('GET', '/api/me/call-settings'); S.user.allow_calls = cs.allow_calls; } catch {}
    if (!S.user.age18 || !S.user.terms_accepted_at) return go('consent');
    if (!S.user.profile_done) { S.setupStep = 1; return go('setup'); }
    // the theme is part of the account, so it must be on before the first screen paints
    await ensureCatalog();
    await loadDeck();
    go('discover');
    loadMatches();
    connectStream();
    registerSW().then(syncPush).catch(() => {});
    try {
      const wanted = new URLSearchParams(location.search).get('chat');
      if (wanted) { history.replaceState(null, '', location.pathname); openChat({ dataset: { id: wanted } }); }
    } catch {}
  } catch (e) {
    if (e.status === 401 || e.status === 403) { S.token = ''; store.removeItem('atay_token'); return go('auth'); }
    go('auth');
  }
}

if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type === 'open-chat' && d.matchId) openChat({ dataset: { id: d.matchId } });
  });
}

// auto-mount on the plain web build (index.html provides #app)
if (typeof document !== 'undefined') {
  const el = document.getElementById('app');
  if (el) mountAtay(el);
}

// ===== calls (WebRTC, signalled through the existing server) =====
const CALL = { pc: null, local: null, remote: null, call: null, timer: null, ping: null, started: 0, freeLeft: 0, muted: false, camOff: false, rec: null, recChunks: [], recTranscript: '', sr: null };

const callLabels = {
  locked: 'Arama için biraz daha sohbet gerekiyor',
  calls_off: 'Karşı taraf aramaları kapatmış',
  calls_off_self: 'Aramaları kapatmışsın',
  request_pending: 'İstek kabul edilmeden arama olmaz',
  chat_closed: 'Bu sohbet kapalı',
  blocked: 'Bu kişiyle arama yapılamaz',
  already_in_call: 'Zaten bir aramadasın',
  needs_booking: 'Arama için önce kafe buluşması gerekiyor',
  unavailable: 'Kullanıcı şu anda uygun değil',
};

function callOverlay(html) {
  let el = document.getElementById('call-layer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'call-layer';
    document.body.appendChild(el);
  }
  el.innerHTML = html;
  return el;
}
function closeCallOverlay() {
  const el = document.getElementById('call-layer');
  if (el) el.remove();
}

async function startCall(kind) {
  if (!S.match) return;
  // iOS only grants the microphone and camera while the tap is still fresh, so ask for them
  // before any network round trip. Everything else happens after the stream is in hand.
  let pre = null;
  try {
    pre = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' ? { facingMode: 'user' } : false });
  } catch (e) {
    const why = (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'))
      ? 'Kamera ve mikrofon bu tarayıcıda engelli. Sayfayı Safari veya Chrome ile aç.'
      : 'Kamera veya mikrofon açılamadı.';
    return toast(why);
  }
  try {
    const st = await api('GET', `/api/matches/${S.match.id}/call-status`);
    if (!st.can_call) { pre.getTracks().forEach(t => t.stop()); return toast(callLabels[st.reason] || 'Şu an arama başlatılamaz.'); }
    const r = await api('POST', `/api/matches/${S.match.id}/calls`, { kind });
    CALL.call = r.call;
    CALL.started = Date.now();
    CALL.freeLeft = r.call.free_seconds;
    renderCall('outgoing');
    await setupPeer(true, pre);
    const offer = await CALL.pc.createOffer();
    await CALL.pc.setLocalDescription(offer);
    await api('POST', `/api/calls/${CALL.call.id}/signal`, { type: 'offer', payload: { sdp: CALL.pc.localDescription } });
  } catch (e) {
    if (pre) { try { pre.getTracks().forEach(t => t.stop()); } catch {} }
    if (e.message === 'already_in_call') return toast(callLabels.already_in_call);
    if (e.message === 'not_enough_coins') {
      const need = Number(e.data?.needed || 0), have = S.user?.coins ?? 0;
      return paywall('Yeterli altının yok', `${Math.max(0, need - have)} altın eksik`);
    }
    toast(callLabels[e.message] || 'Arama başlatılamadı.');
    cleanupCall();
  }
}
// every screen reads the rate from the server's call-status, so the numbers cannot drift
actions.askCall = async (kind) => {
  if (!S.match) return;
  try {
    const st = await api('GET', `/api/matches/${S.match.id}/call-status`);
    if (!st.can_call) return toast(callLabels[st.reason] || 'Şu an arama başlatılamaz.');
    const rate = kind === 'video' ? st.video_coins_per_minute : st.coins_per_minute;
    const free = kind === 'video' ? st.free_seconds_video : st.free_seconds;
    const coins = S.user?.coins ?? 0;
    const short = Math.max(0, rate - coins);
    sheet(`
      <div class="grab"></div>
      <div class="sheet-head"><h2>${kind === 'video' ? 'Görüntülü arama' : 'Sesli arama'}</h2><button class="icon-btn" data-act="closeSheet" aria-label="Kapat">${ico('x', 16)}</button></div>
      <div class="kv"><span>Dakikası</span><b>${rate} altın</b></div>
      ${free ? `<div class="kv"><span>Ücretsiz</span><b>${free} saniye</b></div>` : ''}
      <div class="kv"><span>Bakiyen</span><b>${coins} altın</b></div>
      ${short ? `<p class="note-warn"><b>${short} altın eksik</b></p>
      <button class="btn" type="button" data-act="openPacks">Altın al</button>`
      : `<button class="btn" type="button" data-act="confirmCall" data-kind="${kind}">Ara</button>`}
      <p class="tiny muted">Yalnızca arayan öder; bakiye yetmezse arama kesilir.</p>`);
  } catch (e) { toast(msgOf(e)); }
};
actions.confirmCall = (el) => { closeSheet(); startCall(el.dataset.kind === 'video' ? 'video' : 'audio'); };
actions.startAudio = () => actions.askCall('audio');
actions.startVideo = () => actions.askCall('video');

async function setupPeer(initiator, granted = null) {
  const ice = S.config?.iceServers || [{ urls: ['stun:stun.l.google.com:19302'] }];
  CALL.pc = new RTCPeerConnection({ iceServers: ice });
  CALL.pc.onicecandidate = (e) => {
    if (e.candidate && CALL.call) {
      api('POST', `/api/calls/${CALL.call.id}/signal`, { type: 'ice', payload: { candidate: e.candidate } }).catch(() => {});
    }
  };
  CALL.pc.ontrack = (e) => {
    CALL.remote = e.streams[0];
    const v = document.getElementById('remoteVideo');
    if (v) { v.srcObject = CALL.remote; v.play().catch(() => {}); }
  };
  const kind = CALL.call?.kind === 'video' ? 'video' : 'audio';
  try {
    CALL.local = granted || await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' ? { facingMode: 'user' } : false });
  } catch (e) {
    // an in-app browser or a denied permission: say it and end the call instead of a black screen
    const why = (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'))
      ? 'Kamera ve mikrofon bu tarayıcıda engelli. Sayfayı Safari veya Chrome ile aç.'
      : 'Kamera veya mikrofon açılamadı.';
    toast(why);
    try { await api('POST', `/api/calls/${CALL.call.id}/end`, { reason: 'network' }); } catch {}
    cleanupCall();
    throw e;
  }
  for (const t of CALL.local.getTracks()) CALL.pc.addTrack(t, CALL.local);
  const lv = document.getElementById('localVideo');
  if (lv) { lv.srcObject = CALL.local; lv.play().catch(() => {}); }
  // a stream with no frames is the in-app browser again: no picture will ever arrive
  setTimeout(() => {
    const v = document.getElementById('localVideo');
    if (v && v.srcObject && v.videoWidth === 0) toast('Kamera görüntüsü gelmiyor. Sayfayı Safari veya Chrome ile aç.');
  }, 4000);
  if (initiator) return;
}

async function handleSignal(data) {
  if (!CALL.pc) return;
  if (data.type === 'offer') {
    await CALL.pc.setRemoteDescription(new RTCSessionDescription(data.payload.sdp));
    const answer = await CALL.pc.createAnswer();
    await CALL.pc.setLocalDescription(answer);
    await api('POST', `/api/calls/${CALL.call.id}/signal`, { type: 'answer', payload: { sdp: CALL.pc.localDescription } });
  } else if (data.type === 'answer') {
    await CALL.pc.setRemoteDescription(new RTCSessionDescription(data.payload.sdp));
  } else if (data.type === 'ice' && data.payload?.candidate) {
    try { await CALL.pc.addIceCandidate(new RTCIceCandidate(data.payload.candidate)); } catch {}
  }
}

function renderCall(state) {
  const c = CALL.call || {};
  const other = S.match?.user || {};
  const avatar = other.photos?.[0] ? `<img src="${esc(other.photos[0])}" alt="" />` : '';
  const isVideo = c.kind === 'video';
  if (state === 'incoming') {
    callOverlay(`
      <div class="call-screen">
        <div class="call-top"><div class="call-avatar">${avatar}</div>
          <h2>${esc(other.name || '')}</h2>
          <p class="muted">${esc(other.name || '')} seni arıyor · ${c.kind === 'video' ? 'görüntülü' : 'sesli'}</p></div>
        <div class="call-actions">
          <button class="call-btn decline" data-act="declineCall">${ico('x', 24)}</button>
          <button class="call-btn accept" data-act="acceptCall">${ico('check', 24)}</button>
        </div>
        <p class="tiny muted center">${c.free_seconds ? `${c.free_seconds} saniye ücretsiz, sonrası` : 'Ücretli:'} ${c.coins_per_minute ?? ''} altın/dk</p>
      </div>`);
    return;
  }
  if (state === 'outgoing') {
    callOverlay(`
      <div class="call-screen">
        <div class="call-top"><div class="call-avatar">${avatar}</div>
          <h2>${esc(other.name || '')}</h2><p class="muted">Arama isteği gönderildi…</p></div>
        <div class="call-actions"><button class="call-btn decline" data-act="endCall">${ico('x', 24)}</button></div>
      </div>`);
    return;
  }
  if (state === 'active') {
    callOverlay(`
      <div class="call-screen ${isVideo ? 'video' : ''}">
        ${isVideo ? `<video id="remoteVideo" autoplay playsinline></video><video id="localVideo" autoplay playsinline muted></video>` : `<div class="call-top"><div class="call-avatar">${avatar}</div><h2>${esc(other.name || '')}</h2></div>`}
        <div class="call-info"><span id="callTimer">00:00</span>${CALL.call?.caller === false ? '' : '<span id="callCost" class="tiny"></span>'}</div>
        ${CALL.call?.caller === false ? `<p class="tiny center" id="callEarn" style="color:var(--gold-lo);font-weight:700"></p>` : ''}
        <p class="tiny muted center" id="callRecNotice">Bu arama kontrol için kaydedilir; kayıt inceleme sonrası silinir.</p>
        <div class="call-actions">
          <button class="call-btn small ${CALL.muted ? 'on' : ''}" data-act="toggleMute">${ico(CALL.muted ? 'micOff' : 'mic', 22)}</button>
          ${isVideo ? `<button class="call-btn small ${CALL.camOff ? 'on' : ''}" data-act="toggleCam">${ico(CALL.camOff ? 'videoOff' : 'video', 22)}</button>` : ''}
          <button class="call-btn decline" data-act="endCall">✕</button>
          <button class="call-btn small" data-act="openCallGifts">${ico('gift', 22)}</button>
          <button class="call-btn small" data-act="reportCall">${ico('flag', 22)}</button>
          <button class="call-btn small" data-act="blockCall">${ico('block', 22)}</button>
        </div>
      </div>`);
    if (CALL.local) { const lv = document.getElementById('localVideo'); if (lv) { lv.srcObject = CALL.local; lv.play().catch(() => {}); } }
    if (CALL.remote) { const rv = document.getElementById('remoteVideo'); if (rv) { rv.srcObject = CALL.remote; rv.play().catch(() => {}); } }
    tickCall();
    startCallRecorder();
    return;
  }
  if (state === 'ended') {
    const reasons = {
      coins_exhausted: 'Altının bitti, arama sonlandı.',
      declined: 'Şu an müsait değil.',
      expired: 'Şu an müsait değil.',
      unavailable: 'Şu an müsait değil.',
      no_answer: 'Cevap verilmedi.',
      reported: 'Şikayet üzerine arama kapatıldı.',
      blocked: 'Kullanıcı engellendi, arama kapandı.',
      network: 'Bağlantı koptu.',
      hangup: 'Arama sona erdi.',
    };
    callOverlay(`
      <div class="call-screen">
        <div class="call-top"><h2>${esc(reasons[c.ended_reason] || 'Arama sona erdi.')}</h2>
        <p class="muted">${c.coins_charged ? `${c.coins_charged} altın harcandı` : ''}</p></div>
        <div class="call-actions">
          ${c.ended_reason === 'coins_exhausted' ? '<button class="btn" data-act="openStore">Altın al</button>' : ''}
          <button class="btn secondary" data-act="closeCall">Kapat</button>
        </div>
      </div>`);
  }
}

// The free seconds of a call are recorded on this device, checked on the server when the
// call ends, and deleted there unless the check finds a violation. The terms explain it.
function startCallRecorder() {
  if (CALL.rec || !CALL.local) return;
  CALL.recChunks = []; CALL.recTranscript = '';
  try {
    if (!window.MediaRecorder) return;
    const stream = new MediaStream(CALL.local.getAudioTracks());
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    const mime = types.find((t) => window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    CALL.rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    CALL.rec.ondataavailable = (e) => { if (e.data && e.data.size) CALL.recChunks.push(e.data); };
    CALL.rec.start(1000);
  } catch { CALL.rec = null; }
  // Where the browser has its own speech engine the transcript comes free from the device.
  try {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    CALL.sr = new SR();
    CALL.sr.lang = locale(); CALL.sr.continuous = true; CALL.sr.interimResults = false;
    CALL.sr.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) CALL.recTranscript += ' ' + e.results[i][0].transcript;
    };
    CALL.sr.onerror = () => {};
    CALL.sr.start();
  } catch {}
}

function finishRecording(callId) {
  if (CALL.sr) { try { CALL.sr.stop(); } catch {} CALL.sr = null; }
  const rec = CALL.rec;
  CALL.rec = null;
  if (!rec || !callId) { CALL.recChunks = []; CALL.recTranscript = ''; return; }
  const post = () => {
    const chunks = CALL.recChunks || [];
    CALL.recChunks = [];
    const transcript = (CALL.recTranscript || '').trim().slice(0, 4000);
    CALL.recTranscript = '';
    let blob;
    try { blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' }); } catch { return; }
    if (!blob.size && !transcript) return;
    const fr = new FileReader();
    fr.onload = () => {
      const b64 = String(fr.result).split(',')[1] || '';
      api('POST', `/api/calls/${callId}/recording`, { audio: b64, mime: blob.type || 'audio/webm', transcript, seconds: Math.round((Date.now() - CALL.started) / 1000) }).catch(() => {});
    };
    fr.readAsDataURL(blob);
  };
  if (rec.state === 'inactive') return post();
  rec.onstop = post;
  try { rec.stop(); } catch { post(); }
}

function tickCall() {
  clearInterval(CALL.timer);
  CALL.timer = setInterval(() => {
    const el = document.getElementById('callTimer');
    const cost = document.getElementById('callCost');
    if (!el) return;
    const secs = Math.floor((Date.now() - CALL.started) / 1000);
    el.textContent = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
    if (cost) {
      const freeLeft = Math.max(0, CALL.freeLeft - secs);
      const rate = CALL.call?.coins_per_minute ?? '';
      cost.textContent = (freeLeft > 0 ? `ücretsiz ${freeLeft}s` : `${Math.floor(Math.max(0, secs - CALL.freeLeft) / 60) + 1}. ücretli dakika`) + (rate ? ` · ${rate} altın/dk` : '');
    }
    // the receiver has no price line: she sees what the call is earning her instead
    const earn = document.getElementById('callEarn');
    if (earn) {
      // while the earning programme is off she sees no earnings anywhere, not even here
      if (!S.config?.earnings?.enabled) earn.textContent = '';
      else earn.textContent = CALL.call?.kind === 'audio'
        ? 'Sesli aramada kazanç yok.'
        : `Kazancın: ${((CALL.call?.earned_cent || 0) / 100).toFixed(2).replace('.', ',')} altın`;
    }
  }, 1000);
  clearInterval(CALL.ping);
  CALL.ping = setInterval(async () => {
    if (!CALL.call) return;
    try {
      const r = await api('POST', `/api/calls/${CALL.call.id}/ping`);
      CALL.call = r.call;
      if (S.user) S.user.coins = r.call.coins;
      if (r.call.status !== 'active') onCallEnded({ reason: r.call.ended_reason, call: r.call });
    } catch {}
  }, 15000);
}

function onCallEnded(data) {
  finishRecording(data.call?.id || CALL.call?.id);
  clearInterval(CALL.timer);
  clearInterval(CALL.ping);
  if (data.call) CALL.call = data.call;
  else if (CALL.call) CALL.call = { ...CALL.call, ended_reason: data.reason, status: 'ended' };
  if (CALL.pc) { try { CALL.pc.close(); } catch {} CALL.pc = null; }
  if (CALL.local) { CALL.local.getTracks().forEach(t => t.stop()); CALL.local = null; }
  renderCall('ended');
  loadMatches();
}

function cleanupCall() {
  finishRecording(CALL.call?.id);
  clearInterval(CALL.timer); clearInterval(CALL.ping);
  if (CALL.pc) { try { CALL.pc.close(); } catch {} CALL.pc = null; }
  if (CALL.local) { CALL.local.getTracks().forEach(t => t.stop()); CALL.local = null; }
  CALL.call = null;
  closeCallOverlay();
}

actions.closeCall = () => { cleanupCall(); if (S.view.name === 'chat') openChat({ dataset: { id: S.view.id } }); };
actions.endCall = async () => {
  if (CALL.call) { try { await api('POST', `/api/calls/${CALL.call.id}/end`, { reason: 'hangup' }); } catch {} }
  cleanupCall();
};
actions.declineCall = async () => {
  if (CALL.call) { try { await api('POST', `/api/calls/${CALL.call.id}/answer`, { accept: false }); } catch {} }
  cleanupCall();
};
actions.acceptCall = async () => {
  let pre = null;
  try {
    pre = await navigator.mediaDevices.getUserMedia({ audio: true, video: CALL.call?.kind === 'video' ? { facingMode: 'user' } : false });
  } catch (e) {
    const why = (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'))
      ? 'Kamera ve mikrofon bu tarayıcıda engelli. Sayfayı Safari veya Chrome ile aç.'
      : 'Kamera veya mikrofon açılamadı.';
    toast(why);
    if (CALL.call) { try { await api('POST', `/api/calls/${CALL.call.id}/answer`, { accept: false }); } catch {} }
    return cleanupCall();
  }
  try {
    const r = await api('POST', `/api/calls/${CALL.call.id}/answer`, { accept: true });
    CALL.call = r.call; CALL.started = Date.now(); CALL.freeLeft = r.call.free_seconds;
    renderCall('active');
    await setupPeer(false, pre);
  } catch (e) { if (pre) { try { pre.getTracks().forEach(t => t.stop()); } catch {} } toast('Arama açılamadı.'); cleanupCall(); }
};
actions.toggleMute = () => {
  CALL.muted = !CALL.muted;
  if (CALL.local) CALL.local.getAudioTracks().forEach(t => { t.enabled = !CALL.muted; });
  renderCall('active');
};
actions.toggleCam = () => {
  CALL.camOff = !CALL.camOff;
  if (CALL.local) CALL.local.getVideoTracks().forEach(t => { t.enabled = !CALL.camOff; });
  renderCall('active');
};
actions.reportCall = async () => {
  if (!CALL.call) return;
  const other = S.match?.user || {};
  try {
    await api('POST', '/api/reports', { target: other.id, reason: 'taciz', note: 'Arama sırasında şikayet' });
    await api('POST', `/api/calls/${CALL.call.id}/end`, { reason: 'reported' });
    toast('Şikayet alındı, arama kapatıldı.');
  } catch {}
  cleanupCall();
};
actions.blockCall = async () => {
  const other = S.match?.user || {};
  try {
    await api('POST', '/api/blocks', { target: other.id });
    toast('Kullanıcı engellendi.');
  } catch {}
  cleanupCall();
  go('matches');
};

// incoming calls arrive on the live stream, wherever the user is
function onIncomingCall(data) {
  CALL.call = data.call;
  CALL.freeLeft = data.call.free_seconds;
  renderCall('incoming');
}
