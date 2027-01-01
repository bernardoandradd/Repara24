import express from 'express';
import cors from 'cors';
import multer from 'multer';
import Stripe from 'stripe';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  db,
  UPLOAD_DIR,
  SEED_UPLOAD_DIR,
  PRIVATE_DIR,
  DATA_DIR,
  ROOT,
  nowIso,
  uid,
  uniqueWarrantyFolio,
  getSettings,
  parseJson,
  haversineKm,
  maskPhone,
  scrubContact,
  publicPlumber,
  scrubPublicPayload,
  closeDb,
  pingDb,
} from './db.js';
import { seedIfEmpty } from './seed.js';
import { runDiagnostic, summarizeAnswers } from './diagnostic.js';
import { feeBreakdown, getActiveService, listServices, matchCatalog, validateFeeSettings } from './pricing.js';
import {
  ADMIN_COOKIE,
  PLUMBER_COOKIE,
  CUSTOMER_COOKIE,
  resolveAdminPassword,
  hashPin,
  verifyPin,
  safeEqual,
  normalizePhone,
  isFourDigitPin,
  isMexicanPhone,
  isValidCustomerName,
  normalizeCustomerName,
  setSessionCookie,
  clearSessionCookie,
  readRequestToken,
  readCookieToken,
  createSession,
  destroySession,
  destroySessionsFor,
  getSession,
  purgeExpiredSessions,
  ensureDemoPins,
  findPlumberByPhone,
  findCustomerByPhone,
} from './auth.js';
import {
  applySecurityHeaders,
  clientIp,
  peekRateLimit,
  hitRateLimit,
  clearRateLimit,
  sendRateLimited,
  validateUploadedImage,
  discardUpload,
  assertWhatsappSignature,
  assertOmnichannelSignature,
  hashSecret,
  newAccessToken,
  tokensMatch,
} from './security.js';
import { LEGAL_VERSION, isLegalAccepted, legalAcceptanceError, legalStamp } from './legal.js';
import {
  handleWhatsappTurn,
  handleWhatsappWebhook,
  notifyWhatsappJobUpdate,
  getWhatsappSessionView,
  listWhatsappTranscript,
  whatsappCloudConfigured,
} from './whatsapp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MAP_CENTER = { lat: 20.6695, lng: -100.3408 };
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_FAIL_LIMIT = 5;
const LOOKUP_FAIL_LIMIT = 8;
const CANCELLABLE_STATUSES = new Set([
  'draft',
  'lead',
  'quoted',
  'awaiting_payment',
  'paid_searching',
  'accepted',
  'en_route',
  'on_site',
  'awaiting_change_order',
]);
const RADAR_PAYMENT_STATUSES = new Set(['held', 'pending_on_site']);
const PILOT_PAYMENT_MODES = new Set(['pilot_cash', 'pilot_transfer', 'cash_or_transfer']);
const ZONE_COORDS = {
  Zibatá: { lat: 20.6695, lng: -100.3408 },
  'El Refugio': { lat: 20.6548, lng: -100.3612 },
  Juriquilla: { lat: 20.7015, lng: -100.4468 },
  Zakia: { lat: 20.6862, lng: -100.3275 },
  Jurica: { lat: 20.6768, lng: -100.4472 },
  Centro: { lat: 20.5888, lng: -100.3899 },
  Querétaro: { lat: 20.5888, lng: -100.3899 },
};

seedIfEmpty();
ensureDemoPins();
purgeExpiredSessions();
migratePrivateDocuments();

const app = express();
app.set('trust proxy', 1);
app.use(applySecurityHeaders);
app.use(cors({ origin: true, credentials: true }));

const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safe = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    cb(null, `${Date.now()}-${uid('img')}${safe}`);
  },
});
const privateStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, PRIVATE_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safe = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    cb(null, `${Date.now()}-${uid('ine')}${safe}`);
  },
});
const imageFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();
  const extOk = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext);
  const mimeOk = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'].includes(mime);
  if (!extOk || !mimeOk) {
    const error = new Error('Solo se aceptan fotos JPEG, PNG o WebP.');
    error.status = 400;
    cb(error);
    return;
  }
  cb(null, true);
};
const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: imageFilter,
});
const uploadPrivate = multer({
  storage: privateStorage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: imageFilter,
});
const mixedStorage = multer.diskStorage({
  destination: (_req, file, cb) => cb(null, file.fieldname === 'ine' ? PRIVATE_DIR : UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safe = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    const prefix = file.fieldname === 'ine' ? 'ine' : 'img';
    cb(null, `${Date.now()}-${uid(prefix)}${safe}`);
  },
});
const uploadPlumberDocs = multer({
  storage: mixedStorage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: imageFilter,
});

function publicBase(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  return `${proto}://${req.get('host')}`;
}

function httpError(res, status, message) {
  return res.status(status).json({ error: message });
}

function backupStamp() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date()).replace(/-/g, '');
}

function plumberIneApiPath(plumberId, role = 'plumber') {
  return role === 'admin'
    ? `/api/admin/plumbers/${plumberId}/ine`
    : `/api/plumbers/${plumberId}/documents/ine`;
}

function privatePlumberView(row, role = 'plumber') {
  const view = publicPlumber(row, { includePrivate: true });
  if (!view) return null;
  return {
    ...view,
    ine_url: row.ine_url ? plumberIneApiPath(row.id, role) : null,
  };
}

function storedIneFilename(ineUrl) {
  const value = String(ineUrl || '');
  if (!value) return '';
  if (value.startsWith('private:')) return path.basename(value.slice(8));
  return path.basename(value);
}

function resolveInePath(plumber) {
  const filename = storedIneFilename(plumber?.ine_url);
  if (!filename) return null;
  const privatePath = path.join(PRIVATE_DIR, filename);
  if (fs.existsSync(privatePath)) return privatePath;
  const uploadPath = path.join(UPLOAD_DIR, filename);
  if (fs.existsSync(uploadPath)) return uploadPath;
  const seedPath = path.join(SEED_UPLOAD_DIR, filename);
  if (fs.existsSync(seedPath)) return seedPath;
  return null;
}

function migratePrivateDocuments() {
  fs.mkdirSync(PRIVATE_DIR, { recursive: true });
  const seedSrc = path.join(SEED_UPLOAD_DIR, 'seed-ine.svg');
  const seedDest = path.join(PRIVATE_DIR, 'seed-ine.svg');
  if (fs.existsSync(seedSrc) && !fs.existsSync(seedDest)) {
    fs.copyFileSync(seedSrc, seedDest);
  }
  const plumbers = db.prepare('SELECT id, ine_url FROM plumbers').all();
  for (const plumber of plumbers) {
    const current = String(plumber.ine_url || '');
    if (!current || current.startsWith('private:')) continue;
    const filename = storedIneFilename(current);
    if (!filename) continue;
    const dest = path.join(PRIVATE_DIR, filename);
    if (!fs.existsSync(dest)) {
      const candidates = [
        path.join(UPLOAD_DIR, filename),
        path.join(SEED_UPLOAD_DIR, filename),
      ];
      const source = candidates.find((candidate) => fs.existsSync(candidate));
      if (source) fs.copyFileSync(source, dest);
    }
    if (UPLOAD_DIR !== SEED_UPLOAD_DIR) {
      const uploaded = path.join(UPLOAD_DIR, filename);
      if (fs.existsSync(uploaded) && filename !== 'seed-ine.svg') fs.unlinkSync(uploaded);
    }
    db.prepare('UPDATE plumbers SET ine_url = ? WHERE id = ?').run(`private:${filename}`, plumber.id);
  }
}

function isBlockedPublicUpload(filename) {
  const base = path.basename(filename || '');
  if (!base || base === 'seed-ine.svg') return true;
  const rows = db.prepare('SELECT ine_url FROM plumbers WHERE ine_url IS NOT NULL').all();
  return rows.some((row) => storedIneFilename(row.ine_url) === base);
}

function collectUploadedFiles(req) {
  const files = [];
  if (req.file) files.push(req.file);
  if (req.files) {
    for (const group of Object.values(req.files)) {
      if (Array.isArray(group)) files.push(...group);
    }
  }
  return files;
}

function rejectInvalidImages(req, res) {
  for (const file of collectUploadedFiles(req)) {
    const result = validateUploadedImage(file);
    if (!result.ok) {
      for (const uploaded of collectUploadedFiles(req)) discardUpload(uploaded);
      httpError(res, 400, result.error);
      return false;
    }
  }
  return true;
}

function savePrivateIne(file) {
  if (!file) return null;
  return `private:${file.filename}`;
}

function attachSessions(req, _res, next) {
  req.adminSession = getSession(readRequestToken(req, ADMIN_COOKIE), 'admin');
  const plumberToken = readCookieToken(req, PLUMBER_COOKIE) || readRequestToken(req, PLUMBER_COOKIE);
  const plumberSession = getSession(plumberToken, 'plumber');
  req.plumberSession = plumberSession;
  req.plumberToken = plumberToken;
  const plumber = plumberSession?.plumber_id ? getPlumber(plumberSession.plumber_id) : null;
  req.suspendedPlumber = null;
  if (plumber?.verification === 'suspended') {
    destroySession(plumberToken);
    req.plumberSession = null;
    req.suspendedPlumber = plumber;
    req.plumber = null;
  } else {
    req.plumber = plumber;
  }
  const customerToken = readCookieToken(req, CUSTOMER_COOKIE);
  const customerSession = getSession(customerToken, 'customer');
  req.customerSession = customerSession;
  req.customer = customerSession?.customer_id ? getCustomer(customerSession.customer_id) : null;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.adminSession) return httpError(res, 401, 'Inicia sesión de operador para continuar.');
  next();
}

function requirePlumber(req, res, next) {
  if (req.suspendedPlumber) {
    return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  }
  if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
  next();
}

function readJobAccessToken(req) {
  return String(
    req.headers['x-job-token'] ||
    req.query?.token ||
    req.body?.access_token ||
    ''
  ).trim();
}

function customerCanAccessJob(req, job) {
  if (!job) return false;
  if (req.adminSession) return true;
  if (req.customer && req.customer.id === job.customer_id) return true;
  return tokensMatch(readJobAccessToken(req), job.access_token_hash);
}

function requireCustomerJob(req, res, job) {
  if (!job) {
    httpError(res, 404, 'Servicio no encontrado');
    return false;
  }
  if (customerCanAccessJob(req, job)) return true;
  if (!req.customer && !readJobAccessToken(req) && !req.adminSession) {
    httpError(res, 401, 'Entra con tu teléfono o el enlace privado de tu servicio.');
    return false;
  }
  httpError(res, 404, 'Servicio no encontrado');
  return false;
}

function issueCustomerSession(res, customerId) {
  const session = createSession({ role: 'customer', customerId });
  setSessionCookie(res, CUSTOMER_COOKIE, session.token);
  return session;
}

function upsertCustomer({ name, phone }) {
  const normalizedPhone = normalizePhone(phone);
  const normalizedName = normalizeCustomerName(name);
  let customer = findCustomerByPhone(normalizedPhone);
  if (!customer) {
    const id = uid('cust');
    db.prepare(
      'INSERT INTO customers (id, name, phone, rating_avg, rating_count, created_at) VALUES (?, ?, ?, 5, 0, ?)'
    ).run(id, normalizedName, normalizedPhone, nowIso());
    return getCustomer(id);
  }
  db.prepare('UPDATE customers SET name = ?, phone = ? WHERE id = ?').run(
    normalizedName || customer.name,
    normalizedPhone,
    customer.id
  );
  return getCustomer(customer.id);
}

function issueJobAccess(jobId) {
  const token = newAccessToken();
  db.prepare('UPDATE jobs SET access_token_hash = ? WHERE id = ?').run(hashSecret(token), jobId);
  return token;
}

function serializeCustomerJob(job, extra = {}) {
  return { ...serializeJob(job, { role: 'customer' }), ...extra };
}

function authRateKey(kind, req, extra = '') {
  return `${kind}:${clientIp(req)}${extra ? `:${extra}` : ''}`;
}

function guardAuthAttempt(req, res, key, limit, message) {
  const current = peekRateLimit(key, limit, AUTH_WINDOW_MS);
  if (current.blocked) {
    sendRateLimited(res, current.retryAfter, message);
    return false;
  }
  return true;
}

