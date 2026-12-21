import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { all, one, run, now } from './db.js';
import { audit, userFromToken } from './auth.js';
import { send } from './server.js';

const ok = (ctx, obj = {}) => send(ctx.res, 200, { ok: true, ...obj });
const err = (ctx, code, message, extra = {}) => send(ctx.res, code, { error: message, ...extra });

// The three documents a woman uploads so a person can check she is who she says she is.
// selfie: her face. id: national ID or driving licence. bill: electricity, water or internet,
// in her own name or her mother's or father's.
const KINDS = ['selfie', 'id', 'bill'];
const COL = { selfie: 'verify_selfie', id: 'verify_id', bill: 'verify_bill' };
const HOLDERS = ['self', 'anne', 'baba'];

function auth(ctx) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (ctx.user.banned) { err(ctx, 403, 'banned'); return null; }
  return ctx.user;
}

function adminOnly(ctx) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (!ctx.user.is_admin_session && !ctx.user.is_admin) { err(ctx, 403, 'forbidden'); return null; }
  return ctx.user;
}

export const verifyEnabled = () => config.verify.enabled;

// Only a verified account collects money from calls. With the flow switched off nothing changes:
// the gate exists only when verification exists.
export function canEarn(u) {
  if (!config.verify.enabled) return true;
  return !!u && (u.selfie_status || 'none') === 'approved';
}

// The dev login hands a code back to whoever asks, so anyone can sign in as any number. While it
// is on, no ID and no bill may be uploaded: they would be other people's documents.
function documentsOpen(ctx) {
  if (!config.verify.enabled) { err(ctx, 403, 'verification_disabled'); return false; }
  if (config.otpDev && !config.verify.allowDevLogin) { err(ctx, 403, 'verification_needs_real_login'); return false; }
  return true;
}

export function verifyView(u) {
  return {
    enabled: config.verify.enabled,
    status: u.selfie_status || 'none',
    submitted_at: u.verify_submitted_at || null,
    decided_at: u.verify_decided_at || null,
    reason: u.verify_reason || null,
    has: { selfie: !!u.verify_selfie, id: !!u.verify_id, bill: !!u.verify_bill },
    bill_holder: u.verify_bill_holder || null,
    id_no: u.verify_id_no || null,
    can_earn: canEarn(u),
  };
}

