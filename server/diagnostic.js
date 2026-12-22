const CATEGORIES = {
  fuga_oculta: {
    label: 'Posible fuga oculta',
    questions: [
      { id: 'q1', text: '¿Ves el agua salir o solo hay humedad, manchas o pintura botada?', options: ['Veo el agua', 'Solo humedad o manchas', 'Escucho agua pero no la veo'] },
      { id: 'q2', text: '¿La mancha crece aunque cierres la llave de paso?', options: ['Sí, sigue creciendo', 'Se detiene al cerrar la llave', 'No he probado'] },
      { id: 'q3', text: '¿En qué parte está: muro, techo, piso o detrás de un mueble?', options: ['Muro', 'Techo', 'Piso', 'Detrás de un mueble'] },
      { id: 'q4', text: '¿El medidor se mueve con todas las llaves cerradas?', options: ['Sí se mueve', 'No se mueve', 'No sé cómo revisarlo'] },
    ],
  },
  fuga_visible: {
    label: 'Fuga visible',
    questions: [
      { id: 'q1', text: '¿De dónde sale el agua: llave, manguera, cespol, WC o tubería?', options: ['Llave o mezcladora', 'Manguera o llave angular', 'Cespol o tarja', 'WC', 'Tubería visible'] },
      { id: 'q2', text: '¿Gotea todo el tiempo o solo cuando usas el agua?', options: ['Todo el tiempo', 'Solo al abrir la llave', 'A ratos'] },
      { id: 'q3', text: '¿Ya pudiste cerrar la llave angular o la de paso?', options: ['Sí, ya cerré', 'No encuentro la llave', 'La llave no cierra bien'] },
      { id: 'q4', text: '¿El agua es fría, caliente o de las dos?', options: ['Fría', 'Caliente', 'Las dos', 'No estoy seguro'] },
    ],
  },
  wc_tapado: {
    label: 'WC tapado',
    questions: [
      { id: 'q1', text: '¿El WC no baja nada o baja muy lento?', options: ['No baja nada', 'Baja muy lento', 'Se regresa el agua'] },
      { id: 'q2', text: '¿Hay otros drenajes lentos en la casa, como regadera o lavabo?', options: ['Sí, varios', 'Solo el WC', 'No me he fijado'] },
      { id: 'q3', text: '¿Le echaste algún líquido destapacaños?', options: ['Sí', 'No', 'Solo agua caliente'] },
      { id: 'q4', text: '¿Desde cuándo está así?', options: ['Hoy', 'Desde ayer', 'Varios días'] },
    ],
  },
  lavabo_tapado: {
    label: 'Lavabo o tarja tapada',
    questions: [
      { id: 'q1', text: '¿Es lavabo de baño, tarja de cocina o coladera?', options: ['Lavabo de baño', 'Tarja de cocina', 'Coladera'] },
      { id: 'q2', text: '¿El agua se estanca o baja, aunque sea despacio?', options: ['Se estanca', 'Baja despacio', 'A veces sí y a veces no'] },
      { id: 'q3', text: '¿Hay mal olor o se regresa agua por otro lado?', options: ['Mal olor', 'Se regresa el agua', 'Las dos', 'Ninguna'] },
      { id: 'q4', text: '¿Ya intentaste destaparlo con sopapo o líquido?', options: ['Sopapo', 'Líquido', 'Los dos', 'Nada todavía'] },
    ],
  },
  boiler: {
    label: 'Boiler o calentador',
    questions: [
      { id: 'q1', text: '¿Qué tipo de boiler tienes: gas, eléctrico o de paso?', options: ['Gas de depósito', 'De paso', 'Eléctrico', 'No sé'] },
      { id: 'q2', text: '¿Qué falla: no calienta, se apaga, tira agua o huele a gas?', options: ['No calienta', 'Se apaga', 'Tira agua', 'Huele a gas'] },
      { id: 'q3', text: '¿El piloto o la chispa encienden?', options: ['Sí enciende', 'No enciende', 'No lo he revisado'] },
      { id: 'q4', text: '¿Es instalación nueva o reparación del que ya está?', options: ['Reparación', 'Cambio o instalación nueva', 'Mantenimiento'] },
    ],
  },
  baja_presion: {
    label: 'Baja presión',
    questions: [
      { id: 'q1', text: '¿La baja presión es en toda la casa o solo en una llave o regadera?', options: ['Toda la casa', 'Solo una llave', 'Solo la regadera'] },
      { id: 'q2', text: '¿Tienes tinaco, cisterna o bomba?', options: ['Tinaco', 'Cisterna y bomba', 'Toma directa', 'No sé'] },
      { id: 'q3', text: '¿Empezó de golpe o se fue bajando poco a poco?', options: ['De golpe', 'Poco a poco', 'Siempre ha sido así'] },
      { id: 'q4', text: '¿El agua sale pareja o a chorritos con aire?', options: ['Pareja pero débil', 'A chorritos con aire', 'Se corta'] },
    ],
  },
  llave: {
    label: 'Llave o mezcladora',
    questions: [
      { id: 'q1', text: '¿Qué le pasa a la llave: gotea, no cierra, está floja o ya no sirve?', options: ['Gotea', 'No cierra', 'Está floja', 'Hay que cambiarla'] },
      { id: 'q2', text: '¿Es de lavabo, tarja, regadera o jardín?', options: ['Lavabo', 'Tarja', 'Regadera', 'Jardín o lavadero'] },
      { id: 'q3', text: '¿Quieres repararla o cambiarla por una nueva?', options: ['Reparar', 'Cambiar', 'Lo que recomiende el plomero'] },
      { id: 'q4', text: '¿Tienes a la mano la llave nueva o hay que conseguirla?', options: ['Ya la tengo', 'Hay que conseguirla', 'No sé cuál lleva'] },
    ],
  },
  bomba: {
    label: 'Bomba o presurizador',
    questions: [
      { id: 'q1', text: '¿La bomba no prende, prende y no sube agua, o hace ruido raro?', options: ['No prende', 'Prende y no sube agua', 'Hace ruido raro', 'Se prende y apaga sola'] },
      { id: 'q2', text: '¿Es bomba de cisterna, hidroneumático o presurizador?', options: ['Bomba de cisterna', 'Hidroneumático', 'Presurizador', 'No sé'] },
      { id: 'q3', text: '¿Hay luz y el interruptor está encendido?', options: ['Sí hay luz', 'Se botó la pastilla', 'No lo revisé'] },
      { id: 'q4', text: '¿La cisterna o el tinaco tienen agua?', options: ['Sí tienen agua', 'Están bajos o vacíos', 'No pude ver'] },
    ],
  },
  tinaco: {
    label: 'Tinaco',
    questions: [
      { id: 'q1', text: '¿Qué necesitas: limpieza, fuga, flotador o tapa?', options: ['Limpieza', 'Fuga', 'Flotador', 'Tapa o base'] },
      { id: 'q2', text: '¿El tinaco es de 750, 1,100 litros u otro tamaño?', options: ['750 litros', '1,100 litros', 'Otro', 'No sé'] },
      { id: 'q3', text: '¿Hay acceso seguro a la azotea?', options: ['Sí', 'Es complicado', 'No hay acceso ahora'] },
      { id: 'q4', text: '¿Desde cuándo no se lava?', options: ['Menos de 6 meses', 'Más de un año', 'Nunca o no recuerdo'] },
    ],
  },
  instalacion: {
    label: 'Instalación',
    questions: [
      { id: 'q1', text: '¿Qué hay que instalar: tarja, WC, lavabo, boiler u otra cosa?', options: ['Tarja', 'WC', 'Lavabo', 'Boiler', 'Otra cosa'] },
      { id: 'q2', text: '¿Ya tienes la pieza o hay que suministrarla?', options: ['Ya la tengo', 'Hay que conseguirla', 'Quiero que me coticen la pieza'] },
      { id: 'q3', text: '¿Es obra nueva o hay que retirar lo que ya está?', options: ['Obra nueva', 'Retirar lo existente', 'Solo conectar'] },
      { id: 'q4', text: '¿Las tomas de agua y drenaje ya están listas?', options: ['Sí, ya están', 'Hay que adaptarlas', 'No estoy seguro'] },
    ],
  },
  general: {
    label: 'Revisión general',
    questions: [
      { id: 'q1', text: '¿Qué es lo más urgente: una fuga, un tapón, falta de agua o agua caliente?', options: ['Fuga', 'Tapón', 'Falta de agua', 'Agua caliente', 'Otra cosa'] },
      { id: 'q2', text: '¿El problema es en baño, cocina, azotea o en toda la casa?', options: ['Baño', 'Cocina', 'Azotea', 'Toda la casa'] },
      { id: 'q3', text: '¿Puedes cerrar el agua mientras llega el plomero?', options: ['Sí', 'No', 'Ya está cerrada'] },
      { id: 'q4', text: '¿Hay niños, adultos mayores o algún riesgo en el lugar?', options: ['No hay riesgo especial', 'Sí, hay que ir con cuidado', 'Es emergencia'] },
    ],
  },
};

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