function recordAuthFailure(key, limit) {
  return hitRateLimit(key, limit, AUTH_WINDOW_MS);
}

function sendPrivateFile(res, filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return httpError(res, 404, 'Archivo no encontrado.');
  }
  const ext = path.extname(filePath).toLowerCase();
  const types = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
  };
  res.setHeader('Content-Type', types[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(filePath);
}

function deleteJobGraph(jobId) {
  const photos = jobPhotos(jobId);
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM reviews WHERE job_id = ?').run(jobId);
    db.prepare('DELETE FROM messages WHERE job_id = ?').run(jobId);
    db.prepare('DELETE FROM change_orders WHERE job_id = ?').run(jobId);
    db.prepare('DELETE FROM job_photos WHERE job_id = ?').run(jobId);
    db.prepare('DELETE FROM payouts WHERE job_id = ?').run(jobId);
    db.prepare('DELETE FROM omnichannel_leads WHERE job_id = ?').run(jobId);
    db.prepare('DELETE FROM jobs WHERE id = ?').run(jobId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  for (const photo of photos) {
    const filename = path.basename(photo.url || '');
    if (!filename || filename.startsWith('seed-') || filename.startsWith('plumber-')) continue;
    const filePath = path.join(UPLOAD_DIR, filename);
    if (fs.existsSync(filePath)) fs.unlink(filePath, () => {});
  }
}

function cancelJobRecord(job, { reason, actor }) {
  if (!CANCELLABLE_STATUSES.has(job.status)) {
    const error = new Error('Este servicio ya no se puede cancelar. Si el trabajo terminó, abre una disputa.');
    error.status = 400;
    throw error;
  }
  const refunded = job.payment_status === 'held';
  db.prepare(
    `UPDATE jobs SET status = 'cancelled', payment_status = ?, cancelled_at = ?, cancel_reason = ?, dispute_status = CASE WHEN dispute_status = 'open' THEN 'resolved_refund' ELSE dispute_status END
     WHERE id = ?`
  ).run(refunded ? 'refunded' : job.payment_status, nowIso(), reason || null, job.id);
  const who = actor === 'admin' ? 'El operador' : 'El cliente';
  addMessage(
    job.id,
    'system',
    refunded
      ? `${who} canceló el servicio. El pago demo se reembolsó y ya no se buscará plomero.`
      : `${who} canceló el servicio.`
  );
  return getJob(job.id);
}

function plumberOwnsJob(plumber, job) {
  return Boolean(plumber && job && job.plumber_id === plumber.id);
}

function plumberCanViewJob(plumber, job) {
  if (!plumber || !job) return false;
  if (job.plumber_id === plumber.id) return true;
  return job.status === 'paid_searching' && RADAR_PAYMENT_STATUSES.has(job.payment_status) && !job.plumber_id;
}

function jobIsOnRadar(job) {
  return Boolean(job && job.status === 'paid_searching' && RADAR_PAYMENT_STATUSES.has(job.payment_status) && !job.plumber_id);
}

function coordsForZone(zone, lat, lng) {
  const named = ZONE_COORDS[String(zone || '').trim()];
  const nextLat = Number(lat);
  const nextLng = Number(lng);
  if (Number.isFinite(nextLat) && Number.isFinite(nextLng)) {
    return { lat: nextLat, lng: nextLng };
  }
  if (named) return named;
  return { ...MAP_CENTER };
}

function trackingPath(folio) {
  return folio ? `/?folio=${encodeURIComponent(folio)}` : '/';
}

function trackingUrl(req, folio) {
  return `${publicBase(req)}${trackingPath(folio)}`;
}

function paymentLabel(job) {
  if (!job) return 'Sin pago';
  if (job.payment_mode === 'pilot_cash') return 'Efectivo al finalizar';
  if (job.payment_mode === 'pilot_transfer') return 'Transferencia piloto';
  if (job.payment_mode === 'cash_or_transfer') return 'Transferencia / Efectivo al finalizar';
  if (job.payment_mode === 'stripe') return 'Tarjeta';
  if (job.payment_mode === 'demo') return 'Pagado / Demo';
  if (job.payment_status === 'pending_on_site') return 'Pago en sitio / Transferencia piloto';
  if (job.payment_status === 'held') return 'Pago retenido';
  return job.payment_status || 'Sin pago';
}

function applyCatalogQuote(jobId, { service, customName, customPrice, problemText }) {
  const quoted = Math.round(Number(customPrice != null ? customPrice : service?.price_mxn) || 0);
  if (quoted <= 0) {
    const error = new Error('El precio debe ser mayor a cero.');
    error.status = 400;
    throw error;
  }
  const fees = feeBreakdown(quoted);
  const name = customName || service?.name || 'Servicio de plomería';
  db.prepare(
    `UPDATE jobs SET pricing_tier = ?, service_id = ?, service_name = ?,
      quoted_mxn = ?, customer_fee_mxn = ?, total_mxn = ?, platform_fee_mxn = ?, plumber_payout_mxn = ?,
      problem_text = COALESCE(?, problem_text)
     WHERE id = ?`
  ).run(
    service ? 'catalog' : 'custom',
    service?.id || null,
    name,
    fees.quoted_mxn,
    fees.customer_fee_mxn,
    fees.total_mxn,
    fees.platform_fee_mxn,
    fees.plumber_payout_mxn,
    problemText || null,
    jobId
  );
  return getJob(jobId);
}

function dispatchJobToRadar(jobId, { paymentMode, paymentStatus }) {
  const job = getJob(jobId);
  if (!job) {
    const error = new Error('Servicio no encontrado');
    error.status = 404;
    throw error;
  }
  const folio = job.warranty_folio || uniqueWarrantyFolio();
  db.prepare(
    `UPDATE jobs SET status = 'paid_searching', payment_status = ?, payment_mode = ?,
      warranty_folio = ?, paid_at = ?, schedule_date = COALESCE(schedule_date, ?),
      schedule_window = COALESCE(schedule_window, 'Lo antes posible')
     WHERE id = ?`
  ).run(
    paymentStatus,
    paymentMode,
    folio,
    nowIso(),
    new Date().toISOString().slice(0, 10),
    jobId
  );
  addMessage(
    jobId,
    'system',
    paymentStatus === 'pending_on_site'
      ? `Pedido publicado en el radar. Folio ${folio}. El pago se cobra al finalizar (${paymentLabel({ payment_mode: paymentMode, payment_status: paymentStatus })}).`
      : `Pago retenido en garantía. Folio ${folio}. Estamos buscando un plomero verificado cerca de ti.`
  );
  return getJob(jobId);
}

function resolvePaymentChoice(rawMode) {
  const mode = String(rawMode || 'demo').trim();
  if (mode === 'stripe') return { paymentMode: 'stripe', paymentStatus: 'held' };
  if (mode === 'demo' || mode === 'paid_demo') return { paymentMode: 'demo', paymentStatus: 'held' };
  if (mode === 'pilot_cash' || mode === 'cash' || mode === 'efectivo') {
    return { paymentMode: 'pilot_cash', paymentStatus: 'pending_on_site' };
  }
  if (mode === 'pilot_transfer' || mode === 'transfer' || mode === 'transferencia') {
    return { paymentMode: 'pilot_transfer', paymentStatus: 'pending_on_site' };
  }
  if (mode === 'cash_or_transfer' || mode === 'efectivo_o_transferencia') {
    return { paymentMode: 'cash_or_transfer', paymentStatus: 'pending_on_site' };
  }
  const error = new Error('Elige un método de pago válido.');
  error.status = 400;
  throw error;
}

function getCustomer(id) {
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
}

function getPlumber(id) {
  return db.prepare('SELECT * FROM plumbers WHERE id = ?').get(id);
}

function getJob(id) {
  return db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
}

function jobPhotos(jobId) {
  return db.prepare('SELECT * FROM job_photos WHERE job_id = ? ORDER BY created_at').all(jobId);
}

function jobMessages(jobId) {
  return db.prepare('SELECT * FROM messages WHERE job_id = ? ORDER BY created_at').all(jobId);
}

function jobChangeOrders(jobId) {
  return db
    .prepare('SELECT * FROM change_orders WHERE job_id = ? ORDER BY created_at')
    .all(jobId)
    .map((row) => ({ ...row, items: parseJson(row.items_json, []) }));
}

function jobReviews(jobId) {
  return db.prepare('SELECT * FROM reviews WHERE job_id = ? ORDER BY created_at').all(jobId);
}

function addMessage(jobId, senderRole, body) {
  const row = {
    id: uid('msg'),
    job_id: jobId,
    sender_role: senderRole,
    body: scrubContact(body),
    created_at: nowIso(),
  };
  db.prepare(
    'INSERT INTO messages (id, job_id, sender_role, body, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(row.id, row.job_id, row.sender_role, row.body, row.created_at);
  return row;
}

function addPhoto(jobId, kind, url) {
  const row = { id: uid('ph'), job_id: jobId, kind, url, created_at: nowIso() };
  db.prepare(
    'INSERT INTO job_photos (id, job_id, kind, url, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(row.id, row.job_id, row.kind, row.url, row.created_at);
  return row;
}

function recalcJobMoney(job, extraQuoted = 0) {
  const quoted = Math.round(Number(job.quoted_mxn || 0) + Number(extraQuoted || 0));
  const fees = feeBreakdown(quoted);
  db.prepare(
    `UPDATE jobs SET quoted_mxn = ?, customer_fee_mxn = ?, total_mxn = ?, platform_fee_mxn = ?, plumber_payout_mxn = ?, change_total_mxn = ?
     WHERE id = ?`
  ).run(
    quoted,
    fees.customer_fee_mxn,
    fees.total_mxn,
    fees.platform_fee_mxn,
    fees.plumber_payout_mxn,
    Number(job.change_total_mxn || 0) + Number(extraQuoted || 0),
    job.id
  );
  return getJob(job.id);
}

function applyQuote(jobId) {
  const job = getJob(jobId);
  const diagnostic = parseJson(job.diagnostic_json, {});
  const match = matchCatalog(job.problem_text, diagnostic.answers || []);
  const fees = feeBreakdown(match.service.price_mxn);
  db.prepare(
    `UPDATE jobs SET status = 'quoted', pricing_tier = ?, service_id = ?, service_name = ?,
      quoted_mxn = ?, customer_fee_mxn = ?, total_mxn = ?, platform_fee_mxn = ?, plumber_payout_mxn = ?,
      diagnostic_json = ?
     WHERE id = ?`
  ).run(
    match.tier,
    match.service.id,
    match.service.name,
    fees.quoted_mxn,
    fees.customer_fee_mxn,
    fees.total_mxn,
    fees.platform_fee_mxn,
    fees.plumber_payout_mxn,
    JSON.stringify({ ...diagnostic, quote_reason: match.reason, quote_tier: match.tier }),
    jobId
  );
  return { job: getJob(jobId), match, fees };
}

function markPaid(jobId, mode, sessionId = null) {
  const job = getJob(jobId);
  if (!job) throw new Error('Servicio no encontrado');
  if (job.payment_status === 'held' || job.payment_status === 'released') return job;
  const folio = job.warranty_folio || uniqueWarrantyFolio();
  db.prepare(
    `UPDATE jobs SET status = 'paid_searching', payment_status = 'held', payment_mode = ?, stripe_session_id = ?,
      warranty_folio = ?, paid_at = ? WHERE id = ?`
  ).run(mode, sessionId, folio, nowIso(), jobId);
  addMessage(
    jobId,
    'system',
    `Pago retenido en garantía. Folio de garantía ${folio}. Estamos buscando un plomero verificado cerca de ti.`
  );
  return getJob(jobId);
}

function createPayoutIfNeeded(job) {
  if (!job?.plumber_id) return;
  const existing = db.prepare('SELECT id FROM payouts WHERE job_id = ?').get(job.id);
  if (existing) return;
  db.prepare(
    `INSERT INTO payouts (id, plumber_id, job_id, amount_mxn, status, created_at)
     VALUES (?, ?, ?, ?, 'ready', ?)`
  ).run(uid('pay'), job.plumber_id, job.id, job.plumber_payout_mxn, nowIso());
}

function releaseJob(jobId, reason) {
  const job = getJob(jobId);
  if (!job || job.status === 'released') return job;
  const until = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
  const pendingPilot = job.payment_status === 'pending_on_site';
  db.prepare(
    `UPDATE jobs SET status = 'released', payment_status = ?, released_at = ?, warranty_until = ? WHERE id = ?`
  ).run(pendingPilot ? 'pending_on_site' : 'released', nowIso(), until, jobId);
  if (job.plumber_id) {
    if (!pendingPilot) createPayoutIfNeeded(job);
    db.prepare(
      `UPDATE plumbers SET jobs_completed = jobs_completed + 1,
        priority_score = MIN(100, priority_score + 0.4) WHERE id = ?`
    ).run(job.plumber_id);
  }
  addMessage(
    jobId,
    'system',
    pendingPilot
      ? `${reason} El operador confirmará el cobro en sitio o por transferencia. Garantía digital ${job.warranty_folio} vigente 30 días.`
      : `${reason} El pago se liberó al plomero. Garantía digital ${job.warranty_folio} vigente 30 días.`
  );
  return getJob(jobId);
}

function markPilotCollected(jobId) {
  const job = getJob(jobId);
  if (!job) {
    const error = new Error('Servicio no encontrado');
    error.status = 404;
    throw error;
  }
  if (!PILOT_PAYMENT_MODES.has(job.payment_mode) && job.payment_status !== 'pending_on_site') {
    const error = new Error('Este servicio no está pendiente de cobro piloto.');
    error.status = 400;
    throw error;
  }
  if (job.payment_status === 'released') return job;
  const nextStatus = job.status === 'released' ? 'released' : 'held';
  db.prepare(`UPDATE jobs SET payment_status = ? WHERE id = ?`).run(nextStatus, job.id);
  const updated = getJob(job.id);
  if (updated.status === 'released') createPayoutIfNeeded(updated);
  addMessage(job.id, 'system', 'El operador confirmó el cobro piloto. El pago queda registrado.');
  return getJob(job.id);
}

function autoReleaseDueJobs() {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const due = db
    .prepare(
      `SELECT id FROM jobs WHERE status = 'completed' AND payment_status IN ('held', 'pending_on_site')
       AND (dispute_status IS NULL OR dispute_status != 'open') AND completed_at IS NOT NULL AND completed_at <= ?`
    )
    .all(cutoff);
  for (const row of due) {
    releaseJob(row.id, 'Pasaron 24 horas sin disputa.');
  }
}

function serializeJob(job, viewer = {}) {
  if (!job) return null;
  const customer = getCustomer(job.customer_id);
  const plumber = job.plumber_id ? getPlumber(job.plumber_id) : null;
  const photos = jobPhotos(job.id);
  const diagnostic = parseJson(job.diagnostic_json, null);
  const accepted = Boolean(job.plumber_id) && !['paid_searching', 'quoted', 'draft', 'lead', 'awaiting_payment'].includes(job.status);
  const isPlumberViewer = viewer.role === 'plumber';
  const hideExact = isPlumberViewer && job.status === 'paid_searching';

  const approxLat = job.lat == null ? null : Math.round(job.lat * 100) / 100;
  const approxLng = job.lng == null ? null : Math.round(job.lng * 100) / 100;

  return {
    id: job.id,
    status: job.status,
    pricing_tier: job.pricing_tier,
    service_id: job.service_id,
    service_name: job.service_name,
    quoted_mxn: job.quoted_mxn,
    customer_fee_mxn: job.customer_fee_mxn,
    total_mxn: job.total_mxn,
    platform_fee_mxn: job.platform_fee_mxn,
    plumber_payout_mxn: job.plumber_payout_mxn,
    change_total_mxn: job.change_total_mxn,
    lat: hideExact ? approxLat : job.lat,
    lng: hideExact ? approxLng : job.lng,
    address: hideExact ? null : job.address,
    address_refs: hideExact ? null : job.address_refs,
    zone: job.zone,
    problem_text: job.problem_text,
    diagnostic,
    schedule_date: job.schedule_date,
    schedule_window: job.schedule_window,
    payment_status: job.payment_status,
    payment_mode: job.payment_mode,
    warranty_folio: job.warranty_folio,
    tracking_path: trackingPath(job.warranty_folio),
    payment_label: paymentLabel(job),
    warranty_until: job.warranty_until,
    dispute_reason: job.dispute_reason,
    dispute_status: job.dispute_status,
    cancelled_at: job.cancelled_at,
    cancel_reason: job.cancel_reason,
    legal_accepted_at: job.legal_accepted_at || null,
    legal_version: job.legal_version || null,
    channel: job.channel,
    eta_minutes: job.eta_minutes,
    created_at: job.created_at,
    paid_at: job.paid_at,
    accepted_at: job.accepted_at,
    completed_at: job.completed_at,
    released_at: job.released_at,
    photos,
    change_orders: jobChangeOrders(job.id),
    reviews: jobReviews(job.id),
    customer: customer
      ? {
          id: customer.id,
          name: customer.name,
          rating_avg: customer.rating_avg,
          rating_count: customer.rating_count,
          phone_masked: maskPhone(customer.phone),
          ...(viewer.role === 'admin' ? { phone: customer.phone } : {}),
        }
      : null,
    plumber: plumber
      ? {
          ...publicPlumber(plumber),
          eta_minutes: job.eta_minutes,
        }
      : null,
    chat_unlocked: accepted && Boolean(job.plumber_id),
    exact_address_unlocked: !hideExact && Boolean(job.address),
  };
}

function refreshRatings(job) {
  const reviews = jobReviews(job.id);
  const customerReview = reviews.find((r) => r.from_role === 'customer');
  const plumberReview = reviews.find((r) => r.from_role === 'plumber');
  if (customerReview && job.plumber_id) {
    const plumber = getPlumber(job.plumber_id);
    const count = plumber.rating_count + (plumber.rating_count === 0 ? 1 : 0);
    // Recompute from all customer reviews for this plumber.
    const stats = db
      .prepare(
        `SELECT AVG(r.stars) AS avg, COUNT(*) AS n
         FROM reviews r JOIN jobs j ON j.id = r.job_id
         WHERE j.plumber_id = ? AND r.from_role = 'customer'`
      )
      .get(job.plumber_id);
    db.prepare('UPDATE plumbers SET rating_avg = ?, rating_count = ?, priority_score = ? WHERE id = ?').run(
      Number(stats.avg || plumber.rating_avg),
      stats.n,
      Math.min(100, Math.round((Number(stats.avg || 5) / 5) * 70 + Math.min(stats.n, 30))),
      job.plumber_id
    );
    void count;
  }
  if (plumberReview) {
    const stats = db
      .prepare(
        `SELECT AVG(r.stars) AS avg, COUNT(*) AS n
         FROM reviews r JOIN jobs j ON j.id = r.job_id
         WHERE j.customer_id = ? AND r.from_role = 'plumber'`
      )
      .get(job.customer_id);
    db.prepare('UPDATE customers SET rating_avg = ?, rating_count = ? WHERE id = ?').run(
      Number(stats.avg || 5),
      stats.n,
      job.customer_id
    );
  }
}

function zoneFromCoords(lat, lng) {
  const zones = [
    ['Zibatá', 20.6695, -100.3408],
    ['El Refugio', 20.6548, -100.3612],
    ['Juriquilla', 20.7015, -100.4468],
    ['Zakia', 20.6862, -100.3275],
    ['Querétaro', 20.5888, -100.3899],
  ];
  let best = zones[0];
  let bestKm = Infinity;
  for (const zone of zones) {
    const km = haversineKm(lat, lng, zone[1], zone[2]);
    if (km < bestKm) {
      bestKm = km;
      best = zone;
    }
  }
  return best[0];
}

app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), (req, res) => {
  if (!stripe) return httpError(res, 400, 'Stripe no está configurado.');
  let event = req.body;
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (secret) {
    try {
      event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], secret);
    } catch (error) {
      return httpError(res, 400, `Webhook inválido: ${error.message}`);
    }
  } else {
    try {
      event = JSON.parse(req.body.toString('utf8'));
    } catch {
      return httpError(res, 400, 'JSON inválido');
    }
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const jobId = session.metadata?.jobId;
    const changeOrderId = session.metadata?.changeOrderId;
    if (changeOrderId) {
      payChangeOrder(changeOrderId, 'stripe');
    } else if (jobId) {
      markPaid(jobId, 'stripe', session.id);
    }
  }
  res.json({ received: true });
});

