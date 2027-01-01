import crypto from 'node:crypto';
import fs from 'node:fs';

const buckets = new Map();

const IMAGE_TYPES = {
  jpeg: { mime: 'image/jpeg', ext: '.jpg' },
  png: { mime: 'image/png', ext: '.png' },
  webp: { mime: 'image/webp', ext: '.webp' },
};

export function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || 'unknown');
}

function requestIsHttps(req) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return forwarded === 'https' || req.secure === true || req.protocol === 'https';
}

export function applySecurityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=(), payment=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://tile.openstreetmap.org",
      "connect-src 'self'",
      "worker-src 'self'",
      "manifest-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );
  if (process.env.NODE_ENV === 'production' && requestIsHttps(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function pruneBucket(key, now) {
  const entry = buckets.get(key);
  if (!entry) return null;
  if (entry.resetAt <= now) {
    buckets.delete(key);
    return null;
  }
  return entry;
}

export function peekRateLimit(key, limit, windowMs) {
  const now = Date.now();
  const entry = pruneBucket(key, now);
  if (!entry) return { blocked: false, remaining: limit, retryAfter: 0 };
  if (entry.count >= limit) {
    return {
      blocked: true,
      remaining: 0,
      retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { blocked: false, remaining: Math.max(0, limit - entry.count), retryAfter: 0 };
}

export function hitRateLimit(key, limit, windowMs) {
  const now = Date.now();
  let entry = pruneBucket(key, now);
  if (!entry) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > limit) {
    return {
      blocked: true,
      remaining: 0,
      retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return {
    blocked: false,
    remaining: Math.max(0, limit - entry.count),
    retryAfter: 0,
  };
}

export function clearRateLimit(key) {
  buckets.delete(key);
}

export function sendRateLimited(res, retryAfter, message) {
  res.setHeader('Retry-After', String(retryAfter));
  return res.status(429).json({
    error: message || 'Demasiados intentos. Espera un momento e inténtalo de nuevo.',
    retry_after: retryAfter,
  });
}

export function detectImageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return IMAGE_TYPES.jpeg;
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return IMAGE_TYPES.png;
  }
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return IMAGE_TYPES.webp;
  }
  return null;
}

export function validateUploadedImage(file) {
  if (!file?.path) {
    return { ok: false, error: 'Sube una foto válida.' };
  }
  let fd;
  try {
    fd = fs.openSync(file.path, 'r');
    const header = Buffer.alloc(16);
    const bytes = fs.readSync(fd, header, 0, 16, 0);
    const detected = detectImageType(header.subarray(0, bytes));
    if (!detected) {
      return { ok: false, error: 'El archivo no es una imagen JPEG, PNG o WebP válida.' };
    }
    return { ok: true, type: detected };
  } catch {
    return { ok: false, error: 'No se pudo leer la foto subida.' };
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

export function discardUpload(file) {
  if (!file?.path) return;
  fs.unlink(file.path, () => {});
}

export function hmacSha256Hex(secret, payload) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyHubSignature(rawBody, header, secret) {
  const value = String(header || '');
  const match = value.match(/^sha256=([0-9a-f]+)$/i);
  if (!match) return false;
  const expected = hmacSha256Hex(secret, rawBody || Buffer.alloc(0));
  const actual = match[1].toLowerCase();
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expected, 'utf8'));
}

export function verifySharedHmac(rawBody, header, secret) {
  const value = String(header || '').trim();
  if (!value) return false;
  const provided = value.replace(/^sha256=/i, '').toLowerCase();
  const expected = hmacSha256Hex(secret, rawBody || Buffer.alloc(0));
  if (provided.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(provided, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    return false;
  }
}

let warnedWhatsapp = false;
let warnedOmni = false;

export function whatsappSecretConfigured() {
  return Boolean(String(process.env.WHATSAPP_APP_SECRET || '').trim());
}

export function omnichannelSecretConfigured() {
  return Boolean(String(process.env.OMNICHANNEL_WEBHOOK_SECRET || '').trim());
}

function isProductionEnv() {
  return process.env.NODE_ENV === 'production';
}

export function assertWhatsappSignature(req) {
  const secret = String(process.env.WHATSAPP_APP_SECRET || '').trim();
  if (!secret) {
    if (isProductionEnv()) {
      return {
        ok: false,
        status: 403,
        error: 'El webhook de WhatsApp no está configurado. Define WHATSAPP_APP_SECRET en el servidor antes de recibir mensajes reales.',
      };
    }
    if (!warnedWhatsapp) {
      warnedWhatsapp = true;
      console.warn('WHATSAPP_APP_SECRET no está definido. El webhook de WhatsApp acepta solicitudes sin firma (modo demo).');
    }
    return { ok: true, demo: true };
  }
  const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const header = req.headers['x-hub-signature-256'];
  if (!verifyHubSignature(raw, header, secret)) {
    return { ok: false, status: 401, error: 'La firma del webhook de WhatsApp no es válida.' };
  }
  return { ok: true, demo: false };
}

export function assertOmnichannelSignature(req) {
  const secret = String(process.env.OMNICHANNEL_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    if (isProductionEnv()) {
      return {
        ok: false,
        status: 403,
        error: 'El webhook omnicanal no está configurado. Define OMNICHANNEL_WEBHOOK_SECRET en el servidor antes de recibir leads reales.',
      };
    }
    if (!warnedOmni) {
      warnedOmni = true;
      console.warn('OMNICHANNEL_WEBHOOK_SECRET no está definido. El intake omnicanal acepta solicitudes sin firma (modo demo).');
    }
    return { ok: true, demo: true };
  }
  const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const header = req.headers['x-omnichannel-signature'] || req.headers['x-webhook-signature'];
  if (!verifySharedHmac(raw, header, secret)) {
    return { ok: false, status: 401, error: 'La firma del webhook omnicanal no es válida.' };
  }
  return { ok: true, demo: false };
}

export function hashSecret(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

export function newAccessToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function tokensMatch(token, storedHash) {
  if (!token || !storedHash) return false;
  const actual = Buffer.from(hashSecret(token), 'hex');
  const expected = Buffer.from(String(storedHash), 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}
