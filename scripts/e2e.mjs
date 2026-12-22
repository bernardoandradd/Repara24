const base = process.env.BASE_URL || 'http://127.0.0.1:3000';

async function req(path, options = {}) {
  const response = await fetch(`${base}${path}`, options);
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${path} -> ${response.status} ${data?.error || text}`);
  return data;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const boot = await req('/api/bootstrap');
assert(boot.brand === 'Repara24', 'La marca debe ser Repara24');
assert(boot.services.length >= 12, 'Deben existir 12 servicios');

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

const radar = await req('/api/plumber/radar?plumber_id=pl_carlos');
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