app.use(express.json({
  limit: '2mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  },
}));
app.use(express.urlencoded({
  extended: true,
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  },
}));
app.use('/uploads', (req, res, next) => {
  if (isBlockedPublicUpload(req.path)) {
    return res.status(404).json({ error: 'Archivo no encontrado.' });
  }
  next();
});
app.use('/uploads', express.static(UPLOAD_DIR));
if (SEED_UPLOAD_DIR !== UPLOAD_DIR) {
  app.use('/uploads', express.static(SEED_UPLOAD_DIR));
}
app.use('/uploads', (_req, res) => {
  res.status(404).json({ error: 'Archivo no encontrado.' });
});

app.use(attachSessions);

app.use((req, _res, next) => {
  if (req.path.startsWith('/api/')) autoReleaseDueJobs();
  next();
});

app.use((req, res, next) => {
  if (!req.path.startsWith('/api/admin/')) return next();
  if (req.path === '/api/admin/login' || req.path === '/api/admin/logout' || req.path === '/api/admin/session') {
    return next();
  }
  return requireAdmin(req, res, next);
});

app.get('/api/health', (_req, res) => {
  const timestamp = nowIso();
  try {
    pingDb();
    res.json({ ok: true, brand: 'Repara24', db: 'ok', timestamp });
  } catch (error) {
    console.error('Healthcheck de SQLite falló', error);
    res.status(503).json({ ok: false, brand: 'Repara24', db: 'error', timestamp });
  }
});

app.post('/api/admin/login', (req, res) => {
  const resolved = resolveAdminPassword();
  if (!resolved.ok) return httpError(res, 503, resolved.error);
  const key = authRateKey('admin', req);
  if (!guardAuthAttempt(req, res, key, AUTH_FAIL_LIMIT, 'Demasiados intentos de acceso de operador. Espera unos minutos e inténtalo de nuevo.')) {
    return;
  }
  const password = String(req.body?.password || '');
  if (!password) return httpError(res, 400, 'Escribe la contraseña de operador.');
  if (!safeEqual(password, resolved.password)) {
    const failed = recordAuthFailure(key, AUTH_FAIL_LIMIT);
    if (failed.blocked) {
      return sendRateLimited(res, failed.retryAfter, 'Demasiados intentos de acceso de operador. Espera unos minutos e inténtalo de nuevo.');
    }
    return httpError(res, 401, 'La contraseña de operador no es correcta.');
  }
  clearRateLimit(key);
  destroySessionsFor({ role: 'admin' });
  const session = createSession({ role: 'admin' });
  setSessionCookie(res, ADMIN_COOKIE, session.token);
  res.json({
    ok: true,
    role: 'admin',
    token: session.token,
    expires_at: session.expires_at,
    using_dev_default: resolved.usingDevDefault,
  });
});

app.post('/api/admin/logout', (req, res) => {
  destroySession(readRequestToken(req, ADMIN_COOKIE));
  clearSessionCookie(res, ADMIN_COOKIE);
  res.json({ ok: true });
});

app.get('/api/admin/session', (req, res) => {
  const resolved = resolveAdminPassword();
  res.json({
    authenticated: Boolean(req.adminSession),
    role: req.adminSession ? 'admin' : null,
    login_available: resolved.ok,
    login_error: resolved.ok ? null : resolved.error,
    using_dev_default: Boolean(resolved.ok && resolved.usingDevDefault),
  });
});

app.get('/api/admin/backup', (_req, res) => {
  const filename = `repara24-backup-${backupStamp()}.sqlite`;
  const tmp = path.join(DATA_DIR, `backup-tmp-${Date.now()}-${uid('bak')}.sqlite`);
  const cleanup = () => fs.unlink(tmp, () => {});
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    res.download(tmp, filename, (error) => {
      cleanup();
      if (error && !res.headersSent) {
        console.error('No se pudo enviar el respaldo', error);
        httpError(res, 500, 'No se pudo generar el respaldo de la base.');
      }
    });
  } catch (error) {
    cleanup();
    console.error('No se pudo generar el respaldo', error);
    if (!res.headersSent) httpError(res, 500, 'No se pudo generar el respaldo de la base.');
  }
});

