export const E164 = /^\+[1-9]\d{7,14}$/;

export class ValidationError extends Error {
  constructor(details) {
    super(details[0]);
    this.name = 'ValidationError';
    this.status = 400;
    this.details = details;
  }
}

const str = (value) => (typeof value === 'string' ? value.trim() : '');

/** Quita espacios, guiones, puntos y paréntesis; "00" inicial equivale a "+". */
export function normalizePhone(raw) {
  let phone = str(raw).replace(/[\s\-().]/g, '');
  if (phone.startsWith('00')) phone = `+${phone.slice(2)}`;
  // México: el antiguo "+521" para celulares ya no se usa; WhatsApp usa +52 + 10 dígitos.
  if (/^\+521\d{10}$/.test(phone)) phone = `+52${phone.slice(4)}`;
  return phone;
}

/**
 * Valida y normaliza el cuerpo { participants, event }.
 * Lanza ValidationError con la lista de problemas encontrados.
 */
export function validateDrawRequest(body, { maxParticipants = 60 } = {}) {
  const errors = [];
  const rawParticipants = Array.isArray(body?.participants) ? body.participants : null;

  if (!rawParticipants) {
    throw new ValidationError(['Falta la lista de participantes.']);
  }
  if (rawParticipants.length > maxParticipants) {
    throw new ValidationError([`El máximo es de ${maxParticipants} participantes por sorteo.`]);
  }

  const seenIds = new Set();
  const seenNames = new Map();
  const seenPhones = new Map();
  const participants = rawParticipants.map((raw, index) => {
    const label = `Participante ${index + 1}`;
    const id = str(raw?.id) || `p${index + 1}`;
    const name = str(raw?.name).replace(/\s+/g, ' ');
    // Sin WhatsApp propio: su liga le llega a otro integrante (p. ej. niños -> mamá).
    const guardianId = str(raw?.guardianId) || null;
    const phone = guardianId ? '' : normalizePhone(raw?.phone);

    if (id.length > 64) errors.push(`${label}: identificador demasiado largo.`);
    if (seenIds.has(id)) errors.push(`${label}: identificador repetido.`);
    seenIds.add(id);

    if (!name) errors.push(`${label}: falta el nombre.`);
    else if (name.length > 40) errors.push(`${name}: el nombre debe tener como máximo 40 caracteres.`);
    else {
      const key = name.toLocaleLowerCase('es');
      if (seenNames.has(key)) errors.push(`Hay dos participantes llamados "${name}". Usa nombres distintos (p. ej. "Ana G." y "Ana M.").`);
      seenNames.set(key, true);
    }

    if (guardianId) {
      // Se revisa abajo, cuando ya se conocen todos los integrantes.
    } else if (!E164.test(phone)) {
      errors.push(`${name || label}: el WhatsApp debe estar en formato internacional, p. ej. +52 55 1234 5678.`);
    } else if (seenPhones.has(phone)) {
      // Si dos personas comparten número, una vería el resultado de la otra.
      errors.push(`${name || label} y ${seenPhones.get(phone)} tienen el mismo WhatsApp. Cada integrante necesita su propio número (para niños usa "No tiene WhatsApp").`);
    } else {
      seenPhones.set(phone, name || label);
    }

    const exclusions = Array.isArray(raw?.exclusions) ? raw.exclusions.map(str).filter(Boolean) : [];
    return { id, name, phone, guardianId, guardianName: null, exclusions: [...new Set(exclusions)] };
  });

  const byId = new Map(participants.map((p) => [p.id, p]));
  for (const p of participants) {
    if (!p.guardianId) continue;
    const guardian = byId.get(p.guardianId);
    if (!guardian || guardian.id === p.id) {
      errors.push(`${p.name}: elige a otro integrante para recibir su liga.`);
    } else if (guardian.guardianId) {
      errors.push(`${p.name}: su liga debe llegarle a alguien con WhatsApp propio, y ${guardian.name} no tiene.`);
    } else {
      p.phone = guardian.phone;
      p.guardianName = guardian.name;
      // Quien recibe su liga vería a quién le regala: si le tocara ella misma, se arruina su sorpresa.
      if (!p.exclusions.includes(guardian.id)) p.exclusions.push(guardian.id);
    }
  }

  for (const p of participants) {
    for (const ex of p.exclusions) {
      if (!seenIds.has(ex)) errors.push(`${p.name}: tiene una restricción con un participante que no existe.`);
    }
  }

  const event = body?.event ?? {};
  const budget = str(event.budget);
  const date = str(event.date);
  const notes = str(event.notes).replace(/\s+/g, ' ');

  if (budget.length > 40) errors.push('El presupuesto debe tener como máximo 40 caracteres.');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('La fecha debe tener el formato AAAA-MM-DD.');
  if (notes.length > 300) errors.push('Las notas deben tener como máximo 300 caracteres.');

  if (errors.length) throw new ValidationError(errors);
  return { participants, event: { budget, date, notes } };
}
