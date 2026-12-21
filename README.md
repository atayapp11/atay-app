# Atay — v1 (çalışan uygulama)

Kahve/tanışma uygulaması. Telefonla kayıt, profil, keşfet (km mesafe), beğen/geç,
günde 2 ilk mesaj isteği, istek kabul edilince açılan sohbet, 10 ücretsiz mesaj,
altın ve hediyeler (Google Play faturası), şikayet/engelleme, yönetim paneli.

**Teknoloji:** Node.js 22 + `node:sqlite` + saf HTML/CSS/JS. **Sıfır npm bağımlılığı**,
sıfır derleme adımı. Tek servis, tek veritabanı dosyası.

## Yerelde çalıştırma

```bash
node --no-warnings src/seed.js     # demo profiller (isteğe bağlı)
OTP_DEV=1 ALLOW_SANDBOX=1 ADMIN_PASSWORD=guclu-bir-sifre node --no-warnings src/server.js
```
- Uygulama: http://localhost:8080
- Yönetim: http://localhost:8080/admin
- `OTP_DEV=1` iken SMS gitmez; kod ekranda ve sunucu logunda görünür.
- Testler: `node --no-warnings test/smoke.mjs` (41 kontrol).

## Ortam değişkenleri

| Değişken | Ne yapar |
|---|---|
| `APP_SECRET` | Oturum ve kod hash'i için 64 hex. Boş bırakılırsa `data/secret.key` üretilir. |
| `ADMIN_PASSWORD` | Yönetim paneli şifresi. Boşsa panel kapalıdır. |
| `ADMIN_USER` | Panel kullanıcı adı (varsayılan `admin`). |
| `FREE_MESSAGES` | Sohbet başına ücretsiz mesaj (varsayılan 10). |
| `FIRST_MESSAGE_LIMIT` | Günde ilk mesaj isteği (varsayılan 2). |
| `INTEREST_MAX_PER_USER` | Bir profildeki en fazla ilgi alanı (varsayılan 8). |
| `INTEREST_MAX_LENGTH` | Bir ilgi alanının en fazla karakteri (varsayılan 24). |
| `INTEREST_MAX_ON_CARD` | Keşfet kartında görünen ilgi alanı sayısı (varsayılan 6). |
| `TERMS_VERSION` | Koşullar sürümü; değişince yeni onay istenir. |
| `BOOKING_COINS_PER_PERSON` | Kafe rezervasyonunda kişi başı altın (varsayılan 200). |
| `BOOKING_CODE_LENGTH` | Rezervasyon kodunun hane sayısı (varsayılan 6). |
| `BOOKING_RADIUS_KM` | Rezervasyonda gösterilen mesafe yarıçapı (varsayılan 15 km). |
| `SMS_PROVIDER` | `netgsm`, `twilio` veya boş (geliştirme). |
| `NETGSM_USERCODE/PASSWORD/MSGHEADER` | Netgsm API bilgileri (Türkiye için en ucuz). |
| `ANDROID_PACKAGE_NAME` | Play paket adı, ör. `com.atay.app`. |
| `GOOGLE_PLAY_SA_JSON` | Play Developer API servis hesabı JSON'u (tek satır). |
| `OTP_DEV`, `ALLOW_SANDBOX` | Yalnızca geliştirme. Üretimde `0`. |
| `SEED_DEMO` | `1` ise boş veritabanına örnek kişiler/sohbetler eklenir (tanıtım için). Gerçek kullanıcılardan önce kaldırın. |
| `PRIVACY_URL`, `TERMS_URL`, `SUPPORT_EMAIL` | Uygulamada görünen bağlantılar. |
| `GIFT_BOOST_WINDOW_HOURS` | Hediye puanının geriye baktığı pencere, saat (varsayılan 168 = 7 gün). |
| `GIFT_BOOST_COINS_PER_STEP` | Kaç altın bir adım sayılır (varsayılan 100). |
| `GIFT_BOOST_MAX_STEPS` | Bir kişinin alabileceği en fazla adım (varsayılan 3). |
| `GIFT_BOOST_WEIGHT` | Her adımın Keşfet sıralamasına eklediği ağırlık (varsayılan 0.30). |
| `WEB_CHECKOUT` | `1` ise web ödeme uçları açılır. Varsayılan kapalı. |
| `WEB_CHECKOUT_PROVIDER` | Sağlayıcı adı (`iyzico`). Kimlik bilgileri depoda tutulmaz. |
| `WEB_CHECKOUT_SECRET` | Sağlayıcı imza anahtarı (panelden/ortamdan). |
| `WEB_CHECKOUT_RETURN_URL` | Ödeme sonrası dönülecek adres. |