export function classifyProblem(text) {
  const blob = normalize(text);
  const rules = [
    ['fuga_oculta', ['fuga oculta', 'humedad', 'muro', 'pared', 'techo', 'mancha', 'tuberia vieja']],
    ['wc_tapado', ['wc', 'inodoro', 'taza', 'bano tapado', 'excusado']],
    ['lavabo_tapado', ['lavabo', 'tarja', 'fregadero', 'coladera', 'tapado', 'drenaje', 'cespol tapado']],
    ['boiler', ['boiler', 'calentador', 'agua caliente', 'piloto']],
    ['bomba', ['bomba', 'presurizador', 'hidroneumatico', 'cisterna']],
    ['tinaco', ['tinaco', 'flotador del tinaco', 'azotea']],
    ['baja_presion', ['presion', 'poca agua', 'no sale agua', 'chorrito']],
    ['llave', ['llave', 'mezcladora', 'regadera', 'gotea la llave']],
    ['fuga_visible', ['fuga', 'gotea', 'tira agua', 'manguera', 'llave angular']],
    ['instalacion', ['instalar', 'instalacion', 'cambiar wc', 'poner tarja']],
  ];

  for (const [category, keys] of rules) {
    if (keys.some((key) => blob.includes(normalize(key)))) return category;
  }
  return 'general';
}

