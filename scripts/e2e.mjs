import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const base = process.env.BASE_URL || 'http://127.0.0.1:3000';
const adminPassword = process.env.ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : 'repara24-dev');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const cookies = { admin: '', plumber: '', customer: '' };

const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==',
  'base64'
);

function cookieHeader(roles = ['admin', 'plumber', 'customer']) {
  return roles
    .map((role) => {
      if (role === 'admin' && cookies.admin) return `repara24_admin=${cookies.admin}`;
      if (role === 'plumber' && cookies.plumber) return `repara24_plumber=${cookies.plumber}`;
      if (role === 'customer' && cookies.customer) return `repara24_customer=${cookies.customer}`;
      return '';
    })
    .filter(Boolean)
    .join('; ');
}

function captureCookies(response) {
  const raw = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  for (const entry of raw) {
    const [pair] = String(entry).split(';');
    const index = pair.indexOf('=');
    if (index === -1) continue;
    const key = pair.slice(0, index).trim();
    const value = decodeURIComponent(pair.slice(index + 1).trim());
    if (key === 'repara24_admin') cookies.admin = value;
    if (key === 'repara24_plumber') cookies.plumber = value;
    if (key === 'repara24_customer') cookies.customer = value;
  }
}

async function req(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const cookie = cookieHeader(options.roles || ['admin', 'plumber', 'customer']);
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${base}${path}`, { ...options, headers });
  captureCookies(response);
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const error = new Error(`${options.method || 'GET'} ${path} -> ${response.status} ${data?.error || text}`);
    error.status = response.status;
    error.data = data;
    error.headers = response.headers;
    throw error;
  }
  return data;
}

async function reqRaw(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!options.anonymous) {
    const cookie = cookieHeader(options.roles || ['admin', 'plumber', 'customer']);
    if (cookie) headers.Cookie = cookie;
  }
  const response = await fetch(`${base}${path}`, { ...options, headers });
  if (!options.anonymous) captureCookies(response);
  return response;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function collectKeys(value, keys = new Set()) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectKeys(item, keys));
    return keys;
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      keys.add(key);
      collectKeys(nested, keys);
    }
  }
  return keys;
}

function jpegBlob() {
  return new Blob([JPEG], { type: 'image/jpeg' });
}

async function createCustomerJob({ name, phone, address }) {
  return req('/api/jobs', {
    method: 'POST',
    roles: ['customer'],
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customer_name: name,
      customer_phone: phone,
      lat: 20.6695,
      lng: -100.3408,
      address,
      address_refs: 'Portón blanco',
    }),
  });
}

const healthResponse = await reqRaw('/api/health', { anonymous: true });
assert(healthResponse.ok, 'El healthcheck debe responder ok');
assert(healthResponse.headers.get('x-content-type-options') === 'nosniff', 'Debe enviar X-Content-Type-Options');
assert(['DENY', 'SAMEORIGIN'].includes(healthResponse.headers.get('x-frame-options')), 'Debe enviar X-Frame-Options');
assert(healthResponse.headers.get('referrer-policy'), 'Debe enviar Referrer-Policy');
assert(healthResponse.headers.get('permissions-policy'), 'Debe enviar Permissions-Policy');
assert((healthResponse.headers.get('content-security-policy') || '').includes("default-src 'self'"), 'Debe enviar CSP');
const health = await healthResponse.json();
assert(health.ok === true, 'El healthcheck debe responder ok');
assert(health.brand === 'Repara24', 'El healthcheck debe incluir la marca');
assert(health.db === 'ok', 'El healthcheck debe confirmar SQLite');
assert(health.timestamp, 'El healthcheck debe incluir timestamp');

const missingUpload = await reqRaw('/uploads/no-existe-repara24.jpg', { anonymous: true });
assert(missingUpload.status === 404, 'Un upload inexistente debe devolver 404');
assert((missingUpload.headers.get('content-type') || '').includes('application/json'), 'El 404 de uploads debe ser JSON');
const missingUploadBody = await missingUpload.json();
assert(missingUploadBody.error === 'Archivo no encontrado.', 'El 404 de uploads debe usar el mensaje en español');

const publicIne = await reqRaw('/uploads/seed-ine.svg', { anonymous: true });
assert(publicIne.status === 404, 'La INE de prueba no debe servirse desde /uploads');

const boot = await req('/api/bootstrap', { anonymous: true, roles: [] });
assert(boot.brand === 'Repara24', 'La marca debe ser Repara24');
assert(boot.services.length >= 12, 'Deben existir 12 servicios');
assert(!boot.demo_customer_id, 'El bootstrap ya no debe publicar un cliente demo compartido');
assert(!boot.customers, 'El bootstrap no debe listar clientes');
const bootKeys = collectKeys(boot);
assert(!bootKeys.has('clabe'), 'GET /api/bootstrap no debe filtrar clabe');
assert(!bootKeys.has('phone'), 'GET /api/bootstrap no debe filtrar phone');
assert(!bootKeys.has('ine_url'), 'GET /api/bootstrap no debe filtrar INE');
assert(!bootKeys.has('pin_hash'), 'GET /api/bootstrap no debe filtrar pin_hash');
const bootText = JSON.stringify(boot);
assert(!bootText.includes('012180001234567890'), 'GET /api/bootstrap no debe incluir CLABE de plomeros');
assert(!bootText.includes('4428001001'), 'GET /api/bootstrap no debe incluir teléfonos de plomeros');
assert(boot.plumbers.every((plumber) => plumber.id && plumber.name && plumber.zone && plumber.rating != null), 'El bootstrap público solo debe traer datos de vitrina');

const adminDenied = await reqRaw('/api/admin/overview', { anonymous: true });
assert(adminDenied.status === 401, 'El panel admin debe exigir sesión');
const backupDenied = await reqRaw('/api/admin/backup', { anonymous: true });
assert(backupDenied.status === 401, 'El respaldo debe exigir sesión de operador');

const publicJobs = await reqRaw('/api/jobs?role=customer', { anonymous: true });
assert(publicJobs.status === 401, 'GET /api/jobs?role=customer debe exigir sesión de cliente');
const publicJobsText = await publicJobs.text();
assert(!publicJobsText.includes('Circuito Universidades'), 'La lista pública no debe filtrar direcciones');
assert(!publicJobsText.includes('Paseo de la República'), 'La lista pública no debe enumerar trabajos ajenos');

const publicSeedJob = await reqRaw('/api/jobs/job_curso?role=customer', { anonymous: true });
assert([401, 404].includes(publicSeedJob.status), 'Un trabajo ajeno no debe abrirse sin autorización');
const publicSeedText = await publicSeedJob.text();
assert(!publicSeedText.includes('Circuito Universidades 88'), 'Un trabajo ajeno no debe filtrar la dirección exacta');

if (!adminPassword) throw new Error('Define ADMIN_PASSWORD para correr las pruebas en producción.');
const adminLogin = await req('/api/admin/login', {
  method: 'POST',
  roles: ['admin'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: adminPassword }),
});
assert(adminLogin.ok, 'El login de operador debe funcionar');
assert(cookies.admin, 'El login de operador debe dejar cookie HttpOnly');
const adminSession = await req('/api/admin/session', { roles: ['admin'] });
assert(adminSession.authenticated, 'La sesión de operador debe quedar activa');
const overview = await req('/api/admin/overview', { roles: ['admin'] });
assert(overview.plumbers.some((plumber) => plumber.clabe), 'El admin autenticado sí puede ver CLABE');
assert(overview.plumbers.every((plumber) => !plumber.ine_url || plumber.ine_url.startsWith('/api/')), 'La INE del admin debe servirse por API autenticada');

const backupResponse = await reqRaw('/api/admin/backup', { roles: ['admin'] });
assert(backupResponse.ok, 'El respaldo admin debe descargarse');
const backupBuf = Buffer.from(await backupResponse.arrayBuffer());
assert(backupBuf.subarray(0, 15).toString() === 'SQLite format 3', 'El respaldo debe ser un archivo SQLite');
const disposition = backupResponse.headers.get('content-disposition') || '';
assert(/repara24-backup-\d{8}\.sqlite/.test(disposition), 'El respaldo debe llamarse repara24-backup-YYYYMMDD.sqlite');

const adminIne = await reqRaw('/api/admin/plumbers/pl_carlos/ine', { roles: ['admin'] });
assert(adminIne.ok, 'El admin autenticado debe poder ver la INE');
const plumberIneDenied = await reqRaw('/api/plumbers/pl_carlos/documents/ine', { anonymous: true });
assert(plumberIneDenied.status === 401, 'La INE no debe abrirse sin autenticación');

const plumberDenied = await reqRaw('/api/plumber/radar', { anonymous: true });
assert(plumberDenied.status === 401, 'El radar del plomero debe exigir PIN');
const meDenied = await reqRaw('/api/plumbers/me', { anonymous: true });
assert(meDenied.status === 401, '/api/plumbers/me debe exigir sesión');

const plumberLogin = await req('/api/plumbers/login', {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ phone: '4428001001', pin: '1234' }),
});
assert(plumberLogin.ok, 'El login de plomero con teléfono y PIN debe funcionar');
assert(plumberLogin.plumber.phone, 'El plomero autenticado sí ve su teléfono');
assert(String(plumberLogin.plumber.ine_url || '').startsWith('/api/'), 'El plomero debe recibir la INE por API privada');
const me = await req('/api/plumbers/me', { roles: ['plumber'] });
assert(me.clabe && me.phone && me.ine_url, ' /api/plumbers/me debe devolver el perfil privado propio');
const ownIne = await reqRaw('/api/plumbers/pl_carlos/documents/ine', { roles: ['plumber'] });
assert(ownIne.ok, 'El plomero dueño sí puede ver su INE');

const created = await createCustomerJob({
  name: 'Mariana Piloto',
  phone: '4425550108',
  address: 'Circuito Universidades 50, Zibatá',
});
assert(created.access_token, 'Al crear el servicio se debe emitir un token privado');
assert(cookies.customer, 'Al crear el servicio se debe abrir sesión de cliente');
assert(created.customer?.name === 'Mariana Piloto', 'El servicio debe quedar ligado al cliente real');

const listed = await req('/api/jobs?role=customer', { roles: ['customer'] });
assert(listed.some((job) => job.id === created.id), 'El cliente debe ver su propio servicio');
assert(listed.every((job) => job.customer?.name === 'Mariana Piloto'), 'El cliente solo debe ver sus propios servicios');
assert(!JSON.stringify(listed).includes('Av. Pie de la Cuesta 410'), 'La lista del cliente no debe incluir direcciones ajenas');

const otherCustomer = await createCustomerJob({
  name: 'Luis Visitante',
  phone: '4425550199',
  address: 'Anillo Vial 10, Juriquilla',
});
const isolated = await req('/api/jobs?role=customer', { roles: ['customer'] });
assert(isolated.every((job) => job.id !== created.id), 'Otro cliente no debe ver servicios ajenos');
const stolen = await reqRaw(`/api/jobs/${created.id}?role=customer`, { roles: ['customer'] });
assert(stolen.status === 404, 'Un cliente no debe abrir el servicio de otra persona');

cookies.customer = '';
const createdAgain = await req(`/api/jobs/${created.id}?role=customer`, {
  roles: [],
  headers: { 'X-Job-Token': created.access_token },
});
assert(createdAgain.address.includes('Circuito Universidades 50'), 'El token privado debe abrir el servicio propio');

const unpaidPay = await reqRaw(`/api/jobs/${created.id}/pay-demo`, { method: 'POST', anonymous: true });
assert(unpaidPay.status === 401, 'Pagar un servicio debe exigir autorización del cliente');
const unpaidConfirm = await reqRaw(`/api/jobs/${created.id}/confirm`, { method: 'POST', anonymous: true });
assert(unpaidConfirm.status === 401, 'Confirmar un servicio debe exigir autorización del cliente');
const unpaidChat = await reqRaw(`/api/jobs/${created.id}/messages`, {
  method: 'POST',
  anonymous: true,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ role: 'customer', body: 'Hola, soy un extraño' }),
});
assert(unpaidChat.status === 401, 'El chat del cliente debe exigir autorización');

const fakePhoto = new FormData();
fakePhoto.append('photo', new Blob(['esto-no-es-jpeg'], { type: 'image/jpeg' }), 'problema.jpg');
fakePhoto.append('kind', 'problem');
const fakeUpload = await reqRaw(`/api/jobs/${created.id}/photos`, {
  method: 'POST',
  roles: [],
  headers: { 'X-Job-Token': created.access_token },
  body: fakePhoto,
});
assert(fakeUpload.status === 400, 'Un .jpg falso debe rechazarse por magic bytes');

await req(`/api/jobs/${created.id}/problem`, {
  method: 'POST',
  roles: [],
  headers: { 'Content-Type': 'application/json', 'X-Job-Token': created.access_token },
  body: JSON.stringify({ problem_text: 'El WC del baño de visitas no baja nada desde la mañana.' }),
});

const diagnosed = await req(`/api/jobs/${created.id}/diagnose`, {
  method: 'POST',
  roles: [],
  headers: { 'X-Job-Token': created.access_token },
});
assert(diagnosed.diagnostic.questions.length >= 3, 'El diagnóstico debe traer 3 o 4 preguntas');

await req(`/api/jobs/${created.id}/answers`, {
  method: 'POST',
  roles: [],
  headers: { 'Content-Type': 'application/json', 'X-Job-Token': created.access_token },
  body: JSON.stringify({
    answers: diagnosed.diagnostic.questions.map((q) => ({ question: q.text, answer: q.options?.[0] || 'Sí' })),
  }),
});

const photoForm = new FormData();
photoForm.append('photo', jpegBlob(), 'problema.jpg');
photoForm.append('kind', 'problem');
await req(`/api/jobs/${created.id}/photos`, {
  method: 'POST',
  roles: [],
  headers: { 'X-Job-Token': created.access_token },
  body: photoForm,
});

const quoted = await req(`/api/jobs/${created.id}/schedule`, {
  method: 'POST',
  roles: [],
  headers: { 'Content-Type': 'application/json', 'X-Job-Token': created.access_token },
  body: JSON.stringify({ schedule_date: new Date().toISOString().slice(0, 10), schedule_window: 'Lo antes posible' }),
});
assert(quoted.job.total_mxn > 0, 'Debe haber cotización en MXN');
assert(quoted.job.service_id === 'svc_wc', `Un WC tapado debe cotizarse como Destapar WC, no ${quoted.job.service_name}`);

const paid = await req(`/api/jobs/${created.id}/pay-demo`, {
  method: 'POST',
  roles: [],
  headers: { 'X-Job-Token': created.access_token },
});
assert(paid.status === 'paid_searching', 'El pago debe dejar el servicio en búsqueda');
assert(paid.payment_status === 'held', 'El pago debe quedar retenido');
assert(String(paid.warranty_folio).startsWith('R24-GAR-'), 'Debe generar folio de garantía');

const lookup = await req('/api/customer/lookup', {
  method: 'POST',
  roles: [],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ folio: paid.warranty_folio, phone: '4425550108' }),
});
assert(lookup.job.id === created.id, 'Folio + teléfono deben recuperar el servicio propio');
assert(cookies.customer, 'La búsqueda por folio debe abrir sesión de cliente');

await req('/api/plumber/pl_carlos/online', {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ online: true }),
});

const radar = await req('/api/plumber/radar', { roles: ['plumber'] });
assert(radar.open_jobs.some((job) => job.id === created.id), 'El servicio pagado debe aparecer en el radar');
assert(!radar.open_jobs.find((job) => job.id === created.id).address, 'La dirección exacta no debe verse antes de aceptar');

const accepted = await req(`/api/jobs/${created.id}/accept`, {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ plumber_id: 'pl_carlos' }),
});
assert(accepted.address, 'Al aceptar se abre la dirección');
assert(accepted.chat_unlocked, 'Al aceptar se abre el chat');

await req(`/api/jobs/${created.id}/messages`, {
  method: 'POST',
  roles: ['customer'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ role: 'customer', body: 'Mi teléfono es 4421234567, ¿ya vienes?' }),
});
const messages = await req(`/api/jobs/${created.id}/messages`, { roles: ['customer'] });
assert(messages.some((m) => m.body.includes('[número oculto]')), 'El chat debe ocultar teléfonos');

await req(`/api/jobs/${created.id}/status`, { method: 'POST', roles: ['plumber'], body: (() => { const f = new FormData(); f.append('status', 'en_route'); return f; })() });
await req(`/api/jobs/${created.id}/status`, { method: 'POST', roles: ['plumber'], body: (() => { const f = new FormData(); f.append('status', 'on_site'); return f; })() });

const changeForm = new FormData();
changeForm.append('items', JSON.stringify([{ concept: 'Cambio de sapito', amount_mxn: 500 }]));
const changed = await req(`/api/jobs/${created.id}/change-orders`, { method: 'POST', roles: ['plumber'], body: changeForm });
assert(changed.status === 'awaiting_change_order', 'El adicional debe quedar pendiente');
const order = changed.change_orders.find((item) => item.status === 'pending');
const stolenChange = await reqRaw(`/api/change-orders/${order.id}/pay-demo`, { method: 'POST', anonymous: true });
assert(stolenChange.status === 401, 'Pagar un adicional debe exigir autorización del cliente');
const afterChange = await req(`/api/change-orders/${order.id}/pay-demo`, { method: 'POST', roles: ['customer'] });
assert(afterChange.status === 'on_site', 'Al pagar el adicional el trabajo continúa');
assert(afterChange.total_mxn > paid.total_mxn, 'El total debe incluir el adicional');

const doneForm = new FormData();
doneForm.append('status', 'completed');
doneForm.append('photo', jpegBlob(), 'terminado.jpg');
const completed = await req(`/api/jobs/${created.id}/status`, { method: 'POST', roles: ['plumber'], body: doneForm });
assert(completed.status === 'completed', 'Debe quedar terminado con foto');

const released = await req(`/api/jobs/${created.id}/confirm`, { method: 'POST', roles: ['customer'] });
assert(released.status === 'released', 'Confirmar debe liberar el pago');
assert(released.payment_status === 'released', 'El pago debe quedar liberado');

await req(`/api/jobs/${created.id}/reviews`, {
  method: 'POST',
  roles: ['customer'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ role: 'customer', stars: 5, comment: 'Llegó rápido y dejó todo limpio.' }),
});
await req(`/api/jobs/${created.id}/reviews`, {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ role: 'plumber', stars: 5, comment: 'Cliente clara y acceso fácil.' }),
});

const warranty = await req(`/api/warranty/${released.warranty_folio}`, { anonymous: true, roles: [] });
assert(warranty.tied_to_in_app_payment, 'La garantía debe estar ligada al pago en la app');

const wallet = await req('/api/plumber/pl_carlos/wallet', { roles: ['plumber'] });
assert(wallet.ready_mxn > 0, 'Debe haber saldo listo para SPEI');

const cancelTarget = await createCustomerJob({
  name: 'Cliente Cancela',
  phone: '4425550111',
  address: 'Calle de Prueba 12, Zibatá',
});
const cancelled = await req(`/api/jobs/${cancelTarget.id}/cancel`, {
  method: 'POST',
  roles: ['customer'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ reason: 'Ya no lo necesito' }),
});
assert(cancelled.status === 'cancelled', 'El cliente debe poder cancelar un servicio abierto');

const deleteTarget = await createCustomerJob({
  name: 'Cliente Borra',
  phone: '4425550122',
  address: 'Calle Borrar 8, Zibatá',
});
const deletedJob = await req(`/api/admin/jobs/${deleteTarget.id}`, { method: 'DELETE', roles: ['admin'] });
assert(deletedJob.ok, 'El admin debe poder eliminar un servicio individual');
const deletedGone = await reqRaw(`/api/jobs/${deleteTarget.id}?role=admin`, { roles: ['admin'] });
assert(deletedGone.status === 404, 'El servicio eliminado ya no debe existir');

const waVerify = await reqRaw('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=repara24-piloto&hub.challenge=reto-e2e', { anonymous: true });
assert(waVerify.ok, 'La verificación GET de WhatsApp debe aceptar el token');
assert((await waVerify.text()) === 'reto-e2e', 'La verificación GET debe devolver hub.challenge');
const waVerifyBad = await reqRaw('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=token-falso&hub.challenge=reto-e2e', { anonymous: true });
assert(waVerifyBad.status === 403, 'Un token de verificación inválido debe devolver 403');

const legalPages = ['/terminos', '/privacidad', '/garantia'];
for (const page of legalPages) {
  const legalHtml = await reqRaw(page, { anonymous: true });
  assert(legalHtml.ok, `${page} debe responder`);
  const html = await legalHtml.text();
  assert(html.includes('Repara24') || html.includes('root'), `${page} debe servir la app`);
}

const simDenied = await reqRaw('/api/admin/whatsapp-simulator', {
  method: 'POST',
  anonymous: true,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ phone: '4425550166', text: 'hola' }),
});
assert(simDenied.status === 401, 'El simulador de WhatsApp debe exigir sesión de operador');

async function sim(text, extra = {}) {
  return req('/api/admin/whatsapp-simulator', {
    method: 'POST',
    roles: ['admin'],
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: '4425550166', text, ...extra }),
  });
}

const greet = await sim('hola');
assert(/12|Destapar|precio/i.test(greet.reply), 'El bot debe saludar y listar servicios');
const matched = await sim('se tapó mi lavabo');
assert(/lavabo|tarja/i.test(matched.reply), 'El bot debe sugerir el servicio por texto libre');
await sim('El lavabo de la cocina no drena y huele mal.');
await sim('Circuito Universidades 120, Zibatá');
const summary = await sim('Laura Bot');
assert(/SI/.test(summary.reply) && /terminos/.test(summary.reply), 'El resumen debe pedir SI y mostrar las ligas legales');
const confirmed = await sim('SI');
assert(confirmed.job_id, 'Al confirmar SI el bot debe crear un pedido real');
assert(String(confirmed.warranty_folio || '').startsWith('R24-GAR-'), 'El bot debe devolver un folio real');
assert(String(confirmed.tracking_url || '').includes(`folio=${confirmed.warranty_folio}`), 'El bot debe devolver la URL de seguimiento');
assert(confirmed.job.status === 'paid_searching', 'El pedido de WhatsApp debe salir al radar');
assert(confirmed.job.payment_status === 'pending_on_site', 'El pedido de WhatsApp debe quedar listo para cobro piloto');
assert(confirmed.job.legal_accepted_at, 'Confirmar por WhatsApp debe guardar la aceptación legal');
const liveAdmin = await req('/api/admin/overview', { roles: ['admin'] });
assert(liveAdmin.jobs.some((job) => job.id === confirmed.job_id), 'El pedido del bot debe verse en Pedidos en vivo');

const plumberDeniedRegister = new FormData();
plumberDeniedRegister.append('name', 'Plomero Legal');
plumberDeniedRegister.append('phone', '4428001999');
plumberDeniedRegister.append('pin', '4321');
plumberDeniedRegister.append('clabe', '012180001234567899');
plumberDeniedRegister.append('ine', jpegBlob(), 'ine.jpg');
const registerDenied = await reqRaw('/api/plumber/register', { method: 'POST', anonymous: true, body: plumberDeniedRegister });
assert(registerDenied.status === 400, 'El registro de plomero sin aceptación legal debe rechazarse');
plumberDeniedRegister.append('legal_accepted', 'true');
const registered = await req('/api/plumber/register', { method: 'POST', roles: [], body: plumberDeniedRegister });
assert(registered.legal_accepted_at, 'El plomero debe guardar la fecha de aceptación legal');
assert(registered.legal_version, 'El plomero debe guardar la versión legal aceptada');
await req(`/api/admin/plumbers/${registered.id}`, { method: 'DELETE', roles: ['admin'] });
cookies.plumber = '';
await req('/api/plumbers/login', {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ phone: '4428001001', pin: '1234' }),
});

const omni = await req('/api/intake/omnichannel', {
  method: 'POST',
  anonymous: true,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ channel: 'email', name: 'Mario', message: 'Necesito destapar la tarja' }),
});
assert(omni.job_id, 'El intake omnicanal debe crear un servicio');
assert(String(omni.warranty_folio || '').startsWith('R24-GAR-'), 'El lead omnicanal debe nacer con folio');

const leads = await req('/api/admin/omnichannel', { roles: ['admin'] });
const createdLead = leads.leads.find((item) => item.job_id === omni.job_id);
assert(createdLead, 'El lead omnicanal debe aparecer en admin');
const deletedLead = await req(`/api/admin/leads/${createdLead.id}`, { method: 'DELETE', roles: ['admin'] });
assert(deletedLead.ok, 'El admin debe poder eliminar un lead individual');

const waLookup = await req('/api/customer/lookup', {
  method: 'POST',
  roles: [],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ folio: confirmed.warranty_folio, phone: '4425550166' }),
});
assert(waLookup.job.id === confirmed.job_id, 'El cliente debe seguir un pedido de WhatsApp con folio + teléfono');

const convertSource = await req('/api/intake/omnichannel', {
  method: 'POST',
  anonymous: true,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ channel: 'email', name: 'Mario Convertir', phone: '4425550188', message: 'Hay una fuga bajo el lavabo' }),
});
const convertLead = (await req('/api/admin/omnichannel', { roles: ['admin'] })).leads.find((item) => item.job_id === convertSource.job_id);
assert(convertLead, 'El lead omnicanal debe seguir en admin para convertirlo');
const converted = await req(`/api/admin/leads/${convertLead.id}/convert`, {
  method: 'POST',
  roles: ['admin'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    service_id: 'svc_fuga',
    payment_mode: 'pilot_transfer',
    phone: '4425550188',
    address: 'Circuito Universidades 77, Zibatá',
    zone: 'Zibatá',
  }),
});
assert(converted.job.status === 'paid_searching', 'Convertir el lead debe mandarlo al radar');
assert(converted.job.payment_status === 'pending_on_site', 'La transferencia piloto debe quedar pendiente de cobro');
assert(String(converted.tracking_url).includes(`folio=${converted.warranty_folio}`), 'La conversión debe devolver el enlace de seguimiento');
const shareText = `Repara24 · Folio ${converted.warranty_folio}\nSigue tu pedido aquí: ${converted.tracking_url}`;
assert(shareText.includes(converted.tracking_url) && shareText.includes(converted.warranty_folio), 'El mensaje de WhatsApp debe incluir folio y URL');

await req('/api/plumber/pl_carlos/online', {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ online: true }),
});
const radarAfterConvert = await req('/api/plumber/radar', { roles: ['plumber'] });
assert(radarAfterConvert.open_jobs.some((job) => job.id === converted.job.id), 'El pedido convertido debe aparecer en el radar');
assert(radarAfterConvert.open_jobs.some((job) => job.id === confirmed.job_id), 'El pedido del bot de WhatsApp debe aparecer en el radar');
const acceptedBot = await req(`/api/jobs/${confirmed.job_id}/accept`, {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ plumber_id: 'pl_carlos' }),
});
assert(acceptedBot.status === 'accepted', 'El plomero debe poder aceptar un pedido creado por el bot');
const estado = await sim('estado');
assert(/acept/i.test(estado.reply) || /Folio/.test(estado.reply), 'El comando estado debe devolver el estatus en vivo');
const acceptedConverted = await req(`/api/jobs/${converted.job.id}/accept`, {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ plumber_id: 'pl_carlos' }),
});
assert(acceptedConverted.status === 'accepted', 'El plomero debe poder aceptar un lead convertido');

const manualOrder = await req('/api/admin/orders', {
  method: 'POST',
  roles: ['admin'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    channel: 'phone',
    name: 'Pedido Manual',
    phone: '4425550133',
    address: 'Av. Antea 100, Juriquilla',
    zone: 'Juriquilla',
    message: 'Se tapó la tarja de la cocina y huele mal.',
    service_id: 'svc_lavabo',
    payment_mode: 'demo',
  }),
});
assert(manualOrder.job.status === 'paid_searching', 'El pedido manual de admin debe salir al radar');
assert(String(manualOrder.tracking_url).includes('/?folio='), 'El pedido manual debe traer URL de seguimiento');

const bookForm = new FormData();
bookForm.append('service_id', 'svc_wc');
bookForm.append('problem_text', 'El WC del baño principal no baja desde anoche.');
bookForm.append('photo', jpegBlob(), 'problema.jpg');
bookForm.append('zone', 'Zibatá');
bookForm.append('address', 'Paseo de la República 55, Zibatá');
bookForm.append('customer_name', 'Cliente Uber');
bookForm.append('customer_phone', '4425550144');
bookForm.append('payment_mode', 'pilot_cash');
const bookedWithoutLegal = await reqRaw('/api/jobs/book', { method: 'POST', anonymous: true, body: bookForm });
assert(bookedWithoutLegal.status === 400, 'Pedir un plomero sin aceptar los textos legales debe rechazarse');
bookForm.append('legal_accepted', 'true');
const booked = await req('/api/jobs/book', { method: 'POST', roles: [], body: bookForm });
assert(booked.status === 'paid_searching', 'El pedido en 3 pasos con efectivo debe salir al radar');
assert(booked.payment_status === 'pending_on_site', 'El efectivo piloto debe quedar pendiente de cobro');
assert(booked.warranty_folio, 'El pedido rápido debe generar folio al instante');
assert(booked.legal_accepted_at, 'El pedido debe guardar la fecha de aceptación legal');
assert(booked.legal_version, 'El pedido debe guardar la versión legal aceptada');
const live = await req(`/api/jobs/${booked.id}/live?role=customer`, { roles: ['customer'] });
assert(live.live === true && live.job.id === booked.id, 'El seguimiento en vivo debe devolver el pedido actual');

const firstDevice = cookies.customer;
cookies.customer = '';
const secondLookup = await req('/api/customer/lookup', {
  method: 'POST',
  roles: [],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ folio: booked.warranty_folio, phone: '4425550144' }),
});
assert(secondLookup.job.id === booked.id, 'El segundo dispositivo debe recuperar el mismo pedido');
const secondDevice = cookies.customer;
assert(firstDevice && secondDevice && firstDevice !== secondDevice, 'Cada dispositivo debe recibir su propia sesión');
cookies.customer = firstDevice;
const firstStill = await req('/api/jobs?role=customer', { roles: ['customer'] });
assert(firstStill.some((job) => job.id === booked.id), 'Buscar el folio en otro celular no debe cerrar la primera sesión');
cookies.customer = secondDevice;
const secondStill = await req('/api/jobs?role=customer', { roles: ['customer'] });
assert(secondStill.some((job) => job.id === booked.id), 'El segundo dispositivo debe seguir viendo el pedido');

const marked = await req(`/api/admin/jobs/${booked.id}/mark-paid`, { method: 'POST', roles: ['admin'] });
assert(marked.payment_status === 'held', 'El operador debe poder marcar el cobro piloto como pagado');

const deactivated = await req('/api/admin/services/svc_boiler', {
  method: 'PATCH',
  roles: ['admin'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ active: false }),
});
assert(deactivated.active === 0, 'El admin debe poder desactivar un servicio');
const bootAfter = await req('/api/bootstrap', { anonymous: true, roles: [] });
assert(!bootAfter.services.some((service) => service.id === 'svc_boiler'), 'El bootstrap público no debe listar servicios desactivados');
const adminCatalog = await req('/api/admin/overview', { roles: ['admin'] });
assert(adminCatalog.services.some((service) => service.id === 'svc_boiler'), 'El admin sí debe ver servicios desactivados');
await req('/api/admin/services/svc_boiler', {
  method: 'PATCH',
  roles: ['admin'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ active: true }),
});

async function waitForHealth(url, tries = 40) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) return;
    } catch {
      // The production child process is still booting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('El servidor de producción de prueba no arrancó.');
}

const prodDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repara24-prod-'));
const prodPort = 3200 + Math.floor(Math.random() * 200);
const prodUrl = `http://127.0.0.1:${prodPort}`;
const prod = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(prodPort),
    ADMIN_PASSWORD: 'prod-admin-e2e',
    DATA_DIR: prodDir,
    UPLOAD_DIR: path.join(prodDir, 'uploads'),
    PRIVATE_DIR: path.join(prodDir, 'private'),
    WHATSAPP_APP_SECRET: '',
    OMNICHANNEL_WEBHOOK_SECRET: '',
  },
  stdio: 'pipe',
});
try {
  await waitForHealth(prodUrl);
  const unsignedWa = await fetch(`${prodUrl}/api/webhooks/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'spam' }),
  });
  assert(unsignedWa.status === 403, 'En producción un webhook de WhatsApp sin secreto debe rechazarse con 403');
  const unsignedWaBody = await unsignedWa.json();
  assert(/WHATSAPP_APP_SECRET|firma/i.test(unsignedWaBody.error || ''), 'El rechazo de WhatsApp debe explicar el secreto faltante');
  const unsignedOmni = await fetch(`${prodUrl}/api/intake/omnichannel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel: 'web', message: 'spam' }),
  });
  assert([401, 403].includes(unsignedOmni.status), 'En producción el intake omnicanal sin secreto debe rechazarse');
  const hsts = await fetch(`${prodUrl}/api/health`, { headers: { 'X-Forwarded-Proto': 'https' } });
  assert((hsts.headers.get('strict-transport-security') || '').includes('max-age='), 'En HTTPS de producción debe enviarse HSTS');
} finally {
  prod.kill('SIGTERM');
  fs.rmSync(prodDir, { recursive: true, force: true });
}

const signedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repara24-signed-'));
const signedPort = 3400 + Math.floor(Math.random() * 200);
const signedUrl = `http://127.0.0.1:${signedPort}`;
const waSecret = 'wa-secret-e2e';
const signed = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(signedPort),
    ADMIN_PASSWORD: 'prod-admin-e2e',
    DATA_DIR: signedDir,
    UPLOAD_DIR: path.join(signedDir, 'uploads'),
    PRIVATE_DIR: path.join(signedDir, 'private'),
    WHATSAPP_APP_SECRET: waSecret,
    OMNICHANNEL_WEBHOOK_SECRET: 'omni-secret-e2e',
  },
  stdio: 'pipe',
});
try {
  await waitForHealth(signedUrl);
  const payload = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { contacts: [{ profile: { name: 'Firma' } }], messages: [{ from: '524425550188', text: { body: 'Fuga firmada' } }] } }] }],
  });
  const bad = await fetch(`${signedUrl}/api/webhooks/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=deadbeef' },
    body: payload,
  });
  assert(bad.status === 401, 'Una firma inválida de WhatsApp debe devolver 401');
  const digest = crypto.createHmac('sha256', waSecret).update(payload).digest('hex');
  const good = await fetch(`${signedUrl}/api/webhooks/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${digest}` },
    body: payload,
  });
  assert(good.ok, 'Una firma válida de WhatsApp debe aceptarse en producción');
} finally {
  signed.kill('SIGTERM');
  fs.rmSync(signedDir, { recursive: true, force: true });
}

await req('/api/plumbers/logout', { method: 'POST', roles: ['plumber'] });
cookies.plumber = '';
const luisLogin = await req('/api/plumbers/login', {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ phone: '4428001002', pin: '1234' }),
});
assert(luisLogin.plumber.id === 'pl_luis', 'Luis debe poder entrar con su teléfono y PIN');
const foreignWallet = await reqRaw('/api/plumber/pl_carlos/wallet', { roles: ['plumber'] });
assert(foreignWallet.status === 403, 'Un plomero no debe ver la billetera de otro');
const foreignJob = await reqRaw('/api/jobs/job_curso?role=plumber', { roles: ['plumber'] });
assert(foreignJob.status === 403, 'Un plomero no debe ver trabajos asignados a otro');
const foreignIne = await reqRaw('/api/plumbers/pl_carlos/documents/ine', { roles: ['plumber'] });
assert(foreignIne.status === 401, 'Un plomero no debe ver la INE de otro');

await req('/api/plumbers/logout', { method: 'POST', roles: ['plumber'] });
cookies.plumber = '';
const carlosAgain = await req('/api/plumbers/login', {
  method: 'POST',
  roles: ['plumber'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ phone: '4428001001', pin: '1234' }),
});
assert(carlosAgain.ok, 'Carlos debe poder volver a entrar antes de la prueba de suspensión');
await req('/api/admin/plumbers/pl_carlos/suspend', { method: 'POST', roles: ['admin'] });
const suspendedRadar = await reqRaw('/api/plumber/radar', { roles: ['plumber'] });
assert([401, 403].includes(suspendedRadar.status), 'Un plomero suspendido debe perder el radar de inmediato');
const suspendedMe = await reqRaw('/api/plumbers/me', { roles: ['plumber'] });
assert([401, 403].includes(suspendedMe.status), 'Un plomero suspendido debe perder su perfil de inmediato');
const suspendedWallet = await reqRaw('/api/plumber/pl_carlos/wallet', { roles: ['plumber'] });
assert([401, 403].includes(suspendedWallet.status), 'Un plomero suspendido debe perder la billetera de inmediato');
await req('/api/admin/plumbers/pl_carlos/verify', { method: 'POST', roles: ['admin'] });
cookies.plumber = '';

const rateIp = `203.0.113.${Math.floor(Math.random() * 200) + 20}`;
let lastAdminFail = null;
for (let i = 0; i < 6; i += 1) {
  lastAdminFail = await reqRaw('/api/admin/login', {
    method: 'POST',
    anonymous: true,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': rateIp },
    body: JSON.stringify({ password: 'clave-incorrecta' }),
  });
}
assert(lastAdminFail.status === 429, 'El login de operador debe bloquear fuerza bruta con 429');
assert(lastAdminFail.headers.get('retry-after'), 'El 429 debe incluir Retry-After');
const adminLimitBody = await lastAdminFail.json();
assert(/intentos/i.test(adminLimitBody.error || ''), 'El 429 de operador debe explicar el bloqueo en español');

let lastPinFail = null;
for (let i = 0; i < 6; i += 1) {
  lastPinFail = await reqRaw('/api/plumbers/login', {
    method: 'POST',
    anonymous: true,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': rateIp },
    body: JSON.stringify({ phone: '4428001002', pin: '0000' }),
  });
}
assert(lastPinFail.status === 429, 'El login de plomero debe bloquear fuerza bruta con 429');
assert(lastPinFail.headers.get('retry-after'), 'El 429 de PIN debe incluir Retry-After');

let lastLookupFail = null;
for (let i = 0; i < 9; i += 1) {
  lastLookupFail = await reqRaw('/api/customer/lookup', {
    method: 'POST',
    anonymous: true,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': rateIp },
    body: JSON.stringify({ folio: 'R24-GAR-XXXX', phone: '4425550000' }),
  });
}
assert(lastLookupFail.status === 429, 'La búsqueda de folio debe bloquear fuerza bruta con 429');

const resetDenied = await reqRaw('/api/admin/reset-seed', {
  method: 'POST',
  roles: ['admin'],
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({}),
});
assert(resetDenied.status === 400, 'Restaurar datos de prueba debe exigir confirmación explícita');

console.log('E2E OK', { job: created.id, folio: released.warranty_folio, whatsapp: confirmed.job_id, other: otherCustomer.id });
