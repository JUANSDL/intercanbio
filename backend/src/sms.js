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

export function buildMessage({ giverName, receiverName, event }) {
  const parts = [
    `¡Hola ${giverName}! Ya se realizó el sorteo del intercambio familiar. Te tocó regalarle a: ${receiverName}.`,
  ];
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
