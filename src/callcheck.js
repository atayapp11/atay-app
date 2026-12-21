import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { all, one, run, id, now } from './db.js';
import { send, rate } from './server.js';
import { inspectMessage } from './filter.js';
import { audit, userFromToken } from './auth.js';

// The free first minute of a call is recorded, transcribed and checked with the same
// filter as chat. The recording never leaves the server after the check unless it
// produced a hit; a hit bans the account with reason filtre_call.
//
// The audio is captured on the device (both sides record their own microphone) and
// uploaded when the call ends. A peer-to-peer WebRTC call never sends audio through
// this server, so there is nothing here to record; a TURN relay would not change that
// either, because the media stays end-to-end encrypted (DTLS-SRTP).

const ok = (ctx, obj = {}) => send(ctx.res, 200, { ok: true, ...obj });
const err = (ctx, code, message, extra = {}) => send(ctx.res, code, { error: message, ...extra });

const callDir = () => path.join(config.dataDir, 'calls');
function ensureDir() { try { fs.mkdirSync(callDir(), { recursive: true }); } catch {} }

function adminOnly(ctx) {
  if (!ctx.user) { err(ctx, 401, 'unauthorized'); return null; }
  if (!ctx.user.is_admin_session && !ctx.user.is_admin) { err(ctx, 403, 'forbidden'); return null; }
  return ctx.user;
}

// ---- transcription -------------------------------------------------------
// Free path: the app sends the transcript it heard on the device (no key, no cost).
// Paid path: the server calls a speech API when a key is configured, which is the
// only way to transcribe inside the Android WebView (it has no speech engine).
async function transcribe(audio, mime) {
  const t = config.callCheck.transcribe;
  if (!t.provider || !t.key) return '';
  try {
    if (t.provider === 'openai') {
      const form = new FormData();
      form.append('file', new Blob([audio], { type: mime || 'audio/webm' }), 'call.webm');
      form.append('model', t.model || 'gpt-transcribe');
      if (t.language) form.append('language', t.language);
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: `Bearer ${t.key}` }, body: form,
      });
      if (!res.ok) return '';
      const j = await res.json();
      return String(j.text || '');
    }
    if (t.provider === 'deepgram') {
      const qs = new URLSearchParams({ model: t.model || 'nova-3', smart_format: 'true' });
      if (t.language) qs.set('language', t.language);
      const res = await fetch(`https://api.deepgram.com/v1/listen?${qs}`, {
        method: 'POST',
        headers: { Authorization: `Token ${t.key}`, 'Content-Type': mime || 'audio/webm' },
        body: audio,
      });
      if (!res.ok) return '';
      const j = await res.json();
      return String(j?.results?.channels?.[0]?.alternatives?.[0]?.transcript || '');
    }
  } catch { return ''; }
  return '';
}

// ---- the check itself ----------------------------------------------------
function checkTranscript(userId, call, transcript) {
  const hit = inspectMessage(transcript);
  if (!hit.blocked) return { blocked: false };
  run('UPDATE users SET banned=1, banned_reason=? WHERE id=?', 'filtre_call', userId);
  audit('system', 'user.auto_ban_call_filter', userId, { call_id: call.id, kind: hit.kind });
  return { blocked: true, kind: hit.kind, match: String(hit.match || '').slice(0, 60) };
}

function purgeRow(row) {
  if (!row.path) return;
  try { fs.unlinkSync(path.join(callDir(), path.basename(row.path))); } catch {}
}