app.post('/api/plumbers/login', (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const pin = String(req.body?.pin || '');
  if (phone.length < 10) return httpError(res, 400, 'Escribe tu teléfono a 10 dígitos.');
  if (!isFourDigitPin(pin)) return httpError(res, 400, 'El PIN debe tener 4 dígitos.');
  const key = authRateKey('plumber', req, phone);
  if (!guardAuthAttempt(req, res, key, AUTH_FAIL_LIMIT, 'Demasiados intentos de PIN. Espera unos minutos e inténtalo de nuevo.')) {
    return;
  }
  const plumber = findPlumberByPhone(phone);
  if (!plumber || !verifyPin(pin, plumber.pin_hash)) {
    const failed = recordAuthFailure(key, AUTH_FAIL_LIMIT);
    if (failed.blocked) {
      return sendRateLimited(res, failed.retryAfter, 'Demasiados intentos de PIN. Espera unos minutos e inténtalo de nuevo.');
    }
    return httpError(res, 401, 'Teléfono o PIN incorrectos.');
  }
  if (plumber.verification === 'suspended') {
    return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  }
  clearRateLimit(key);
  destroySessionsFor({ role: 'plumber', plumberId: plumber.id });
  const session = createSession({ role: 'plumber', plumberId: plumber.id });
  setSessionCookie(res, PLUMBER_COOKIE, session.token);
  res.json({
    ok: true,
    token: session.token,
    expires_at: session.expires_at,
    plumber: privatePlumberView(plumber),
  });
});

app.post('/api/plumbers/logout', (req, res) => {
  destroySession(readRequestToken(req, PLUMBER_COOKIE));
  clearSessionCookie(res, PLUMBER_COOKIE);
  res.json({ ok: true });
});

app.get('/api/plumbers/session', (req, res) => {
  if (req.suspendedPlumber) {
    clearSessionCookie(res, PLUMBER_COOKIE);
    return res.json({
      authenticated: false,
      plumber: null,
      suspended: true,
      error: 'Tu cuenta está suspendida. Habla con el operador del piloto.',
    });
  }
  res.json({
    authenticated: Boolean(req.plumber),
    plumber: req.plumber ? privatePlumberView(req.plumber) : null,
  });
});

app.get('/api/plumbers/me', requirePlumber, (req, res) => {
  res.json(privatePlumberView(req.plumber));
});

app.get('/api/plumbers/:id/documents/ine', (req, res) => {
  const plumber = getPlumber(req.params.id);
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  const isOwner = req.plumber && req.plumber.id === plumber.id;
  if (!req.adminSession && !isOwner) {
    return httpError(res, 401, 'No tienes permiso para ver este documento.');
  }
  return sendPrivateFile(res, resolveInePath(plumber));
});

app.get('/api/admin/plumbers/:id/ine', (req, res) => {
  const plumber = getPlumber(req.params.id);
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  return sendPrivateFile(res, resolveInePath(plumber));
});

app.get('/api/customer/session', (req, res) => {
  res.json({
    authenticated: Boolean(req.customer),
    customer: req.customer
      ? { id: req.customer.id, name: req.customer.name, phone_masked: maskPhone(req.customer.phone) }
      : null,
  });
});

app.post('/api/customer/logout', (req, res) => {
  destroySession(readCookieToken(req, CUSTOMER_COOKIE));
  clearSessionCookie(res, CUSTOMER_COOKIE);
  res.json({ ok: true });
});

app.post('/api/customer/lookup', (req, res) => {
  const key = authRateKey('lookup', req);
  if (!guardAuthAttempt(req, res, key, LOOKUP_FAIL_LIMIT, 'Demasiados intentos de búsqueda. Espera unos minutos e inténtalo de nuevo.')) {
    return;
  }
  const folio = String(req.body?.folio || '').trim().toUpperCase();
  const phone = normalizePhone(req.body?.phone);
  if (!folio) return httpError(res, 400, 'Escribe el folio de tu servicio.');
  if (!isMexicanPhone(phone)) return httpError(res, 400, 'Escribe tu teléfono a 10 dígitos.');
  const job = db.prepare('SELECT * FROM jobs WHERE warranty_folio = ?').get(folio);
  const customer = job ? getCustomer(job.customer_id) : null;
  if (!job || !customer || normalizePhone(customer.phone) !== phone) {
    const failed = recordAuthFailure(key, LOOKUP_FAIL_LIMIT);
    if (failed.blocked) {
      return sendRateLimited(res, failed.retryAfter, 'Demasiados intentos de búsqueda. Espera unos minutos e inténtalo de nuevo.');
    }
    return httpError(res, 404, 'No encontramos un servicio con ese folio y teléfono.');
  }
  clearRateLimit(key);
  issueCustomerSession(res, customer.id);
  const jobs = db.prepare('SELECT * FROM jobs WHERE customer_id = ? ORDER BY created_at DESC').all(customer.id);
  res.json({
    ok: true,
    customer: { id: customer.id, name: customer.name, phone_masked: maskPhone(customer.phone) },
    job: serializeCustomerJob(job),
    jobs: jobs.map((row) => serializeCustomerJob(row)),
  });
});

app.get('/api/bootstrap', (_req, res) => {
  const plumbers = db.prepare('SELECT * FROM plumbers ORDER BY name').all().map((p) => publicPlumber(p));
  res.json(scrubPublicPayload({
    brand: 'Repara24',
    tagline: 'PLOMERÍA DE CONFIANZA',
    stripe_enabled: Boolean(stripe),
    ai_enabled: Boolean(process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY),
    settings: getSettings(),
    services: listServices({ activeOnly: true }),
    plumbers,
    map_center: MAP_CENTER,
    legal_version: LEGAL_VERSION,
  }));
});

app.get('/api/legal', (_req, res) => {
  res.json({
    version: LEGAL_VERSION,
    pages: {
      terminos: '/terminos',
      privacidad: '/privacidad',
      garantia: '/garantia',
    },
  });
});

app.get('/api/services', (_req, res) => {
  res.json(listServices());
});

app.post('/api/jobs', (req, res) => {
  const name = req.body.customer_name || req.customer?.name;
  const phone = req.body.customer_phone || req.customer?.phone;
  if (!isValidCustomerName(name)) return httpError(res, 400, 'Escribe tu nombre.');
  if (!isMexicanPhone(phone)) return httpError(res, 400, 'Escribe tu teléfono a 10 dígitos.');

  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return httpError(res, 400, 'Marca la ubicación en el mapa.');
  }
  const address = String(req.body.address || '').trim();
  if (address.length < 5) return httpError(res, 400, 'Escribe la calle y el número.');

  const customer = upsertCustomer({ name, phone });
  issueCustomerSession(res, customer.id);

  const id = uid('job');
  db.prepare(
    `INSERT INTO jobs (
      id, customer_id, status, lat, lng, address, address_refs, zone, channel, created_at, payment_status
    ) VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, 'none')`
  ).run(
    id,
    customer.id,
    lat,
    lng,
    address,
    String(req.body.address_refs || '').trim(),
    req.body.zone || zoneFromCoords(lat, lng),
    req.body.channel || 'web',
    nowIso()
  );
  const accessToken = issueJobAccess(id);
  res.status(201).json(serializeCustomerJob(getJob(id), { access_token: accessToken }));
});

app.get('/api/jobs', (req, res) => {
  autoReleaseDueJobs();
  const role = req.query.role || 'customer';
  let rows;
  if (role === 'admin') {
    if (!req.adminSession) return httpError(res, 401, 'Inicia sesión de operador para continuar.');
    rows = db.prepare('SELECT * FROM jobs ORDER BY created_at DESC').all();
  } else if (role === 'plumber') {
    if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
    if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
    rows = db
      .prepare(
        `SELECT * FROM jobs
         WHERE plumber_id = ? OR (status = 'paid_searching' AND payment_status IN ('held', 'pending_on_site'))
         ORDER BY created_at DESC`
      )
      .all(req.plumber.id);
  } else {
    if (!req.customer) return httpError(res, 401, 'Entra con tu teléfono o el enlace privado de tu servicio.');
    rows = db.prepare('SELECT * FROM jobs WHERE customer_id = ? ORDER BY created_at DESC').all(req.customer.id);
  }
  const payload = rows.map((job) => serializeJob(job, { role, plumber_id: req.plumber?.id }));
  res.json(role === 'customer' ? scrubPublicPayload(payload) : payload);
});

app.get('/api/jobs/:id', (req, res) => {
  autoReleaseDueJobs();
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  const role = req.query.role || 'customer';
  if (role === 'admin') {
    if (!req.adminSession) return httpError(res, 401, 'Inicia sesión de operador para continuar.');
  }
  if (role === 'plumber') {
    if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
    if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
    if (!plumberCanViewJob(req.plumber, job)) {
      return httpError(res, 403, 'Solo puedes ver tus servicios asignados.');
    }
  }
  if (role === 'customer' && !requireCustomerJob(req, res, job)) return;
  const payload = serializeJob(job, { role });
  res.json(role === 'customer' ? scrubPublicPayload(payload) : payload);
});

app.get('/api/jobs/:id/live', (req, res) => {
  autoReleaseDueJobs();
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  const role = req.query.role || 'customer';
  if (role === 'plumber') {
    if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
    if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
    if (!plumberCanViewJob(req.plumber, job)) {
      return httpError(res, 403, 'Solo puedes ver tus servicios asignados.');
    }
  } else if (role === 'admin') {
    if (!req.adminSession) return httpError(res, 401, 'Inicia sesión de operador para continuar.');
  } else if (!requireCustomerJob(req, res, job)) {
    return;
  }
  const payload = serializeJob(job, { role });
  res.json({
    live: true,
    polled_at: nowIso(),
    job: role === 'customer' ? scrubPublicPayload(payload) : payload,
  });
});

app.post('/api/jobs/:id/problem', (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  const text = String(req.body.problem_text || '').trim();
  if (text.length < 8) return httpError(res, 400, 'Cuéntanos un poco más del problema.');
  db.prepare('UPDATE jobs SET problem_text = ? WHERE id = ?').run(text, job.id);
  res.json(serializeJob(getJob(job.id), { role: 'customer' }));
});

app.post('/api/jobs/:id/diagnose', async (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  if (!job.problem_text) return httpError(res, 400, 'Primero describe el problema.');
  try {
    const diagnostic = await runDiagnostic(job.problem_text);
    db.prepare('UPDATE jobs SET diagnostic_json = ? WHERE id = ?').run(JSON.stringify(diagnostic), job.id);
    res.json({ diagnostic, job: serializeJob(getJob(job.id), { role: 'customer' }) });
  } catch (error) {
    res.status(500).json({ error: error.message || 'No se pudo diagnosticar' });
  }
});

app.post('/api/jobs/:id/answers', (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  const diagnostic = parseJson(job.diagnostic_json, {});
  const answers = Array.isArray(req.body.answers) ? req.body.answers : [];
  if (answers.length < 3) return httpError(res, 400, 'Contesta las preguntas del diagnóstico.');
  const summary = summarizeAnswers(diagnostic, answers);
  db.prepare('UPDATE jobs SET diagnostic_json = ? WHERE id = ?').run(
    JSON.stringify({ ...diagnostic, answers, summary: summary.summary || diagnostic.summary, narrative: summary.narrative }),
    job.id
  );
  res.json(serializeJob(getJob(job.id), { role: 'customer' }));
});

app.post('/api/jobs/:id/photos', upload.single('photo'), (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  if (!req.file) return httpError(res, 400, 'Sube una foto del problema.');
  if (!rejectInvalidImages(req, res)) return;
  const kind = req.body.kind || 'problem';
  if (kind !== 'problem') {
    if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
    if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
    if (!plumberOwnsJob(req.plumber, job)) return httpError(res, 403, 'Solo puedes subir fotos de tus servicios.');
  } else if (!requireCustomerJob(req, res, job)) {
    discardUpload(req.file);
    return;
  }
  const photo = addPhoto(job.id, kind, `/uploads/${req.file.filename}`);
  res.status(201).json({ photo, job: serializeJob(getJob(job.id), { role: req.body.role || 'customer' }) });
});

