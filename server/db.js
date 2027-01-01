import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(ROOT, 'uploads');
export const PRIVATE_DIR = process.env.PRIVATE_DIR || path.join(DATA_DIR, 'private');
export const SEED_UPLOAD_DIR = path.join(ROOT, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'repara24.sqlite');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_DIR, { recursive: true });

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
    pin_hash TEXT,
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

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL,
    plumber_id TEXT,
    customer_id TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS whatsapp_sessions (
    phone TEXT PRIMARY KEY,
    wa_id TEXT,
    step TEXT NOT NULL DEFAULT 'idle',
    draft_json TEXT NOT NULL DEFAULT '{}',
    active_folio TEXT,
    job_id TEXT,
    escalated INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id TEXT PRIMARY KEY,
    phone TEXT NOT NULL,
    direction TEXT NOT NULL,
    body TEXT,
    created_at TEXT NOT NULL
  );
`);

migrate();

function columnNames(table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((col) => col.name);
}

function migrate() {
  const plumberCols = columnNames('plumbers');
  if (!plumberCols.includes('pin_hash')) {
    db.exec('ALTER TABLE plumbers ADD COLUMN pin_hash TEXT');
  }
  if (!plumberCols.includes('legal_accepted_at')) {
    db.exec('ALTER TABLE plumbers ADD COLUMN legal_accepted_at TEXT');
  }
  if (!plumberCols.includes('legal_version')) {
    db.exec('ALTER TABLE plumbers ADD COLUMN legal_version TEXT');
  }
  const customerCols = columnNames('customers');
  if (!customerCols.includes('legal_accepted_at')) {
    db.exec('ALTER TABLE customers ADD COLUMN legal_accepted_at TEXT');
  }
  if (!customerCols.includes('legal_version')) {
    db.exec('ALTER TABLE customers ADD COLUMN legal_version TEXT');
  }
  const jobCols = columnNames('jobs');
  if (!jobCols.includes('access_token_hash')) {
    db.exec('ALTER TABLE jobs ADD COLUMN access_token_hash TEXT');
  }
  if (!jobCols.includes('cancelled_at')) {
    db.exec('ALTER TABLE jobs ADD COLUMN cancelled_at TEXT');
  }
  if (!jobCols.includes('cancel_reason')) {
    db.exec('ALTER TABLE jobs ADD COLUMN cancel_reason TEXT');
  }
  if (!jobCols.includes('legal_accepted_at')) {
    db.exec('ALTER TABLE jobs ADD COLUMN legal_accepted_at TEXT');
  }
  if (!jobCols.includes('legal_version')) {
    db.exec('ALTER TABLE jobs ADD COLUMN legal_version TEXT');
  }
  const sessionCols = columnNames('sessions');
  if (sessionCols.length && !sessionCols.includes('customer_id')) {
    db.exec('ALTER TABLE sessions ADD COLUMN customer_id TEXT');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL,
      plumber_id TEXT,
      customer_id TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_sessions_plumber ON sessions(plumber_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_customer ON sessions(customer_id);
    CREATE INDEX IF NOT EXISTS idx_jobs_customer ON jobs(customer_id);
    CREATE INDEX IF NOT EXISTS idx_jobs_folio ON jobs(warranty_folio);
    CREATE TABLE IF NOT EXISTS whatsapp_sessions (
      phone TEXT PRIMARY KEY,
      wa_id TEXT,
      step TEXT NOT NULL DEFAULT 'idle',
      draft_json TEXT NOT NULL DEFAULT '{}',
      active_folio TEXT,
      job_id TEXT,
      escalated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      direction TEXT NOT NULL,
      body TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_phone ON whatsapp_messages(phone, created_at);
  `);
  backfillJobFolios();
}

export function closeDb() {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch {
    // The process is shutting down; still try to close the handle.
  }
  db.close();
}

export function pingDb() {
  return db.prepare('SELECT 1 AS ok').get();
}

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

export function uniqueWarrantyFolio() {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const folio = warrantyFolio();
    const exists = db.prepare('SELECT id FROM jobs WHERE warranty_folio = ?').get(folio);
    if (!exists) return folio;
  }
  return `R24-GAR-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

export function backfillJobFolios() {
  const missing = db.prepare(`SELECT id FROM jobs WHERE warranty_folio IS NULL OR warranty_folio = ''`).all();
  const update = db.prepare('UPDATE jobs SET warranty_folio = ? WHERE id = ?');
  for (const row of missing) update.run(uniqueWarrantyFolio(), row.id);
  return missing.length;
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

const PRIVATE_PLUMBER_KEYS = ['phone', 'clabe', 'ine_url', 'ine', 'pin_hash', 'pin', 'wallet', 'held_mxn', 'ready_mxn', 'paid_mxn'];

export function publicPlumber(row, { includePrivate = false } = {}) {
  if (!row) return null;
  const verified = row.verification === 'verified';
  const active = Boolean(row.online);
  const rating = Number(row.rating_avg || 0);
  const base = {
    id: row.id,
    name: row.name,
    photo_url: row.photo_url,
    zone: row.zone,
    lat: row.lat,
    lng: row.lng,
    radius_km: row.radius_km,
    verification: row.verification,
    verified,
    online: active,
    active,
    rating,
    rating_avg: rating,
    rating_count: row.rating_count,
    jobs_completed: row.jobs_completed,
    priority_score: Number(row.priority_score || 0),
    bio: row.bio,
  };
  if (!includePrivate) return base;
  return {
    ...base,
    phone: row.phone,
    ine_url: row.ine_url,
    clabe: row.clabe,
    has_pin: Boolean(row.pin_hash),
    legal_accepted_at: row.legal_accepted_at || null,
    legal_version: row.legal_version || null,
  };
}

export function scrubPublicPayload(value) {
  if (Array.isArray(value)) return value.map(scrubPublicPayload);
  if (!value || typeof value !== 'object') return value;
  const next = {};
  for (const [key, nested] of Object.entries(value)) {
    if (PRIVATE_PLUMBER_KEYS.includes(key)) continue;
    next[key] = scrubPublicPayload(nested);
  }
  return next;
}
