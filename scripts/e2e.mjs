const base = process.env.BASE_URL || 'http://127.0.0.1:3000';
const adminPassword = process.env.ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : 'repara24-dev');

const cookies = { admin: '', plumber: '' };

function cookieHeader() {
  return [
    cookies.admin ? `repara24_admin=${cookies.admin}` : '',
    cookies.plumber ? `repara24_plumber=${cookies.plumber}` : '',
  ].filter(Boolean).join('; ');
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
  }
}

async function req(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const cookie = cookieHeader();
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
    throw error;
  }
  return data;
}

async function reqRaw(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const cookie = cookieHeader();
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${base}${path}`, { ...options, headers });
  captureCookies(response);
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

const health = await req('/api/health');
assert(health.ok === true, 'El healthcheck debe responder ok');
assert(health.brand === 'Repara24', 'El healthcheck debe incluir la marca');
assert(health.db === 'ok', 'El healthcheck debe confirmar SQLite');
assert(health.timestamp, 'El healthcheck debe incluir timestamp');

const boot = await req('/api/bootstrap');
assert(boot.brand === 'Repara24', 'La marca debe ser Repara24');
assert(boot.services.length >= 12, 'Deben existir 12 servicios');
const bootKeys = collectKeys(boot);
assert(!bootKeys.has('clabe'), 'GET /api/bootstrap no debe filtrar clabe');
assert(!bootKeys.has('phone'), 'GET /api/bootstrap no debe filtrar phone');
assert(!bootKeys.has('ine_url'), 'GET /api/bootstrap no debe filtrar INE');
assert(!bootKeys.has('pin_hash'), 'GET /api/bootstrap no debe filtrar pin_hash');
const bootText = JSON.stringify(boot);
assert(!bootText.includes('012180001234567890'), 'GET /api/bootstrap no debe incluir CLABE de plomeros');
assert(!bootText.includes('4428001001'), 'GET /api/bootstrap no debe incluir teléfonos de plomeros');
assert(boot.plumbers.every((plumber) => plumber.id && plumber.name && plumber.zone && plumber.rating != null), 'El bootstrap público solo debe traer datos de vitrina');

const adminDenied = await reqRaw('/api/admin/overview');
assert(adminDenied.status === 401, 'El panel admin debe exigir sesión');
const backupDenied = await reqRaw('/api/admin/backup');
assert(backupDenied.status === 401, 'El respaldo debe exigir sesión de operador');

if (!adminPassword) throw new Error('Define ADMIN_PASSWORD para correr las pruebas en producción.');
const adminLogin = await req('/api/admin/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: adminPassword }),
});
assert(adminLogin.ok, 'El login de operador debe funcionar');
assert(cookies.admin, 'El login de operador debe dejar cookie HttpOnly');
const adminSession = await req('/api/admin/session');
assert(adminSession.authenticated, 'La sesión de operador debe quedar activa');
const overview = await req('/api/admin/overview');
assert(overview.plumbers.some((plumber) => plumber.clabe), 'El admin autenticado sí puede ver CLABE');

const backupResponse = await reqRaw('/api/admin/backup');
assert(backupResponse.ok, 'El respaldo admin debe descargarse');
const backupBuf = Buffer.from(await backupResponse.arrayBuffer());
assert(backupBuf.subarray(0, 15).toString() === 'SQLite format 3', 'El respaldo debe ser un archivo SQLite');
const disposition = backupResponse.headers.get('content-disposition') || '';
assert(/repara24-backup-\d{8}\.sqlite/.test(disposition), 'El respaldo debe llamarse repara24-backup-YYYYMMDD.sqlite');

const plumberDenied = await reqRaw('/api/plumber/radar');
assert(plumberDenied.status === 401, 'El radar del plomero debe exigir PIN');
const meDenied = await reqRaw('/api/plumbers/me');
assert(meDenied.status === 401, '/api/plumbers/me debe exigir sesión');

const plumberLogin = await req('/api/plumbers/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ phone: '4428001001', pin: '1234' }),
});
assert(plumberLogin.ok, 'El login de plomero con teléfono y PIN debe funcionar');
assert(plumberLogin.plumber.phone, 'El plomero autenticado sí ve su teléfono');
const me = await req('/api/plumbers/me');
assert(me.clabe && me.phone && me.ine_url, ' /api/plumbers/me debe devolver el perfil privado propio');

const created = await req('/api/jobs', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    customer_id: 'cust_demo',
    lat: 20.6695,
    lng: -100.3408,
    address: 'Circuito Universidades 50, Zibatá',
    address_refs: 'Portón blanco',
  }),
});

await req(`/api/jobs/${created.id}/problem`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ problem_text: 'El WC del baño de visitas no baja nada desde la mañana.' }),
});

const diagnosed = await req(`/api/jobs/${created.id}/diagnose`, { method: 'POST' });
assert(diagnosed.diagnostic.questions.length >= 3, 'El diagnóstico debe traer 3 o 4 preguntas');

await req(`/api/jobs/${created.id}/answers`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    answers: diagnosed.diagnostic.questions.map((q) => ({ question: q.text, answer: q.options?.[0] || 'Sí' })),
  }),
});

const photo = new Blob(['foto-piloto'], { type: 'image/jpeg' });
const photoForm = new FormData();
photoForm.append('photo', photo, 'problema.jpg');
photoForm.append('kind', 'problem');
await req(`/api/jobs/${created.id}/photos`, { method: 'POST', body: photoForm });

const quoted = await req(`/api/jobs/${created.id}/schedule`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ schedule_date: new Date().toISOString().slice(0, 10), schedule_window: 'Lo antes posible' }),
});
assert(quoted.job.total_mxn > 0, 'Debe haber cotización en MXN');
assert(quoted.job.service_id === 'svc_wc', `Un WC tapado debe cotizarse como Destapar WC, no ${quoted.job.service_name}`);

const paid = await req(`/api/jobs/${created.id}/pay-demo`, { method: 'POST' });
assert(paid.status === 'paid_searching', 'El pago debe dejar el servicio en búsqueda');
assert(paid.payment_status === 'held', 'El pago debe quedar retenido');
assert(String(paid.warranty_folio).startsWith('R24-GAR-'), 'Debe generar folio de garantía');

await req('/api/plumber/pl_carlos/online', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ online: true }),
});

const radar = await req('/api/plumber/radar');
assert(radar.open_jobs.some((job) => job.id === created.id), 'El servicio pagado debe aparecer en el radar');
assert(!radar.open_jobs.find((job) => job.id === created.id).address, 'La dirección exacta no debe verse antes de aceptar');

const accepted = await req(`/api/jobs/${created.id}/accept`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ plumber_id: 'pl_carlos' }),
});
assert(accepted.address, 'Al aceptar se abre la dirección');
assert(accepted.chat_unlocked, 'Al aceptar se abre el chat');

await req(`/api/jobs/${created.id}/messages`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ role: 'customer', body: 'Mi teléfono es 4421234567, ¿ya vienes?' }),
});
const messages = await req(`/api/jobs/${created.id}/messages`);
assert(messages.some((m) => m.body.includes('[número oculto]')), 'El chat debe ocultar teléfonos');

await req(`/api/jobs/${created.id}/status`, { method: 'POST', body: (() => { const f = new FormData(); f.append('status', 'en_route'); return f; })() });
await req(`/api/jobs/${created.id}/status`, { method: 'POST', body: (() => { const f = new FormData(); f.append('status', 'on_site'); return f; })() });

const changeForm = new FormData();
changeForm.append('items', JSON.stringify([{ concept: 'Cambio de sapito', amount_mxn: 500 }]));
const changed = await req(`/api/jobs/${created.id}/change-orders`, { method: 'POST', body: changeForm });
assert(changed.status === 'awaiting_change_order', 'El adicional debe quedar pendiente');
const order = changed.change_orders.find((item) => item.status === 'pending');
const afterChange = await req(`/api/change-orders/${order.id}/pay-demo`, { method: 'POST' });
assert(afterChange.status === 'on_site', 'Al pagar el adicional el trabajo continúa');
assert(afterChange.total_mxn > paid.total_mxn, 'El total debe incluir el adicional');

const doneForm = new FormData();
doneForm.append('status', 'completed');
doneForm.append('photo', new Blob(['listo'], { type: 'image/jpeg' }), 'terminado.jpg');
const completed = await req(`/api/jobs/${created.id}/status`, { method: 'POST', body: doneForm });
assert(completed.status === 'completed', 'Debe quedar terminado con foto');

const released = await req(`/api/jobs/${created.id}/confirm`, { method: 'POST' });
assert(released.status === 'released', 'Confirmar debe liberar el pago');
assert(released.payment_status === 'released', 'El pago debe quedar liberado');

await req(`/api/jobs/${created.id}/reviews`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ role: 'customer', stars: 5, comment: 'Llegó rápido y dejó todo limpio.' }),
});
await req(`/api/jobs/${created.id}/reviews`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ role: 'plumber', stars: 5, comment: 'Cliente clara y acceso fácil.' }),
});

const warranty = await req(`/api/warranty/${released.warranty_folio}`);
assert(warranty.tied_to_in_app_payment, 'La garantía debe estar ligada al pago en la app');

const wallet = await req('/api/plumber/pl_carlos/wallet');
assert(wallet.ready_mxn > 0, 'Debe haber saldo listo para SPEI');

await req('/api/plumbers/logout', { method: 'POST' });
cookies.plumber = '';
const luisLogin = await req('/api/plumbers/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ phone: '4428001002', pin: '1234' }),
});
assert(luisLogin.plumber.id === 'pl_luis', 'Luis debe poder entrar con su teléfono y PIN');
const foreignWallet = await reqRaw('/api/plumber/pl_carlos/wallet');
assert(foreignWallet.status === 403, 'Un plomero no debe ver la billetera de otro');
const foreignJob = await reqRaw('/api/jobs/job_curso?role=plumber');
assert(foreignJob.status === 403, 'Un plomero no debe ver trabajos asignados a otro');

const lead = await req('/api/webhooks/whatsapp', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { contacts: [{ profile: { name: 'Laura Méndez' } }], messages: [{ from: '524425550101', text: { body: 'Hay una fuga bajo el lavabo' } }] } }] }],
  }),
});
assert(lead.job_id, 'WhatsApp debe crear un lead en la cola');

const omni = await req('/api/intake/omnichannel', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ channel: 'email', name: 'Mario', message: 'Necesito destapar la tarja' }),
});
assert(omni.job_id, 'El intake omnicanal debe crear un servicio');

console.log('E2E OK', { job: created.id, folio: released.warranty_folio, whatsapp: lead.job_id });
