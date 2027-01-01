export async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.jobToken) headers['X-Job-Token'] = options.jobToken;
  const response = await fetch(path, { ...options, headers, credentials: 'include' });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!response.ok) {
    const error = new Error(data?.error || 'No se pudo completar la acción.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export function mxn(value) {
  const amount = Number(value || 0);
  return `${amount.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })} MXN`;
}

export const STATUS_LABEL = {
  draft: 'Borrador',
  lead: 'Lead omnicanal',
  quoted: 'Cotizado',
  awaiting_payment: 'Esperando pago',
  paid_searching: 'Buscando plomero',
  accepted: 'Plomero asignado',
  en_route: 'En camino',
  on_site: 'En sitio',
  awaiting_change_order: 'Adicional por aprobar',
  completed: 'Por confirmar',
  released: 'Pago liberado',
  cancelled: 'Cancelado',
};

export const WINDOWS = [
  'Lo antes posible',
  '8:00–10:00',
  '10:00–12:00',
  '12:00–14:00',
  '14:00–16:00',
  '16:00–18:00',
  '18:00–20:00',
];

export function nextDays(count = 6) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() + index);
    const iso = date.toISOString().slice(0, 10);
    const label = date.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
    return { iso, label };
  });
}

export function whatsappShareUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function trackingUrl(folio) {
  if (!folio) return window.location.origin;
  return `${window.location.origin}/?folio=${encodeURIComponent(folio)}`;
}

export function jobShareText(job) {
  const folio = job?.warranty_folio || '';
  const url = trackingUrl(folio);
  const service = job?.service_name || 'Servicio de plomería';
  const zone = job?.zone || 'Querétaro';
  return `Repara24 · Folio ${folio}\n${service} en ${zone}\nSigue tu pedido aquí: ${url}`;
}

export function mapsUrl(job) {
  const query = [job?.address, job?.zone, 'Querétaro, México'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export const PAYMENT_LABEL = {
  demo: 'Pagado / Demo',
  stripe: 'Tarjeta',
  pilot_cash: 'Efectivo al finalizar',
  pilot_transfer: 'Transferencia piloto',
  cash_or_transfer: 'Transferencia / Efectivo al finalizar',
};

export const TRACK_STEPS = [
  { id: 'paid_searching', label: 'Buscando plomero cercano' },
  { id: 'accepted', label: 'Plomero asignado' },
  { id: 'en_route', label: 'En camino' },
  { id: 'on_site', label: 'Trabajando' },
  { id: 'completed', label: 'Listo para confirmar' },
];

export function trackStepIndex(status) {
  if (status === 'awaiting_change_order') return 3;
  if (status === 'released') return 4;
  const index = TRACK_STEPS.findIndex((step) => step.id === status);
  return index === -1 ? 0 : index;
}

export const QUERETARO_ZONES = [
  { name: 'Zibatá', lat: 20.6695, lng: -100.3408 },
  { name: 'El Refugio', lat: 20.6548, lng: -100.3612 },
  { name: 'Juriquilla', lat: 20.7015, lng: -100.4468 },
  { name: 'Zakia', lat: 20.6862, lng: -100.3275 },
  { name: 'Jurica', lat: 20.6768, lng: -100.4472 },
  { name: 'Centro', lat: 20.5888, lng: -100.3899 },
];