app.post('/api/jobs/:id/schedule', (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  const photos = jobPhotos(job.id).filter((p) => p.kind === 'problem');
  if (!photos.length) return httpError(res, 400, 'La foto del problema es obligatoria.');
  if (!req.body.schedule_date || !req.body.schedule_window) {
    return httpError(res, 400, 'Elige fecha y horario.');
  }
  db.prepare('UPDATE jobs SET schedule_date = ?, schedule_window = ? WHERE id = ?').run(
    req.body.schedule_date,
    req.body.schedule_window,
    job.id
  );
  const quoted = applyQuote(job.id);
  res.json({
    job: serializeJob(quoted.job, { role: 'customer' }),
    quote: {
      tier: quoted.match.tier,
      reason: quoted.match.reason,
      service: quoted.match.service,
      fees: quoted.fees,
    },
  });
});

app.post('/api/jobs/:id/pay-demo', (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  if (!job.total_mxn) return httpError(res, 400, 'Todavía no hay cotización.');
  const paid = markPaid(job.id, 'demo');
  res.json(serializeJob(paid, { role: 'customer' }));
});

app.post('/api/jobs/:id/pay-pilot', (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  if (!job.total_mxn) return httpError(res, 400, 'Todavía no hay cotización.');
  try {
    const choice = resolvePaymentChoice(req.body?.method || req.body?.payment_mode || 'pilot_cash');
    if (!PILOT_PAYMENT_MODES.has(choice.paymentMode)) {
      return httpError(res, 400, 'Usa transferencia o efectivo al finalizar para el cobro piloto.');
    }
    const paid = dispatchJobToRadar(job.id, choice);
    res.json(serializeJob(paid, { role: 'customer' }));
  } catch (error) {
    httpError(res, error.status || 400, error.message);
  }
});

app.post('/api/jobs/book', upload.single('photo'), (req, res) => {
  if (req.file && !rejectInvalidImages(req, res)) return;
  const name = req.body.customer_name || req.customer?.name;
  const phone = req.body.customer_phone || req.customer?.phone;
  if (!isValidCustomerName(name)) return httpError(res, 400, 'Escribe tu nombre.');
  if (!isMexicanPhone(phone)) return httpError(res, 400, 'Escribe tu teléfono a 10 dígitos.');
  const service = getActiveService(req.body.service_id);
  if (!service) return httpError(res, 400, 'Elige un servicio del catálogo.');
  const problem = String(req.body.problem_text || '').trim();
  if (problem.length < 8) return httpError(res, 400, 'Cuéntanos un poco más del problema.');
  const address = String(req.body.address || '').trim();
  if (address.length < 5) return httpError(res, 400, 'Escribe la calle, número o colonia.');
  if (!req.file) return httpError(res, 400, 'Sube una foto del problema.');
  if (!isLegalAccepted(req.body.legal_accepted)) return httpError(res, 400, legalAcceptanceError('customer'));

  const zone = String(req.body.zone || '').trim();
  const coords = coordsForZone(zone, req.body.lat, req.body.lng);
  const customer = upsertCustomer({ name, phone });
  const stamp = legalStamp();
  db.prepare('UPDATE customers SET legal_accepted_at = ?, legal_version = ? WHERE id = ?').run(
    stamp.legal_accepted_at,
    stamp.legal_version,
    customer.id
  );
  issueCustomerSession(res, customer.id);

  const id = uid('job');
  db.prepare(
    `INSERT INTO jobs (
      id, customer_id, status, lat, lng, address, address_refs, zone, problem_text, channel, created_at, payment_status, warranty_folio, legal_accepted_at, legal_version
    ) VALUES (?, ?, 'quoted', ?, ?, ?, ?, ?, ?, ?, ?, 'none', ?, ?, ?)`
  ).run(
    id,
    customer.id,
    coords.lat,
    coords.lng,
    address,
    String(req.body.address_refs || '').trim(),
    zone || zoneFromCoords(coords.lat, coords.lng),
    problem,
    req.body.channel || 'web',
    nowIso(),
    uniqueWarrantyFolio(),
    stamp.legal_accepted_at,
    stamp.legal_version
  );
  addPhoto(id, 'problem', `/uploads/${req.file.filename}`);
  applyCatalogQuote(id, { service, problemText: problem });
  const accessToken = issueJobAccess(id);

  try {
    const paymentMode = String(req.body.payment_mode || 'demo');
    if (paymentMode === 'stripe' && stripe) {
      const job = getJob(id);
      return res.status(201).json(serializeCustomerJob(job, { access_token: accessToken, checkout_required: true }));
    }
    const choice = resolvePaymentChoice(paymentMode === 'stripe' ? 'demo' : paymentMode);
    const dispatched = dispatchJobToRadar(id, choice);
    res.status(201).json(serializeCustomerJob(dispatched, { access_token: accessToken }));
  } catch (error) {
    httpError(res, error.status || 400, error.message);
  }
});

app.post('/api/jobs/:id/checkout', async (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  if (!job.total_mxn) return httpError(res, 400, 'Todavía no hay cotización.');
  if (!stripe) {
    return res.json({ mode: 'demo', job: serializeJob(job, { role: 'customer' }) });
  }
  const origin = publicBase(req);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    success_url: `${origin}/cliente?job=${job.id}&paid=1`,
    cancel_url: `${origin}/cliente?job=${job.id}`,
    metadata: { jobId: job.id },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'mxn',
          unit_amount: Math.round(job.total_mxn * 100),
          product_data: {
            name: `Repara24 · ${job.service_name || 'Servicio de plomería'}`,
            description: 'Pago protegido. Se retiene en garantía hasta confirmar el trabajo.',
          },
        },
      },
    ],
  });
  db.prepare('UPDATE jobs SET stripe_session_id = ?, status = ? WHERE id = ?').run(
    session.id,
    'awaiting_payment',
    job.id
  );
  res.json({ mode: 'stripe', url: session.url, session_id: session.id });
});

app.get('/api/jobs/:id/messages', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  if (req.query.role === 'plumber') {
    if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
    if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
    if (!plumberOwnsJob(req.plumber, job)) return httpError(res, 403, 'Solo puedes ver el chat de tus servicios.');
  } else if (req.adminSession) {
    // Admin can inspect the protected chat.
  } else if (!requireCustomerJob(req, res, job)) {
    return;
  }
  res.json(jobMessages(job.id));
});

app.post('/api/jobs/:id/messages', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  const role = req.body.role === 'plumber' ? 'plumber' : 'customer';
  if (role === 'plumber') {
    if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
    if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
    if (!plumberOwnsJob(req.plumber, job)) return httpError(res, 403, 'Solo puedes escribir en tus servicios.');
  } else if (!requireCustomerJob(req, res, job)) {
    return;
  }
  if (!job.plumber_id) return httpError(res, 400, 'El chat se abre cuando un plomero acepta.');
  const body = String(req.body.body || '').trim();
  if (!body) return httpError(res, 400, 'Escribe un mensaje.');
  const message = addMessage(job.id, role, body);
  res.status(201).json(message);
});

app.post('/api/jobs/:id/accept', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
  const plumber = req.plumber;
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  if (plumber.verification !== 'verified') {
    return httpError(res, 403, 'Tu perfil todavía no está verificado.');
  }
  if (!plumber.online) return httpError(res, 400, 'Ponte en línea para aceptar servicios.');
  if (job.status !== 'paid_searching' || job.plumber_id) {
    return httpError(res, 409, 'Este servicio ya fue tomado.');
  }
  const km = haversineKm(plumber.lat, plumber.lng, job.lat, job.lng);
  if (km > plumber.radius_km + 2) {
    return httpError(res, 400, 'Este servicio queda fuera de tu radio.');
  }
  const eta = Math.max(8, Math.round((km / 22) * 60 + 6));
  const result = db
    .prepare(
      `UPDATE jobs SET plumber_id = ?, status = 'accepted', accepted_at = ?, eta_minutes = ?
       WHERE id = ? AND plumber_id IS NULL AND status = 'paid_searching'`
    )
    .run(plumber.id, nowIso(), eta, job.id);
  if (!result.changes) return httpError(res, 409, 'Este servicio ya fue tomado.');
  addMessage(
    job.id,
    'system',
    `${plumber.name} aceptó el servicio. El chat ya está abierto. Los teléfonos no se comparten.`
  );
  const acceptedJob = getJob(job.id);
  notifyWhatsappJobUpdate(acceptedJob, 'accepted').catch((error) => {
    console.error('No se pudo avisar por WhatsApp la aceptación', error);
  });
  res.json(serializeJob(acceptedJob, { role: 'plumber' }));
});

app.post('/api/jobs/:id/status', upload.single('photo'), (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  if (req.file && !rejectInvalidImages(req, res)) return;
  if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
  if (!plumberOwnsJob(req.plumber, job)) return httpError(res, 403, 'Solo puedes actualizar tus servicios asignados.');
  const next = req.body.status;
  const allowed = {
    accepted: ['en_route'],
    en_route: ['on_site'],
    on_site: ['completed'],
    awaiting_change_order: ['on_site'],
  };
  if (!allowed[job.status]?.includes(next)) {
    return httpError(res, 400, 'Ese cambio de estado no está permitido ahora.');
  }
  if (next === 'completed') {
    if (!req.file && !jobPhotos(job.id).some((p) => p.kind === 'completion')) {
      return httpError(res, 400, 'Sube una foto del trabajo terminado.');
    }
    if (req.file) addPhoto(job.id, 'completion', `/uploads/${req.file.filename}`);
    db.prepare(`UPDATE jobs SET status = 'completed', completed_at = ?, eta_minutes = 0 WHERE id = ?`).run(
      nowIso(),
      job.id
    );
    addMessage(job.id, 'system', 'El plomero marcó el trabajo como terminado. Revisa y confirma para liberar el pago.');
  } else {
    db.prepare('UPDATE jobs SET status = ? WHERE id = ?').run(next, job.id);
    const labels = { en_route: 'El plomero va en camino.', on_site: 'El plomero ya llegó al domicilio.' };
    addMessage(job.id, 'system', labels[next] || `Estado: ${next}`);
  }
  const updatedJob = getJob(job.id);
  notifyWhatsappJobUpdate(updatedJob, next).catch((error) => {
    console.error('No se pudo avisar por WhatsApp el cambio de estado', error);
  });
  res.json(serializeJob(updatedJob, { role: 'plumber' }));
});

app.post('/api/jobs/:id/change-orders', upload.single('photo'), (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  if (req.file && !rejectInvalidImages(req, res)) return;
  if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
  if (!plumberOwnsJob(req.plumber, job)) return httpError(res, 403, 'Solo puedes enviar adicionales de tus servicios.');
  if (!['on_site', 'awaiting_change_order'].includes(job.status)) {
    return httpError(res, 400, 'Las órdenes de adicional se crean cuando el plomero ya está en sitio.');
  }
  let items = [];
  try {
    items = typeof req.body.items === 'string' ? JSON.parse(req.body.items) : req.body.items;
  } catch {
    return httpError(res, 400, 'Los conceptos del adicional no son válidos.');
  }
  if (!Array.isArray(items) || !items.length) return httpError(res, 400, 'Agrega al menos un concepto.');
  const normalized = items.map((item) => ({
    concept: String(item.concept || '').trim(),
    amount_mxn: Math.round(Number(item.amount_mxn) || 0),
    service_id: item.service_id || null,
  }));
  if (normalized.some((item) => !item.concept || item.amount_mxn <= 0)) {
    return httpError(res, 400, 'Cada concepto necesita nombre y monto en MXN.');
  }
  const total = normalized.reduce((sum, item) => sum + item.amount_mxn, 0);
  const photoUrl = req.file ? `/uploads/${req.file.filename}` : null;
  const id = uid('chg');
  db.prepare(
    `INSERT INTO change_orders (id, job_id, items_json, total_mxn, photo_url, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?)`
  ).run(id, job.id, JSON.stringify(normalized), total, photoUrl, nowIso());
  db.prepare(`UPDATE jobs SET status = 'awaiting_change_order' WHERE id = ?`).run(job.id);
  addMessage(
    job.id,
    'system',
    `Orden de adicional por $${total.toLocaleString('es-MX')} MXN. Apruébala y págala en la app antes de que se haga el trabajo extra.`
  );
  res.status(201).json(serializeJob(getJob(job.id), { role: 'plumber' }));
});

