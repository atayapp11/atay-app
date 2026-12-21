// Web Push crypto, checked against the worked example in RFC 8291 Appendix A.
// If this passes, a real browser can decrypt what we send.
import crypto from 'node:crypto';
import { encryptPayload } from '../src/webpush.js';

const SUB = {
  endpoint: 'https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV',
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};
const WANT = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name, extra); } };

const body = encryptPayload(SUB, 'When I grow up, I want to be a watermelon', {
  privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
});
check('RFC 8291 vector reproduces byte for byte', body.toString('base64url') === WANT, body.toString('base64url'));

// and the reverse: the receiver side can decrypt what we produce with fresh keys
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const auth = crypto.randomBytes(16);
const fresh = { endpoint: 'https://push.example.net/x', p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') };
const out = encryptPayload(fresh, JSON.stringify({ title: 'Elif', body: 'Selam' }));
const salt = out.subarray(0, 16), rs = out.readUInt32BE(16), idlen = out[20];
const asPublic = out.subarray(21, 21 + idlen);
const ct = out.subarray(21 + idlen);
const shared = ua.computeSecret(asPublic);
const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]);
const prkKey = Buffer.from(crypto.hkdfSync('sha256', shared, auth, keyInfo, 32));
const cek = Buffer.from(crypto.hkdfSync('sha256', prkKey, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
const nonce = Buffer.from(crypto.hkdfSync('sha256', prkKey, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
d.setAuthTag(ct.subarray(-16));
const plain = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]);
check('record size is 4096', rs === 4096);
check('receiver decrypts the payload', plain.subarray(0, -1).toString() === JSON.stringify({ title: 'Elif', body: 'Selam' }) && plain[plain.length - 1] === 2);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
