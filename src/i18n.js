// Server-side text for push notifications, in the recipient's language.
// The app itself carries its own dictionaries (public/lang); this file only holds
// the short strings the server sends out, because the phone shows them while the
// app is closed and the client cannot translate them then.
const STRINGS = {
  'push.booking.ask.body': {
    tr: '{name} {place} için rezervasyon isteği gönderdi. Kabul ediyor musun?',
    ar: '{name} أرسل طلب حجز في {place}. هل تقبل؟',
    en: '{name} sent a booking request for {place}. Do you accept?',
    de: '{name} hat eine Buchungsanfrage für {place} geschickt. Nimmst du an?',
    ru: '{name} отправил(а) запрос на бронь в {place}. Принимаете?',
  },
  'push.booking.accepted.title': {
    tr: 'Rezervasyon onaylandı', ar: 'تم تأكيد الحجز', en: 'Booking confirmed', de: 'Buchung bestätigt', ru: 'Бронь подтверждена',
  },
  'push.booking.accepted.body': {
    tr: '{name} rezervasyonu kabul etti. Kod ikinizde de görünüyor.',
    ar: '{name} قبل الحجز. الرمز ظاهر لكليكما.',
    en: '{name} accepted the booking. The code is on both sides now.',
    de: '{name} hat die Buchung angenommen. Der Code steht bei euch beiden.',
    ru: '{name} принял(а) бронь. Код виден вам обоим.',
  },
  'push.booking.declined.title': {
    tr: 'Rezervasyon reddedildi', ar: 'تم رفض الحجز', en: 'Booking declined', de: 'Buchung abgelehnt', ru: 'Бронь отклонена',
  },
  'push.booking.declined.body': {
    tr: '{name} rezervasyonu kabul etmedi; altın iade edildi.',
    ar: '{name} لم يقبل الحجز؛ أُعيدت العملات.',
    en: '{name} declined the booking; the coins are back.',
    de: '{name} hat die Buchung abgelehnt; die Münzen sind zurück.',
    ru: '{name} отклонил(а) бронь; монеты возвращены.',
  },
  'push.booking.expired.title': {
    tr: 'Rezervasyon süresi doldu', ar: 'انتهت مهلة الحجز', en: 'Booking expired', de: 'Buchung abgelaufen', ru: 'Срок брони истёк',
  },
  'push.booking.expired.body': {
    tr: 'Süresi içinde yanıt gelmedi; altın iade edildi.',
    ar: 'لم يصل رد في الوقت المحدد؛ أُعيدت العملات.',
    en: 'No answer in time; the coins are back.',
    de: 'Keine rechtzeitige Antwort; die Münzen sind zurück.',
    ru: 'Ответа вовремя не было; монеты возвращены.',
  },
  'push.message.title': {
    tr: '{name}', ar: '{name}', en: '{name}', de: '{name}', ru: '{name}',
  },
  'push.message.body': {
    tr: 'Yeni mesaj', ar: 'رسالة جديدة', en: 'New message', de: 'Neue Nachricht', ru: 'Новое сообщение',
  },
  'push.match.title': {
    tr: 'Yeni eşleşme', ar: 'مطابقة جديدة', en: 'New match', de: 'Neues Match', ru: 'Новое совпадение',
  },
  'push.match.body': {
    tr: '{name} ile eşleştin.',
    ar: 'تطابقت مع {name}.',
    en: 'You matched with {name}.',
    de: 'Du hast mit {name} gematcht.',
    ru: 'Вы совпали с {name}.',
  },
  'push.gift.body': {
    tr: 'Sana bir hediye gönderdi', ar: 'أرسل لك هدية', en: 'Sent you a gift', de: 'hat dir ein Geschenk geschickt', ru: 'отправил(а) вам подарок',
  },
  'push.super.title': {
    tr: 'Süper beğeni', ar: 'إعجاب خارق', en: 'Super like', de: 'Super-Like', ru: 'Суперлайк',
  },
  'push.super.body': {
    tr: '{name} seni süper beğendi.',
    ar: '{name} أرسل لك إعجابًا خارقًا.',
    en: '{name} sent you a super like.',
    de: '{name} hat dir einen Super-Like geschickt.',
    ru: '{name} отправил(а) вам суперлайк.',
  },
  'sms.code': {
    tr: 'Atay dogrulama kodunuz: {code}. Kodu kimseyle paylasmayin.',
    ar: 'رمز التحقق في Atay: {code}. لا تشاركه مع أحد.',
    en: 'Your Atay verification code: {code}. Do not share it with anyone.',
    de: 'Dein Atay-Bestätigungscode: {code}. Gib ihn niemandem weiter.',
    ru: 'Код подтверждения Atay: {code}. Никому его не сообщайте.',
  },
  'push.followup.title': {
    tr: 'Buluşma nasıldı?', ar: 'كيف كان اللقاء؟', en: 'How was the meetup?',
    de: 'Wie war das Treffen?', ru: 'Как прошла встреча?',
  },
  'push.followup.body': {
    tr: '{name} ile buluştunuz. İyi geçti mi?',
    ar: 'التقيتم بـ{name}. هل سار اللقاء جيدًا؟',
    en: 'You met {name}. Did it go well?',
    de: 'Ihr habt euch mit {name} getroffen. War es gut?',
    ru: 'Вы встретились с {name}. Всё прошло хорошо?',
  },
  'push.booking.title': {
    tr: 'Kafe buluşması', ar: 'لقاء المقهى', en: 'Cafe meeting', de: 'Café-Treffen', ru: 'Встреча в кафе',
  },
  'push.booking.body': {
    tr: '{name} {place} için rezervasyon yaptı.',
    ar: '{name} حجز في {place}.',
    en: '{name} made a reservation at {place}.',
    de: '{name} hat bei {place} reserviert.',
    ru: '{name} забронировал(а) место в {place}.',
  },
  'push.call.body': {
    tr: '{name} seni arıyor',
    ar: '{name} يتصل بك',
    en: '{name} is calling you',
    de: '{name} ruft dich an',
    ru: '{name} звонит вам',
  },
  'push.anon': {
    tr: 'Biri', ar: 'شخص', en: 'Someone', de: 'Jemand', ru: 'Кто-то',
  },
};

const CODES = ['tr', 'ar', 'en', 'de', 'ru'];

export function langOf(user) {
  const l = user && user.lang;
  return CODES.includes(l) ? l : 'tr';
}

export function t(lang, key, vars = {}) {
  const entry = STRINGS[key];
  if (!entry) return key;
  const text = entry[CODES.includes(lang) ? lang : 'tr'] || entry.tr;
  return text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? '' : String(vars[k])));
}