export function fallbackDiagnostic(problemText) {
  const category = classifyProblem(problemText);
  const pack = CATEGORIES[category] || CATEGORIES.general;
  return {
    source: 'motor_local',
    category,
    category_label: pack.label,
    summary: `Por lo que describes, parece ${pack.label.toLowerCase()}. Te hago unas preguntas cortas para cotizar bien y mandar al plomero preparado.`,
    questions: pack.questions,
  };
}

function extractJson(text) {
  if (!text) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function normalizeAiPayload(payload, problemText) {
  const fallback = fallbackDiagnostic(problemText);
  const questions = Array.isArray(payload?.questions) ? payload.questions.slice(0, 4) : [];
  const cleaned = questions
    .map((q, index) => ({
      id: q.id || `q${index + 1}`,
      text: String(q.text || q.question || '').trim(),
      options: Array.isArray(q.options) ? q.options.map(String).slice(0, 5) : undefined,
    }))
    .filter((q) => q.text);

  if (cleaned.length < 3) return fallback;

  return {
    source: payload.source || 'ia',
    category: payload.category || fallback.category,
    category_label: payload.category_label || fallback.category_label,
    summary: String(payload.summary || fallback.summary),
    questions: cleaned,
  };
}

async function askOpenAI(problemText) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.3,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Eres el diagnosticador de plomería de Repara24 en Querétaro, México. Responde solo JSON con: category, category_label, summary, questions (3 o 4). Cada pregunta: id, text, options (2 a 4 opciones cortas). Español mexicano natural, trato de tú, sin tecnicismos innecesarios.',
          },
          { role: 'user', content: problemText },
        ],
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const parsed = extractJson(data?.choices?.[0]?.message?.content);
    if (!parsed) return null;
    return normalizeAiPayload({ ...parsed, source: 'openai' }, problemText);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function askAnthropic(problemText) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-3-5-haiku-latest',
        max_tokens: 800,
        temperature: 0.3,
        system:
          'Eres el diagnosticador de plomería de Repara24 en Querétaro, México. Responde solo JSON con: category, category_label, summary, questions (3 o 4). Cada pregunta: id, text, options. Español mexicano natural.',
        messages: [{ role: 'user', content: problemText }],
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const text = data?.content?.map((part) => part.text || '').join('\n');
    const parsed = extractJson(text);
    if (!parsed) return null;
    return normalizeAiPayload({ ...parsed, source: 'anthropic' }, problemText);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function runDiagnostic(problemText) {
  const openai = await askOpenAI(problemText);
  if (openai) return openai;
  const anthropic = await askAnthropic(problemText);
  if (anthropic) return anthropic;
  return fallbackDiagnostic(problemText);
}

export function summarizeAnswers(diagnostic, answers) {
  const lines = (answers || []).map((item) => `${item.question}: ${item.answer}`);
  return {
    category_label: diagnostic?.category_label || 'Diagnóstico',
    summary: diagnostic?.summary || '',
    answers: answers || [],
    narrative: lines.join(' · '),
  };
}
