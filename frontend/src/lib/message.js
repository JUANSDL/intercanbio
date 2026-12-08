const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

export function formatDate(isoDate) {
  const [year, month, day] = String(isoDate).split('-').map(Number);
  if (!year || !month || !day || month > 12) return isoDate;
  return `${day} de ${MONTHS[month - 1]} de ${year}`;
}

const withPeriod = (text) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** Mismo formato que arma el backend, para la vista previa. */
export function buildMessage({ giverName, receiverName, event, guardianName = null }) {
  const parts = guardianName
    ? [
        `¡Hola ${guardianName}! Este mensaje es para ${giverName}. Ya se realizó el sorteo del intercambio familiar. A ${giverName} le tocó regalarle a: ${receiverName}.`,
      ]
    : [`¡Hola ${giverName}! Ya se realizó el sorteo del intercambio familiar. Te tocó regalarle a: ${receiverName}.`];
  const budget = event.budget?.trim();
  const notes = event.notes?.trim().replace(/\s+/g, ' ');
  if (budget) parts.push(withPeriod(`Presupuesto: ${budget}`));
  if (event.date) parts.push(`Fecha: ${formatDate(event.date)}.`);
  if (notes) parts.push(notes);
  return parts.join(' ');
}

// Alfabeto GSM-7: si el texto usa solo estos caracteres caben 160 por SMS; si no
// (p. ej. "ó", "á"), se envía en Unicode y caben 70.
const GSM7 =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€';

export function smsSegments(text) {
  const unicode = [...text].some((ch) => !GSM7.includes(ch));
  const length = [...text].length;
  const [single, multi] = unicode ? [70, 67] : [160, 153];
  return { length, unicode, segments: length <= single ? 1 : Math.ceil(length / multi) };
}
