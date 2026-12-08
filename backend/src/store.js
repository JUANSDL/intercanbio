import { randomUUID } from 'node:crypto';
import { buildMessage, describeSmsError, FATAL_SMS_CODES } from './sms.js';

/**
 * Sorteos guardados SOLO en memoria, para poder reintentar los envíos fallidos sin
 * volver a sortear. Se borran al vencer el plazo (DRAW_TTL_HOURS), al pedirlo el
 * organizador o al reiniciarse el servidor. Las asignaciones nunca salen de aquí:
 * toView() solo expone el estado de envío de cada participante.
 */
const draws = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createDraw({ participants, event, assignments, checks = [], ttlHours }) {
  const now = Date.now();
  const record = {
    id: randomUUID(),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlHours * 3_600_000).toISOString(),
    event,
    assignments,
    checks,
    busy: false,
    participants: new Map(
      participants.map((p) => [
        p.id,
        {
          id: p.id,
          name: p.name,
          phone: p.phone,
          guardianId: p.guardianId ?? null,
          guardianName: p.guardianName ?? null,
          status: 'pending',
          error: null,
          errorCode: null,
          messageSid: null,
          attempts: 0,
        },
      ]),
    ),
  };
  draws.set(record.id, record);
  return record;
}

export function getDraw(id) {
  const record = draws.get(id);
  if (!record) return null;
  if (Date.parse(record.expiresAt) <= Date.now()) {
    draws.delete(id);
    return null;
  }
  return record;
}

export function deleteDraw(id) {
  return draws.delete(id);
}

export function purgeExpired() {
  const now = Date.now();
  for (const [id, record] of draws) {
    if (Date.parse(record.expiresAt) <= now) draws.delete(id);
  }
}

const maskPhone = (phone) => `${phone.slice(0, 3)}••••${phone.slice(-4)}`;

export function toView(record) {
  const results = [...record.participants.values()].map((p) => ({
    id: p.id,
    name: p.name,
    phone: maskPhone(p.phone),
    deliversTo: p.guardianName, // si no tiene celular: a quién le llega su mensaje
    status: p.status,
    error: p.error,
    errorCode: p.errorCode,
    attempts: p.attempts,
  }));
  const count = (status) => results.filter((r) => r.status === status).length;
  const summary = {
    total: results.length,
    sent: count('sent'),
    delivered: count('delivered'),
    failed: count('failed'),
    pending: count('pending'),
  };
  return {
    drawId: record.id,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    summary,
    // true solo si el sorteo pasó todas las revisiones y TODOS los SMS salieron.
    complete: summary.sent + summary.delivered === summary.total,
    checks: record.checks,
    results,
  };
}

/** Envía el SMS a quienes aún no lo tienen (pendientes o fallidos), uno por uno. */
export async function sendPending(record, sender, { delayMs = 500 } = {}) {
  const queue = [...record.participants.values()].filter((p) => p.status === 'pending' || p.status === 'failed');

  let stopped = null;
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    if (stopped) {
      Object.assign(p, { status: 'pending', error: `No se intentó: ${stopped}`, errorCode: null });
      continue;
    }
    if (i > 0) await sleep(delayMs);

    const receiver = record.participants.get(record.assignments.get(p.id));
    const body = buildMessage({
      giverName: p.name,
      receiverName: receiver.name,
      event: record.event,
      guardianName: p.guardianName,
    });
    p.attempts += 1;

    try {
      const { sid } = await sender.send({ to: p.phone, body });
      Object.assign(p, { status: 'sent', error: null, errorCode: null, messageSid: sid });
      console.log(`[sms] Enviado a ${p.name}`);
    } catch (err) {
      const { code, message } = describeSmsError(err);
      Object.assign(p, { status: 'failed', error: message, errorCode: code, messageSid: null });
      // Solo nombre y código: ni el cuerpo del SMS ni el error crudo (podría citar el mensaje).
      console.warn(`[sms] Error al enviar a ${p.name}${code ? ` (código ${code})` : ''}`);
      // Un error de cuenta o de remitente haría fallar a todos: se detiene el lote.
      if (FATAL_SMS_CODES.has(code)) stopped = message;
    }
  }
}

/** Pregunta a Twilio si los SMS aceptados ya se entregaron o los rechazó el operador. */
export async function refreshDelivery(record, sender) {
  for (const p of record.participants.values()) {
    if (p.status !== 'sent' || !p.messageSid) continue;
    try {
      const info = await sender.status(p.messageSid);
      if (!info) continue;
      if (info.status === 'delivered') {
        p.status = 'delivered';
      } else if (info.status === 'undelivered' || info.status === 'failed') {
        const { code, message } = info.errorCode
          ? describeSmsError({ code: info.errorCode })
          : { code: null, message: 'El operador no entregó el mensaje.' };
        Object.assign(p, { status: 'failed', error: message, errorCode: code });
      }
    } catch {
      // Si Twilio no responde, se deja el estado como estaba.
    }
  }
}
