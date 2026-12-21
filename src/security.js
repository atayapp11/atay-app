import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { config } from './config.js';

// ---------- no personal data in logs ----------
export function mask(value) {
  const s = String(value ?? '');
  if (s.length <= 4) return '***';
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 9) return s.replace(/\d(?=\d{2})/g, '*');
  if (s.includes('@')) {
    const [name, domain] = s.split('@');
    return `${name.slice(0, 1)}***@${domain}`;
  }
  return s;
}
export function log(...parts) {
  console.log(...parts.map(p => (typeof p === 'string' ? p.replace(/\+?\d{9,15}/g, m => mask(m)) : p)));
}

// ---------- persistent storage guard ----------
// A mounted disk lives on a different device than the container root. If DATA_DIR is on the
// same device as /, the data is ephemeral and the app refuses to start in strict mode.
export function checkPersistence({ strict = config.requirePersistentData } = {}) {
  let ephemeral = false;
  try {
    const dataDev = fs.statSync(config.dataDir).dev;
    const rootDev = fs.statSync('/').dev;
    ephemeral = dataDev === rootDev;
  } catch (e) {
    ephemeral = true;
  }
  if (!ephemeral) return { ephemeral: false, ok: true };
  if (strict) {
    console.error([
      '',
      'REFUSING TO START: the data directory is on the container filesystem, so everything',
      'would be lost on restart or redeploy.',
      '',
      `  DATA_DIR = ${config.dataDir}`,
      '',
      'Attach a persistent disk and point DATA_DIR at it (Render: Starter plan + Disk mounted',
      'at /data, then set DATA_DIR=/data). To run a throwaway test instance on purpose,',
      'start with ALLOW_EPHEMERAL_DATA=1.',
      '',
    ].join('\n'));
    process.exit(78);
  }
  console.warn(`[warn] DATA_DIR ${config.dataDir} is ephemeral; data will be lost on restart (ALLOW_EPHEMERAL_DATA=1)`);
  return { ephemeral: true, ok: false };
}

// ---------- admin password hashing ----------
export function scryptHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${key}`;
}
export function scryptVerify(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, key] = stored.split('$');
  const candidate = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  const a = Buffer.from(key, 'hex'), b = Buffer.from(candidate, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- security headers ----------
export function securityHeaders(req, res) {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'");
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (proto === 'http' && req.headers.host && !/^(localhost|127\.0\.0\.1)/.test(req.headers.host)) {
    res.writeHead(308, { Location: `https://${req.headers.host}${req.url}` });
    res.end();
    return true; // redirected
  }
  return false;
}

// ---------- backup ----------
export function backupNow(dir = path.join(config.dataDir, 'backups'), keep = 7) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const target = path.join(dir, `atay-${stamp}.db`);
  // VACUUM INTO gives a consistent snapshot while the server keeps running
  const db = globalThis.__atayDb;
  if (!db) throw new Error('db_not_ready');
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  const gz = `${target}.gz`;
  const data = fs.readFileSync(target);
  fs.writeFileSync(gz, zlib.gzipSync(data));
  fs.unlinkSync(target);
  const files = fs.readdirSync(dir).filter(f => f.startsWith('atay-') && f.endsWith('.gz')).sort();
  while (files.length > keep) fs.unlinkSync(path.join(dir, files.shift()));
  return { file: gz, bytes: fs.statSync(gz).size, kept: Math.min(files.length, keep) };
}

export function startBackupTimer(hours = config.backupHours) {
  const run = () => {
    try {
      const r = backupNow();
      log(`[backup] ${path.basename(r.file)} (${r.bytes} bytes)`);
    } catch (e) {
      console.error('[backup] failed:', e.message);
    }
  };
  setTimeout(run, 60_000);
  setInterval(run, hours * 3600_000);
}
