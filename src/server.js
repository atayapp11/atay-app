import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { userFromToken } from './auth.js';
import { routes } from './routes.js';
import { startCallTicker } from './calls.js';
import { expireBookings } from './routes.js';
import { runFollowupSweep } from './followup.js';
import { startCallCheckMaintenance } from './callcheck.js';
import { checkPersistence, securityHeaders, startBackupTimer, log } from './security.js';

// Demo data for a preview deploy: SEED_DEMO=1 fills an empty database with the sample
// people, chats, a request and a report, so the app is not blank on first open.
// It never touches a database that already has real users, and it is off by default.
if (process.env.SEED_DEMO === '1') {
  try {
    const { one } = await import('./db.js');
    if (!one('SELECT COUNT(*) AS n FROM users WHERE is_admin=0').n) {
      await import('./seed.js');
      log('SEED_DEMO=1: demo people, chats and a report added to the empty database');
    }
  } catch (e) { log('SEED_DEMO failed: ' + e.message); }
}

const PUBLIC = path.resolve(import.meta.dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.woff': 'font/woff' };

// --- live bus (SSE) -------------------------------------------------------
const clients = new Map();
export function push(userId, event, data) {
  const set = clients.get(userId);
  if (!set) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) { try { res.write(payload); } catch {} }
}

// --- simple rate limits ---------------------------------------------------
const hits = new Map();
export function rate(key, max, windowMs) {
  const t = Date.now();
  const rec = hits.get(key);
  if (!rec || t - rec.start > windowMs) { hits.set(key, { start: t, n: 1 }); return true; }
  rec.n += 1;
  return rec.n <= max;
}

const server = http.createServer(async (req, res) => {
  if (securityHeaders(req, res)) return; // https redirect already sent
  const url = new URL(req.url, 'http://x');
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url, ip);
    if (url.pathname === '/admin' || url.pathname === '/admin/') return serveFile(res, path.join(PUBLIC, 'admin.html'), 'no-cache');
    if (url.pathname.startsWith('/uploads/')) return serveFile(res, path.join(config.dataDir, 'uploads', path.basename(url.pathname)), 'public, max-age=31536000');
    return serveFile(res, safeJoin(PUBLIC, url.pathname === '/' ? '/index.html' : url.pathname), 'no-cache');
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'server_error' });
  }
});

async function api(req, res, url, ip) {
  // SSE stream (EventSource cannot send headers, so the token travels in the query)
  if (url.pathname === '/api/stream') {
    const u = userFromToken(url.searchParams.get('token') || '');
    if (!u) return send(res, 401, { error: 'unauthorized' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`event: hello\ndata: {}\n\n`);
    const set = clients.get(u.id) || new Set(); set.add(res); clients.set(u.id, set);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
    req.on('close', () => { clearInterval(ping); set.delete(res); });
    return;
  }

  const { body, raw } = await readBody(req);
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || '';
  const ctx = { req, res, url, ip, body, rawBody: raw, token, user: userFromToken(token), push };
  const route = matchRoute(req.method, url.pathname);
  if (!route) return send(res, 404, { error: 'not_found' });
  ctx.params = route.params;
  return route.handler(ctx);
}

function matchRoute(method, pathname) {
  for (const r of routes) {
    if (r.method !== method) continue;
    const params = {};
    const p = pathname.split('/').filter(Boolean);
    const q = r.path.split('/').filter(Boolean);
    if (p.length !== q.length) continue;
    let ok = true;
    for (let i = 0; i < q.length; i++) {
      if (q[i].startsWith(':')) params[q[i].slice(1)] = decodeURIComponent(p[i]);
      else if (q[i] !== p[i]) { ok = false; break; }
    }
    if (ok) return { handler: r.handler, params };
  }
  return null;
}

export function send(res, code, obj) {
  const data = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 6 * 1024 * 1024) { reject(new Error('payload_too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({ body: {}, raw: '' });
      try { resolve({ body: JSON.parse(raw), raw }); } catch { resolve({ body: {}, raw }); }
    });
    req.on('error', reject);
  });
}

function safeJoin(root, p) {
  const full = path.normalize(path.join(root, p));
  return full.startsWith(root) ? full : path.join(root, 'index.html');
}

function serveFile(res, file, cache) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(data);
  });
}

const persistence = checkPersistence();
startCallTicker(push);
startCallCheckMaintenance();
startBackupTimer(config.backupHours);
// booking requests that nobody answered release their held coins
setInterval(() => { try { expireBookings(push); } catch {} try { runFollowupSweep(push); } catch {} }, 60_000);

server.listen(config.port, () => {
  log(`Atay listening on :${config.port}`);
  log(`sms=${config.sms.provider} otpDev=${config.otpDev} sandbox=${config.allowSandbox} admin=${config.adminPassword || config.adminPasswordHash ? 'on' : 'off'} persistence=${persistence.ephemeral ? 'EPHEMERAL' : 'disk'}`);
});
