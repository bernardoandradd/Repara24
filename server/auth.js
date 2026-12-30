import crypto from 'node:crypto';
import { db, nowIso, uid } from './db.js';

export const ADMIN_COOKIE = 'repara24_admin';
export const PLUMBER_COOKIE = 'repara24_plumber';
export const CUSTOMER_COOKIE = 'repara24_customer';
export const SESSION_DAYS = 14;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;
const DEV_ADMIN_PASSWORD = 'repara24-dev';

export function isProduction() {
  return process.env.NODE_ENV === 'production';
}

export function adminPasswordConfigured() {
  return Boolean(String(process.env.ADMIN_PASSWORD || '').trim());
}

export function resolveAdminPassword() {
  const configured = String(process.env.ADMIN_PASSWORD || '').trim();
  if (configured) return { ok: true, password: configured, usingDevDefault: false };
  if (!isProduction()) return { ok: true, password: DEV_ADMIN_PASSWORD, usingDevDefault: true };
  return {
    ok: false,
    error: 'El acceso de operador no está configurado. Define ADMIN_PASSWORD en el servidor antes de entrar al panel.',
  };
}

export function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPin(pin, stored) {
  if (!stored || !pin) return false;
  const [scheme, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const actual = crypto.scryptSync(String(pin), salt, 32);
  const expected = Buffer.from(hash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function safeEqual(left, right) {
  const a = crypto.createHash('sha256').update(String(left || '')).digest();
  const b = crypto.createHash('sha256').update(String(right || '')).digest();
  return crypto.timingSafeEqual(a, b);
}

export function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function isFourDigitPin(pin) {
  return /^\d{4}$/.test(String(pin || ''));
}

export function isMexicanPhone(phone) {
  const digits = normalizePhone(phone);
  return /^[2-9]\d{9}$/.test(digits);
}

export function normalizeCustomerName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
}

export function isValidCustomerName(name) {
  const value = normalizeCustomerName(name);
  return value.length >= 2 && /[\p{L}]/u.test(value);
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function cookieFlags(maxAgeSec) {
  const parts = ['Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (isProduction()) parts.push('Secure');
  return parts.join('; ');
}

export function setSessionCookie(res, name, token) {
  res.append('Set-Cookie', `${name}=${encodeURIComponent(token)}; ${cookieFlags(SESSION_DAYS * 24 * 60 * 60)}`);
}

export function clearSessionCookie(res, name) {
  res.append('Set-Cookie', `${name}=; ${cookieFlags(0)}`);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function readBearer(req) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export function readCookieToken(req, cookieName) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[cookieName] || '';
}

export function readRequestToken(req, cookieName) {
  const bearer = readBearer(req);
  if (bearer) return bearer;
  return readCookieToken(req, cookieName);
}

export function createSession({ role, plumberId = null, customerId = null }) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = nowIso();
  const expires = new Date(Date.now() + SESSION_MS).toISOString();
  db.prepare(
    `INSERT INTO sessions (id, token_hash, role, plumber_id, customer_id, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(uid('ses'), hashToken(token), role, plumberId, customerId, created, expires);
  return { token, expires_at: expires };
}

export function destroySession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function destroySessionsFor({ role, plumberId = null, customerId = null }) {
  if (role === 'plumber' && plumberId) {
    db.prepare('DELETE FROM sessions WHERE role = ? AND plumber_id = ?').run(role, plumberId);
    return;
  }
  if (role === 'customer' && customerId) {
    db.prepare('DELETE FROM sessions WHERE role = ? AND customer_id = ?').run(role, customerId);
    return;
  }
  db.prepare('DELETE FROM sessions WHERE role = ?').run(role);
}

export function getSession(token, role) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND role = ?').get(hashToken(token), role);
  if (!row) return null;
  if (row.expires_at <= nowIso()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
    return null;
  }
  return row;
}

export function purgeExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
}

export function ensureDemoPins() {
  const missing = db.prepare(`SELECT id FROM plumbers WHERE pin_hash IS NULL OR pin_hash = ''`).all();
  if (!missing.length) return 0;
  const pinHash = hashPin('1234');
  const update = db.prepare('UPDATE plumbers SET pin_hash = ? WHERE id = ?');
  for (const row of missing) update.run(pinHash, row.id);
  return missing.length;
}

export function findPlumberByPhone(phone) {
  const wanted = normalizePhone(phone);
  if (wanted.length < 10) return null;
  const rows = db.prepare('SELECT * FROM plumbers').all();
  return rows.find((row) => normalizePhone(row.phone) === wanted) || null;
}

export function findCustomerByPhone(phone) {
  const wanted = normalizePhone(phone);
  if (wanted.length < 10) return null;
  const rows = db.prepare('SELECT * FROM customers').all();
  return rows.find((row) => normalizePhone(row.phone) === wanted) || null;
}
