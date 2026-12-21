import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
// documents for identity verification live outside the public uploads directory on purpose
const VERIFY_DIR = path.join(DATA_DIR, 'private', 'verify');
fs.mkdirSync(VERIFY_DIR, { recursive: true });


// KVKK summary in the four other languages. Turkish stays the binding text.
export const KVKK_I18N = {
  ar: 'يجمع Atay لفتح حسابك رقم هاتفك واسمك وتاريخ ميلادك وجنسك ومدينتك ونبذتك وصورك. موقعك التقريبي يُستخدم لحساب المسافة فقط، ولا يُعرض عنوانك الكامل. تُحفظ الرسائل والهدايا والمكالمات لتقديم الخدمة. للربح من المكالمات نجمع ثلاثة مستندات: صورة شخصية، وصورة الهوية أو رخصة القيادة، وفاتورة كهرباء أو ماء أو إنترنت (يمكن أن تكون الفاتورة باسم أحد الوالدين)، مع رقم الهوية الذي تكتبه. يراها أنت والمسؤول فقط، ولا تُنشر على أي عنوان عام، والغرض منها فقط التحقق من أن الحساب يعود لشخص حقيقي. تُحذف المستندات ورقم الهوية بمجرد صدور القرار؛ ويبقى القرار وتاريخه وسبب الرفض إن وُجد. وعند حذف حسابك تُحذف أي مستندات متبقية. تُفحص الرسائل تلقائيًا، ويمكن أن يقرأها مسؤول عند وجود بلاغ أو إشارة من الفحص التلقائي. تُحفظ بياناتك على خوادم داخل تركيا والاتحاد الأوروبي، ولا تُشارك مع أطراف ثالثة لأغراض إعلانية. بعد الدقيقة الأولى المجانية من المكالمة يُحوَّل تسجيلها إلى نص ويُفحص؛ فإن لم توجد مخالفة يُحذف التسجيل، وإن وُجدت يُحفظ 12 شهرًا. عند حذف حسابك من «ملفي > حذف حسابي» تُحذف بيانات ملفك وصورك ورسائلك وهداياك وسجلات مكالماتك؛ وتبقى سجلات الشراء المطلوبة بموجب قانون الضرائب دون ربطها بهويتك. للأسئلة: ',
  en: 'To open your Atay account we collect your phone number, name, date of birth, gender, city, bio and photos. Your approximate location is used only to work out distance, your full address is never shown. Messages, gifts and calls are stored to provide the service. To earn from calls we collect three documents: a selfie, a photo of your national ID or driving licence, and an electricity, water or internet bill (the bill may be in a parent\'s name), together with the ID number you type in. Only you and an administrator see them, they are never published at a public address, and they are used only to check that the account belongs to a real person. The documents and the ID number are deleted as soon as the decision is made; only the decision, its date and, for a rejection, the reason stay. Deleting your account deletes any document still held. Messages are scanned automatically, and a moderator may read them when there is a report or a flag from the automatic check. Your data is kept on servers inside Turkey and the EU and is not shared with third parties for advertising. After the free first minute of a call, the recording is turned into text and checked; with no violation the recording is deleted, with one it is kept for 12 months. When you delete your account from Profile > Delete my account, your profile, photos, messages, gifts and call records are deleted; only purchase records required by tax law are kept, without any link to your identity. For questions: ',
  de: 'Für dein Atay-Konto erfassen wir Telefonnummer, Name, Geburtsdatum, Geschlecht, Stadt, Bio und Fotos. Dein ungefährer Standort dient nur der Entfernungsberechnung, deine vollständige Adresse wird nie angezeigt. Nachrichten, Geschenke und Anrufe werden gespeichert, um den Dienst zu erbringen. Für Einnahmen aus Anrufen erfassen wir drei Unterlagen: ein Selfie, ein Foto deines Ausweises oder Führerscheins und eine Strom-, Wasser- oder Internetrechnung (die Rechnung kann auf den Namen eines Elternteils lauten) sowie die von dir eingegebene Ausweisnummer. Nur du und ein Administrator sehen sie, sie werden nie unter einer öffentlichen Adresse veröffentlicht, und sie dienen allein der Prüfung, dass das Konto zu einer echten Person gehört. Unterlagen und Ausweisnummer werden mit der Entscheidung gelöscht; nur Entscheidung, Datum und bei Ablehnung der Grund bleiben. Löschst du dein Konto, werden verbliebene Unterlagen mitgelöscht. Nachrichten werden automatisch geprüft, und ein Moderator kann sie bei einer Meldung oder einem Hinweis der automatischen Prüfung lesen. Deine Daten liegen auf Servern in der Türkei und der EU und werden nicht zu Werbezwecken an Dritte weitergegeben. Nach der kostenlosen ersten Minute eines Anrufs wird die Aufnahme in Text umgewandelt und geprüft; ohne Verstoß wird sie gelöscht, bei einem Verstoß 12 Monate aufbewahrt. Wenn du dein Konto unter Profil > Konto löschen löschst, werden Profil, Fotos, Nachrichten, Geschenke und Anrufaufzeichnungen gelöscht; nur die steuerlich vorgeschriebenen Kaufbelege bleiben ohne Bezug zu deiner Identität erhalten. Fragen an: ',
  ru: 'Чтобы открыть аккаунт Atay, мы собираем номер телефона, имя, дату рождения, пол, город, описание и фотографии. Приблизительное местоположение используется только для расчёта расстояния, полный адрес не показывается. Сообщения, подарки и звонки хранятся для оказания услуги. Для заработка на звонках мы собираем три документа: селфи, фото удостоверения или водительских прав и счёт за электричество, воду или интернет (счёт может быть на имя родителя), а также номер удостоверения, который вы вводите. Их видят только вы и администратор, они никогда не публикуются по публичному адресу, и нужны они только для проверки, что аккаунт принадлежит реальному человеку. Документы и номер удаляются сразу после решения; остаются только решение, его дата и при отказе причина. При удалении аккаунта удаляются и оставшиеся документы. Сообщения проверяются автоматически, и модератор может их прочитать при жалобе или сигнале автоматической проверки. Данные хранятся на серверах в Турции и ЕС и не передаются третьим лицам для рекламы. После бесплатной первой минуты звонка запись переводится в текст и проверяется; без нарушения запись удаляется, при нарушении хранится 12 месяцев. При удалении аккаунта через Профиль > Удалить аккаунт удаляются профиль, фото, сообщения, подарки и записи звонков; остаются только записи о покупках, требуемые налоговым законом, без связи с вашей личностью. Вопросы: ',
};

