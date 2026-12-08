import twilio from 'twilio';

const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** "2026-12-24" -> "24 de diciembre de 2026" (sin depender de la zona horaria del servidor). */
export function formatDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day || month > 12) return isoDate;
  return `${day} de ${MONTHS[month - 1]} de ${year}`;
}

const withPeriod = (text) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/**
 * guardianName: si el integrante no tiene celular, el SMS le llega a esa persona
 * (p. ej. la mamá) y va dirigido a ella pero aclara para quién es.
 */
export function buildMessage({ giverName, receiverName, event, guardianName = null }) {
  const parts = guardianName
    ? [
        `¡Hola ${guardianName}! Este mensaje es para ${giverName}. Ya se realizó el sorteo del intercambio familiar. A ${giverName} le tocó regalarle a: ${receiverName}.`,
      ]
    : [`¡Hola ${giverName}! Ya se realizó el sorteo del intercambio familiar. Te tocó regalarle a: ${receiverName}.`];
  if (event.budget) parts.push(withPeriod(`Presupuesto: ${event.budget}`));
  if (event.date) parts.push(`Fecha: ${formatDate(event.date)}.`);
  if (event.notes) parts.push(event.notes);
  return parts.join(' ');
}

const TWILIO_ERRORS = {
  20003: 'Credenciales de Twilio inválidas. Revisa TWILIO_ACCOUNT_SID y TWILIO_AUTH_TOKEN.',
  20429: 'Twilio está limitando los envíos. Espera un momento y reintenta.',
  21211: 'El número no es válido.',
  21212: 'El número remitente (TWILIO_PHONE_NUMBER) no es válido.',
  21408: 'Tu cuenta de Twilio no tiene permiso para enviar SMS a ese país (revisa Geo Permissions).',
  21606: 'El número remitente no puede enviar SMS.',
  21608: 'Con una cuenta de prueba de Twilio solo puedes enviar a números verificados.',
  21610: 'Esa persona se dio de baja de los SMS de tu número (respondió STOP).',
  21612: 'Twilio no puede enviar SMS de tu número a ese destino.',
  21614: 'El número no es un celular capaz de recibir SMS.',
  30003: 'El teléfono no estaba disponible.',
  30004: 'El mensaje fue bloqueado por el destinatario.',
  30005: 'El número no existe.',
  30006: 'El número es fijo o el operador no lo alcanza.',
  30007: 'El operador filtró el mensaje.',
  30008: 'Error desconocido del operador.',
};

/**
 * Errores que afectan a todos los envíos (credenciales, remitente, límite de
 * Twilio): ante uno de estos se detiene el lote para no seguir fallando.
 */
export const FATAL_SMS_CODES = new Set([20003, 20429, 21212, 21606]);

/** Mensaje en español para el organizador. Nunca incluye el cuerpo del SMS. */
export function describeSmsError(err) {
  const code = err?.code ?? err?.errorCode;
  if (code && TWILIO_ERRORS[code]) return { code, message: TWILIO_ERRORS[code] };
  if (code) return { code, message: `Twilio rechazó el envío (código ${code}).` };
  return { code: null, message: 'No se pudo contactar con Twilio.' };
}

/**
 * Crea el emisor de SMS según la configuración:
 *  - twilio: envío real.
 *  - mock: simula; los números que terminan en 0000 fallan para poder probar reintentos.
 *  - disabled: faltan credenciales; el sorteo de prueba funciona pero no se puede enviar.
 */