## Yayına alma (Render, ücretsiz)

1. Kod bir GitHub deposuna gider (`git init && git add . && git commit`).
2. Render → **New → Web Service** → depoyu seç → Runtime **Docker** → Free plan.
3. Environment: `ADMIN_PASSWORD` (güçlü bir şifre), `APP_SECRET` (64 hex), `DATA_DIR=/data`.
4. Deploy. Adres: `https://<servis>.onrender.com`.
5. **Önemli:** Render'ın ücretsiz planında kalıcı disk yok; servis yeniden başlarsa
   veritabanı sıfırlanır. Gerçek kullanıcı gelmeden önce kalıcı disk ekle
   (Render Starter + 1 GB disk, `DATA_DIR=/data`) veya Fly.io / küçük bir VPS'e geç.
   Veri tek dosyada: `data/atay.db` — yedek = dosyayı kopyalamak.

## Android + Google Play

1. Web uygulaması Capacitor veya Trusted Web Activity ile paketlenir (`com.atay.app`).
2. Play Console'da **4 ürün** oluştur (tek seferlik, tüketilebilir). Kimlik ve fiyatlar birebir aynı olmalı:
   `atay_coins_100` 49 ₺ · `atay_coins_250` 109 ₺ · `atay_coins_600` 249 ₺ · `atay_coins_1300` 499 ₺.
   Fiyatları Play Console belirler; uygulama paket adlarını sunucudan alır.
3. Play Console → API access → servis hesabı oluştur, JSON'u `GOOGLE_PLAY_SA_JSON`'a koy.
   Sunucu her satın almayı Google'a sorar ve tüketir (`purchases.products.get` + `:consume`);
   aynı `purchaseToken` ikinci kez kullanılamaz.
4. Uygulama içinde `window.AtayBilling.purchase(productId)` köprüsü çağrılır; native tarafta
   Play Billing `purchaseToken` döndürür, sonra `/api/billing/verify`'a gönderilir.

## Yasal (Türkiye)

- Gizlilik politikası ve kullanım koşulları **senin adına bir sayfada** yayınlanmalı
  (`PRIVACY_URL`, `TERMS_URL`). Play, uygulama içinden erişilebilir olmasını ister.
- 18+ kapısı ve koşul onayı tarih/sürüm ile kaydedilir (kanıt için).
- 1 Kasım 2026'dan itibaren sosyal/iletişim uygulamalarında e-Devlet üzerinden yaş doğrulama
  zorunlu; bu sürümde yok. Play'e göndermeden önce eklenmeli.
- KVKK: veri sorumlusu sensin; silme hakkı uygulamada var (Profil → Hesabımı sil).

## Neler var / neler yok

Var: telefon+OTP girişi, 18+ ve koşul onayı, profil+fotoğraf, keşfet (km), beğen/geç/eşleşme,
günde 2 ilk mesaj isteği + kabul/red, sohbet (SSE ile canlı), 10 ücretsiz mesaj, altın,
hediye (yalnızca açık sohbette), kafe buluşması rezervasyonu (kişi başı 200 altın, kod ile),
Atay Gold (haftalık/aylık/3-6-12 ay, süper beğeni, öne çıkarma, gizli mod, mesaj sınırı yok),
şikayet, engelleme, hesap silme, yönetim paneli.

