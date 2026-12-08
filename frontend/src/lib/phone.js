export const E164 = /^\+[1-9]\d{7,14}$/;

export const COUNTRIES = [
  { code: '+52', label: '+52 México' },
  { code: '+1', label: '+1 EE. UU. y Canadá' },
  { code: '+34', label: '+34 España' },
  { code: '+57', label: '+57 Colombia' },
  { code: '+54', label: '+54 Argentina' },
  { code: '+56', label: '+56 Chile' },
  { code: '+51', label: '+51 Perú' },
  { code: '+502', label: '+502 Guatemala' },
];

/**
 * Convierte lo que escribe la persona a formato E.164 (+525512345678).
 * Si no lleva "+", se antepone la lada elegida por defecto.
 */
export function normalizePhone(raw, defaultCode = '+52') {
  let phone = String(raw ?? '').trim().replace(/[\s\-().]/g, '');
  if (!phone) return '';
  if (phone.startsWith('00')) phone = `+${phone.slice(2)}`;
  if (!phone.startsWith('+')) phone = `${defaultCode}${phone}`;
  // México: el antiguo "+521" para celulares ya no se usa.
  if (/^\+521\d{10}$/.test(phone)) phone = `+52${phone.slice(4)}`;
  return phone;
}

export function phoneError(phone) {
  if (!phone) return 'Escribe su número de WhatsApp.';
  if (!/^\+\d+$/.test(phone)) return 'El número solo puede llevar dígitos (y la lada con +).';
  if (phone.startsWith('+52') && phone.length !== 13) return 'Los celulares de México llevan 10 dígitos después de +52.';
  if (phone.startsWith('+1') && phone.length !== 12) return 'Los números de EE. UU. y Canadá llevan 10 dígitos después de +1.';
  if (!E164.test(phone)) return 'Usa el formato internacional, p. ej. +52 55 1234 5678.';
  return null;
}

/** +525512345678 -> "+52 55 1234 5678" (solo para mostrar). */
export function formatPhone(phone) {
  if (/^\+52\d{10}$/.test(phone)) return `+52 ${phone.slice(3, 5)} ${phone.slice(5, 9)} ${phone.slice(9)}`;
  if (/^\+1\d{10}$/.test(phone)) return `+1 ${phone.slice(2, 5)} ${phone.slice(5, 8)} ${phone.slice(8)}`;
  return phone;
}