export function createSmsSender(env = process.env) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_PHONE_NUMBER: from } = env;
  const requested = (env.SMS_MODE || '').trim().toLowerCase();

  if (requested === 'mock') {
    let counter = 0;
    return {
      mode: 'mock',
      async preflight() {
        return [{ id: 'twilio', ok: true, label: 'Modo simulación: no se revisó Twilio ni se enviarán SMS reales' }];
      },
      async send({ to }) {
        await new Promise((r) => setTimeout(r, 50));
        if (to.endsWith('0000')) throw Object.assign(new Error('mock failure'), { code: 21211 });
        return { sid: `SMmock${String(++counter).padStart(6, '0')}` };
      },
      async status(messageSid) {
        return { status: 'delivered', errorCode: null, sid: messageSid };
      },
    };
  }

  if (!sid || !token || !from) {
    return {
      mode: 'disabled',
      async preflight() {
        return [{ id: 'twilio', ok: false, label: 'Twilio no está configurado en el servidor' }];
      },
      async send() {
        throw Object.assign(new Error('Twilio no configurado'), { code: null });
      },
      async status() {
        return null;
      },
    };
  }

  const client = twilio(sid, token);
  return {
    mode: 'twilio',
    /**
     * Revisa con Twilio, antes de enviar nada, que todo cuadre:
     * cuenta activa, remitente propio, números reales y (en cuentas de prueba) verificados.
     * La validación básica de Lookup v2 es gratuita.
     */
    async preflight(participants) {
      const checks = [];
      // Un celular puede recibir los mensajes de varios (mamá e hijos): se revisa una vez.
      const owners = new Map();
      for (const p of participants) if (!owners.has(p.phone)) owners.set(p.phone, p.guardianName ?? p.name);
      const phones = [...owners].map(([phone, name]) => ({ phone, name }));

      let account;
      try {
        account = await client.api.v2010.accounts(sid).fetch();
      } catch (err) {
        checks.push({ id: 'twilio-cuenta', ok: false, label: 'Cuenta de Twilio', detail: describeSmsError(err).message });
        return checks;
      }
      checks.push({
        id: 'twilio-cuenta',
        ok: account.status === 'active',
        label: 'Cuenta de Twilio activa',
        detail: account.status === 'active' ? null : `La cuenta está "${account.status}".`,
      });

      try {
        const owned = await client.incomingPhoneNumbers.list({ phoneNumber: from, limit: 1 });
        checks.push({
          id: 'twilio-remitente',
          ok: owned.length > 0,
          label: 'El número que envía los SMS pertenece a tu cuenta',
          detail: owned.length ? null : `${from} no aparece en tus números de Twilio. Revisa TWILIO_PHONE_NUMBER.`,
        });
      } catch (err) {
        checks.push({ id: 'twilio-remitente', ok: false, label: 'Número remitente', detail: describeSmsError(err).message });
      }

      const invalid = [];
      for (const p of phones) {
        try {
          const info = await client.lookups.v2.phoneNumbers(p.phone).fetch();
          if (!info.valid) invalid.push(p.name);
        } catch {
          invalid.push(p.name);
        }
      }
      checks.push({
        id: 'twilio-numeros',
        ok: invalid.length === 0,
        label: 'Twilio confirma que todos los celulares son números válidos',
        detail: invalid.length ? `Revisa el número de: ${invalid.join(', ')}.` : null,
      });

      if (account.type === 'Trial') {
        try {
          const verified = new Set((await client.outgoingCallerIds.list({ limit: 1000 })).map((c) => c.phoneNumber));
          const missing = phones.filter((p) => !verified.has(p.phone)).map((p) => p.name);
          checks.push({
            id: 'twilio-prueba',
            ok: missing.length === 0,
            label: 'Cuenta de prueba: todos los números están verificados en Twilio',
            detail: missing.length
              ? `Falta verificar en Twilio (Verified Caller IDs) el número de: ${missing.join(', ')}. O actualiza tu cuenta.`
              : null,
          });
        } catch (err) {
          checks.push({ id: 'twilio-prueba', ok: false, label: 'Números verificados', detail: describeSmsError(err).message });
        }
      }

      return checks;
    },
    async send({ to, body }) {
      const message = await client.messages.create({ to, from, body });
      return { sid: message.sid };
    },
    async status(messageSid) {
      const message = await client.messages(messageSid).fetch();
      return { status: message.status, errorCode: message.errorCode, sid: message.sid };
    },
  };
}
