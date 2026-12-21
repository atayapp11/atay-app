import { all, one, run, now, id, normInterest } from './db.js';
import { config } from './config.js';
import { inspectMessage } from './filter.js';

// Suggested interests live in the `interests` table so the admin panel can grow, rename,
// hide or reorder them without a deploy. Anything a user types that is not on that list is
// stored in `custom_interests` so it can be reported, promoted or cleaned up later.

export function listSuggestions() {
  return all('SELECT label FROM interests WHERE active=1 ORDER BY sort, label').map(r => r.label);
}

export function allInterests() {
  return all('SELECT * FROM interests ORDER BY sort, label');
}

export function customList() {
  return all('SELECT * FROM custom_interests ORDER BY uses DESC, last_seen_at DESC LIMIT 500');
}

export function addSuggestion(raw) {
  const label = cleanLabel(raw);
  if (!label) return { error: 'invalid_interest' };
  if (label.length > config.interest.maxLength) return { error: 'interest_too_long' };
  const n = normInterest(label);
  const exists = one('SELECT * FROM interests WHERE norm=?', n);
  if (exists) {
    run('UPDATE interests SET active=1, label=? WHERE id=?', label, exists.id);
    return { ok: true, id: exists.id };
  }
  const sortRow = one('SELECT COALESCE(MAX(sort),0) AS m FROM interests');
  const rowId = id('int_');
  run('INSERT INTO interests(id,label,norm,active,sort,created_at) VALUES(?,?,?,1,?,?)', rowId, label, n, (sortRow?.m || 0) + 1, now());
  return { ok: true, id: rowId };
}

export function updateSuggestion(rowId, patch = {}) {
  const row = one('SELECT * FROM interests WHERE id=?', rowId);
  if (!row) return { error: 'not_found' };
  if (patch.remove === true) {
    run('DELETE FROM interests WHERE id=?', rowId);
    return { ok: true };
  }
  if (typeof patch.label === 'string') {
    const label = cleanLabel(patch.label);
    if (!label || label.length > config.interest.maxLength) return { error: 'invalid_interest' };
    const clash = one('SELECT id FROM interests WHERE norm=? AND id<>?', normInterest(label), rowId);
    if (clash) return { error: 'duplicate_interest' };
    run('UPDATE interests SET label=?, norm=? WHERE id=?', label, normInterest(label), rowId);
  }
  if (patch.active === true || patch.active === false) {
    run('UPDATE interests SET active=? WHERE id=?', patch.active ? 1 : 0, rowId);
  }
  if (typeof patch.sort === 'number') run('UPDATE interests SET sort=? WHERE id=?', patch.sort, rowId);
  return { ok: true };
}

export function resolveCustom(rowId, action) {
  const row = one('SELECT * FROM custom_interests WHERE id=?', rowId);
  if (!row) return { error: 'not_found' };
  if (action === 'promote') {
    const r = addSuggestion(row.label);
    if (r.error) return r;
    run('DELETE FROM custom_interests WHERE id=?', rowId);
    return { ok: true };
  }
  if (action === 'delete') {
    // strip it from every profile that used it
    for (const u of all('SELECT id, interests FROM users WHERE interests LIKE ?', `%${row.label}%`)) {
      let list = [];
      try { list = JSON.parse(u.interests || '[]'); } catch {}
      const next = list.filter(x => normInterest(x) !== row.norm);
      if (next.length !== list.length) run('UPDATE users SET interests=? WHERE id=?', JSON.stringify(next), u.id);
    }
    run('DELETE FROM custom_interests WHERE id=?', rowId);
    return { ok: true };
  }
  return { error: 'invalid_action' };
}

// Trim, drop control characters, collapse spaces, enforce the length cap.
export function cleanLabel(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Validate a whole interest list coming from a profile edit.
export function sanitizeInterests(input) {
  if (!Array.isArray(input)) return { error: 'invalid_interests' };
  const out = [], seen = new Set();
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const label = cleanLabel(raw);
    if (!label) continue;
    if (label.length > config.interest.maxLength) return { error: 'interest_too_long' };
    const hit = inspectMessage(label);
    if (hit.blocked) return { error: 'contact_blocked', kind: hit.kind };
    const n = normInterest(label);
    if (seen.has(n)) continue;
    seen.add(n);
    out.push(label);
    if (out.length > config.interest.maxPerUser) return { error: 'too_many_interests' };
  }
  return { list: out };
}

// Remember the ones the user invented, with a use counter, so moderation has a queue.
export function trackCustom(list) {
  const suggested = new Set(all('SELECT norm FROM interests').map(r => r.norm));
  for (const label of list) {
    const n = normInterest(label);
    if (suggested.has(n)) continue;
    const row = one('SELECT * FROM custom_interests WHERE norm=?', n);
    if (row) run('UPDATE custom_interests SET uses=uses+1, last_seen_at=?, label=? WHERE id=?', now(), label, row.id);
    else run('INSERT INTO custom_interests(id,label,norm,uses,first_seen_at,last_seen_at) VALUES(?,?,?,1,?,?)', id('ci_'), label, n, now(), now());
  }
}
