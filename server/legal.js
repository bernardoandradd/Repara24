export const LEGAL_VERSION = '2027-01-piloto-1';

export const LEGAL_PATHS = {
  terminos: '/terminos',
  privacidad: '/privacidad',
  garantia: '/garantia',
};

export function isLegalAccepted(value) {
  if (value === true || value === 1) return true;
  const normalized = String(value ?? '').trim().toLowerCase();
  return ['true', '1', 'on', 'yes', 'si', 'sí', 'acepto'].includes(normalized);
}

export function legalAcceptanceError(kind = 'customer') {
  if (kind === 'plumber') {
    return 'Debes aceptar los Términos para Plomeros Independientes, el Aviso de Privacidad y la obligación de Garantía de 30 días.';
  }
  return 'Debes aceptar los Términos y Condiciones, el Aviso de Privacidad y la Política de Garantía de 30 días.';
}

export function legalStamp() {
  return {
    legal_accepted_at: new Date().toISOString(),
    legal_version: LEGAL_VERSION,
  };
}

export function legalLinks(baseUrl = '') {
  const origin = String(baseUrl || '').replace(/\/$/, '');
  return {
    terminos: `${origin}${LEGAL_PATHS.terminos}`,
    privacidad: `${origin}${LEGAL_PATHS.privacidad}`,
    garantia: `${origin}${LEGAL_PATHS.garantia}`,
  };
}
