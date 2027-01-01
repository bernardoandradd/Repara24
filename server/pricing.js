import { db, getSettings } from './db.js';

const DIAGNOSTIC_HINTS = [
  'fuga oculta',
  'humedad',
  'muro',
  'pared mojada',
  'tuberia vieja',
  'tubería vieja',
  'no se que tiene',
  'no sé qué tiene',
  'no se que es',
  'no sé qué es',
  'presion baja en toda',
  'presión baja en toda',
  'toda la casa',
  'olor a humedad',
  'mancha en el techo',
  'gotea el techo',
];

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

const SERVICE_ETA = {
  svc_diagnostico: '60–90 min',
  svc_lavabo: '45–75 min',
  svc_wc: '45–75 min',
  svc_sapito: '30–50 min',
  svc_fuga: '40–70 min',
  svc_angular: '30–50 min',
  svc_mezcladora: '45–70 min',
  svc_regadera: '40–65 min',
  svc_tinaco: '90–120 min',
  svc_bomba: '60–90 min',
  svc_instalacion: '90–150 min',
  svc_boiler: '90–150 min',
};

export function listServices({ activeOnly = true } = {}) {
  const sql = activeOnly
    ? 'SELECT * FROM services WHERE active = 1 ORDER BY sort_order, name'
    : 'SELECT * FROM services ORDER BY sort_order, name';
  return db.prepare(sql).all().map((service) => ({
    ...service,
    eta_label: SERVICE_ETA[service.id] || '45–90 min',
  }));
}

export function getActiveService(id) {
  if (!id) return null;
  return listServices({ activeOnly: true }).find((service) => service.id === id) || null;
}

function scoreServices(blob, services) {
  let best = null;
  let bestScore = 0;
  for (const service of services) {
    if (service.id === 'svc_diagnostico') continue;
    const keys = String(service.keywords || '')
      .split(',')
      .map((k) => normalize(k.trim()))
      .filter(Boolean);
    let score = 0;
    for (const key of keys) {
      if (key && blob.includes(key)) score += key.length > 6 ? 4 : 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = service;
    }
  }
  return { best, bestScore };
}

export function matchCatalog(problemText, answers = []) {
  const problem = normalize(problemText);
  const answerBlob = normalize(answers.map((a) => a.answer || '').join(' '));
  const services = listServices();
  const fromProblem = scoreServices(problem, services);
  const fromAnswers = scoreServices(answerBlob, services);
  const best = fromProblem.bestScore > 0 ? fromProblem.best : fromAnswers.best;
  const bestScore = fromProblem.bestScore > 0 ? fromProblem.bestScore : fromAnswers.bestScore;

  const uncertain = DIAGNOSTIC_HINTS.some((hint) => problem.includes(normalize(hint)));
  const diagnosticService = services.find((s) => s.id === 'svc_diagnostico');

  if (uncertain || bestScore === 0) {
    return {
      tier: 'diagnostic',
      service: diagnosticService,
      reason:
        'El problema no se puede cotizar con certeza a distancia. Se agenda una visita de diagnóstico con precio fijo; si apruebas la reparación, esos $350 se abonan al trabajo.',
    };
  }

  return {
    tier: 'catalog',
    service: best,
    reason: `Coincide con el servicio de catálogo “${best.name}”. El precio es fijo y queda retenido en garantía hasta que confirmes que el trabajo terminó.`,
  };
}

export function feeBreakdown(quotedMxn, settings = getSettings()) {
  const quoted = Math.round(Number(quotedMxn) || 0);
  const mode = settings.fee_mode === 'split' ? 'split' : 'flat';

  if (mode === 'split') {
    const plumberPct = Number(settings.plumber_commission_pct);
    const customerPct = Number(settings.customer_protection_pct);
    const customerFee = Math.round((quoted * customerPct) / 100);
    const plumberCommission = Math.round((quoted * plumberPct) / 100);
    const total = quoted + customerFee;
    const platformFee = plumberCommission + customerFee;
    return {
      mode,
      quoted_mxn: quoted,
      customer_fee_mxn: customerFee,
      total_mxn: total,
      platform_fee_mxn: platformFee,
      plumber_payout_mxn: quoted - plumberCommission,
      plumber_commission_pct: plumberPct,
      customer_protection_pct: customerPct,
      platform_fee_pct: plumberPct + customerPct,
    };
  }

  const pct = Number(settings.platform_fee_pct);
  const platformFee = Math.round((quoted * pct) / 100);
  return {
    mode: 'flat',
    quoted_mxn: quoted,
    customer_fee_mxn: 0,
    total_mxn: quoted,
    platform_fee_mxn: platformFee,
    plumber_payout_mxn: quoted - platformFee,
    plumber_commission_pct: pct,
    customer_protection_pct: 0,
    platform_fee_pct: pct,
  };
}

export function validateFeeSettings(input) {
  const mode = input.fee_mode === 'split' ? 'split' : 'flat';
  if (mode === 'flat') {
    const pct = Number(input.platform_fee_pct);
    if (!Number.isFinite(pct) || pct < 8 || pct > 15) {
      throw new Error('La comisión total debe estar entre 8% y 15%.');
    }
    return {
      fee_mode: 'flat',
      platform_fee_pct: pct,
      plumber_commission_pct: pct,
      customer_protection_pct: 0,
    };
  }

  const plumber = Number(input.plumber_commission_pct);
  const customer = Number(input.customer_protection_pct);
  const total = plumber + customer;
  if (![plumber, customer].every((n) => Number.isFinite(n) && n >= 0)) {
    throw new Error('Las comisiones deben ser números válidos.');
  }
  if (total < 8 || total > 15) {
    throw new Error('La suma de comisión al plomero y protección al cliente debe estar entre 8% y 15%.');
  }
  return {
    fee_mode: 'split',
    platform_fee_pct: total,
    plumber_commission_pct: plumber,
    customer_protection_pct: customer,
  };
}