Kafe listesi şimdilik 6 örnek mekân (İstanbul). Kendi listeniz gelince `places` tablosundan
değiştirilir; kod her açılışta listeyi yalnızca boşsa doldurur, mevcut kayıtları ezmez.

Yok (sonraki adım): e-Devlet yaş doğrulama, push bildirim, fotoğraf moderasyonu (otomatik),
e-posta/şifre girişi, çoklu dil, ödeme iadesi akışı.

## Keşfet sıralaması ve hediye puanı

Keşfet iki katmandan oluşur. Önce satın alınmış "öne çıkarma" (`boosts`) gelir; o katman değişmedi.
Kalan herkes şu puanla sıralanır:

- `tazelik = 1 / (1 + son_görülme_saat / 24)` — şimdi çevrimiçi olan 1, bir gün önce 0.5, üç gün önce 0.25.
- `adım = min(3, alınan_hediye_altını / 100)` — son 7 günde alınan hediyelerin altın değeri, her hediye yaşına göre doğrusal söner: `altın × (1 − yaş_saat / 168)`. Yani 100 altın bir adım, 300 ve üzeri üç adımda durur.
- `puan = (tazelik + 0.30 × adım) × jitter`, jitter her izleyici-kişi çifti için sabit ve ±%3.

Sonuç: hediye alan kişi aynı tazelikteki kişilerin önüne geçer; tam dolu üç adım yaklaşık dokuz günlük hareketsizliği kapatır, daha fazlasını değil. Pencere dışına çıkan hediye puanı sıfırlanır, böylece sıralama kalıcı olmaz.

## Web ödeme (sağlayıcı ekleme)

Varsayılan olarak kapalı. `WEB_CHECKOUT=1` ve `WEB_CHECKOUT_PROVIDER=iyzico` ile açılır; kimlik bilgileri repoda yoktur, `src/payments.js` içindeki adaptör doldurulana kadar çağrılar `provider_not_configured` döner.

- `POST /api/checkout/order` — giriş gerekir, gövde `{ "pack": "orta" }`. Yanıt: `{ ok: true, order: { id, pack, coins, amount_try, currency, provider, status, checkout_url, created_at } }`. `checkout_url` sağlayıcıdan gelir; istemci yalnızca bu adrese gider.
- `POST /api/checkout/webhook` — sağlayıcı çağırır, imza adaptörde doğrulanır. Gövde: `{ order_id, provider_ref, paid, amount_try }`. Aynı sipariş ikinci kez onaylanırsa altın tekrar yüklenmez (`{ credited: 0, status: "paid" }`).
- İstemci tarafı hazır: Android kabuğu yoksa ve katalogda `web_checkout: true` varsa uygulama `POST /api/checkout/order` çağırır ve dönen adrese gider.

Yönetim panelinden elle altın: `POST /api/admin/coins` — `{ phone, amount, reason }`, `coin_grants` tablosuna ve denetim kaydına (`user.coins`) yazılır.

## Güvenlik, kalıcı veri ve KVKK (v1.0)

### 1. Kalıcı disk zorunlu
Sunucu, veri dizini konteyner dosya sistemindeyse **açılmayı reddeder** (çıkış kodu 78):
```
REFUSING TO START: the data directory is on the container filesystem...
```
Kontrol, `DATA_DIR` ile `/` aynı cihazda mı diye bakar; bağlı bir disk farklı cihazdadır.

Render ayarları (en ucuz çalışan kurulum):
1. Servis planını **Starter**'a çek (ücretsiz plan disk desteklemez).
2. **Disks → Add Disk**: Name `atay-data`, Mount Path `/data`, Size `1 GB`.
3. Environment: `DATA_DIR=/data`.
4. Yeniden deploy. Logda `persistence=disk` görünmeli.

