// Creates a demo account with real content for previews/screenshots.
// node --no-warnings test/demo-user.mjs [phone]
import { one, run, now, id } from '../src/db.js';
import { createSession } from '../src/auth.js';
import { config } from '../src/config.js';

const phone = process.argv[2] || '+905559998877';
let u = one('SELECT * FROM users WHERE phone=?', phone);
if (!u) {
  const uid = id('u_');
  run(`INSERT INTO users(id,phone,name,birthdate,gender,seeking,city,district,bio,interests,lat,lon,age18,terms_version,terms_accepted_at,profile_done,coins,created_at,last_seen)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,1,1000,?,?)`,
    uid, phone, 'İsa', '1999-08-11', 'erkek', 'kadin', 'İstanbul', 'Kadıköy',
    'Kahve, kitap, uzun yürüyüşler. Klinik işletiyorum, boş zamanımda şehri keşfediyorum.',
    JSON.stringify(['kahve', 'kitap', 'yürüyüş']), 40.99, 29.03, config.termsVersion, now(), now(), now());
  u = one('SELECT * FROM users WHERE id=?', uid);
}
// the preview account must be able to try the cafe booking (400) and gifts
if (u.coins < 1000) { run('UPDATE users SET coins=1000 WHERE id=?', u.id); u = one('SELECT * FROM users WHERE id=?', u.id); }
const elif = one("SELECT * FROM users WHERE name='Elif'");
const ada = one("SELECT * FROM users WHERE name='Ada'");
const selin = one("SELECT * FROM users WHERE name='Selin'");

function ensureMatch(a, b, kind, accepted, requestedBy) {
  const [x, y] = [a, b].sort();
  let m = one('SELECT * FROM matches WHERE user_a=? AND user_b=?', x, y);
  if (m) return m;
  const mid = id('m_');
  run('INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted,requested_by,accepted_at) VALUES(?,?,?,?,?,?,?,?)',
    mid, x, y, now(), kind, accepted ? 1 : 0, requestedBy || null, accepted ? now() : null);
  return one('SELECT * FROM matches WHERE id=?', mid);
}
const say = (m, from, body, gift) => run('INSERT INTO messages(id,match_id,from_user,body,gift_key,created_at) VALUES(?,?,?,?,?,?)', id('msg_'), m.id, from, body, gift || null, now());

if (elif) {
  const m = ensureMatch(u.id, elif.id, 'match', true);
  if (!one('SELECT 1 AS v FROM messages WHERE match_id=?', m.id)) {
    say(m, elif.id, 'Selam! Profilindeki kahve notu çok tanıdık geldi :)');
    say(m, u.id, 'Merhaba Elif, ben de Kadıköy’deyim. Hangi kahveciyi seviyorsun?');
    say(m, elif.id, 'Moda’da küçük bir yer var, denemelisin.');
    say(m, u.id, '☕ Kahve', 'kahve');
  }
}
if (ada) {
  const m = ensureMatch(u.id, ada.id, 'request', false, ada.id);
  if (!one('SELECT 1 AS v FROM messages WHERE match_id=?', m.id)) say(m, ada.id, 'Merhaba, fotoğrafların çok doğal. Bir kahve içmek ister misin?');
}
if (selin) {
  const m = ensureMatch(u.id, selin.id, 'request', false, u.id);
  if (!one('SELECT 1 AS v FROM messages WHERE match_id=?', m.id)) say(m, u.id, 'Merhaba Selin, mimar olduğunu gördüm. Şehirde en sevdiğin yapı hangisi?');
}
console.log(createSession(u.id));
