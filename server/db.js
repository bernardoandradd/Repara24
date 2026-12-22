import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(ROOT, 'uploads');
export const SEED_UPLOAD_DIR = path.join(ROOT, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'repara24.sqlite');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    fee_mode TEXT NOT NULL DEFAULT 'flat',
    platform_fee_pct REAL NOT NULL DEFAULT 10,
    plumber_commission_pct REAL NOT NULL DEFAULT 8,
    customer_protection_pct REAL NOT NULL DEFAULT 4
  );

  CREATE TABLE IF NOT EXISTS services (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price_mxn INTEGER NOT NULL,
    keywords TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    rating_avg REAL NOT NULL DEFAULT 5,
    rating_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS plumbers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    photo_url TEXT,
    ine_url TEXT,
    clabe TEXT,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    zone TEXT NOT NULL,
    radius_km REAL NOT NULL DEFAULT 10,
    verification TEXT NOT NULL DEFAULT 'pending',
    online INTEGER NOT NULL DEFAULT 0,
    rating_avg REAL NOT NULL DEFAULT 5,
    rating_count INTEGER NOT NULL DEFAULT 0,
    jobs_completed INTEGER NOT NULL DEFAULT 0,
    priority_score REAL NOT NULL DEFAULT 80,
    bio TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    plumber_id TEXT,
    status TEXT NOT NULL,
    pricing_tier TEXT,
    service_id TEXT,
    service_name TEXT,
    quoted_mxn INTEGER,
    customer_fee_mxn INTEGER NOT NULL DEFAULT 0,
    total_mxn INTEGER,
    platform_fee_mxn INTEGER,
    plumber_payout_mxn INTEGER,
    change_total_mxn INTEGER NOT NULL DEFAULT 0,
    lat REAL,
    lng REAL,
    address TEXT,
    address_refs TEXT,
    zone TEXT,
    problem_text TEXT,
    diagnostic_json TEXT,
    schedule_date TEXT,
    schedule_window TEXT,
    payment_status TEXT NOT NULL DEFAULT 'none',
    payment_mode TEXT,
    stripe_session_id TEXT,
    warranty_folio TEXT,
    warranty_until TEXT,
    dispute_reason TEXT,
    dispute_status TEXT,
    channel TEXT NOT NULL DEFAULT 'web',
    eta_minutes INTEGER,
    created_at TEXT NOT NULL,
    paid_at TEXT,
    accepted_at TEXT,
    completed_at TEXT,
    released_at TEXT,
    FOREIGN KEY (customer_id) REFERENCES customers(id)
  );

  CREATE TABLE IF NOT EXISTS job_photos (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    url TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (job_id) REFERENCES jobs(id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    sender_role TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (job_id) REFERENCES jobs(id)
  );

  CREATE TABLE IF NOT EXISTS change_orders (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    items_json TEXT NOT NULL,
    total_mxn INTEGER NOT NULL,
    photo_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    paid_at TEXT,
    FOREIGN KEY (job_id) REFERENCES jobs(id)
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    from_role TEXT NOT NULL,
    stars INTEGER NOT NULL,
    comment TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (job_id, from_role),
    FOREIGN KEY (job_id) REFERENCES jobs(id)
  );

  CREATE TABLE IF NOT EXISTS payouts (
    id TEXT PRIMARY KEY,
    plumber_id TEXT NOT NULL,
    job_id TEXT,
    amount_mxn INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'ready',
    spei_reference TEXT,
    created_at TEXT NOT NULL,
    paid_at TEXT,
    FOREIGN KEY (plumber_id) REFERENCES plumbers(id)
  );

  CREATE TABLE IF NOT EXISTS omnichannel_leads (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    source_ref TEXT,
    name TEXT,
    phone_masked TEXT,
    message TEXT,
    job_id TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

export function nowIso() {
  return new Date().toISOString();
}

export function uid(prefix = '') {
  const raw = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  return prefix ? `${prefix}_${raw}` : raw;
}

export function warrantyFolio() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `R24-GAR-${code}`;
}

export function getSettings() {
  return db.prepare('SELECT * FROM settings WHERE id = 1').get();
}

export function parseJson(value, fallback = null) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function maskPhone(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 4) return '•••';
  return `•• •••• ${digits.slice(-4)}`;
}

export function scrubContact(text) {
  if (!text) return '';
  return String(text)
    .replace(/(\+?52)?[\s.-]*\d{2,3}[\s.-]*\d{3,4}[\s.-]*\d{4}/g, '[número oculto]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[correo oculto]');
}

export function publicPlumber(row, { includePrivate = false } = {}) {
  if (!row) return null;
  const base = {
    id: row.id,
    name: row.name,
    photo_url: row.photo_url,
    zone: row.zone,
    lat: row.lat,
    lng: row.lng,
    radius_km: row.radius_km,
    verification: row.verification,
    online: Boolean(row.online),
    rating_avg: Number(row.rating_avg || 0),
    rating_count: row.rating_count,
    jobs_completed: row.jobs_completed,
    priority_score: Number(row.priority_score || 0),
    bio: row.bio,
  };
  if (includePrivate) {
    return {
      ...base,
      phone: row.phone,
      ine_url: row.ine_url,
      clabe: row.clabe,
    };
  }
  return base;
}