export const callCheckRoutes = [
  // the device uploads its own microphone recording when the call ends
  { method: 'POST', path: '/api/calls/:id/recording', handler: async (ctx) => {
    if (!config.callCheck.enabled) return ok(ctx, { skipped: true });
    if (!ctx.user) return err(ctx, 401, 'unauthorized');
    if (!rate(`callrec:${ctx.user.id}`, 40, 60_000)) return err(ctx, 429, 'too_many_uploads');
    const c = one('SELECT * FROM calls WHERE id=?', ctx.params.id);
    if (!c || (c.caller !== ctx.user.id && c.callee !== ctx.user.id)) return err(ctx, 404, 'not_found');
    if (one('SELECT 1 AS v FROM call_checks WHERE call_id=? AND user_id=?', c.id, ctx.user.id)) return ok(ctx, { duplicate: true });

    const audio = Buffer.from(String(ctx.body.audio || ''), 'base64');
    const mime = String(ctx.body.mime || 'audio/webm').slice(0, 60);
    const seconds = Math.min(config.callCheck.maxSeconds, Math.max(0, Number(ctx.body.seconds) || 0));
    if (audio.length > 4 * 1024 * 1024) return err(ctx, 413, 'recording_too_large');

    const rowId = id('cc_');
    ensureDir();
    const file = `${rowId}.webm`;
    let stored = '';
    if (audio.length) { fs.writeFileSync(path.join(callDir(), file), audio); stored = file; }

    let transcript = String(ctx.body.transcript || '').trim().slice(0, 4000);
    let source = transcript ? 'device' : '';
    if (!transcript && audio.length) { transcript = (await transcribe(audio, mime)).trim().slice(0, 4000); if (transcript) source = 'server'; }

    const base = {
      id: rowId, call_id: c.id, match_id: c.match_id, user_id: ctx.user.id,
      mime, bytes: audio.length, seconds, transcript_source: source,
      created_at: now(), checked_at: now(),
    };

    if (!transcript) {
      // nothing was heard: keep the row so the gap is visible in the panel, drop the audio
      if (stored) purgeRow({ path: stored });
      run('INSERT INTO call_checks(id,call_id,match_id,user_id,status,mime,bytes,seconds,transcript_source,path,created_at,checked_at,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        rowId, c.id, c.match_id, ctx.user.id, 'no_transcript', mime, audio.length, seconds, source, null, base.created_at, base.checked_at, base.checked_at);
      return ok(ctx, { status: 'no_transcript' });
    }

    const result = checkTranscript(ctx.user.id, c, transcript);
    if (result.blocked) {
      const purgeAt = new Date(Date.now() + config.callCheck.retentionDays * 864e5).toISOString();
      run('INSERT INTO call_checks(id,call_id,match_id,user_id,status,mime,bytes,seconds,transcript_source,transcript,hit_kind,hit_term,action,path,created_at,checked_at,purge_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        rowId, c.id, c.match_id, ctx.user.id, 'hit', mime, audio.length, seconds, source, transcript, result.kind, result.match, 'ban', stored, base.created_at, base.checked_at, purgeAt);
      return ok(ctx, { status: 'hit', action: 'ban' });
    }

    if (stored) purgeRow({ path: stored });
    run('INSERT INTO call_checks(id,call_id,match_id,user_id,status,mime,bytes,seconds,transcript_source,path,created_at,checked_at,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      rowId, c.id, c.match_id, ctx.user.id, 'clean', mime, audio.length, seconds, source, null, base.created_at, base.checked_at, base.checked_at);
    return ok(ctx, { status: 'clean' });
  }},

  // ---- admin panel -------------------------------------------------------
  { method: 'GET', path: '/api/admin/calls', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const status = ['hit', 'clean', 'no_transcript'].includes(String(ctx.url.searchParams.get('status') || '')) ? ctx.url.searchParams.get('status') : '';
    const rows = all(`SELECT cc.*, u.name, u.phone, u.banned, u.banned_reason, c.kind AS call_kind, c.created_at AS call_at
                      FROM call_checks cc
                      LEFT JOIN users u ON u.id=cc.user_id
                      LEFT JOIN calls c ON c.id=cc.call_id
                      ${status ? 'WHERE cc.status=?' : ''}
                      ORDER BY cc.created_at DESC LIMIT 200`, ...(status ? [status] : []));
    return ok(ctx, {
      checks: rows.map(r => ({
        id: r.id, call_id: r.call_id, status: r.status, created_at: r.created_at, checked_at: r.checked_at,
        user: { id: r.user_id, name: r.name, phone: r.phone, banned: !!r.banned, banned_reason: r.banned_reason },
        kind: r.call_kind, seconds: r.seconds, bytes: r.bytes, transcript_source: r.transcript_source,
        transcript: r.transcript || '', hit_kind: r.hit_kind, hit_term: r.hit_term, action: r.action,
        has_audio: !!r.path, purge_at: r.purge_at || null,
      })),
      counts: {
        hit: one("SELECT COUNT(*) AS n FROM call_checks WHERE status='hit'").n,
        clean: one("SELECT COUNT(*) AS n FROM call_checks WHERE status='clean'").n,
        no_transcript: one("SELECT COUNT(*) AS n FROM call_checks WHERE status='no_transcript'").n,
      },
      retention_days: config.callCheck.retentionDays,
    });
  }},

  // the audio element cannot send a header, so this one route also takes ?token=
  { method: 'GET', path: '/api/admin/calls/:id/audio', handler: (ctx) => {
    const token = String(ctx.url.searchParams.get('token') || '');
    if (token && !ctx.user) ctx.user = userFromToken(token);
    const a = adminOnly(ctx); if (!a) return;
    const row = one('SELECT * FROM call_checks WHERE id=?', ctx.params.id);
    if (!row || !row.path) return err(ctx, 404, 'not_found');
    const file = path.join(callDir(), path.basename(row.path));
    let data;
    try { data = fs.readFileSync(file); } catch { return err(ctx, 404, 'gone'); }
    ctx.res.writeHead(200, { 'Content-Type': row.mime || 'audio/webm', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
    ctx.res.end(data);
  }},

  { method: 'POST', path: '/api/admin/calls/:id/delete', handler: (ctx) => {
    const a = adminOnly(ctx); if (!a) return;
    const row = one('SELECT * FROM call_checks WHERE id=?', ctx.params.id);
    if (!row) return err(ctx, 404, 'not_found');
    purgeRow(row);
    run("UPDATE call_checks SET path=NULL, transcript=NULL, deleted_at=? WHERE id=?", now(), row.id);
    audit(a.id, 'admin.call_recording.delete', row.id, { call_id: row.call_id });
    return ok(ctx, { deleted: true });
  }},
];

// Recordings that produced a hit are kept for the retention window, then removed.
export function startCallCheckMaintenance() {
  const sweep = () => {
    try {
      const due = all("SELECT * FROM call_checks WHERE path IS NOT NULL AND purge_at IS NOT NULL AND purge_at<=?", now());
      for (const r of due) {
        purgeRow(r);
        run('UPDATE call_checks SET path=NULL, transcript=NULL, deleted_at=? WHERE id=?', now(), r.id);
      }
    } catch {}
  };
  sweep();
  setInterval(sweep, 6 * 3600e3).unref?.();
}
