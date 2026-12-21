// Atay — dil katmani / language layer.
// Turkish is the source language: every string in the app is written in Turkish,
// and DICT holds the same string in the other four languages. A missing entry
// simply stays Turkish, so a gap is visible and never breaks a screen.
export const LANGS = [
  { code: 'tr', label: 'Türkçe', short: 'TR' },
  { code: 'ar', label: 'العربية', short: 'AR', rtl: true },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'de', label: 'Deutsch', short: 'DE' },
  { code: 'ru', label: 'Русский', short: 'RU' },
];
const CODES = LANGS.map(l => l.code);
const KEY = 'atay_lang';
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT']);

// Turkish source -> translation, one file per language (public/lang/<code>.js).
import ar from './lang/ar.js';
import en from './lang/en.js';
import de from './lang/de.js';
import ru from './lang/ru.js';

export const DICT = { ar, en, de, ru };

// Strings that carry a number, so they cannot be a plain dictionary key.
// [pattern, replacement] — $1 is the number, $2 a trailing value.
export const PATTERNS = {
  ar: [
    [/^1 kişi$/, 'شخص واحد'],
    [/^2 kişi$/, 'شخصان'],
    [/^1 sohbet$/, 'محادثة واحدة'],
    [/^2 sohbet$/, 'محادثتان'],
    [/^1 altın$/, 'عملة واحدة'],
    [/^2 altın$/, 'عملتان'],
    [/3 altın$/, '3 عملات'],
    [/4 altın$/, '4 عملات'],
    [/5 altın$/, '5 عملات'],
    [/6 altın$/, '6 عملات'],
    [/7 altın$/, '7 عملات'],
    [/8 altın$/, '8 عملات'],
    [/9 altın$/, '9 عملات'],
    [/10 altın$/, '10 عملات'],
    [/^1 saniye$/, 'ثانية واحدة'],
    [/^2 saniye$/, 'ثانيتان'],
    [/^(.+) numarasına 6 haneli kod gönderdik\.$/, "أرسلنا رمزًا من 6 أرقام إلى $1."],
    [/^Onayın tarih ve sürüm bilgisiyle birlikte kaydedilir \(sürüm (.+)\)\.$/, "يُسجَّل موافقتك مع التاريخ والإصدار (الإصدار $1)."],
    [/^(.+) kişisine merhaba de$/, "قل مرحبًا إلى $1"],
    [/^Uyarı (\d+)\/(\d+)$/, "تحذير $1/$2"],
    [/^Süper beğeni: (.+)$/, "سوبر لايك: $1"],
    [/^Keşfet: (.+)$/, "استكشاف: $1"],
    [/^(.+) seni arıyor · (.+)$/, "$1 يتصل بك · $2"],
    [/^([\d.,]+) altın$/, "$1 عملة"],
    [/^İlgi alanları \(en fazla (\d+)\)$/, "الاهتمامات (حتى $1)"],
    [/^1 km'den yakın · (.+)$/, "أقل من كيلومتر · $1"],
    [/^(\d+) saniye$/, "$1 ثانية"],
    [/^(\d+)\. uyarıda hesap incelemeye alınır\.$/, "في التحذير $1 يُراجع الحساب."],
    [/^(\d+) kişi$/, '$1 أشخاص'],
    [/^(\d+) sohbet$/, '$1 محادثة'],
    [/^(\d+) \/ sohbet$/, '$1 / محادثة'],
    [/^(\d+) altın$/, '$1 عملة'],
    [/^(\d+) süper beğeni$/, '$1 سوبر لايك'],
    [/^Süper beğeni (\d+) tane\. Gold üyelerine haftada 5 tane yenilenir\.$/, 'لديك $1 سوبر لايك. يتجدد 5 أسبوعيًا لأعضاء Gold.'],
    [/^(\d+) dakika öne çıkarma$/, 'تمييز $1 دقيقة'],
    [/^(\d+) km · (.+)$/, '$1 كم · $2'],
    [/^(\d+) altın eksik · rezervasyon (\d+) altın$/, '$1 عملة ناقصة · الحجز $2 عملة'],
    [/^(\d+) altın emanette$/, '$1 عملة محجوزة'],
  ],
  en: [
    [/^(.+) numarasına 6 haneli kod gönderdik\.$/, "We sent a 6-digit code to $1."],
    [/^Onayın tarih ve sürüm bilgisiyle birlikte kaydedilir \(sürüm (.+)\)\.$/, "Your consent is saved with the date and version (version $1)."],
    [/^(.+) kişisine merhaba de$/, "Say hello to $1"],
    [/^Uyarı (\d+)\/(\d+)$/, "Warning $1/$2"],
    [/^Süper beğeni: (.+)$/, "Super like: $1"],
    [/^Keşfet: (.+)$/, "Discover: $1"],
    [/^(.+) seni arıyor · (.+)$/, "$1 is calling · $2"],
    [/^([\d.,]+) altın$/, "$1 coins"],
    [/^İlgi alanları \(en fazla (\d+)\)$/, "Interests (up to $1)"],
    [/^1 km'den yakın · (.+)$/, "Less than 1 km · $1"],
    [/^(\d+) saniye$/, "$1 seconds"],
    [/^(\d+)\. uyarıda hesap incelemeye alınır\.$/, "At warning $1 the account is reviewed."],
    [/^(\d+) kişi$/, '$1 people'],
    [/^(\d+) sohbet$/, '$1 chats'],
    [/^(\d+) \/ sohbet$/, '$1 / chat'],
    [/^(\d+) altın$/, '$1 coins'],
    [/^(\d+) süper beğeni$/, '$1 super likes'],
    [/^Süper beğeni (\d+) tane\. Gold üyelerine haftada 5 tane yenilenir\.$/, 'You have $1 super likes. Gold members get 5 more every week.'],
    [/^(\d+) dakika öne çıkarma$/, '$1 minutes of boost'],
    [/^(\d+) km · (.+)$/, '$1 km · $2'],
    [/^(\d+) altın eksik · rezervasyon (\d+) altın$/, '$1 coins short · booking $2 coins'],
    [/^(\d+) altın emanette$/, '$1 coins on hold'],
  ],
  de: [
    [/^(.+) numarasına 6 haneli kod gönderdik\.$/, "Wir haben einen 6-stelligen Code an $1 geschickt."],
    [/^Onayın tarih ve sürüm bilgisiyle birlikte kaydedilir \(sürüm (.+)\)\.$/, "Deine Zustimmung wird mit Datum und Version gespeichert (Version $1)."],
    [/^(.+) kişisine merhaba de$/, "Sag Hallo zu $1"],
    [/^Uyarı (\d+)\/(\d+)$/, "Warnung $1/$2"],
    [/^Süper beğeni: (.+)$/, "Super-Like: $1"],
    [/^Keşfet: (.+)$/, "Entdecken: $1"],
    [/^(.+) seni arıyor · (.+)$/, "$1 ruft an · $2"],
    [/^([\d.,]+) altın$/, "$1 Münzen"],
    [/^İlgi alanları \(en fazla (\d+)\)$/, "Interessen (bis zu $1)"],
    [/^1 km'den yakın · (.+)$/, "Weniger als 1 km · $1"],
    [/^(\d+) saniye$/, "$1 Sekunden"],
    [/^(\d+)\. uyarıda hesap incelemeye alınır\.$/, "Bei Warnung $1 wird das Konto geprüft."],
    [/^(\d+) kişi$/, '$1 Personen'],
    [/^(\d+) sohbet$/, '$1 Chats'],
    [/^(\d+) \/ sohbet$/, '$1 / Chat'],
    [/^(\d+) altın$/, '$1 Münzen'],
    [/^(\d+) süper beğeni$/, '$1 Super-Likes'],
    [/^Süper beğeni (\d+) tane\. Gold üyelerine haftada 5 tane yenilenir\.$/, 'Du hast $1 Super-Likes. Gold-Mitglieder bekommen jede Woche 5 dazu.'],
    [/^(\d+) dakika öne çıkarma$/, '$1 Minuten Boost'],
    [/^(\d+) km · (.+)$/, '$1 km · $2'],
    [/^(\d+) altın eksik · rezervasyon (\d+) altın$/, '$1 Münzen fehlen · Buchung $2 Münzen'],
    [/^(\d+) altın emanette$/, '$1 Münzen treuhänderisch'],
  ],
  ru: [
    [/^(.+) numarasına 6 haneli kod gönderdik\.$/, "Мы отправили 6-значный код на $1."],
    [/^Onayın tarih ve sürüm bilgisiyle birlikte kaydedilir \(sürüm (.+)\)\.$/, "Согласие сохраняется с датой и версией (версия $1)."],
    [/^(.+) kişisine merhaba de$/, "Поздоровайтесь с $1"],
    [/^Uyarı (\d+)\/(\d+)$/, "Предупреждение $1/$2"],
    [/^Süper beğeni: (.+)$/, "Суперлайк: $1"],
    [/^Keşfet: (.+)$/, "Обзор: $1"],
    [/^(.+) seni arıyor · (.+)$/, "$1 звонит · $2"],
    [/^([\d.,]+) altın$/, "$1 монет"],
    [/^İlgi alanları \(en fazla (\d+)\)$/, "Интересы (до $1)"],
    [/^1 km'den yakın · (.+)$/, "Меньше 1 км · $1"],
    [/^(\d+) saniye$/, "$1 секунд"],
    [/^(\d+)\. uyarıda hesap incelemeye alınır\.$/, "На предупреждении $1 аккаунт проверяют."],
    [/^(\d+) kişi$/, '$1 человек'],
    [/^(\d+) sohbet$/, '$1 чатов'],
    [/^(\d+) \/ sohbet$/, '$1 / чат'],
    [/^(\d+) altın$/, '$1 монет'],
    [/^(\d+) süper beğeni$/, '$1 суперлайков'],
    [/^Süper beğeni (\d+) tane\. Gold üyelerine haftada 5 tane yenilenir\.$/, 'У вас $1 суперлайков. Участники Gold получают 5 новых каждую неделю.'],
    [/^(\d+) dakika öne çıkarma$/, '$1 минут продвижения'],
    [/^(\d+) km · (.+)$/, '$1 км · $2'],
    [/^(\d+) altın eksik · rezervasyon (\d+) altın$/, 'не хватает $1 монет · бронь $2 монет'],
    [/^(\d+) altın emanette$/, '$1 монет в удержании'],
  ],
};

// Text that carries a number or a name cannot be a dictionary key, so it gets a rule.
const EXTRA = {
  ar: [
    [/^· (\d+) altın\/dk$/, "· $1 عملة/دقيقة"],
    [/^(\d+) altın\/dk$/, "$1 عملة/دقيقة"],
    [/^ücretsiz (\d+)s$/, "مجانًا $1ث"],
    [/^(\d+)\. ücretli dakika$/, "$1 دقيقة مدفوعة"],
    [/^Kazancın: ([\d.,]+) altın$/, "ربحك: $1 عملة"],
    [/^Görüntülü arama · %(\d+)$/, "مكالمة فيديو · %$1"],
    [/^Hediye · %(\d+)$/, "هدية · %$1"],
    [/^\+(\d+) altın hesabına eklendi\.$/, "أُضيفت $1 عملة إلى حسابك."],
    [/^(\d+) profil geri geldi\.$/, "عاد $1 ملفًا."],
    [/^(.+) de seni beğendi\. İlk mesajı sen yaz\.$/, "$1 أعجب بك أيضًا. اكتب الرسالة الأولى."],
    [/^İlk mesajın istek olarak gider\. Karşı taraf kabul ederse sohbet açılır\. Günde (\d+) istek hakkın var\.$/, "رسالتك الأولى تُرسل كطلب. إن قبِلها الطرف الآخر تُفتح المحادثة. لديك $1 طلبات يوميًا."],
    [/^İstek gönderildi\. Bugün (\d+) istek hakkın kaldı\.$/, "أُرسل الطلب. بقي لديك $1 اليوم."],
    [/^Bugünlük (\d+) istek hakkın doldu\.$/, "انتهت طلباتك لليوم ($1)."],
    [/^Selfie yüklenemedi: (.+)$/, "تعذّر رفع السيلفي: $1"],
    [/^(\d+) altın \(kişi başı 200\)$/, "$1 عملة (200 للشخص)"],
    [/^Yer seç, saatini belirle\. Rezervasyon kişi başı (\d+) altın; toplam (\d+) altın şimdi düşer\.$/, "اختر مكانًا وحدد الوقت. الحجز $1 عملة للشخص؛ يُخصم $2 عملة الآن."],
    [/^(\d+) altın eksik$/, "ينقص $1 عملة"],
    [/^seçili, kartında ilk (\d+) tanesi görünür\.$/, "مختارة، ويظهر أول $1 منها في بطاقتك."],
    [/^En fazla (\d+) ilgi alanı\.$/, "بحد أقصى $1 اهتمامات."],
    [/^(.+) · (\d+) altın$/, "$1 · $2 عملة"],
  ],
  en: [
    [/^· (\d+) altın\/dk$/, "· $1 coins/min"],
    [/^(\d+) altın\/dk$/, "$1 coins/min"],
    [/^ücretsiz (\d+)s$/, "free $1s"],
    [/^(\d+)\. ücretli dakika$/, "$1 paid minutes"],
    [/^Kazancın: ([\d.,]+) altın$/, "Your earnings: $1 coins"],
    [/^Görüntülü arama · %(\d+)$/, "Video call · $1%"],
    [/^Hediye · %(\d+)$/, "Gift · $1%"],
    [/^\+(\d+) altın hesabına eklendi\.$/, "+$1 coins added to your balance."],
    [/^(\d+) profil geri geldi\.$/, "$1 profiles are back."],
    [/^(.+) de seni beğendi\. İlk mesajı sen yaz\.$/, "$1 likes you too. Send the first message."],
    [/^İlk mesajın istek olarak gider\. Karşı taraf kabul ederse sohbet açılır\. Günde (\d+) istek hakkın var\.$/, "Your first message goes out as a request. If they accept, the chat opens. You have $1 requests a day."],
    [/^İstek gönderildi\. Bugün (\d+) istek hakkın kaldı\.$/, "Request sent. You have $1 left today."],
    [/^Bugünlük (\d+) istek hakkın doldu\.$/, "You are out of requests for today ($1)."],
    [/^Selfie yüklenemedi: (.+)$/, "Selfie upload failed: $1"],
    [/^(\d+) altın \(kişi başı 200\)$/, "$1 coins (200 per person)"],
    [/^Yer seç, saatini belirle\. Rezervasyon kişi başı (\d+) altın; toplam (\d+) altın şimdi düşer\.$/, "Pick a place and a time. The booking is $1 coins per person; $2 coins are taken now."],
    [/^(\d+) altın eksik$/, "$1 coins short"],
    [/^seçili, kartında ilk (\d+) tanesi görünür\.$/, "selected, the first $1 show on your card."],
    [/^En fazla (\d+) ilgi alanı\.$/, "At most $1 interests."],
    [/^(.+) · (\d+) altın$/, "$1 · $2 coins"],
  ],
  de: [
    [/^· (\d+) altın\/dk$/, "· $1 Münzen/Min."],
    [/^(\d+) altın\/dk$/, "$1 Münzen/Min."],
    [/^ücretsiz (\d+)s$/, "gratis $1s"],
    [/^(\d+)\. ücretli dakika$/, "$1 bezahlte Minuten"],
    [/^Kazancın: ([\d.,]+) altın$/, "Dein Verdienst: $1 Münzen"],
    [/^Görüntülü arama · %(\d+)$/, "Videoanruf · $1 %"],
    [/^Hediye · %(\d+)$/, "Geschenk · $1 %"],
    [/^\+(\d+) altın hesabına eklendi\.$/, "+$1 Münzen deinem Konto gutgeschrieben."],
    [/^(\d+) profil geri geldi\.$/, "$1 Profile sind zurück."],
    [/^(.+) de seni beğendi\. İlk mesajı sen yaz\.$/, "$1 mag dich auch. Schreib die erste Nachricht."],
    [/^İlk mesajın istek olarak gider\. Karşı taraf kabul ederse sohbet açılır\. Günde (\d+) istek hakkın var\.$/, "Deine erste Nachricht geht als Anfrage raus. Nimmt die andere Person an, öffnet sich der Chat. Du hast $1 Anfragen pro Tag."],
    [/^İstek gönderildi\. Bugün (\d+) istek hakkın kaldı\.$/, "Anfrage gesendet. Heute hast du noch $1."],
    [/^Bugünlük (\d+) istek hakkın doldu\.$/, "Für heute sind deine Anfragen aufgebraucht ($1)."],
    [/^Selfie yüklenemedi: (.+)$/, "Selfie-Upload fehlgeschlagen: $1"],
    [/^(\d+) altın \(kişi başı 200\)$/, "$1 Münzen (200 pro Person)"],
    [/^Yer seç, saatini belirle\. Rezervasyon kişi başı (\d+) altın; toplam (\d+) altın şimdi düşer\.$/, "Ort und Zeit wählen. Die Buchung kostet $1 Münzen pro Person; $2 Münzen werden jetzt abgezogen."],
    [/^(\d+) altın eksik$/, "Es fehlen $1 Münzen"],
    [/^seçili, kartında ilk (\d+) tanesi görünür\.$/, "ausgewählt, die ersten $1 erscheinen auf deiner Karte."],
    [/^En fazla (\d+) ilgi alanı\.$/, "Höchstens $1 Interessen."],
    [/^(.+) · (\d+) altın$/, "$1 · $2 Münzen"],
  ],
  ru: [
    [/^· (\d+) altın\/dk$/, "· $1 монет/мин"],
    [/^(\d+) altın\/dk$/, "$1 монет/мин"],
    [/^ücretsiz (\d+)s$/, "бесплатно $1с"],
    [/^(\d+)\. ücretli dakika$/, "$1 платных минут"],
    [/^Kazancın: ([\d.,]+) altın$/, "Ваш доход: $1 монет"],
    [/^Görüntülü arama · %(\d+)$/, "Видеозвонок · $1%"],
    [/^Hediye · %(\d+)$/, "Подарок · $1%"],
    [/^\+(\d+) altın hesabına eklendi\.$/, "+$1 монет зачислено на счёт."],
    [/^(\d+) profil geri geldi\.$/, "Профилей вернулось: $1."],
    [/^(.+) de seni beğendi\. İlk mesajı sen yaz\.$/, "$1 тоже вас лайкнул(а). Напишите первым."],
    [/^İlk mesajın istek olarak gider\. Karşı taraf kabul ederse sohbet açılır\. Günde (\d+) istek hakkın var\.$/, "Первое сообщение уходит как запрос. Если его примут, чат откроется. У вас $1 запросов в день."],
    [/^İstek gönderildi\. Bugün (\d+) istek hakkın kaldı\.$/, "Запрос отправлен. Сегодня осталось $1."],
    [/^Bugünlük (\d+) istek hakkın doldu\.$/, "На сегодня запросы закончились ($1)."],
    [/^Selfie yüklenemedi: (.+)$/, "Не удалось загрузить селфи: $1"],
    [/^(\d+) altın \(kişi başı 200\)$/, "$1 монет (200 с человека)"],
    [/^Yer seç, saatini belirle\. Rezervasyon kişi başı (\d+) altın; toplam (\d+) altın şimdi düşer\.$/, "Выберите место и время. Бронь стоит $1 монет с человека; $2 монет спишутся сейчас."],
    [/^(\d+) altın eksik$/, "Не хватает $1 монет"],
    [/^seçili, kartında ilk (\d+) tanesi görünür\.$/, "выбрано, первые $1 видны на вашей карточке."],
    [/^En fazla (\d+) ilgi alanı\.$/, "Не больше $1 интересов."],
    [/^(.+) · (\d+) altın$/, "$1 · $2 монет"],
  ],
};

function fromPatterns(text) {
  const list = [...(PATTERNS[cur] || []), ...(EXTRA[cur] || [])];
  if (!list.length) return null;
  for (const [re, out] of list) {
    const m = text.match(re);
    if (m) return text.replace(re, out);
  }
  return null;
}

// The date and number formats follow the chosen language, so a screen never mixes a
// translated label with a Turkish month name.
const LOCALES = { tr: 'tr-TR', ar: 'ar-u-nu-latn', en: 'en-GB', de: 'de-DE', ru: 'ru-RU' };
export function locale() { return LOCALES[cur] || 'tr-TR'; }

let cur = 'tr';

function storeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storeSet(k, v) { try { localStorage.setItem(k, v); } catch {} }

export function detect() {
  const saved = storeGet(KEY);
  if (saved && CODES.includes(saved)) return saved;
  const list = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ''];
  for (const raw of list) {
    const two = String(raw || '').toLowerCase().slice(0, 2);
    if (CODES.includes(two)) return two;
  }
  return 'tr';
}

export function lang() { return cur; }

export function t(s) {
  if (cur === 'tr' || !s) return s;
  const d = DICT[cur];
  return (d && d[s]) || s;
}

// Translate the text and the user-visible attributes of anything already rendered.
// Exact whole-string matches only, so a chat message or a name is never rewritten.
export function localize(root) {
  if (cur === 'tr') return;
  const d = DICT[cur];
  if (!d || !root) return;
  const visit = (node) => {
    if (node.nodeType === 3) {
      const raw = node.nodeValue || '';
      const key = raw.trim();
      if (!key) return;
      if (d[key]) { node.nodeValue = raw.replace(key, d[key]); return; }
      const pat = fromPatterns(key);
      if (pat !== null) node.nodeValue = raw.replace(key, pat);
      return;
    }
    if (node.nodeType !== 1) return;
    if (SKIP.has(node.tagName)) return;
    for (const a of ATTRS) {
      const v = node.getAttribute && node.getAttribute(a);
      if (!v) continue;
      const key = v.trim();
      if (d[key]) node.setAttribute(a, d[key]);
      else { const pat = fromPatterns(key); if (pat !== null) node.setAttribute(a, pat); }
    }
    let child = node.firstChild;
    while (child) { const next = child.nextSibling; visit(child); child = next; }
  };
  visit(root);
  const title = document.title;
  if (title && d[title]) document.title = d[title];
}

export function setLang(code, opts = {}) {
  const next = CODES.includes(code) ? code : 'tr';
  cur = next;
  const meta = LANGS.find(l => l.code === next) || LANGS[0];
  document.documentElement.lang = next;
  document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';
  if (opts.persist !== false) storeSet(KEY, next);
  localize(document.body);
  // a screen that was drawn in the old language has to be drawn again, not just re-labelled
  try { if (typeof window.__atayRerender === 'function') window.__atayRerender(); } catch {}
  document.dispatchEvent(new CustomEvent('atay:lang', { detail: { lang: next } }));
  return next;
}

// Anything rendered later (a screen, a sheet, a toast) gets translated as it lands.
if (typeof MutationObserver !== 'undefined') {
  let queued = false;
  const flush = () => { queued = false; localize(document.body); };
  new MutationObserver(() => {
    if (cur === 'tr' || queued) return;
    queued = true;
    (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(flush) : setTimeout(flush, 16));
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
}

if (typeof window !== 'undefined') {
  window.AtayI18n = { LANGS, t, setLang, detect, lang, localize, DICT, locale };
}