function payChangeOrder(changeOrderId, mode) {
  const order = db.prepare('SELECT * FROM change_orders WHERE id = ?').get(changeOrderId);
  if (!order) throw new Error('Adicional no encontrado');
  if (order.status === 'paid') return getJob(order.job_id);
  db.prepare(`UPDATE change_orders SET status = 'paid', paid_at = ? WHERE id = ?`).run(nowIso(), order.id);
  const job = getJob(order.job_id);
  recalcJobMoney(job, order.total_mxn);
  db.prepare(`UPDATE jobs SET status = 'on_site', payment_status = 'held', payment_mode = COALESCE(payment_mode, ?) WHERE id = ?`).run(
    mode,
    job.id
  );
  addMessage(job.id, 'system', `Adicional pagado y retenido en garantía. El plomero ya puede continuar.`);
  return getJob(job.id);
}

app.post('/api/change-orders/:id/pay-demo', (req, res) => {
  try {
    const order = db.prepare('SELECT * FROM change_orders WHERE id = ?').get(req.params.id);
    if (!order) return httpError(res, 404, 'Adicional no encontrado');
    const job = getJob(order.job_id);
    if (!requireCustomerJob(req, res, job)) return;
    const paid = payChangeOrder(req.params.id, 'demo');
    res.json(serializeJob(paid, { role: 'customer' }));
  } catch (error) {
    httpError(res, 400, error.message);
  }
});

app.post('/api/change-orders/:id/checkout', async (req, res) => {
  const order = db.prepare('SELECT * FROM change_orders WHERE id = ?').get(req.params.id);
  if (!order) return httpError(res, 404, 'Adicional no encontrado');
  const job = getJob(order.job_id);
  if (!requireCustomerJob(req, res, job)) return;
  if (!stripe) return res.json({ mode: 'demo' });
  const origin = publicBase(req);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    success_url: `${origin}/cliente?job=${order.job_id}&paid=1`,
    cancel_url: `${origin}/cliente?job=${order.job_id}`,
    metadata: { jobId: order.job_id, changeOrderId: order.id },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'mxn',
          unit_amount: Math.round(order.total_mxn * 100),
          product_data: { name: 'Repara24 · Orden de adicional' },
        },
      },
    ],
  });
  res.json({ mode: 'stripe', url: session.url });
});

app.post('/api/change-orders/:id/reject', (req, res) => {
  const order = db.prepare('SELECT * FROM change_orders WHERE id = ?').get(req.params.id);
  if (!order) return httpError(res, 404, 'Adicional no encontrado');
  const job = getJob(order.job_id);
  if (!requireCustomerJob(req, res, job)) return;
  db.prepare(`UPDATE change_orders SET status = 'rejected' WHERE id = ?`).run(order.id);
  db.prepare(`UPDATE jobs SET status = 'on_site' WHERE id = ?`).run(order.job_id);
  addMessage(order.job_id, 'system', 'El cliente rechazó la orden de adicional. El trabajo original continúa.');
  res.json(serializeJob(getJob(order.job_id), { role: 'customer' }));
});

app.post('/api/jobs/:id/confirm', (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  if (job.status !== 'completed') return httpError(res, 400, 'El trabajo todavía no está marcado como terminado.');
  if (job.dispute_status === 'open') return httpError(res, 400, 'Hay una disputa abierta.');
  const released = releaseJob(job.id, 'El cliente confirmó que el trabajo terminó.');
  res.json(serializeJob(released, { role: 'customer' }));
});

app.post('/api/jobs/:id/dispute', (req, res) => {
  const job = getJob(req.params.id);
  if (!requireCustomerJob(req, res, job)) return;
  const reason = String(req.body.reason || '').trim();
  if (reason.length < 6) return httpError(res, 400, 'Cuéntanos qué pasó.');
  db.prepare(`UPDATE jobs SET dispute_status = 'open', dispute_reason = ? WHERE id = ?`).run(reason, job.id);
  addMessage(job.id, 'system', 'Se abrió una disputa. El pago sigue retenido mientras el operador la revisa.');
  res.json(serializeJob(getJob(job.id), { role: 'customer' }));
});

app.post('/api/jobs/:id/cancel', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  const asAdmin = Boolean(req.adminSession);
  if (!asAdmin && !requireCustomerJob(req, res, job)) return;
  try {
    const cancelled = cancelJobRecord(job, {
      reason: String(req.body?.reason || '').trim() || null,
      actor: asAdmin ? 'admin' : 'customer',
    });
    res.json(serializeJob(cancelled, { role: asAdmin ? 'admin' : 'customer' }));
  } catch (error) {
    httpError(res, error.status || 400, error.message);
  }
});

