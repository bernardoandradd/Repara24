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
