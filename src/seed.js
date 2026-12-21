// Demo data for a fresh install: node --no-warnings src/seed.js
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db, run, one, all, now, id } from './db.js';
import { createSession } from './auth.js';

const PEOPLE = [
  ['Elif', '1997-04-12', 'kadin', 'erkek', 'Kadıköy', 41.03, 29.02, 'Sabah kahvesi olmadan güne başlayamıyorum. Kitapçı turu + sahil yürüyüşü = iyi bir gün.', ['kahve', 'kitap', 'yürüyüş', 'sinema'], '#C08A5E', '#F3E1CC'],
  ['Mert', '1995-09-03', 'erkek', 'kadin', 'Beşiktaş', 41.04, 29.00, 'Gitar çalıyorum, hafta sonu sahilde koşuyorum. İyi bir sohbet her şeyden önemli.', ['müzik', 'spor', 'kahve', 'doğa'], '#4A2E22', '#E7D3C1'],
  ['Selin', '1996-02-20', 'kadin', 'erkek', 'Şişli', 41.06, 28.98, 'Mimarım. Şehirde yeni yerler keşfetmeyi seviyorum, özellikle eski kahvecileri.', ['sanat', 'fotoğraf', 'kahve', 'seyahat'], '#6E9B6A', '#DDEBD8'],
  ['Can', '1994-06-15', 'erkek', 'kadin', 'Üsküdar', 41.02, 29.01, 'Yazılımcıyım, geceleri film izlerim. Sessiz bir çay bahçesi bana yeter.', ['oyun', 'sinema', 'çay', 'kedi'], '#8E6A4E', '#F0E0CE'],
  ['Ada', '1998-11-05', 'kadin', 'erkek', 'Beyoğlu', 41.03, 28.97, 'Fotoğrafçıyım. En sevdiğim şey: tanımadığım biriyle iki saat konuşup zamanı unutmak.', ['fotoğraf', 'müzik', 'gece hayatı', 'sanat'], '#B5714F', '#F6E3D4'],
  ['Ege', '1993-03-30', 'erkek', 'kadin', 'Bakırköy', 40.98, 28.87, 'Deniz kenarında büyüdüm. Hafta sonu bisiklet, akşam çay.', ['doğa', 'spor', 'çay', 'köpek'], '#3F5C6B', '#DCE6EA'],
  ['Deniz', '1999-07-22', 'diger', 'herkes', 'Kadıköy', 41.03, 29.03, 'Seramik atölyem var. Sohbetin en iyi kısmı: saçmalamak.', ['sanat', 'kahve', 'yemek', 'kedi'], '#7A5B8C', '#E8DEF0'],
  ['Burak', '1992-12-01', 'erkek', 'kadin', 'Ataşehir', 40.99, 29.12, 'Aşçıyım. Sana en iyi menemeni yaparım, söz.', ['yemek', 'kahve', 'seyahat', 'müzik'], '#9A6B3F', '#F2E2CE'],
];

function svg(name, a, b) {
  const initial = name[0].toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 900 1200">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${b}"/><stop offset="1" stop-color="${a}"/></linearGradient></defs>
  <rect width="900" height="1200" fill="url(#g)"/>
  <circle cx="450" cy="470" r="190" fill="rgba(255,255,255,.28)"/>
  <text x="450" y="560" font-family="Georgia, serif" font-size="230" fill="rgba(40,26,18,.72)" text-anchor="middle">${initial}</text>
  <text x="450" y="900" font-family="Helvetica, Arial" font-size="46" letter-spacing="14" fill="rgba(40,26,18,.55)" text-anchor="middle">ATAY</text>
</svg>`;
}

const users = [];
for (const [name, bd, gender, seeking, district, lat, lon, bio, interests, a, b] of PEOPLE) {
  const phone = `+9055${String(1000000 + users.length * 111111).slice(0, 7)}`;
  let u = one('SELECT * FROM users WHERE name=?', name);
  if (!u) {
    const uid = id('u_');
    run(`INSERT INTO users(id,phone,name,birthdate,gender,seeking,city,district,bio,interests,lat,lon,location_at,age18,terms_version,terms_accepted_at,profile_done,coins,created_at,last_seen,demo)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,1,?,?,?,1)`,
      uid, phone, name, bd, gender, seeking, 'İstanbul', district, bio, JSON.stringify(interests), lat, lon, now(),
      config.termsVersion, now(), 1000, now(), now());
    u = one('SELECT * FROM users WHERE id=?', uid);
  }
  const photos = JSON.parse(u.photos || '[]');
  if (!photos.length) {
    const file = `seed-${name.toLowerCase()}.svg`;
    fs.writeFileSync(path.join(config.dataDir, 'uploads', file), svg(name, a, b));
    run('UPDATE users SET photos=? WHERE id=?', JSON.stringify([`/uploads/${file}`]), u.id);
  }
  users.push(u);
}

// a few matches, one pending request and a chat so the screens are not empty
const [elif, mert, selin, can, ada] = users;
function thread(a, b, kind, accepted, msgs) {
  const [x, y] = [a.id, b.id].sort();
  let m = one('SELECT * FROM matches WHERE user_a=? AND user_b=?', x, y);
  if (m) return m;
  const mid = id('m_');
  run('INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted,requested_by,accepted_at) VALUES(?,?,?,?,?,?,?,?)',
    mid, x, y, now(), kind, accepted ? 1 : 0, kind === 'request' ? a.id : null, accepted ? now() : null);
  m = one('SELECT * FROM matches WHERE id=?', mid);
  for (const [from, body] of msgs) {
    run('INSERT INTO messages(id,match_id,from_user,body,created_at) VALUES(?,?,?,?,?)', id('msg_'), mid, from, body, now());
  }
  return m;
}
thread(elif, mert, 'match', true, [[mert.id, 'Selam! Profilindeki kitapçı turu ilgimi çekti.'], [elif.id, 'Merhaba :) Hangi kitapçıları seviyorsun?'], [mert.id, 'Kadıköy’deki eskici. Cumartesi orada olurum genelde.']]);
thread(ada, elif, 'request', false, [[ada.id, 'Merhaba Elif, fotoğrafların çok doğal. Bir kahve içmek ister misin?']]);
thread(can, selin, 'match', true, [[can.id, 'Merhaba, mimarlık okurken ben de eski kahvecileri gezerdim.'], [selin.id, 'Cidden mi? O zaman ortak bir yer buluruz.']]);
run("INSERT INTO reports(id,reporter,target,reason,note,created_at) VALUES(?,?,?,?,?,?)", id('r_'), elif.id, can.id, 'spam', 'İlk mesajda reklam linki gönderdi.', now());

// Cafe places are seeded by src/db.js on every start (placeholder list for now).

console.log(`seed: ${users.length} kişi, 3 sohbet, 1 şikayet hazır.`);
console.log('Giriş için: herhangi bir numara + geliştirme modunda ekranda görünen kod (OTP_DEV=1).');
const t = createSession(elif.id);
console.log(`Elif olarak giriş anahtarı: ${t}`);