app.post('/api/jobs/:id/reviews', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  if (!['completed', 'released'].includes(job.status)) {
    return httpError(res, 400, 'Las calificaciones se abren al terminar el trabajo.');
  }
  const role = req.body.role === 'plumber' ? 'plumber' : 'customer';
  if (role === 'plumber') {
    if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
    if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
    if (!plumberOwnsJob(req.plumber, job)) return httpError(res, 403, 'Solo puedes calificar a clientes de tus servicios.');
  } else if (!requireCustomerJob(req, res, job)) {
    return;
  }
  const stars = Number(req.body.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return httpError(res, 400, 'Elige de 1 a 5 estrellas.');
  try {
    db.prepare(
      'INSERT INTO reviews (id, job_id, from_role, stars, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(uid('rv'), job.id, role, stars, String(req.body.comment || '').trim(), nowIso());
  } catch {
    return httpError(res, 409, 'Esta calificación ya se envió.');
  }
  refreshRatings(job);
  res.status(201).json(serializeJob(getJob(job.id), { role }));
});

app.get('/api/warranty/:folio', (req, res) => {
  const job = db.prepare('SELECT * FROM jobs WHERE warranty_folio = ?').get(req.params.folio);
  if (!job) return httpError(res, 404, 'No encontramos esa garantía.');
  res.json({
    folio: job.warranty_folio,
    brand: 'Repara24',
    tagline: 'PLOMERÍA DE CONFIANZA',
    service_name: job.service_name,
    zone: job.zone,
    payment_status: job.payment_status,
    warranty_until: job.warranty_until,
    paid_at: job.paid_at,
    status: job.status,
    tied_to_in_app_payment: job.payment_status === 'held' || job.payment_status === 'released',
  });
});

app.get('/api/plumber/radar', (req, res) => {
  if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
  const plumber = req.plumber;
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  const open = db
    .prepare(`SELECT * FROM jobs WHERE status = 'paid_searching' AND payment_status IN ('held', 'pending_on_site') ORDER BY paid_at DESC`)
    .all()
    .filter((job) => haversineKm(plumber.lat, plumber.lng, job.lat, job.lng) <= plumber.radius_km + 2)
    .map((job) => serializeJob(job, { role: 'plumber' }));
  const mine = db
    .prepare(
      `SELECT * FROM jobs WHERE plumber_id = ? AND status NOT IN ('released') ORDER BY created_at DESC`
    )
    .all(plumber.id)
    .map((job) => serializeJob(job, { role: 'plumber' }));
  res.json({
    plumber: privatePlumberView(plumber),
    open_jobs: open,
    active_jobs: mine,
  });
});

app.post('/api/plumber/:id/online', (req, res) => {
  if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
  if (req.params.id !== req.plumber.id) return httpError(res, 403, 'Solo puedes cambiar tu propia disponibilidad.');
  const plumber = req.plumber;
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  if (plumber.verification !== 'verified' && req.body.online) {
    return httpError(res, 403, 'Cuando verifiquen tu INE y CLABE podrás ponerte en línea.');
  }
  db.prepare('UPDATE plumbers SET online = ? WHERE id = ?').run(req.body.online ? 1 : 0, plumber.id);
  res.json(privatePlumberView(getPlumber(plumber.id)));
});

app.patch('/api/plumber/:id', uploadPlumberDocs.fields([{ name: 'photo', maxCount: 1 }, { name: 'ine', maxCount: 1 }]), (req, res) => {
  if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
  if (req.params.id !== req.plumber.id) return httpError(res, 403, 'Solo puedes editar tu propio perfil.');
  const plumber = req.plumber;
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  if (!rejectInvalidImages(req, res)) return;
  const clabe = req.body.clabe != null ? String(req.body.clabe).replace(/\D/g, '') : plumber.clabe;
  if (clabe && clabe.length !== 18) return httpError(res, 400, 'La CLABE debe tener 18 dígitos.');
  const nextPhone = req.body.phone != null ? String(req.body.phone).trim() : plumber.phone;
  if (nextPhone && normalizePhone(nextPhone).length < 10) {
    return httpError(res, 400, 'El teléfono debe tener 10 dígitos.');
  }
  if (nextPhone) {
    const taken = findPlumberByPhone(nextPhone);
    if (taken && taken.id !== plumber.id) return httpError(res, 409, 'Ese teléfono ya está registrado.');
  }
  let pinHash = plumber.pin_hash;
  if (req.body.pin != null && String(req.body.pin).trim()) {
    if (!isFourDigitPin(req.body.pin)) return httpError(res, 400, 'El PIN debe tener 4 dígitos.');
    pinHash = hashPin(req.body.pin);
  }
  const photo = req.files?.photo?.[0] ? `/uploads/${req.files.photo[0].filename}` : plumber.photo_url;
  const ine = req.files?.ine?.[0] ? savePrivateIne(req.files.ine[0]) : plumber.ine_url;
  db.prepare(
    `UPDATE plumbers SET name = ?, phone = ?, clabe = ?, radius_km = ?, zone = ?, lat = ?, lng = ?, bio = ?,
      photo_url = ?, ine_url = ?, pin_hash = ? WHERE id = ?`
  ).run(
    req.body.name || plumber.name,
    nextPhone || plumber.phone,
    clabe,
    Number(req.body.radius_km || plumber.radius_km),
    req.body.zone || plumber.zone,
    Number(req.body.lat || plumber.lat),
    Number(req.body.lng || plumber.lng),
    req.body.bio ?? plumber.bio,
    photo,
    ine,
    pinHash,
    plumber.id
  );
  res.json(privatePlumberView(getPlumber(plumber.id)));
});

app.post('/api/plumber/register', uploadPlumberDocs.fields([{ name: 'photo', maxCount: 1 }, { name: 'ine', maxCount: 1 }]), (req, res) => {
  if (!rejectInvalidImages(req, res)) return;
  const clabe = String(req.body.clabe || '').replace(/\D/g, '');
  const name = String(req.body.name || '').trim();
  const phone = String(req.body.phone || '').trim();
  const pin = String(req.body.pin || '');
  if (!name) return httpError(res, 400, 'Escribe tu nombre.');
  if (normalizePhone(phone).length < 10) return httpError(res, 400, 'Escribe tu teléfono a 10 dígitos.');
  if (!isFourDigitPin(pin)) return httpError(res, 400, 'Elige un PIN de 4 dígitos.');
  if (findPlumberByPhone(phone)) return httpError(res, 409, 'Ese teléfono ya está registrado. Entra con tu PIN.');
  if (clabe.length !== 18) return httpError(res, 400, 'La CLABE debe tener 18 dígitos.');
  if (!req.files?.ine?.[0]) return httpError(res, 400, 'Sube foto de tu INE.');
  if (!isLegalAccepted(req.body.legal_accepted)) return httpError(res, 400, legalAcceptanceError('plumber'));
  const stamp = legalStamp();
  const id = uid('pl');
  const lat = Number(req.body.lat || MAP_CENTER.lat);
  const lng = Number(req.body.lng || MAP_CENTER.lng);
  db.prepare(
    `INSERT INTO plumbers (
      id, name, phone, photo_url, ine_url, clabe, lat, lng, zone, radius_km, verification, online,
      rating_avg, rating_count, jobs_completed, priority_score, bio, pin_hash, created_at, legal_accepted_at, legal_version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 5, 0, 0, 70, ?, ?, ?, ?, ?)`
  ).run(
    id,
    name,
    phone,
    req.files?.photo?.[0] ? `/uploads/${req.files.photo[0].filename}` : '/uploads/plumber-carlos.svg',
    savePrivateIne(req.files.ine[0]),
    clabe,
    lat,
    lng,
    req.body.zone || zoneFromCoords(lat, lng),
    Number(req.body.radius_km || 10),
    req.body.bio || '',
    hashPin(pin),
    nowIso(),
    stamp.legal_accepted_at,
    stamp.legal_version
  );
  const plumber = getPlumber(id);
  const session = createSession({ role: 'plumber', plumberId: id });
  setSessionCookie(res, PLUMBER_COOKIE, session.token);
  res.status(201).json({
    ...privatePlumberView(plumber),
    token: session.token,
  });
});

app.get('/api/plumber/:id/wallet', (req, res) => {
  if (req.suspendedPlumber) return httpError(res, 403, 'Tu cuenta está suspendida. Habla con el operador del piloto.');
  if (!req.plumber) return httpError(res, 401, 'Entra con tu teléfono y PIN de 4 dígitos.');
  if (req.params.id !== req.plumber.id) return httpError(res, 403, 'Solo puedes ver tu propia billetera.');
  const plumber = req.plumber;
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  const heldJobs = db
    .prepare(
      `SELECT * FROM jobs WHERE plumber_id = ? AND payment_status = 'held' AND status NOT IN ('cancelled')`
    )
    .all(plumber.id);
  const held = heldJobs.reduce((sum, job) => sum + Number(job.plumber_payout_mxn || 0), 0);
  const payouts = db.prepare('SELECT * FROM payouts WHERE plumber_id = ? ORDER BY created_at DESC').all(plumber.id);
  const ready = payouts.filter((p) => p.status === 'ready').reduce((sum, p) => sum + p.amount_mxn, 0);
  const paid = payouts.filter((p) => p.status === 'paid').reduce((sum, p) => sum + p.amount_mxn, 0);
  res.json({
    plumber: privatePlumberView(plumber),
    held_mxn: held,
    ready_mxn: ready,
    paid_mxn: paid,
    held_jobs: heldJobs.map((job) => serializeJob(job, { role: 'plumber' })),
    payouts,
  });
});

app.get('/api/admin/overview', (_req, res) => {
  autoReleaseDueJobs();
  const jobs = db.prepare('SELECT * FROM jobs ORDER BY created_at DESC').all().map((job) => serializeJob(job, { role: 'admin' }));
  const plumbers = db.prepare('SELECT * FROM plumbers ORDER BY verification, name').all().map((p) => privatePlumberView(p, 'admin'));
  const payouts = db
    .prepare(
      `SELECT p.*, pl.name AS plumber_name, pl.clabe FROM payouts p JOIN plumbers pl ON pl.id = p.plumber_id ORDER BY p.created_at DESC`
    )
    .all();
  res.json({
    settings: getSettings(),
    services: listServices({ activeOnly: false }),
    jobs,
    plumbers,
    payouts,
    leads: db.prepare('SELECT * FROM omnichannel_leads ORDER BY created_at DESC LIMIT 50').all().map((lead) => {
      const job = lead.job_id ? getJob(lead.job_id) : null;
      return {
        ...lead,
        warranty_folio: job?.warranty_folio || null,
        job_status: job?.status || null,
        converted: Boolean(job && job.status !== 'lead'),
      };
    }),
    pending_pilot_jobs: jobs.filter((j) => j.payment_status === 'pending_on_site' && j.status !== 'cancelled'),
    stats: {
      open_jobs: jobs.filter((j) => j.status === 'paid_searching').length,
      active_jobs: jobs.filter((j) => ['accepted', 'en_route', 'on_site', 'awaiting_change_order', 'completed'].includes(j.status)).length,
      disputes: jobs.filter((j) => j.dispute_status === 'open').length,
      pending_plumbers: plumbers.filter((p) => p.verification === 'pending').length,
      ready_payouts: payouts.filter((p) => p.status === 'ready').length,
      pending_pilot: jobs.filter((j) => j.payment_status === 'pending_on_site' && j.status !== 'cancelled').length,
      open_leads: db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE status = 'lead'`).get().n,
    },
  });
});

app.patch('/api/admin/settings', (req, res) => {
  try {
    const next = validateFeeSettings(req.body);
    db.prepare(
      `UPDATE settings SET fee_mode = ?, platform_fee_pct = ?, plumber_commission_pct = ?, customer_protection_pct = ? WHERE id = 1`
    ).run(next.fee_mode, next.platform_fee_pct, next.plumber_commission_pct, next.customer_protection_pct);
    res.json(getSettings());
  } catch (error) {
    httpError(res, 400, error.message);
  }
});

app.post('/api/admin/services', (req, res) => {
  const name = String(req.body.name || '').trim();
  const price = Math.round(Number(req.body.price_mxn) || 0);
  if (!name) return httpError(res, 400, 'Escribe el nombre del servicio.');
  if (price <= 0) return httpError(res, 400, 'El precio debe ser mayor a cero.');
  const id = req.body.id || uid('svc');
  db.prepare(
    `INSERT INTO services (id, name, description, price_mxn, keywords, sort_order, active)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  ).run(
    id,
    name,
    req.body.description || '',
    price,
    req.body.keywords || '',
    Number(req.body.sort_order || 99)
  );
  res.status(201).json(db.prepare('SELECT * FROM services WHERE id = ?').get(id));
});

app.patch('/api/admin/services/:id', (req, res) => {
  const current = db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id);
  if (!current) return httpError(res, 404, 'Servicio no encontrado');
  db.prepare(
    `UPDATE services SET name = ?, description = ?, price_mxn = ?, keywords = ?, active = ? WHERE id = ?`
  ).run(
    req.body.name ?? current.name,
    req.body.description ?? current.description,
    req.body.price_mxn != null ? Math.round(Number(req.body.price_mxn)) : current.price_mxn,
    req.body.keywords ?? current.keywords,
    req.body.active == null ? current.active : req.body.active ? 1 : 0,
    current.id
  );
  res.json(db.prepare('SELECT * FROM services WHERE id = ?').get(current.id));
});

app.delete('/api/admin/services/:id', (req, res) => {
  db.prepare('UPDATE services SET active = 0 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/plumbers/:id/verify', (req, res) => {
  const plumber = getPlumber(req.params.id);
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  db.prepare(`UPDATE plumbers SET verification = 'verified' WHERE id = ?`).run(plumber.id);
  res.json(privatePlumberView(getPlumber(plumber.id), 'admin'));
});

app.post('/api/admin/plumbers/:id/suspend', (req, res) => {
  const plumber = getPlumber(req.params.id);
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  db.prepare(`UPDATE plumbers SET verification = 'suspended', online = 0 WHERE id = ?`).run(plumber.id);
  destroySessionsFor({ role: 'plumber', plumberId: plumber.id });
  res.json(privatePlumberView(getPlumber(plumber.id), 'admin'));
});

app.post('/api/admin/jobs/:id/cancel', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  try {
    const cancelled = cancelJobRecord(job, {
      reason: String(req.body?.reason || '').trim() || 'Cancelado por el operador',
      actor: 'admin',
    });
    res.json(serializeJob(cancelled, { role: 'admin' }));
  } catch (error) {
    httpError(res, error.status || 400, error.message);
  }
});

app.delete('/api/admin/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  deleteJobGraph(job.id);
  res.json({ ok: true, deleted: job.id });
});

app.delete('/api/admin/leads/:id', (req, res) => {
  const lead = db.prepare('SELECT * FROM omnichannel_leads WHERE id = ?').get(req.params.id);
  if (!lead) return httpError(res, 404, 'Lead no encontrado');
  db.prepare('DELETE FROM omnichannel_leads WHERE id = ?').run(lead.id);
  if (lead.job_id) {
    const job = getJob(lead.job_id);
    if (job && job.status === 'lead') deleteJobGraph(job.id);
  }
  res.json({ ok: true, deleted: lead.id });
});

app.delete('/api/admin/plumbers/:id', (req, res) => {
  const plumber = getPlumber(req.params.id);
  if (!plumber) return httpError(res, 404, 'Plomero no encontrado');
  const active = db.prepare(
    `SELECT id FROM jobs WHERE plumber_id = ? AND status NOT IN ('released', 'cancelled', 'lead')`
  ).get(plumber.id);
  if (active) {
    return httpError(res, 409, 'Este plomero tiene servicios activos. Cancélalos o espera a que terminen antes de eliminarlo.');
  }
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE jobs SET plumber_id = NULL WHERE plumber_id = ?').run(plumber.id);
    db.prepare('DELETE FROM payouts WHERE plumber_id = ?').run(plumber.id);
    db.prepare('DELETE FROM sessions WHERE plumber_id = ?').run(plumber.id);
    db.prepare('DELETE FROM plumbers WHERE id = ?').run(plumber.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  const filename = storedIneFilename(plumber.ine_url);
  if (filename && filename !== 'seed-ine.svg') {
    const privatePath = path.join(PRIVATE_DIR, filename);
    if (fs.existsSync(privatePath)) fs.unlink(privatePath, () => {});
  }
  res.json({ ok: true, deleted: plumber.id });
});

app.post('/api/admin/jobs/:id/resolve-dispute', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return httpError(res, 404, 'Servicio no encontrado');
  const action = req.body.action;
  if (action === 'release') {
    db.prepare(`UPDATE jobs SET dispute_status = 'resolved_release' WHERE id = ?`).run(job.id);
    const released = releaseJob(job.id, 'El operador resolvió la disputa a favor de liberar el pago.');
    return res.json(serializeJob(released, { role: 'admin' }));
  }
  if (action === 'refund') {
    db.prepare(
      `UPDATE jobs SET dispute_status = 'resolved_refund', payment_status = 'refunded', status = 'cancelled' WHERE id = ?`
    ).run(job.id);
    addMessage(job.id, 'system', 'El operador resolvió la disputa con reembolso al cliente.');
    return res.json(serializeJob(getJob(job.id), { role: 'admin' }));
  }
  return httpError(res, 400, 'Acción inválida.');
});

app.post('/api/admin/payouts/:id/mark-paid', (req, res) => {
  const payout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(req.params.id);
  if (!payout) return httpError(res, 404, 'Pago no encontrado');
  const reference = String(req.body.spei_reference || '').trim();
  if (reference.length < 4) return httpError(res, 400, 'Escribe la referencia SPEI.');
  db.prepare(`UPDATE payouts SET status = 'paid', spei_reference = ?, paid_at = ? WHERE id = ?`).run(
    reference,
    nowIso(),
    payout.id
  );
  res.json(db.prepare('SELECT * FROM payouts WHERE id = ?').get(payout.id));
});

app.post('/api/admin/reset-seed', (req, res) => {
  if (String(req.body?.confirm || '') !== 'RESTAURAR') {
    return httpError(res, 400, 'Para restaurar los datos de prueba escribe RESTAURAR.');
  }
  seedIfEmpty({ force: true });
  ensureDemoPins();
  migratePrivateDocuments();
  res.json({ ok: true });
});

function createOmnichannelLead({ channel, name, phone, message, address, lat, lng, zone, payload }) {
  const leadId = uid('lead');
  const normalizedPhone = phone ? normalizePhone(phone) : '';
  const customer = normalizedPhone.length >= 10
    ? upsertCustomer({ name: name || 'Lead omnicanal', phone: normalizedPhone })
    : (() => {
        const customerId = uid('cust');
        db.prepare(
          'INSERT INTO customers (id, name, phone, rating_avg, rating_count, created_at) VALUES (?, ?, ?, 5, 0, ?)'
        ).run(customerId, name || 'Lead omnicanal', phone || null, nowIso());
        return getCustomer(customerId);
      })();

  const coords = coordsForZone(zone, lat, lng);
  const jobId = uid('job');
  const folio = uniqueWarrantyFolio();
  db.prepare(
    `INSERT INTO jobs (
      id, customer_id, status, lat, lng, address, zone, problem_text, channel, created_at, payment_status, warranty_folio
    ) VALUES (?, ?, 'lead', ?, ?, ?, ?, ?, ?, ?, 'none', ?)`
  ).run(
    jobId,
    customer.id,
    coords.lat,
    coords.lng,
    address || 'Ubicación por confirmar en Querétaro',
    zone || zoneFromCoords(coords.lat, coords.lng),
    message || 'Solicitud recibida por canal externo',
    channel,
    nowIso(),
    folio
  );
  issueJobAccess(jobId);

  db.prepare(
    `INSERT INTO omnichannel_leads (id, channel, source_ref, name, phone_masked, message, job_id, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    leadId,
    channel,
    payload?.source_ref || null,
    name || null,
    maskPhone(normalizedPhone || phone),
    message || null,
    jobId,
    JSON.stringify(payload || {}),
    nowIso()
  );
  return {
    lead_id: leadId,
    job_id: jobId,
    warranty_folio: folio,
    tracking_path: trackingPath(folio),
    customer_id: customer.id,
  };
}

function leadPublicView(req, lead) {
  const job = lead.job_id ? getJob(lead.job_id) : null;
  const customer = job ? getCustomer(job.customer_id) : null;
  const folio = job?.warranty_folio || null;
  return {
    ...lead,
    warranty_folio: folio,
    job_status: job?.status || null,
    payment_status: job?.payment_status || null,
    payment_mode: job?.payment_mode || null,
    service_name: job?.service_name || null,
    total_mxn: job?.total_mxn || null,
    zone: job?.zone || null,
    address: job?.address || null,
    customer_phone: customer?.phone || null,
    tracking_url: folio ? trackingUrl(req, folio) : null,
    converted: Boolean(job && job.status !== 'lead'),
  };
}

function convertLeadToRadar(req, lead, body = {}) {
  const job = lead.job_id ? getJob(lead.job_id) : null;
  if (!job) {
    const error = new Error('El lead no tiene un servicio ligado.');
    error.status = 400;
    throw error;
  }
  if (job.status !== 'lead' && jobIsOnRadar(job)) {
    return { lead, job, already: true };
  }
  if (!['lead', 'draft', 'quoted', 'awaiting_payment'].includes(job.status)) {
    const error = new Error('Este lead ya se convirtió o el servicio ya avanzó.');
    error.status = 409;
    throw error;
  }

  const customer = getCustomer(job.customer_id);
  const nextPhone = body.phone || customer?.phone;
  const nextName = body.name || customer?.name || lead.name;
  if (!isMexicanPhone(nextPhone)) {
    const error = new Error('El lead necesita un teléfono a 10 dígitos para que el cliente pueda seguir el folio.');
    error.status = 400;
    throw error;
  }
  const updatedCustomer = upsertCustomer({ name: nextName, phone: nextPhone });
  if (updatedCustomer.id !== job.customer_id) {
    db.prepare('UPDATE jobs SET customer_id = ? WHERE id = ?').run(updatedCustomer.id, job.id);
  }

  const service = body.service_id ? getActiveService(body.service_id) : null;
  if (body.service_id && !service) {
    const error = new Error('Elige un servicio activo del catálogo.');
    error.status = 400;
    throw error;
  }
  if (!service && !(body.custom_name && body.custom_price_mxn)) {
    const error = new Error('Elige un servicio del catálogo o una cotización piloto.');
    error.status = 400;
    throw error;
  }

  const address = String(body.address || job.address || '').trim();
  const zone = String(body.zone || job.zone || '').trim();
  const coords = coordsForZone(zone, body.lat ?? job.lat, body.lng ?? job.lng);
  db.prepare(
    `UPDATE jobs SET address = ?, address_refs = ?, zone = ?, lat = ?, lng = ?, channel = COALESCE(channel, ?) WHERE id = ?`
  ).run(
    address || job.address,
    String(body.address_refs || job.address_refs || '').trim(),
    zone || zoneFromCoords(coords.lat, coords.lng),
    coords.lat,
    coords.lng,
    lead.channel,
    job.id
  );

  applyCatalogQuote(job.id, {
    service,
    customName: body.custom_name,
    customPrice: body.custom_price_mxn,
    problemText: body.problem_text || job.problem_text || lead.message,
  });
  const choice = resolvePaymentChoice(body.payment_mode || body.payment_status || 'pilot_transfer');
  const dispatched = dispatchJobToRadar(job.id, choice);
  return { lead, job: dispatched, already: false };
}

app.post('/api/intake/omnichannel', (req, res) => {
  const signature = assertOmnichannelSignature(req);
  if (!signature.ok) return httpError(res, signature.status || 401, signature.error);
  const channel = String(req.body.channel || 'web');
  const created = createOmnichannelLead({
    channel,
    name: req.body.name,
    phone: req.body.phone || req.body.from,
    message: req.body.message || req.body.text,
    address: req.body.address,
    lat: req.body.lat,
    lng: req.body.lng,
    zone: req.body.zone,
    payload: req.body,
  });
  res.status(201).json({
    ok: true,
    ...created,
    tracking_url: trackingUrl(req, created.warranty_folio),
  });
});

app.get('/api/webhooks/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expected = process.env.WHATSAPP_VERIFY_TOKEN || (process.env.NODE_ENV === 'production' ? '' : 'repara24-piloto');
  if (mode === 'subscribe' && expected && token === expected) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send('Token de verificación inválido');
});

app.post('/api/webhooks/whatsapp', async (req, res) => {
  const signature = assertWhatsappSignature(req);
  if (!signature.ok) return httpError(res, signature.status || 401, signature.error);
  try {
    const result = await handleWhatsappWebhook(req.body || {}, { baseUrl: publicBase(req) });
    res.json(result);
  } catch (error) {
    console.error('No se pudo procesar el webhook de WhatsApp', error);
    httpError(res, 500, 'No se pudo procesar el mensaje de WhatsApp.');
  }
});

app.get('/api/admin/omnichannel', (req, res) => {
  const base = publicBase(req);
  const leads = db.prepare('SELECT * FROM omnichannel_leads ORDER BY created_at DESC LIMIT 50').all();
  res.json({
    endpoints: {
      omnichannel: `${base}/api/intake/omnichannel`,
      whatsapp: `${base}/api/webhooks/whatsapp`,
      stripe: `${base}/api/webhooks/stripe`,
    },
    verify_token: process.env.WHATSAPP_VERIFY_TOKEN || 'repara24-piloto',
    whatsapp_bot: {
      cloud_configured: whatsappCloudConfigured(),
      demo_mode: !whatsappCloudConfigured(),
    },
    webhook_secrets: {
      whatsapp_configured: Boolean(String(process.env.WHATSAPP_APP_SECRET || '').trim()),
      omnichannel_configured: Boolean(String(process.env.OMNICHANNEL_WEBHOOK_SECRET || '').trim()),
    },
    leads: leads.map((lead) => leadPublicView(req, lead)),
  });
});

app.post('/api/admin/whatsapp-simulator', async (req, res) => {
  const phone = normalizePhone(req.body?.phone || '4425550101');
  if (!isMexicanPhone(phone)) return httpError(res, 400, 'Escribe un teléfono mexicano a 10 dígitos.');
  try {
    const result = await handleWhatsappTurn({
      phone,
      waId: req.body?.wa_id || `52${phone}`,
      name: req.body?.name || 'Cliente simulador',
      text: req.body?.text || req.body?.message || '',
      hasImage: Boolean(req.body?.has_image || req.body?.photo),
      photoBuffer: req.body?.photo_base64 ? Buffer.from(String(req.body.photo_base64), 'base64') : null,
      baseUrl: publicBase(req),
    });
    const job = result.job_id ? serializeJob(getJob(result.job_id), { role: 'admin' }) : null;
    res.json({
      ok: true,
      ...result,
      job,
      session: getWhatsappSessionView(phone),
      transcript: listWhatsappTranscript(phone),
    });
  } catch (error) {
    httpError(res, error.status || 400, error.message);
  }
});

app.get('/api/admin/whatsapp-simulator', (req, res) => {
  const phone = normalizePhone(req.query.phone || '4425550101');
  res.json({
    ok: true,
    session: getWhatsappSessionView(phone),
    transcript: isMexicanPhone(phone) ? listWhatsappTranscript(phone) : [],
    cloud_configured: whatsappCloudConfigured(),
  });
});

app.post('/api/admin/simulate-whatsapp', (req, res) => {
  const created = createOmnichannelLead({
    channel: 'whatsapp',
    name: req.body.name || 'Laura Méndez',
    phone: req.body.phone || '4425550101',
    message: req.body.message || 'Hola, se me tapó el lavabo de la cocina en Zibatá y necesito un plomero hoy.',
    address: req.body.address || 'Zibatá, Querétaro',
    lat: MAP_CENTER.lat,
    lng: MAP_CENTER.lng,
    zone: req.body.zone || 'Zibatá',
    payload: { simulated: true, ...(req.body || {}) },
  });
  res.status(201).json({
    ok: true,
    ...created,
    tracking_url: trackingUrl(req, created.warranty_folio),
  });
});

app.post('/api/admin/omnichannel/intake', (req, res) => {
  const channel = String(req.body.channel || 'whatsapp');
  const created = createOmnichannelLead({
    channel,
    name: req.body.name,
    phone: req.body.phone,
    message: req.body.message || req.body.problem_text,
    address: req.body.address,
    lat: req.body.lat,
    lng: req.body.lng,
    zone: req.body.zone,
    payload: { manual: true, ...(req.body || {}) },
  });
  res.status(201).json({
    ok: true,
    ...created,
    tracking_url: trackingUrl(req, created.warranty_folio),
    lead: leadPublicView(req, db.prepare('SELECT * FROM omnichannel_leads WHERE id = ?').get(created.lead_id)),
  });
});

app.post('/api/admin/leads/:id/convert', (req, res) => {
  const lead = db.prepare('SELECT * FROM omnichannel_leads WHERE id = ?').get(req.params.id);
  if (!lead) return httpError(res, 404, 'Lead no encontrado');
  try {
    const result = convertLeadToRadar(req, lead, req.body || {});
    const job = serializeJob(result.job, { role: 'admin' });
    res.json({
      ok: true,
      already: result.already,
      lead: leadPublicView(req, lead),
      job,
      tracking_url: trackingUrl(req, result.job.warranty_folio),
      warranty_folio: result.job.warranty_folio,
    });
  } catch (error) {
    httpError(res, error.status || 400, error.message);
  }
});

app.post('/api/admin/orders', (req, res) => {
  try {
    const created = createOmnichannelLead({
      channel: req.body.channel || 'phone',
      name: req.body.name,
      phone: req.body.phone,
      message: req.body.message || req.body.problem_text,
      address: req.body.address,
      lat: req.body.lat,
      lng: req.body.lng,
      zone: req.body.zone,
      payload: { manual_order: true, ...(req.body || {}) },
    });
    const lead = db.prepare('SELECT * FROM omnichannel_leads WHERE id = ?').get(created.lead_id);
    const result = convertLeadToRadar(req, lead, req.body || {});
    res.status(201).json({
      ok: true,
      lead_id: created.lead_id,
      job: serializeJob(result.job, { role: 'admin' }),
      warranty_folio: result.job.warranty_folio,
      tracking_url: trackingUrl(req, result.job.warranty_folio),
    });
  } catch (error) {
    httpError(res, error.status || 400, error.message);
  }
});

app.post('/api/admin/jobs/:id/mark-paid', (req, res) => {
  try {
    const job = markPilotCollected(req.params.id);
    res.json(serializeJob(job, { role: 'admin' }));
  } catch (error) {
    httpError(res, error.status || 400, error.message);
  }
});

app.use('/api', (_req, res) => {
  httpError(res, 404, 'No encontramos esa ruta.');
});

const distDir = path.join(ROOT, 'client', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use(express.static(path.join(ROOT, 'client', 'public')));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'La foto pesa demasiado. El máximo es 8 MB.'
      : 'No se pudo subir el archivo.';
    return res.status(400).json({ error: message });
  }
  if (error?.status === 400 && error.message) {
    return res.status(400).json({ error: error.message });
  }
  if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
    return res.status(400).json({ error: 'El formato de la solicitud no es válido.' });
  }
  const status = Number(error.status || error.statusCode || 500);
  if (status >= 500) console.error(error);
  const message = status >= 500
    ? 'Ocurrió un error interno. Inténtalo de nuevo.'
    : (error.message || 'No se pudo completar la acción.');
  res.status(status).json({ error: message });
});

const autoReleaseTimer = setInterval(autoReleaseDueJobs, 60 * 1000);
autoReleaseTimer.unref();

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Repara24 listo en http://0.0.0.0:${PORT}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Cerrando Repara24 (${signal})...`);
  clearInterval(autoReleaseTimer);
  server.close(() => {
    try {
      closeDb();
    } catch (error) {
      console.error('No se pudo cerrar SQLite con limpieza', error);
    }
    process.exit(0);
  });
  setTimeout(() => {
    console.error('El cierre tardó demasiado; se fuerza la salida.');
    process.exit(1);
  }, 8000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
