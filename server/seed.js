import { db, nowIso } from './db.js';
import { hashPin } from './auth.js';

const SERVICES = [
  ['svc_diagnostico', 'Visita de diagnóstico', 'Revisión en sitio cuando el problema no se puede cotizar a distancia. Los $350 se abonan si apruebas la reparación.', 350, 'diagnostico,visita,no se,no sé,revision,revisión', 1],
  ['svc_lavabo', 'Destapar lavabo/tarja', 'Destape de lavabo, tarja o cespol de cocina con equipo manual. Incluye prueba de drenaje.', 550, 'lavabo tapado,tarja tapada,fregadero,destapar lavabo,destapar tarja,cespol tapado,lavabo,tarja', 2],
  ['svc_wc', 'Destapar WC', 'Destape de WC tapado. Incluye prueba de descarga y revisión de que el agua baje bien.', 650, 'wc,inodoro,taza,excusado,baño tapado,wc tapado,destapar wc', 3],
  ['svc_sapito', 'Cambio de flotador/sapito', 'Cambio de sapito, flotador o herraje del WC que no llena o se queda tirando agua.', 500, 'sapito,flotador,herraje,wc no llena,se tira el agua del wc', 4],
  ['svc_fuga', 'Reparación de fuga visible', 'Reparación de fuga a la vista en llave, manguera, cespol o tramo visible de tubería.', 600, 'fuga visible,gotea,goteo,fuga de agua,tira agua', 5],
  ['svc_angular', 'Cambio de llave angular/manguera', 'Cambio de llave angular, manguera coflex o alimentador de lavabo, tarja o WC.', 550, 'llave angular,manguera,coflex,alimentador', 6],
  ['svc_mezcladora', 'Cambio de mezcladora', 'Retiro de mezcladora dañada e instalación de la nueva, con prueba de agua fría y caliente.', 700, 'mezcladora,cambio de llave,llave de lavabo,monomando', 7],
  ['svc_regadera', 'Cambio de regadera/cespol', 'Cambio de regadera, brazo o cespol de lavabo o tarja.', 600, 'regadera,cespol,cambiar regadera,brazo de regadera', 8],
  ['svc_tinaco', 'Limpieza de tinaco', 'Lavado de tinaco, revisión de flotador y tapa. Incluye enjuague y puesta en servicio.', 850, 'tinaco,lavar tinaco,limpieza de tinaco', 9],
  ['svc_bomba', 'Reparación de bomba/presurizador', 'Diagnóstico y reparación de bomba, hidroneumático o presurizador que no sube agua.', 950, 'bomba,presurizador,hidroneumatico,hidroneumático,no sube agua', 10],
  ['svc_instalacion', 'Instalación de tarja o WC', 'Instalación de tarja o WC con conexión a toma y drenaje existentes.', 1100, 'instalar tarja,instalar wc,instalacion de tarja,instalación de wc,cambiar wc', 11],
  ['svc_boiler', 'Instalación de boiler/calentador', 'Instalación o cambio de boiler de gas o calentador, con prueba de agua caliente.', 1400, 'instalar boiler,instalacion de boiler,calentador,cambiar boiler', 12],
];

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function daysFromNow(days) {
  return new Date(Date.now() + days * 86400 * 1000).toISOString().slice(0, 10);
}

export function refreshCatalogKeywords() {
  const update = db.prepare('UPDATE services SET keywords = ? WHERE id = ?');
  for (const row of SERVICES) update.run(row[4], row[0]);
}

export function seedIfEmpty({ force = false } = {}) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM services').get().n;
  if (count > 0 && !force) {
    refreshCatalogKeywords();
    return false;
  }
  if (force) wipe();
  seed();
  return true;
}

function wipe() {
  db.exec(`
    DELETE FROM reviews;
    DELETE FROM messages;
    DELETE FROM change_orders;
    DELETE FROM job_photos;
    DELETE FROM payouts;
    DELETE FROM omnichannel_leads;
    DELETE FROM whatsapp_messages;
    DELETE FROM whatsapp_sessions;
    DELETE FROM jobs;
    DELETE FROM sessions;
    DELETE FROM plumbers;
    DELETE FROM customers;
    DELETE FROM services;
    DELETE FROM settings;
  `);
}