// The files never live under public/: they sit in a private directory and only leave through an
// authenticated route for the owner or an admin.
export function saveImage(dataUrl, kind, uid) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'invalid_image' };
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) return { error: 'invalid_image' };
  if (buf.length > 4 * 1024 * 1024) return { error: 'image_too_large' };
  fs.mkdirSync(config.verify.dir, { recursive: true });
  const name = `${kind}-${uid}-${crypto.randomBytes(6).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(config.verify.dir, name), buf, { mode: 0o600 });
  return { name };
}

export function dropVerifyFiles(u) {
  for (const k of KINDS) {
    const name = u[COL[k]];
    if (!name) continue;
    try { fs.unlinkSync(path.join(config.verify.dir, path.basename(name))); } catch {}
  }
}

function sendImage(ctx, name) {
  if (!name) return err(ctx, 404, 'not_found');
  let buf;
  try { buf = fs.readFileSync(path.join(config.verify.dir, path.basename(name))); } catch { return err(ctx, 404, 'not_found'); }
  const ext = path.extname(name).slice(1).toLowerCase();
  const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  ctx.res.writeHead(200, {
    'Content-Type': type, 'Content-Length': buf.length,
    'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff',
  });
  ctx.res.end(buf);
  return true;
}

// 123******01: enough for an admin to tell two documents apart, not enough to be a copy of it.
export function maskId(value) {
  const v = String(value || '');
  if (!v) return null;
  if (v.length <= 5) return v[0] + '*'.repeat(Math.max(0, v.length - 1));
  return v.slice(0, 3) + '*'.repeat(v.length - 5) + v.slice(-2);
}

export const verifyRoutes = [
  // ---- her side ----
  { method: 'GET', path: '/api/me/verify', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    return ok(ctx, { verify: verifyView(one('SELECT * FROM users WHERE id=?', u.id)) });
  }},

  { method: 'POST', path: '/api/me/verify/submit', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    if (!documentsOpen(ctx)) return;
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if ((fresh.selfie_status || 'none') === 'approved') return err(ctx, 409, 'already_verified');
    const missing = KINDS.filter(k => !fresh[COL[k]]);
    if (missing.length) return err(ctx, 400, 'missing_documents', { missing });
    const holder = HOLDERS.includes(ctx.body.bill_holder) ? ctx.body.bill_holder : 'self';
    const idNo = String(ctx.body.id_no || '').replace(/\s+/g, '').toUpperCase();
    if (!idNo) return err(ctx, 400, 'id_no_required');
    // 11 digits with a non-zero first digit is a T.C. kimlik no; anything else has to look like a
    // driving licence number, which is alphanumeric
    const tckn = /^\d+$/.test(idNo);
    if (tckn ? !(idNo.length === 11 && idNo[0] !== '0') : !/^[A-Z0-9]{5,20}$/.test(idNo)) return err(ctx, 400, 'invalid_id_no');
    run('UPDATE users SET selfie_status=?, verify_bill_holder=?, verify_id_no=?, verify_submitted_at=?, verify_decided_at=NULL, verify_reason=NULL WHERE id=?',
      'pending', holder, idNo, now(), u.id);
    return ok(ctx, { verify: verifyView(one('SELECT * FROM users WHERE id=?', u.id)) });
  }},

  { method: 'POST', path: '/api/me/verify/:kind', handler: (ctx) => {
    const u = auth(ctx); if (!u) return;
    if (!documentsOpen(ctx)) return;
    const kind = String(ctx.params.kind || '');
    if (!KINDS.includes(kind)) return err(ctx, 404, 'not_found');
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    if ((fresh.selfie_status || 'none') === 'approved') return err(ctx, 409, 'already_verified');
    const saved = saveImage(ctx.body.dataUrl, kind, u.id);
    if (saved.error) return err(ctx, saved.error === 'image_too_large' ? 413 : 400, saved.error);
    // replace the previous file of the same kind so a retry does not leave documents behind
    const old = fresh[COL[kind]];
    if (old && old !== saved.name) { try { fs.unlinkSync(path.join(config.verify.dir, path.basename(old))); } catch {} }
    run(`UPDATE users SET ${COL[kind]}=? WHERE id=?`, saved.name, u.id);
    return ok(ctx, { kind, stored: true, verify: verifyView(one('SELECT * FROM users WHERE id=?', u.id)) });
  }},

  // an <img> cannot send a header, so this route also takes ?token= (same as the call recording)
  { method: 'GET', path: '/api/me/verify/photo/:kind', handler: (ctx) => {
    const qt = String(ctx.url.searchParams.get('token') || '');
    if (qt && !ctx.user) ctx.user = userFromToken(qt);
    const u = auth(ctx); if (!u) return;
    const kind = String(ctx.params.kind || '');
    if (!KINDS.includes(kind)) return err(ctx, 404, 'not_found');
    const fresh = one('SELECT * FROM users WHERE id=?', u.id);
    return sendImage(ctx, fresh[COL[kind]]);
  }},

  // ---- the admin's side ----
  { method: 'GET', path: '/api/admin/selfies', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const rows = all(`SELECT id, name, phone, photos, selfie_status, verify_id_no, verify_bill_holder,
                             verify_submitted_at, verify_decided_at, verify_reason, created_at,
                             verify_selfie, verify_id, verify_bill
                      FROM users WHERE selfie_status IN ('pending','rejected')
                      ORDER BY COALESCE(verify_submitted_at, created_at) DESC LIMIT 100`);
    return ok(ctx, {
      enabled: config.verify.enabled,
      selfies: rows.map(r => ({
        id: r.id, name: r.name, phone: r.phone, photos: JSON.parse(r.photos || '[]'),
        selfie_status: r.selfie_status, submitted_at: r.verify_submitted_at, decided_at: r.verify_decided_at,
        reason: r.verify_reason, bill_holder: r.verify_bill_holder,
        id_no_masked: maskId(r.verify_id_no),
        has: { selfie: !!r.verify_selfie, id: !!r.verify_id, bill: !!r.verify_bill },
        created_at: r.created_at,
      })),
    });
  }},

  // One account, opened: this is the only place the full number appears, and it is gone as soon
  // as the decision is made.
  { method: 'GET', path: '/api/admin/users/:id/verify', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const u = one('SELECT * FROM users WHERE id=?', ctx.params.id);
    if (!u) return err(ctx, 404, 'not_found');
    return ok(ctx, { verify: { ...verifyView(u), id: u.id, name: u.name, phone: u.phone, id_no_masked: maskId(u.verify_id_no) } });
  }},

  { method: 'GET', path: '/api/admin/users/:id/verify/photo/:kind', handler: (ctx) => {
    const qt = String(ctx.url.searchParams.get('token') || '');
    if (qt && !ctx.user) ctx.user = userFromToken(qt);
    const a = adminOnly(ctx); if (!a) return;
    const kind = String(ctx.params.kind || '');
    if (!KINDS.includes(kind)) return err(ctx, 404, 'not_found');
    const u = one('SELECT * FROM users WHERE id=?', ctx.params.id);
    if (!u) return err(ctx, 404, 'not_found');
    return sendImage(ctx, u[COL[kind]]);
  }},

  // The decision. A rejection must say why, because she reads it and fixes it. Either way the
  // images and the typed number are deleted here; the decision, the date and the reason stay.
  { method: 'POST', path: '/api/admin/users/:id/selfie', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const u = one('SELECT * FROM users WHERE id=?', ctx.params.id);
    if (!u) return err(ctx, 404, 'not_found');
    const approve = ctx.body.status === 'approved';
    const reason = String(ctx.body.reason || '').trim().slice(0, 160);
    if (!approve && !reason) return err(ctx, 400, 'reason_required');
    dropVerifyFiles(u);
    run(`UPDATE users SET selfie_status=?, verify_reason=?, verify_decided_at=?,
                          verify_selfie=NULL, verify_id=NULL, verify_bill=NULL,
                          verify_id_no=NULL, verify_bill_holder=NULL WHERE id=?`,
      approve ? 'approved' : 'rejected', approve ? null : reason, now(), u.id);
    audit(a.id, 'selfie.' + (approve ? 'approved' : 'rejected'), u.id, approve ? {} : { reason });
    return ok(ctx, { selfie_status: approve ? 'approved' : 'rejected' });
  }},
];