export const config = {
  port: Number(process.env.PORT || 8080),
  dataDir: DATA_DIR,
  dbPath: process.env.DB_PATH || path.join(DATA_DIR, 'atay.db'),
  // 32-byte hex. Set it once in production; sessions and OTP hashes depend on it.
  secret: process.env.APP_SECRET || (() => {
    const p = path.join(DATA_DIR, 'secret.key');
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim();
    const s = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(p, s, { mode: 0o600 });
    return s;
  })(),
  otpDev: process.env.OTP_DEV === '1',
  // refuse to start on a filesystem that loses data on restart
  requirePersistentData: process.env.ALLOW_EPHEMERAL_DATA === '1' ? false : (process.env.REQUIRE_PERSISTENT_DATA === '1' || process.env.RENDER === 'true' || process.env.NODE_ENV === 'production'),
  backupHours: Number(process.env.BACKUP_HOURS || 24),
  backupsToKeep: Number(process.env.BACKUPS_TO_KEEP || 7),
  adminPasswordHash: process.env.ADMIN_PASSWORD_HASH || '',
  // signup limits per IP
  signupsPerIpPerDay: Number(process.env.SIGNUPS_PER_IP_PER_DAY || 5),
  allowSandbox: process.env.ALLOW_SANDBOX === '1',
  // message filter: how many refused contact attempts ban an account, and over what window
  filter: {
    strikes: Number(process.env.CONTACT_STRIKES || 3),
    windowHours: Number(process.env.CONTACT_STRIKE_WINDOW_HOURS || 24),
  },
  freeMessages: Number(process.env.FREE_MESSAGES || 10),
  firstMessageLimit: Number(process.env.FIRST_MESSAGE_LIMIT || 2),
  // interests: suggested list is managed in the admin panel, users may add their own
  interest: {
    maxPerUser: Number(process.env.INTEREST_MAX_PER_USER || 8),
    maxLength: Number(process.env.INTEREST_MAX_LENGTH || 24),
    maxOnCard: Number(process.env.INTEREST_MAX_ON_CARD || 6),
  },
  defaultInterests: ['kahve', 'çay', 'müzik', 'sinema', 'yürüyüş', 'kitap', 'seyahat', 'spor', 'yemek', 'sanat', 'fotoğraf', 'kedi', 'köpek', 'gece hayatı', 'doğa', 'oyun'],
  adminUser: process.env.ADMIN_USER || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  termsVersion: process.env.TERMS_VERSION || '2026-12-21.1',
  // Play review needs a way in: a fixed number + fixed code, used only by reviewers.
  reviewPhone: process.env.REVIEW_PHONE || '',
  reviewCode: process.env.REVIEW_CODE || '',
  sms: {
    provider: process.env.SMS_PROVIDER || (process.env.NETGSM_USERCODE ? 'netgsm' : process.env.TWILIO_ACCOUNT_SID ? 'twilio' : 'dev'),
    netgsm: {
      usercode: process.env.NETGSM_USERCODE || '',
      password: process.env.NETGSM_PASSWORD || '',
      msgheader: process.env.NETGSM_MSGHEADER || '',
    },
    twilio: {
      sid: process.env.TWILIO_ACCOUNT_SID || '',
      token: process.env.TWILIO_AUTH_TOKEN || '',
      from: process.env.TWILIO_FROM || '',
    },
  },
  // Discover ranking: coins received in gifts lift a profile in the deck.
  // 100 coins received = 1 step, capped, and each gift decays linearly inside the window.
  discover: {
    giftBoost: {
      windowHours: Number(process.env.GIFT_BOOST_WINDOW_HOURS || 168),
      coinsPerStep: Number(process.env.GIFT_BOOST_COINS_PER_STEP || 100),
      maxSteps: Number(process.env.GIFT_BOOST_MAX_STEPS || 3),
      weight: Number(process.env.GIFT_BOOST_WEIGHT || 0.3),
    },
  },
  // Web checkout seam. Off unless WEB_CHECKOUT=1; no provider ships with credentials.
  webCheckout: {
    enabled: process.env.WEB_CHECKOUT === '1',
    provider: process.env.WEB_CHECKOUT_PROVIDER || 'none',
    secret: process.env.WEB_CHECKOUT_SECRET || '',
    returnUrl: process.env.WEB_CHECKOUT_RETURN_URL || '',
    currency: 'TRY',
  },
  play: {
    packageName: process.env.ANDROID_PACKAGE_NAME || 'com.atay.app',
    serviceAccountJson: process.env.GOOGLE_PLAY_SA_JSON || '',
  },
  calls: {
    // A call needs a confirmed cafe booking between the two people first: nothing to call before that.
    // voice: the first full minute is free, then 5 coins a minute
    // video: always paid, 10 coins a minute, no free window
    freeSecondsVoice: Number(process.env.CALL_FREE_SECONDS_VOICE || 60),
    freeSecondsVideo: Number(process.env.CALL_FREE_SECONDS_VIDEO || 0),
    voiceCoinsPerMinute: Number(process.env.CALL_COINS_PER_MINUTE_VOICE || 5),
    videoCoinsPerMinute: Number(process.env.CALL_COINS_PER_MINUTE_VIDEO || 10),
    // a call starts as a request; it never rings cold. Unanswered requests vanish quietly.
    requestSeconds: Number(process.env.CALL_REQUEST_SECONDS || 60),
    // video only: the receiving side earns this share of every charged video minute, credited on
    // the same tick. A voice minute credits her nothing; that money stays with the platform.
    receiverSharePercent: Number(process.env.CALL_RECEIVER_SHARE_PERCENT || 40),
    ice: {
      stun: (process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302').split(',').map(s => s.trim()).filter(Boolean),
      turnUrl: process.env.TURN_URL || '',
      turnUsername: process.env.TURN_USERNAME || '',
      turnCredential: process.env.TURN_CREDENTIAL || '',
    },
  },
  // The weekly contest: a prize, not pay for time. The ranking comes from the coins the call
  // ticker credits in the Istanbul week; these are the amounts the admin hands out once a week.
  // One switch for the earning programme: her earnings screen and the weekly prize together.
  // Off unless the admin turns it on in the panel (stored in settings). The env var only exists so
  // a test run can start with it already on.
  earnings: {
    enabledFromEnv: process.env.EARNINGS_ENABLED === '1',
  },
  contest: {
    // four places a week, the same amount for each: a flat prize, not a ladder
    places: Number(process.env.CONTEST_PLACES || 4),
    prizeTl: Number(process.env.CONTEST_PRIZE_TL || 1000),
  },
  // Atay Gold. Tinder-shaped prices and perks, Atay's own coin economy kept for calls,
  // gifts and bookings. Prices are display only; Play holds the real price and takes 15%.
  gold: {
    plans: [
      { key: 'week', title: '1 hafta', days: 7, price_try: 49, product: 'atay_gold_week' },
      { key: 'month', title: '1 ay', days: 30, price_try: 125, product: 'atay_gold_month' },
      { key: 'm3', title: '3 ay', days: 90, price_try: 229, product: 'atay_gold_3m' },
      { key: 'm6', title: '6 ay', days: 180, price_try: 319, product: 'atay_gold_6m' },
      { key: 'm12', title: '12 ay', days: 365, price_try: 429, product: 'atay_gold_12m' },
    ],
    // 5 super likes a week, renewed weekly and never stacked above 5
    superLikesPerWeek: Number(process.env.GOLD_SUPER_LIKES_PER_WEEK || 5),
    superLikeCap: Number(process.env.GOLD_SUPER_LIKE_CAP || 5),
    // one free 30-minute boost a month
    freeBoostsPerMonth: Number(process.env.GOLD_BOOSTS_PER_MONTH || 1),
    boostMinutes: Number(process.env.BOOST_MINUTES || 30),
    // Gold drops the free-message cap: messages cost no coins while it is active
    unlimitedMessages: process.env.GOLD_UNLIMITED_MESSAGES !== '0',
    // coin prices for the same items bought without a subscription
    superLikeCoins: Number(process.env.SUPER_LIKE_COINS || 25),
    superLike5Coins: Number(process.env.SUPER_LIKE_5_COINS || 100),
    boostCoins: Number(process.env.BOOST_COINS || 250),
    playFeePercent: Number(process.env.PLAY_FEE_PERCENT || 15),
    perks: [
      'Sınırsız beğeni',
      'Sınırsız geri al',
      'Passport: şehir değiştir',
      'Gizli mod',
      'Kimler beğendi seni gör',
      'Haftada 5 süper beğeni',
      'Ayda 1 kez 30 dakikalık öne çıkarma',
      'Sınırsız mesaj',
    ],
  },
  gifts: {
    // The share of a gift that becomes the receiver's coins, in chat and inside a call alike.
    // The fraction is kept in hundredths, so 30% of a 25 coin gift is 7,50 and none of it is lost.
    receiverSharePercent: Number(process.env.GIFT_RECEIVER_SHARE_PERCENT || 30),
  },
  auth: {
    // per-phone code limit stays tight; the per-IP ceiling is configurable so a test
    // suite on one machine is not throttled
    codesPerPhone: Number(process.env.OTP_PHONE_LIMIT || 3),
    codesPerIp: Number(process.env.OTP_IP_LIMIT || 15),
  },
  // The free first minute of a call is recorded, transcribed and checked with the chat
  // filter. The recording is deleted as soon as the check finishes, unless it produced
  // a hit; then it is kept for retentionDays so the ban can be reviewed.
  // Selfie verification. Off by default: an uploaded selfie waits for a person in the admin
  // panel, which approves or rejects it. Set SELFIE_AUTO_APPROVE=1 to accept selfies on upload
  // again (the trial did that). A stored selfie completes the profile either way.
  selfie: {
    autoApprove: process.env.SELFIE_AUTO_APPROVE === '1',
  },
  // Identity verification: selfie + national ID or driving licence + a utility bill, reviewed by
  // a person. Off unless VERIFY_ENABLED=1. It also refuses documents while the dev login is on,
  // because that login lets anyone sign in as any number; VERIFY_ALLOW_DEV_LOGIN=1 is only for
  // the test suite. Nothing here touches a paid service.
  verify: {
    enabled: process.env.VERIFY_ENABLED === '1',
    allowDevLogin: process.env.VERIFY_ALLOW_DEV_LOGIN === '1',
    dir: VERIFY_DIR,
  },
  callCheck: {
    enabled: process.env.CALL_CHECK !== '0',
    retentionDays: Number(process.env.CALL_RECORD_RETENTION_DAYS || 365),
    maxSeconds: Number(process.env.CALL_RECORD_MAX_SECONDS || 75),
    transcribe: {
      provider: String(process.env.TRANSCRIBE_PROVIDER || '').toLowerCase(),
      key: process.env.TRANSCRIBE_KEY || '',
      model: process.env.TRANSCRIBE_MODEL || '',
      language: process.env.TRANSCRIBE_LANGUAGE || 'tr',
    },
  },
  moderation: {
    // distinct reporters that hide an account from others, and that ban it outright
    reportHide: Number(process.env.REPORT_HIDE_AT || 3),
    reportBan: Number(process.env.REPORT_BAN_AT || 5),
  },
  booking: {
    coinsPerPerson: Number(process.env.BOOKING_COINS_PER_PERSON || 200),
    codeLength: Number(process.env.BOOKING_CODE_LENGTH || 6),
    revealRadiusKm: Number(process.env.BOOKING_RADIUS_KM || 15),
    // the other side has this long to accept, unless the booking itself is sooner: whichever
    // comes first ends the request and the held coins go back
    acceptMinutes: Number(process.env.BOOKING_ACCEPT_MINUTES || 4320),
  },
  push: {
    // Firebase Cloud Messaging is free; nothing here has a paid tier.
    serviceAccountJson: process.env.FCM_SA_JSON || '',
    projectId: process.env.FCM_PROJECT_ID || '',
  },
  // Turkish market default; distance is shown in km.
  brand: {
    name: 'Atay',
    supportEmail: process.env.SUPPORT_EMAIL || 'destek@atay.app',
    privacyUrl: process.env.PRIVACY_URL || '',
    termsUrl: process.env.TERMS_URL || '',
  },
};