Maliyet: Starter 7 USD/ay + 1 GB disk 0.25 USD/ay ≈ **7.25 USD/ay**.
Sadece denemek için: `ALLOW_EPHEMERAL_DATA=1` (veri restart'ta silinir, üretimde kullanma).
Ücretsiz alternatif: ücretsiz plan + harici Postgres (Neon/Supabase). Bu, veri katmanının
Postgres'e taşınmasını gerektirir; kod bugün SQLite'a bağlı.

### 2. Hesap silme (uygulama içinden)
Profil → **Hesabımı sil**. Silinenler: profil, fotoğraflar (diskten), mesajlar, eşleşmeler,
hediyeler, arama kayıtları, cihaz jetonları, oturumlar, OTP kaydı, kişiyi hedef alan şikayet notları.
**Saklanan:** satın alma kayıtları (tutar, tarih, ürün, sipariş no) — Vergi Usul Kanunu gereği
5 yıl saklanır; kullanıcı kimliğiyle bağlantısı `deleted-<rastgele>` referansıyla koparılır.

### 3. Yedekleme ve geri yükleme
- Sunucu açılıştan 1 dakika sonra ve sonra her 24 saatte bir yedek alır:
  `VACUUM INTO` ile tutarlı kopya → `DATA_DIR/backups/atay-YYYY-MM-DD.db.gz`, son 7 dosya tutulur.
- Elle yedek: yönetim panelinde **Yedek al** (`POST /api/admin/backup`).
- Geri yükleme:
  1. Servisi durdur (Render → Suspend).
  2. `data/backups/atay-YYYY-MM-DD.db.gz` dosyasını indir, `gunzip` ile aç.
  3. Diske `atay.db` olarak yükle (eski dosyanın üzerine).
  4. Servisi başlat. Logda `persistence=disk` görünmeli.
- Not: yedekler aynı diskte durur; disk kaybına karşı koruma için ileride S3/R2 kopyası eklenmeli.

### 4. Aktarım ve oturum güvenliği
- HTTPS zorunlu: proxy `x-forwarded-proto: http` bildirirse 308 ile https'e yönlendirilir.
- HSTS `max-age=31536000; includeSubDomains`, `nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, CSP ve Permissions-Policy başlıkları her yanıtta.
- Oturum jetonları veritabanında HMAC-SHA256 ile **hash'lenmiş** durur; sızan yedek jeton üretmez.
- Yönetim şifresi scrypt (N=16384, r=8, p=1) ile doğrulanır. `ADMIN_PASSWORD_HASH` verilirse
  düz metin şifre hiç okunmaz.
- Hız sınırları: kod isteme 3/10 dk (numara), 15/10 dk (IP), doğrulama 5 deneme,
  yeni hesap 5/IP/gün, yönetim girişi 8/10 dk.
- Loglarda kişisel veri yok: telefon numaraları maskelenir (`+90*********23` gibi).

### 5. KVKK
- Uygulama içinde **Profil → Verilerim ve KVKK**: ne toplandığı, neden, nerede tutulduğu,
  ne kadar saklandığı ve nasıl silineceği tek ekranda.
- Mağaza metni için aynı özet `listing-tr.md` içinde; ayrıca gizlilik politikası sayfası
  (`PRIVACY_URL`) yayınlanmalı.
- Saklama süreleri: hesap verisi hesap açık olduğu sürece; silmede derhal; satın alma kayıtları 5 yıl
  (kimliksiz); sunucu logları 14 gün.

## İlgi alanları

Önerilen liste `interests` tablosunda tutulur; yönetim panelindeki **İlgi alanları** sekmesinden eklenir, yeniden adlandırılır, kapatılır (yeni seçimlerde görünmez, mevcut profillerde kalır) veya silinir. İlk kurulumda `config.defaultInterests` listesi tohumlanır.

Kullanıcı listede olmayanı kendi yazıp ekleyebilir, seçtiğini dokunarak kaldırabilir. Kendi yazdıkları `custom_interests` tablosuna kullanım sayısıyla yazılır; panelde "Kullanıcıların yazdıkları" altında görünür ve oradan listeye alınabilir ya da tüm profillerden temizlenebilir. Etiketler kırpılır, boşluklar sadeleşir, kontrol karakterleri atılır, uzunluk ve adet sınırı uygulanır; telefon/link gibi iletişim bilgisi içeren etiketler `contact_blocked` ile reddedilir.
