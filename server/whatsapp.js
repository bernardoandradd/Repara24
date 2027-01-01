import fs from 'node:fs';
import path from 'node:path';
import {
  db,
  UPLOAD_DIR,
  nowIso,
  uid,
  uniqueWarrantyFolio,
  parseJson,
  maskPhone,
} from './db.js';
import { feeBreakdown, getActiveService, listServices, matchCatalog } from './pricing.js';
import {
  normalizePhone,
  isMexicanPhone,
  isValidCustomerName,
  normalizeCustomerName,
  findCustomerByPhone,
} from './auth.js';
import { hashSecret, newAccessToken } from './security.js';
import { LEGAL_VERSION, legalLinks, legalStamp } from './legal.js';

const MAP_CENTER = { lat: 20.6695, lng: -100.3408 };
const ZONE_COORDS = {
  Zibatá: { lat: 20.6695, lng: -100.3408 },
  'El Refugio': { lat: 20.6548, lng: -100.3612 },
  Juriquilla: { lat: 20.7015, lng: -100.4468 },
  Zakia: { lat: 20.6862, lng: -100.3275 },
  Jurica: { lat: 20.6768, lng: -100.4472 },
  Centro: { lat: 20.5888, lng: -100.3899 },
  Querétaro: { lat: 20.5888, lng: -100.3899 },
};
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
const STATUS_COPY = {
  lead: 'Recibimos tu solicitud y el operador la está revisando.',
  quoted: 'Tu servicio ya tiene cotización.',
  awaiting_payment: 'Estamos esperando la confirmación de pago.',
  paid_searching: 'Estamos buscando un plomero verificado cerca de ti.',
  accepted: 'Un plomero ya aceptó tu servicio.',
  en_route: 'El plomero va en camino a tu domicilio.',
  on_site: 'El plomero ya llegó y está trabajando.',
  awaiting_change_order: 'Hay un adicional por aprobar en la app.',
  completed: 'El trabajo quedó marcado como terminado. Confírmalo en el enlace de seguimiento.',
  released: 'El servicio quedó cerrado. Tu garantía de 30 días está activa.',
  cancelled: 'Este servicio está cancelado.',
};

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[¿?¡!.,;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function money(value) {
  return `$${Math.round(Number(value) || 0).toLocaleString('es-MX')} MXN`;
}

function publicBase(explicit) {
  if (explicit) return String(explicit).replace(/\/$/, '');
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  return 'http://127.0.0.1:3000';
}

function trackingUrl(base, folio) {
  return `${publicBase(base)}/?folio=${encodeURIComponent(folio)}`;
}

function detectZone(text) {
  const blob = normalizeText(text);
  const zones = Object.keys(ZONE_COORDS);
  for (const zone of zones) {
    if (blob.includes(normalizeText(zone))) return zone;
  }
  if (blob.includes('refugio')) return 'El Refugio';
  if (blob.includes('queretaro')) return 'Querétaro';
  return 'Querétaro';
}

function coordsForZone(zone) {
  return ZONE_COORDS[zone] || MAP_CENTER;
}

function getCustomer(id) {
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
}

function getJob(id) {
  return db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
}

function getJobByFolio(folio) {
  if (!folio) return null;
  return db.prepare('SELECT * FROM jobs WHERE warranty_folio = ?').get(String(folio).trim().toUpperCase());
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

function stampLegal(customerId, jobId) {
  const stamp = legalStamp();
  db.prepare('UPDATE customers SET legal_accepted_at = ?, legal_version = ? WHERE id = ?').run(
    stamp.legal_accepted_at,
    stamp.legal_version,
    customerId
  );
  if (jobId) {
    db.prepare('UPDATE jobs SET legal_accepted_at = ?, legal_version = ? WHERE id = ?').run(
      stamp.legal_accepted_at,
      stamp.legal_version,
      jobId
    );
  }
  return stamp;
}

function addMessage(jobId, senderRole, body) {
  db.prepare(
    'INSERT INTO messages (id, job_id, sender_role, body, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(uid('msg'), jobId, senderRole, body, nowIso());
}

function addPhoto(jobId, kind, url) {
  db.prepare(
    'INSERT INTO job_photos (id, job_id, kind, url, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(uid('ph'), jobId, kind, url, nowIso());
}

function saveProblemPhoto(buffer, ext = '.jpg') {
  const filename = `${Date.now()}-${uid('wa')}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
  return `/uploads/${filename}`;
}

function loadSession(phone) {
  return db.prepare('SELECT * FROM whatsapp_sessions WHERE phone = ?').get(phone);
}

function saveSession(phone, patch) {
  const current = loadSession(phone);
  const now = nowIso();
  const next = {
    phone,
    wa_id: patch.wa_id ?? current?.wa_id ?? phone,
    step: patch.step ?? current?.step ?? 'idle',
    draft_json: JSON.stringify(patch.draft ?? parseJson(current?.draft_json, {})),
    active_folio: patch.active_folio !== undefined ? patch.active_folio : current?.active_folio || null,
    job_id: patch.job_id !== undefined ? patch.job_id : current?.job_id || null,
    escalated: patch.escalated !== undefined ? (patch.escalated ? 1 : 0) : current?.escalated || 0,
    created_at: current?.created_at || now,
    updated_at: now,
  };
  db.prepare(
    `INSERT INTO whatsapp_sessions (phone, wa_id, step, draft_json, active_folio, job_id, escalated, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(phone) DO UPDATE SET
       wa_id = excluded.wa_id,
       step = excluded.step,
       draft_json = excluded.draft_json,
       active_folio = excluded.active_folio,
       job_id = excluded.job_id,
       escalated = excluded.escalated,
       updated_at = excluded.updated_at`
  ).run(
    next.phone,
    next.wa_id,
    next.step,
    next.draft_json,
    next.active_folio,
    next.job_id,
    next.escalated,
    next.created_at,
    next.updated_at
  );
  return loadSession(phone);
}

function logMessage(phone, direction, body) {
  db.prepare(
    'INSERT INTO whatsapp_messages (id, phone, direction, body, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(uid('wam'), phone, direction, String(body || ''), nowIso());
}

export function listWhatsappTranscript(phone, limit = 80) {
  return db
    .prepare('SELECT * FROM whatsapp_messages WHERE phone = ? ORDER BY created_at DESC LIMIT ?')
    .all(phone, limit)
    .reverse();
}

export function getWhatsappSessionView(phone) {
  const session = loadSession(phone);
  if (!session) return null;
  const job = session.job_id ? getJob(session.job_id) : getJobByFolio(session.active_folio);
  return {
    phone: session.phone,
    wa_id: session.wa_id,
    step: session.step,
    draft: parseJson(session.draft_json, {}),
    active_folio: session.active_folio,
    job_id: session.job_id,
    escalated: Boolean(session.escalated),
    updated_at: session.updated_at,
    job: job
      ? {
          id: job.id,
          status: job.status,
          warranty_folio: job.warranty_folio,
          service_name: job.service_name,
          total_mxn: job.total_mxn,
          payment_mode: job.payment_mode,
          payment_status: job.payment_status,
        }
      : null,
  };
}

function catalogLines() {
  return listServices({ activeOnly: true })
    .map((service, index) => `${index + 1}. ${service.name} · ${money(service.price_mxn)}`)
    .join('\n');
}

function greetingText() {
  return [
    'Hola, soy el asistente de Repara24, plomería de confianza en Querétaro.',
    'Puedo agendarte un servicio con precio cerrado. Responde con el número o describe el problema.',
    '',
    catalogLines(),
    '',
    'Comandos: estado, folio, cancelar, garantia, humano, menu.',
  ].join('\n');
}

function warrantyText(base) {
  const links = legalLinks(publicBase(base));
  return [
    'Garantía Repara24 de 30 días: cubre la mano de obra del servicio ejecutado y documentado con folio y foto de cierre.',
    'No cubre refacciones que tú pongas, fallas previas en otras tuberías, mal uso ni trabajos fuera del folio.',
    `Detalle: ${links.garantia}`,
    'Para reclamar, escribe humano o abre el enlace de seguimiento con tu folio y una foto, dentro de los 30 días.',
  ].join('\n');
}

function commandOf(text) {
  const value = normalizeText(text);
  if (!value) return null;
  if (['hola', 'menu', 'menú', 'inicio', 'empezar', 'buenas', 'buenos dias', 'buenas tardes'].includes(value)) return 'menu';
  if (['estado', 'folio', 'estatus', 'seguimiento', 'mi pedido'].includes(value) || value.startsWith('estado ') || value.startsWith('folio ')) return 'estado';
  if (['cancelar', 'cancela', 'cancel'].includes(value)) return 'cancelar';
  if (['garantia', 'garantía'].includes(value)) return 'garantia';
  if (['humano', 'operador', 'asesor', 'persona'].includes(value)) return 'humano';
  return null;
}

function pickService(text) {
  const services = listServices({ activeOnly: true });
  const value = normalizeText(text);
  const asNumber = Number(value);
  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= services.length) {
    return { service: services[asNumber - 1], suggested: false };
  }
  const exact = services.find((service) => normalizeText(service.name) === value);
  if (exact) return { service: exact, suggested: false };
  const match = matchCatalog(text);
  if (match?.service && match.tier === 'catalog') {
    return { service: match.service, suggested: true };
  }
  if (match?.service) return { service: match.service, suggested: true };
  return null;
}

function latestJobForPhone(phone, session) {
  if (session?.job_id) {
    const job = getJob(session.job_id);
    if (job) return job;
  }
  if (session?.active_folio) {
    const job = getJobByFolio(session.active_folio);
    if (job) return job;
  }
  const customer = findCustomerByPhone(phone);
  if (!customer) return null;
  return db
    .prepare(
      `SELECT * FROM jobs WHERE customer_id = ? AND status NOT IN ('cancelled')
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(customer.id);
}

function statusText(job, base) {
  if (!job) return 'No encontré un pedido activo con este WhatsApp. Escribe hola para pedir un plomero.';
  const lines = [
    `Folio ${job.warranty_folio || 'pendiente'}`,
    job.service_name || 'Servicio de plomería',
    STATUS_COPY[job.status] || `Estado: ${job.status}`,
  ];
  if (job.total_mxn) lines.push(`Precio: ${money(job.total_mxn)}`);
  if (job.warranty_folio) lines.push(`Seguimiento: ${trackingUrl(base, job.warranty_folio)}`);
  return lines.join('\n');
}

function summaryText(draft, base) {
  const links = legalLinks(publicBase(base));
  return [
    'Resumen de tu pedido Repara24:',
    `Servicio: ${draft.service_name}`,
    `Precio cerrado: ${money(draft.price_mxn)}`,
    `Problema: ${draft.problem_text}`,
    `Domicilio: ${draft.address} · ${draft.zone}`,
    `Nombre: ${draft.customer_name}`,
    'Pago: Transferencia / Efectivo al finalizar.',
    'Al responder SI aceptas los Términos y Condiciones, el Aviso de Privacidad y la Política de Garantía de 30 días.',
    `${links.terminos}`,
    `${links.privacidad}`,
    `${links.garantia}`,
    'Responde SI para confirmar o cancelar para detener el pedido.',
  ].join('\n');
}

function createEscalationLead({ phone, name, message, base }) {
  const customer = upsertCustomer({ name: name || 'Cliente WhatsApp', phone });
  const jobId = uid('job');
  const folio = uniqueWarrantyFolio();
  const coords = MAP_CENTER;
  db.prepare(
    `INSERT INTO jobs (
      id, customer_id, status, lat, lng, address, zone, problem_text, channel, created_at, payment_status, warranty_folio
    ) VALUES (?, ?, 'lead', ?, ?, ?, ?, ?, 'whatsapp', ?, 'none', ?)`
  ).run(
    jobId,
    customer.id,
    coords.lat,
    coords.lng,
    'Ubicación por confirmar en Querétaro',
    'Querétaro',
    message || 'El cliente pidió hablar con un operador.',
    nowIso(),
    folio
  );
  const token = newAccessToken();
  db.prepare('UPDATE jobs SET access_token_hash = ? WHERE id = ?').run(hashSecret(token), jobId);
  const leadId = uid('lead');
  db.prepare(
    `INSERT INTO omnichannel_leads (id, channel, source_ref, name, phone_masked, message, job_id, payload_json, created_at)
     VALUES (?, 'whatsapp', ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    leadId,
    phone,
    name || null,
    maskPhone(phone),
    message || 'Escalamiento a operador',
    jobId,
    JSON.stringify({ bot: true, escalated: true }),
    nowIso()
  );
  return { lead_id: leadId, job_id: jobId, warranty_folio: folio, tracking_url: trackingUrl(base, folio) };
}

function createWhatsappJob({ phone, draft, photoUrl, base }) {
  const customer = upsertCustomer({ name: draft.customer_name, phone });
  const zone = draft.zone || detectZone(draft.address);
  const coords = coordsForZone(zone);
  const service = getActiveService(draft.service_id);
  if (!service) {
    const error = new Error('El servicio elegido ya no está disponible. Escribe menu para ver el catálogo.');
    error.status = 400;
    throw error;
  }
  const fees = feeBreakdown(service.price_mxn);
  const id = uid('job');
  const folio = uniqueWarrantyFolio();
  const stamp = legalStamp();
  db.prepare(
    `INSERT INTO jobs (
      id, customer_id, status, pricing_tier, service_id, service_name,
      quoted_mxn, customer_fee_mxn, total_mxn, platform_fee_mxn, plumber_payout_mxn,
      lat, lng, address, address_refs, zone, problem_text, channel, created_at,
      payment_status, payment_mode, warranty_folio, paid_at, schedule_date, schedule_window,
      legal_accepted_at, legal_version
    ) VALUES (?, ?, 'paid_searching', 'catalog', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'whatsapp', ?, 'pending_on_site', 'cash_or_transfer', ?, ?, ?, 'Lo antes posible', ?, ?)`
  ).run(
    id,
    customer.id,
    service.id,
    service.name,
    fees.quoted_mxn,
    fees.customer_fee_mxn,
    fees.total_mxn,
    fees.platform_fee_mxn,
    fees.plumber_payout_mxn,
    coords.lat,
    coords.lng,
    draft.address,
    draft.address_refs || '',
    zone,
    draft.problem_text,
    nowIso(),
    folio,
    nowIso(),
    new Date().toISOString().slice(0, 10),
    stamp.legal_accepted_at,
    stamp.legal_version
  );
  stampLegal(customer.id, id);
  const token = newAccessToken();
  db.prepare('UPDATE jobs SET access_token_hash = ? WHERE id = ?').run(hashSecret(token), id);
  if (photoUrl) addPhoto(id, 'problem', photoUrl);
  addMessage(
    id,
    'system',
    `Pedido de WhatsApp publicado en el radar. Folio ${folio}. El pago se cobra al finalizar (Transferencia / Efectivo).`
  );
  const leadId = uid('lead');
  db.prepare(
    `INSERT INTO omnichannel_leads (id, channel, source_ref, name, phone_masked, message, job_id, payload_json, created_at)
     VALUES (?, 'whatsapp', ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    leadId,
    phone,
    draft.customer_name,
    maskPhone(phone),
    draft.problem_text,
    id,
    JSON.stringify({ bot: true, confirmed: true, legal_version: LEGAL_VERSION }),
    nowIso()
  );
  return {
    job: getJob(id),
    access_token: token,
    tracking_url: trackingUrl(base, folio),
    lead_id: leadId,
  };
}

function cancelActiveJob(job) {
  if (!job) return null;
  if (!CANCELLABLE_STATUSES.has(job.status)) return { ok: false, job };
  const refunded = job.payment_status === 'held';
  db.prepare(
    `UPDATE jobs SET status = 'cancelled', payment_status = ?, cancelled_at = ?, cancel_reason = ?
     WHERE id = ?`
  ).run(refunded ? 'refunded' : job.payment_status, nowIso(), 'Cancelado por WhatsApp', job.id);
  addMessage(job.id, 'system', 'El cliente canceló el servicio por WhatsApp.');
  return { ok: true, job: getJob(job.id) };
}

export function parseWhatsappInbound(body = {}) {
  const metaMessage = body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
  const metaContact = body?.entry?.[0]?.changes?.[0]?.value?.contacts?.[0];
  if (metaMessage) {
    const image = metaMessage.image || metaMessage.document;
    return {
      from: metaMessage.from,
      wa_id: metaMessage.from,
      name: metaContact?.profile?.name || null,
      text: metaMessage.text?.body || metaMessage.button?.text || metaMessage.image?.caption || '',
      image_id: image?.id || null,
      image_mime: image?.mime_type || null,
      has_image: Boolean(image?.id),
      raw: body,
    };
  }
  if (body?.object === 'whatsapp_business_account' && !metaMessage) {
    return { ignored: true, raw: body };
  }
  return {
    from: body.From || body.from || body.phone || null,
    wa_id: body.From || body.from || body.phone || null,
    name: body.ProfileName || body.name || null,
    text: body.Body || body.body || body.message || body.text || '',
    image_id: body.image_id || null,
    has_image: Boolean(body.has_image || body.image || body.photo),
    photo_buffer: body.photo_buffer || null,
    raw: body,
  };
}

async function downloadWhatsappMedia(mediaId) {
  const token = String(process.env.WHATSAPP_TOKEN || '').trim();
  if (!token || !mediaId) return null;
  const version = process.env.WHATSAPP_API_VERSION || 'v21.0';
  const metaRes = await fetch(`https://graph.facebook.com/${version}/${mediaId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!metaRes.ok) return null;
  const meta = await metaRes.json();
  if (!meta?.url) return null;
  const fileRes = await fetch(meta.url, { headers: { Authorization: `Bearer ${token}` } });
  if (!fileRes.ok) return null;
  const buffer = Buffer.from(await fileRes.arrayBuffer());
  const mime = String(meta.mime_type || fileRes.headers.get('content-type') || '');
  const ext = mime.includes('png') ? '.png' : mime.includes('webp') ? '.webp' : '.jpg';
  return { buffer, ext };
}

export function whatsappCloudConfigured() {
  return Boolean(
    String(process.env.WHATSAPP_TOKEN || '').trim() &&
    String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim()
  );
}

export async function sendWhatsappText(to, text) {
  const body = String(text || '').trim();
  if (!body) return { ok: true, skipped: true };
  if (!whatsappCloudConfigured()) {
    console.log(`[WhatsApp demo] Para ${to}: ${body}`);
    return { ok: true, demo: true, to, text: body };
  }
  const version = process.env.WHATSAPP_API_VERSION || 'v21.0';
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const response = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: String(to).replace(/\D/g, ''),
      type: 'text',
      text: { body: body.slice(0, 4096) },
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('No se pudo enviar WhatsApp', payload);
    return { ok: false, error: payload?.error?.message || 'No se pudo enviar el mensaje de WhatsApp.' };
  }
  return { ok: true, demo: false, payload };
}

export async function notifyWhatsappJobUpdate(job, event) {
  if (!job || job.channel !== 'whatsapp') return { ok: true, skipped: true };
  const customer = job.customer_id ? getCustomer(job.customer_id) : null;
  const session = customer?.phone ? loadSession(normalizePhone(customer.phone)) : null;
  const to = session?.wa_id || customer?.phone;
  if (!to) return { ok: true, skipped: true };
  const copy = {
    accepted: 'Un plomero verificado aceptó tu servicio Repara24.',
    en_route: 'Tu plomero Repara24 va en camino.',
    on_site: 'Tu plomero Repara24 ya llegó al domicilio.',
    completed: 'El plomero marcó el trabajo como terminado. Confírmalo en tu enlace de seguimiento.',
    released: 'Tu servicio Repara24 quedó cerrado. La garantía de 30 días ya está activa.',
    cancelled: 'Tu servicio Repara24 fue cancelado.',
  };
  const text = [
    copy[event] || copy[job.status] || `Actualización de tu servicio: ${job.status}`,
    job.warranty_folio ? `Folio ${job.warranty_folio}` : null,
    job.warranty_folio ? trackingUrl(null, job.warranty_folio) : null,
  ].filter(Boolean).join('\n');
  if (session?.phone) logMessage(session.phone, 'out', text);
  return sendWhatsappText(to, text);
}

function replyBundle(phone, replies, extra = {}) {
  const texts = replies.filter(Boolean);
  for (const text of texts) logMessage(phone, 'out', text);
  return {
    replies: texts,
    reply: texts.join('\n\n'),
    session: getWhatsappSessionView(phone),
    transcript: listWhatsappTranscript(phone),
    ...extra,
  };
}

export async function handleWhatsappTurn({
  phone,
  waId,
  name,
  text,
  hasImage = false,
  imageId = null,
  photoBuffer = null,
  photoExt = '.jpg',
  baseUrl,
} = {}) {
  const normalized = normalizePhone(phone);
  if (!isMexicanPhone(normalized)) {
    return {
      replies: ['Necesito un teléfono mexicano a 10 dígitos para atenderte por Repara24.'],
      reply: 'Necesito un teléfono mexicano a 10 dígitos para atenderte por Repara24.',
    };
  }

  let session = saveSession(normalized, { wa_id: waId || normalized });
  let draft = parseJson(session.draft_json, {});
  if (name && !draft.profile_name) draft.profile_name = name;

  const inboundLabel = [text, hasImage ? '[foto]' : ''].filter(Boolean).join(' ').trim() || '[mensaje]';
  logMessage(normalized, 'in', inboundLabel);

  let photoUrl = draft.photo_url || null;
  if (photoBuffer) {
    photoUrl = saveProblemPhoto(photoBuffer, photoExt);
    draft.photo_url = photoUrl;
  } else if (hasImage && imageId) {
    try {
      const media = await downloadWhatsappMedia(imageId);
      if (media?.buffer) {
        photoUrl = saveProblemPhoto(media.buffer, media.ext);
        draft.photo_url = photoUrl;
      }
    } catch (error) {
      console.error('No se pudo descargar la foto de WhatsApp', error);
    }
  }

  const command = commandOf(text);
  const replies = [];

  if (command === 'menu') {
    draft = { profile_name: draft.profile_name || name || null };
    saveSession(normalized, { step: 'await_service', draft, escalated: 0 });
    replies.push(greetingText());
    return replyBundle(normalized, replies);
  }

  if (command === 'garantia') {
    replies.push(warrantyText(baseUrl));
    return replyBundle(normalized, replies);
  }

  if (command === 'estado') {
    const job = latestJobForPhone(normalized, session);
    replies.push(statusText(job, baseUrl));
    return replyBundle(normalized, replies, {
      job_id: job?.id || null,
      warranty_folio: job?.warranty_folio || null,
      tracking_url: job?.warranty_folio ? trackingUrl(baseUrl, job.warranty_folio) : null,
    });
  }

  if (command === 'humano') {
    const created = createEscalationLead({
      phone: normalized,
      name: draft.customer_name || draft.profile_name || name,
      message: text || 'El cliente pidió hablar con un operador.',
      base: baseUrl,
    });
    saveSession(normalized, {
      step: 'escalated',
      draft,
      escalated: 1,
      job_id: created.job_id,
      active_folio: created.warranty_folio,
    });
    replies.push('Listo. Un operador de Repara24 ya tiene tu conversación en el panel. Te contactaremos por este mismo WhatsApp. Mientras tanto puedes escribir estado o menu.');
    return replyBundle(normalized, replies, created);
  }

  if (command === 'cancelar') {
    const job = latestJobForPhone(normalized, session);
    if (job && !['released', 'cancelled', 'completed'].includes(job.status) && session.step === 'booked') {
      const cancelled = cancelActiveJob(job);
      if (cancelled?.ok) {
        saveSession(normalized, { step: 'idle', draft: {}, job_id: job.id, active_folio: job.warranty_folio });
        replies.push(`Cancelé el pedido ${job.warranty_folio}. Si necesitas otro servicio, escribe hola.`);
        return replyBundle(normalized, replies, { job_id: job.id, warranty_folio: job.warranty_folio });
      }
      replies.push('Este servicio ya no se puede cancelar por WhatsApp. Escribe humano para que el operador te ayude.');
      return replyBundle(normalized, replies);
    }
    saveSession(normalized, { step: 'idle', draft: {}, escalated: 0 });
    replies.push('Listo, cancelé el borrador. Cuando quieras pedir un plomero, escribe hola.');
    return replyBundle(normalized, replies);
  }

  if (!session.step || session.step === 'idle' || session.step === 'escalated') {
    saveSession(normalized, { step: 'await_service', draft, escalated: 0 });
    replies.push(greetingText());
    if (text && !command) {
      const picked = pickService(text);
      if (picked?.service) {
        draft.service_id = picked.service.id;
        draft.service_name = picked.service.name;
        draft.price_mxn = picked.service.price_mxn;
        if (picked.suggested && normalizeText(text) !== normalizeText(picked.service.name)) {
          draft.problem_hint = text;
        }
        saveSession(normalized, { step: 'await_description', draft });
        replies.push(
          picked.suggested
            ? `Por lo que cuentas, te sugiero ${picked.service.name} por ${money(picked.service.price_mxn)}. Si es correcto, describe el problema con un poco más de detalle. También puedes mandar una foto.`
            : `Elegiste ${picked.service.name} por ${money(picked.service.price_mxn)}. Cuéntame el problema con un poco más de detalle. Si puedes, manda una foto.`
        );
      }
    }
    return replyBundle(normalized, replies);
  }

  if (session.step === 'await_service') {
    const picked = pickService(text);
    if (!picked?.service) {
      replies.push('No reconocí el servicio. Responde con el número de la lista o describe el problema, por ejemplo: se tapó mi lavabo.');
      replies.push(catalogLines());
      return replyBundle(normalized, replies);
    }
    draft.service_id = picked.service.id;
    draft.service_name = picked.service.name;
    draft.price_mxn = picked.service.price_mxn;
    if (picked.suggested) draft.problem_hint = text;
    saveSession(normalized, { step: 'await_description', draft });
    replies.push(
      picked.suggested
        ? `Por lo que cuentas, te sugiero ${picked.service.name} por ${money(picked.service.price_mxn)}. Describe el problema con un poco más de detalle. También puedes mandar una foto.`
        : `Elegiste ${picked.service.name} por ${money(picked.service.price_mxn)}. Cuéntame el problema. Si puedes, manda una foto.`
    );
    return replyBundle(normalized, replies);
  }

  if (session.step === 'await_description') {
    const description = String(text || draft.problem_hint || '').trim();
    if (hasImage && description.length < 8) {
      draft.photo_url = photoUrl;
      saveSession(normalized, { draft });
      replies.push('Recibí la foto. Ahora describe el problema con al menos unas palabras, por ejemplo: el lavabo no drena y huele mal.');
      return replyBundle(normalized, replies);
    }
    if (description.length < 8) {
      replies.push('Cuéntame un poco más del problema, con al menos 8 caracteres. También puedes mandar una foto.');
      return replyBundle(normalized, replies);
    }
    draft.problem_text = description;
    if (photoUrl) draft.photo_url = photoUrl;
    saveSession(normalized, { step: 'await_address', draft });
    replies.push(
      photoUrl || hasImage
        ? 'Gracias. Ahora escribe la colonia y la dirección en Querétaro, por ejemplo: Circuito Universidades 120, Zibatá.'
        : 'Gracias. Si quieres, todavía puedes mandar una foto. Ahora escribe la colonia y la dirección en Querétaro.'
    );
    return replyBundle(normalized, replies);
  }

  if (session.step === 'await_address') {
    if (hasImage && photoUrl) {
      draft.photo_url = photoUrl;
      saveSession(normalized, { draft });
    }
    const address = String(text || '').trim();
    if (address.length < 5) {
      replies.push('Escribe la calle, número o colonia en Querétaro.');
      return replyBundle(normalized, replies);
    }
    draft.address = address;
    draft.zone = detectZone(address);
    saveSession(normalized, { step: 'await_name', draft });
    replies.push('¿Cuál es tu nombre completo?');
    return replyBundle(normalized, replies);
  }

  if (session.step === 'await_name') {
    const customerName = normalizeCustomerName(text);
    if (!isValidCustomerName(customerName)) {
      replies.push('Escribe tu nombre completo, por favor.');
      return replyBundle(normalized, replies);
    }
    draft.customer_name = customerName;
    saveSession(normalized, { step: 'await_confirm', draft });
    replies.push(summaryText(draft, baseUrl));
    return replyBundle(normalized, replies);
  }

  if (session.step === 'await_confirm') {
    const answer = normalizeText(text);
    if (['si', 'sí', 'confirmo', 'confirmar', 'ok', 'de acuerdo'].includes(answer)) {
      try {
        const created = createWhatsappJob({
          phone: normalized,
          draft,
          photoUrl: draft.photo_url || photoUrl,
          base: baseUrl,
        });
        saveSession(normalized, {
          step: 'booked',
          draft: {},
          job_id: created.job.id,
          active_folio: created.job.warranty_folio,
          escalated: 0,
        });
        replies.push(
          [
            `Pedido confirmado. Folio ${created.job.warranty_folio}.`,
            `${created.job.service_name} · ${money(created.job.total_mxn)}`,
            'Pago: Transferencia / Efectivo al finalizar.',
            `Sigue tu pedido aquí: ${created.tracking_url}`,
            'Un plomero verificado ya puede aceptar tu servicio. Escribe estado para ver el avance.',
          ].join('\n')
        );
        return replyBundle(normalized, replies, {
          job_id: created.job.id,
          warranty_folio: created.job.warranty_folio,
          tracking_url: created.tracking_url,
          lead_id: created.lead_id,
          job: created.job,
        });
      } catch (error) {
        replies.push(error.message || 'No pude crear el pedido. Escribe menu para intentarlo de nuevo.');
        return replyBundle(normalized, replies);
      }
    }
    replies.push('Para confirmar responde SI. Si quieres detener el pedido, escribe cancelar.');
    replies.push(summaryText(draft, baseUrl));
    return replyBundle(normalized, replies);
  }

  if (session.step === 'booked') {
    const job = latestJobForPhone(normalized, session);
    replies.push('Tu pedido ya está en curso. Escribe estado para ver el avance, garantia para la cobertura de 30 días o hola para pedir otro servicio.');
    if (job) replies.push(statusText(job, baseUrl));
    return replyBundle(normalized, replies, {
      job_id: job?.id || session.job_id,
      warranty_folio: job?.warranty_folio || session.active_folio,
    });
  }

  saveSession(normalized, { step: 'await_service', draft });
  replies.push(greetingText());
  return replyBundle(normalized, replies);
}

export async function handleWhatsappWebhook(body, { baseUrl } = {}) {
  const inbound = parseWhatsappInbound(body);
  if (inbound.ignored) return { ok: true, ignored: true, replies: [] };
  if (!inbound.from) return { ok: true, ignored: true, replies: [] };
  const result = await handleWhatsappTurn({
    phone: inbound.from,
    waId: inbound.wa_id,
    name: inbound.name,
    text: inbound.text,
    hasImage: inbound.has_image,
    imageId: inbound.image_id,
    photoBuffer: inbound.photo_buffer,
    baseUrl,
  });
  const to = inbound.wa_id || inbound.from;
  const deliveries = [];
  for (const reply of result.replies || []) {
    deliveries.push(await sendWhatsappText(to, reply));
  }
  return { ok: true, ...result, deliveries, demo: !whatsappCloudConfigured() };
}