function seed() {
  const created = nowIso();
  db.prepare(
    `INSERT INTO settings (id, fee_mode, platform_fee_pct, plumber_commission_pct, customer_protection_pct)
     VALUES (1, 'flat', 10, 10, 0)`
  ).run();

  const insertService = db.prepare(
    `INSERT INTO services (id, name, description, price_mxn, keywords, sort_order, active)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  );
  for (const row of SERVICES) insertService.run(...row);

  const insertCustomer = db.prepare(
    `INSERT INTO customers (id, name, phone, rating_avg, rating_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertCustomer.run('cust_demo', 'Bernardo', '4421234567', 4.9, 6, created);
  insertCustomer.run('cust_mariana', 'Mariana López', '4425550198', 5, 2, created);
  insertCustomer.run('cust_hector', 'Héctor Ramírez', '4425550144', 4.7, 3, created);
  insertCustomer.run('cust_sofia', 'Sofía Navarro', '4425550177', 4.8, 4, created);

  const demoPin = hashPin('1234');
  const insertPlumber = db.prepare(
    `INSERT INTO plumbers (
      id, name, phone, photo_url, ine_url, clabe, lat, lng, zone, radius_km,
      verification, online, rating_avg, rating_count, jobs_completed, priority_score, bio, pin_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertPlumber.run(
    'pl_carlos', 'Carlos Méndez', '4428001001', '/uploads/plumber-carlos.svg', '/uploads/seed-ine.svg',
    '012180001234567890', 20.6712, -100.3384, 'Zibatá', 12, 'verified', 1, 4.9, 38, 126, 96,
    'Plomero en Zibatá. Fugas, WC y boiler. Llega con refacciones de uso diario.', demoPin, created
  );
  insertPlumber.run(
    'pl_luis', 'Luis Hernández', '4428001002', '/uploads/plumber-luis.svg', '/uploads/seed-ine.svg',
    '012180001234567891', 20.6548, -100.3612, 'El Refugio', 10, 'verified', 1, 4.8, 29, 94, 92,
    'Atiende El Refugio y zonas cercanas. Especialista en destapes y bombas.', demoPin, created
  );
  insertPlumber.run(
    'pl_miguel', 'Miguel Ángel Soto', '4428001003', '/uploads/plumber-miguel.svg', '/uploads/seed-ine.svg',
    '012180001234567892', 20.7015, -100.4468, 'Juriquilla', 11, 'verified', 0, 4.7, 21, 71, 88,
    'Juriquilla y Jurica. Instalaciones y tinacos.', demoPin, created
  );
  insertPlumber.run(
    'pl_roberto', 'Roberto Vargas', '4428001004', '/uploads/plumber-roberto.svg', '/uploads/seed-ine.svg',
    '012180001234567893', 20.6862, -100.3275, 'Zakia', 9, 'pending', 0, 5, 0, 0, 70,
    'Recién registrado en Zakia. Pendiente de verificar INE y CLABE.', demoPin, created
  );

  const insertJob = db.prepare(
    `INSERT INTO jobs (
      id, customer_id, plumber_id, status, pricing_tier, service_id, service_name,
      quoted_mxn, customer_fee_mxn, total_mxn, platform_fee_mxn, plumber_payout_mxn, change_total_mxn,
      lat, lng, address, address_refs, zone, problem_text, diagnostic_json,
      schedule_date, schedule_window, payment_status, payment_mode, warranty_folio, warranty_until,
      dispute_reason, dispute_status, channel, eta_minutes, created_at, paid_at, accepted_at, completed_at, released_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const diagWc = JSON.stringify({
    source: 'motor_local',
    category: 'wc_tapado',
    category_label: 'WC tapado',
    summary: 'El WC no baja y hay que destaparlo hoy.',
    questions: [],
    answers: [
      { question: '¿El WC no baja nada o baja muy lento?', answer: 'No baja nada' },
      { question: '¿Hay otros drenajes lentos en la casa?', answer: 'Solo el WC' },
      { question: '¿Le echaste algún líquido destapacaños?', answer: 'No' },
      { question: '¿Desde cuándo está así?', answer: 'Hoy' },
    ],
  });

  const diagFuga = JSON.stringify({
    source: 'motor_local',
    category: 'fuga_visible',
    category_label: 'Fuga visible',
    summary: 'Gotea la manguera del lavabo. Ya cerraron la llave angular.',
    answers: [
      { question: '¿De dónde sale el agua?', answer: 'Manguera o llave angular' },
      { question: '¿Gotea todo el tiempo o solo cuando usas el agua?', answer: 'Todo el tiempo' },
      { question: '¿Ya pudiste cerrar la llave angular o la de paso?', answer: 'Sí, ya cerré' },
      { question: '¿El agua es fría, caliente o de las dos?', answer: 'Fría' },
    ],
  });

  const diagHumedad = JSON.stringify({
    source: 'motor_local',
    category: 'fuga_oculta',
    category_label: 'Posible fuga oculta',
    summary: 'Hay humedad en el muro del baño y no se ve de dónde sale.',
    answers: [
      { question: '¿Ves el agua salir o solo hay humedad?', answer: 'Solo humedad o manchas' },
      { question: '¿La mancha crece aunque cierres la llave de paso?', answer: 'Sí, sigue creciendo' },
      { question: '¿En qué parte está?', answer: 'Muro' },
      { question: '¿El medidor se mueve con todas las llaves cerradas?', answer: 'No sé cómo revisarlo' },
    ],
  });

  const diagTarja = JSON.stringify({
    source: 'motor_local',
    category: 'lavabo_tapado',
    category_label: 'Lavabo o tarja tapada',
    summary: 'La tarja de la cocina se queda con agua y huele mal.',
    answers: [
      { question: '¿Es lavabo de baño, tarja de cocina o coladera?', answer: 'Tarja de cocina' },
      { question: '¿El agua se estanca o baja despacio?', answer: 'Se estanca' },
      { question: '¿Hay mal olor?', answer: 'Mal olor' },
      { question: '¿Ya intentaste destaparla?', answer: 'Sopapo' },
    ],
  });

  const today = daysFromNow(0);
  const tomorrow = daysFromNow(1);

  // 1. Open paid job ready to accept on the plumber map.
  insertJob.run(
    'job_open', 'cust_mariana', null, 'paid_searching', 'catalog', 'svc_wc', 'Destapar WC',
    650, 0, 650, 65, 585, 0,
    20.6704, -100.3416, 'Paseo de la República 120, Zibatá', 'Casa blanca, portón negro, junto al parque',
    'Zibatá', 'El WC del baño de visitas no baja nada desde la mañana.', diagWc,
    today, 'Lo antes posible', 'held', 'demo', 'R24-GAR-OPEN', null,
    null, null, 'web', null, hoursAgo(0.4), hoursAgo(0.3), null, null, null
  );

  // 2. In progress with masked chat, assigned to Carlos.
  insertJob.run(
    'job_curso', 'cust_demo', 'pl_carlos', 'en_route', 'catalog', 'svc_angular', 'Cambio de llave angular/manguera',
    550, 0, 550, 55, 495, 0,
    20.6688, -100.3395, 'Circuito Universidades 88, Zibatá', 'Torre B, depto 304. El vigilante ya tiene el acceso.',
    'Zibatá', 'Se botó la manguera del lavabo y está goteando.', diagFuga,
    today, '10:00–12:00', 'held', 'demo', 'R24-GAR-CURSO', null,
    null, null, 'web', 12, hoursAgo(2), hoursAgo(1.8), hoursAgo(1.2), null, null
  );

  // 3. Completed, waiting for customer confirmation. Warranty folio already issued.
  insertJob.run(
    'job_confirmar', 'cust_demo', 'pl_luis', 'completed', 'catalog', 'svc_lavabo', 'Destapar lavabo/tarja',
    550, 0, 550, 55, 495, 0,
    20.6572, -100.3588, 'Av. Pie de la Cuesta 410, El Refugio', 'Casa con reja verde, tocar el timbre de arriba',
    'El Refugio', 'La tarja de la cocina no drena y se regresa el agua.', diagTarja,
    today, '14:00–16:00', 'held', 'demo', 'R24-GAR-LISTO', null,
    null, null, 'web', 0, hoursAgo(6), hoursAgo(5.5), hoursAgo(5), hoursAgo(0.6), null
  );

  // 4. Released job with warranty and mutual reviews.
  insertJob.run(
    'job_garantia', 'cust_sofia', 'pl_miguel', 'released', 'diagnostic', 'svc_diagnostico', 'Visita de diagnóstico',
    350, 0, 350, 35, 315, 0,
    20.7031, -100.4442, 'Blvd. Juriquilla 902, Juriquilla', 'Privada Los Encinos, casa 14',
    'Juriquilla', 'Hay humedad en el muro del baño y no sé de dónde sale.', diagHumedad,
    daysFromNow(-2), '12:00–14:00', 'released', 'demo', 'R24-GAR-7K2M', hoursAgo(-24 * 28),
    null, null, 'whatsapp', 0, hoursAgo(50), hoursAgo(49), hoursAgo(48), hoursAgo(46), hoursAgo(45)
  );

  // 5. Dispute open for the admin desk.
  insertJob.run(
    'job_disputa', 'cust_hector', 'pl_carlos', 'completed', 'catalog', 'svc_fuga', 'Reparación de fuga visible',
    600, 0, 600, 60, 540, 0,
    20.6661, -100.3368, 'Calle del Parque 22, Zibatá', 'Portón gris, perro pequeño en el patio',
    'Zibatá', 'Sigue goteando la llave del lavadero después de la visita.', diagFuga,
    daysFromNow(-1), '16:00–18:00', 'held', 'demo', 'R24-GAR-DISP', null,
    'El cliente dice que la fuga volvió a las dos horas.', 'open', 'web', 0,
    hoursAgo(28), hoursAgo(27), hoursAgo(26), hoursAgo(20), null
  );

  const photo = db.prepare(
    `INSERT INTO job_photos (id, job_id, kind, url, created_at) VALUES (?, ?, ?, ?, ?)`
  );
  photo.run('ph_open', 'job_open', 'problem', '/uploads/seed-wc.svg', hoursAgo(0.35));
  photo.run('ph_curso', 'job_curso', 'problem', '/uploads/seed-fuga.svg', hoursAgo(1.9));
  photo.run('ph_confirmar', 'job_confirmar', 'problem', '/uploads/seed-tarja.svg', hoursAgo(5.6));
  photo.run('ph_confirmar_done', 'job_confirmar', 'completion', '/uploads/seed-done.svg', hoursAgo(0.6));
  photo.run('ph_garantia', 'job_garantia', 'problem', '/uploads/seed-humedad.svg', hoursAgo(49));
  photo.run('ph_garantia_done', 'job_garantia', 'completion', '/uploads/seed-done.svg', hoursAgo(46));
  photo.run('ph_disputa', 'job_disputa', 'problem', '/uploads/seed-fuga.svg', hoursAgo(27));
  photo.run('ph_disputa_done', 'job_disputa', 'completion', '/uploads/seed-done.svg', hoursAgo(20));

  const msg = db.prepare(
    `INSERT INTO messages (id, job_id, sender_role, body, created_at) VALUES (?, ?, ?, ?, ?)`
  );
  msg.run('msg_1', 'job_curso', 'system', 'Carlos aceptó el servicio. Ya puedes escribirle por este chat. Los teléfonos no se comparten.', hoursAgo(1.2));
  msg.run('msg_2', 'job_curso', 'plumber', 'Hola, ya voy en camino a Zibatá. Llego en unos 12 minutos.', hoursAgo(1.1));
  msg.run('msg_3', 'job_curso', 'customer', 'Perfecto, el vigilante ya sabe. Es el depto 304.', hoursAgo(1.0));
  msg.run('msg_4', 'job_curso', 'plumber', 'Gracias. Llevo manguera y llave angular de repuesto.', hoursAgo(0.9));
  msg.run('msg_5', 'job_confirmar', 'system', 'Luis marcó el trabajo como terminado. Revisa y confirma para liberar el pago.', hoursAgo(0.6));
  msg.run('msg_6', 'job_garantia', 'system', 'Pago liberado. Garantía digital R24-GAR-7K2M vigente por 30 días.', hoursAgo(45));

  const review = db.prepare(
    `INSERT INTO reviews (id, job_id, from_role, stars, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)`
  );
  review.run('rv_1', 'job_garantia', 'customer', 5, 'Llegó puntual y me explicó la humedad sin rodeos.', hoursAgo(44));
  review.run('rv_2', 'job_garantia', 'plumber', 5, 'Cliente clara, acceso fácil en la privada.', hoursAgo(44));

  db.prepare(
    `INSERT INTO payouts (id, plumber_id, job_id, amount_mxn, status, spei_reference, created_at, paid_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('pay_garantia', 'pl_miguel', 'job_garantia', 315, 'ready', null, hoursAgo(45), null);

  db.prepare(
    `INSERT INTO omnichannel_leads (id, channel, source_ref, name, phone_masked, message, job_id, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'lead_seed',
    'whatsapp',
    'wa_seed',
    'Sofía Navarro',
    '•• •••• 0177',
    'Hay humedad en el muro del baño y no sé de dónde sale.',
    'job_garantia',
    JSON.stringify({ channel: 'whatsapp', simulated: true }),
    hoursAgo(50)
  );
}

const force = process.argv.includes('--force');
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('seed.js')) {
  const wrote = seedIfEmpty({ force: force || true });
  console.log(wrote ? 'Seed listo.' : 'La base ya tenía datos.');
}
