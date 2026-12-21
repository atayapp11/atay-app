// Creates two matched users with six messages each so calls are unlocked. Prints two tokens.
import { one, run, now, id } from '../src/db.js';
import { createSession } from '../src/auth.js';
import { config } from '../src/config.js';

function user(phone, name, gender, seeking, birthdate) {
  let u = one('SELECT * FROM users WHERE phone=?', phone);
  if (!u) {
    const uid = id('u_');
    run(`INSERT INTO users(id,phone,name,birthdate,gender,seeking,city,district,bio,interests,lat,lon,age18,terms_version,terms_accepted_at,profile_done,coins,created_at,last_seen)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,1,400,?,?)`,
      uid, phone, name, birthdate, gender, seeking, 'İstanbul', 'Kadıköy', 'test', JSON.stringify(['kahve']), 40.99, 29.03, config.termsVersion, now(), now(), now());
    u = one('SELECT * FROM users WHERE id=?', uid);
  }
  return u;
}
const a = user('+905550000001', 'Ayşe', 'kadin', 'erkek', '1996-01-01');
const b = user('+905550000002', 'Bora', 'erkek', 'kadin', '1994-02-02');
const [x, y] = [a.id, b.id].sort();
let m = one('SELECT * FROM matches WHERE user_a=? AND user_b=?', x, y);
if (!m) {
  const mid = id('m_');
  run("INSERT INTO matches(id,user_a,user_b,created_at,kind,accepted,accepted_at) VALUES(?,?,?,?,'match',1,?)", mid, x, y, now(), now());
  m = one('SELECT * FROM matches WHERE id=?', mid);
}
const count = one('SELECT COUNT(*) AS n FROM messages WHERE match_id=?', m.id).n;
if (count < 12) {
  for (let i = 0; i < 6; i++) {
    run('INSERT INTO messages(id,match_id,from_user,body,created_at) VALUES(?,?,?,?,?)', id('msg_'), m.id, a.id, `merhaba ${i}`, now());
    run('INSERT INTO messages(id,match_id,from_user,body,created_at) VALUES(?,?,?,?,?)', id('msg_'), m.id, b.id, `selam ${i}`, now());
  }
}
console.log(JSON.stringify({ a: createSession(a.id), b: createSession(b.id), match: m.id }));
