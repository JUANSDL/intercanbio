import express from 'express';
import cors from 'cors';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { drawAssignments, verifyAssignments } from './draw.js';
import { validateDrawRequest, normalizePhone, E164 } from './validation.js';
import { createSmsSender, buildMessage } from './sms.js';
import { createDraw, getDraw, deleteDraw, purgeExpired, toView, sendPending, refreshDelivery } from './store.js';
import { createLinkStore, linkDrawView, sealResult } from './links.js';

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function corsOptions(allowedOrigin = '') {
  const allowed = allowedOrigin
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return {
    origin(origin, callback) {
      // Sin Origin = curl, Postman o la misma página: no es una petición CORS.
      if (!origin || allowed.includes('*') || allowed.includes(origin) || LOCAL_ORIGIN.test(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'DELETE'],
    maxAge: 600,
  };
}

/** Limitador simple por IP con ventana fija (protege tu saldo de Twilio). */
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.reset <= now) hits.delete(key);
  }, windowMs).unref();

  return (req, res, next) => {
    const now = Date.now();
    const entry = hits.get(req.ip);
    if (!entry || entry.reset <= now) {
      hits.set(req.ip, { count: 1, reset: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ error: 'Demasiadas solicitudes. Espera unos minutos e inténtalo de nuevo.' });
    }
    return next();
  };
}

function requireAccessKey(accessKey) {
  if (!accessKey) return (_req, _res, next) => next();
  const expected = createHash('sha256').update(accessKey).digest();
  return (req, res, next) => {
    const given = createHash('sha256').update(String(req.get('X-Access-Key') ?? '')).digest();
    if (timingSafeEqual(given, expected)) return next();
    return res.status(401).json({ error: 'Clave de acceso incorrecta o vacía.', code: 'ACCESS_KEY' });
  };
}

export function createApp(
  env = process.env,
  { sender = createSmsSender(env), smsDelayMs = 500, links = createLinkStore(env.LINKS_FILE || fileURLToPath(new URL('../data/ligas.json', import.meta.url))) } = {},
) {
  const linkTtlDays = Number(env.LINK_TTL_DAYS) > 0 ? Number(env.LINK_TTL_DAYS) : 60;
  const ttlHours = Number(env.DRAW_TTL_HOURS) > 0 ? Number(env.DRAW_TTL_HOURS) : 24;
  const maxParticipants = Number(env.MAX_PARTICIPANTS) > 0 ? Number(env.MAX_PARTICIPANTS) : 60;
  const accessKey = (env.ACCESS_KEY || '').trim();

  setInterval(purgeExpired, 10 * 60_000).unref();

  const app = express();
  app.set('trust proxy', 1); // Render/Railway/ngrok van detrás de un proxy.
  app.disable('x-powered-by');

  // Chrome pide permiso explícito cuando una página pública llama a localhost.
  app.use((req, res, next) => {
    if (req.get('Access-Control-Request-Private-Network') === 'true') {
      res.set('Access-Control-Allow-Private-Network', 'true');
    }
    next();
  });
  app.use(cors(corsOptions(env.ALLOWED_ORIGIN)));
  app.use(express.json({ limit: '100kb' }));

  const auth = requireAccessKey(accessKey);
  const limitWrites = rateLimit({ windowMs: 15 * 60_000, max: Number(env.RATE_LIMIT_MAX) || 30 });
  const limitOpens = rateLimit({ windowMs: 15 * 60_000, max: 120 });

  const requireSms = (_req, res, next) => {
    if (sender.mode === 'disabled') {
      return res.status(503).json({
        error: 'Twilio no está configurado en el servidor. Define TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN y TWILIO_PHONE_NUMBER.',
        code: 'SMS_DISABLED',
      });
    }
    return next();
  };

  const loadDraw = (req, res, next) => {
    const record = getDraw(req.params.id);
    if (!record) {
      return res.status(404).json({
        error: 'Este sorteo ya no está en el servidor (venció o el servidor se reinició). Para reenviar habría que sortear de nuevo.',
        code: 'DRAW_NOT_FOUND',
      });
    }
    req.draw = record;
    return next();
  };

  const notBusy = (req, res, next) => {
    if (req.draw.busy) return res.status(409).json({ error: 'Ya se están enviando mensajes de este sorteo. Espera a que termine.' });
    return next();
  };

  /**
   * Sortea y revisa TODO antes de enviar: datos, resultado del sorteo, mensajes y,
   * si se pide, la cuenta y los números en Twilio. Las comprobaciones con ok: false
   * bloquean el envío; ok: null es solo un aviso.
   */
  async function drawAndVerify(participants, event, { includeTwilio, channel = 'sms' }) {
    const checks = [
      {
        id: 'datos',
        ok: true,
        label: `${participants.length} integrantes sin nombres ni celulares repetidos, todos en formato válido`,
      },
    ];
    const { assignments, method } = drawAssignments(participants);
    checks.push(...verifyAssignments(participants, assignments));

    const dependents = participants.filter((p) => p.guardianId);
    if (dependents.length) {
      checks.push({
        id: 'responsables',
        ok: dependents.every((p) => assignments.get(p.id) !== p.guardianId),
        label: `Los mensajes de ${dependents.map((p) => p.name).join(', ')} le llegan a quien los cuida, y a ninguno le tocó regalarle a esa persona`,
      });
    }

    const byId = new Map(participants.map((p) => [p.id, p]));
    const messagesOk = participants.every((p) => {
      const receiver = byId.get(assignments.get(p.id));
      if (!receiver) return false;
      const body = buildMessage({ giverName: p.name, receiverName: receiver.name, event, guardianName: p.guardianName });
      return body.includes(receiver.name) && body.includes(p.name) && body.length <= 1600;
    });
    checks.push({ id: 'mensajes', ok: messagesOk, label: 'Hay un mensaje listo para cada integrante' });

    if (channel === 'link') {
      // Las ligas se mandan por WhatsApp: Twilio no participa.
    } else if (includeTwilio) {
      checks.push(...(await sender.preflight(participants)));
    } else {
      checks.push({ id: 'twilio', ok: null, label: 'Twilio no está configurado: no se revisaron la cuenta ni los números' });
    }

    return { assignments, method, checks, failed: checks.filter((c) => c.ok === false) };
  }

  const blocked = (res, checks, failed) =>
    res.status(422).json({
      error: `No se envió ningún mensaje porque algo no cuadra: ${failed[0].detail ?? failed[0].label}.`.replace('..', '.'),
      code: 'CHECKS_FAILED',
      checks,
    });

  app.get('/', (_req, res) => {
    res.type('text').send('API del intercambio de regalos. Usa /health para comprobar el estado.');
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, smsMode: sender.mode, accessKeyRequired: Boolean(accessKey), maxParticipants });
  });

  // Prueba: comprueba que el sorteo es posible. No guarda nada ni devuelve asignaciones.
  app.post('/api/dry-run', auth, limitWrites, async (req, res) => {
    const { participants, event } = validateDrawRequest(req.body, { maxParticipants });
    const { method, checks, failed } = await drawAndVerify(participants, event, {
      includeTwilio: sender.mode !== 'disabled',
      channel: req.body?.channel === 'link' ? 'link' : 'sms',
    });
    if (failed.length) return blocked(res, checks, failed);
    return res.json({
      ok: true,
      participants: participants.length,
      restrictive: method === 'matching',
      checks,
      message:
        method === 'matching'
          ? 'Todo cuadra: el sorteo es posible, aunque las restricciones dejan pocas combinaciones.'
          : 'Todo cuadra: el sorteo es posible y está listo para enviarse.',
    });
  });

  // Sorteo real: verifica todo, y solo si todo cuadra envía los SMS. Devuelve solo el estado de cada envío.
  app.post('/api/draw', auth, limitWrites, requireSms, async (req, res) => {
    const { participants, event } = validateDrawRequest(req.body, { maxParticipants });
    const { assignments, checks, failed } = await drawAndVerify(participants, event, { includeTwilio: true });
    if (failed.length) {
      console.warn(`[sorteo] Bloqueado antes de enviar: ${failed.map((c) => c.id).join(', ')}`);
      return blocked(res, checks, failed);
    }

    const record = createDraw({ participants, event, assignments, checks, ttlHours });
    console.log(`[sorteo] ${record.id}: ${participants.length} participantes verificados, enviando SMS…`);

    record.busy = true;
    try {
      await sendPending(record, sender, { delayMs: smsDelayMs });
    } finally {
      record.busy = false;
    }
    return res.status(201).json(toView(record));
  });

  app.get('/api/draw/:id', auth, loadDraw, async (req, res) => {
    if (req.query.refresh === '1' && !req.draw.busy) await refreshDelivery(req.draw, sender);
    res.json(toView(req.draw));
  });

  // Reintenta solo a los fallidos; se puede corregir su teléfono sin volver a sortear.
  app.post('/api/draw/:id/retry', auth, limitWrites, requireSms, loadDraw, notBusy, async (req, res) => {
    const record = req.draw;
    const phones = req.body?.phones && typeof req.body.phones === 'object' ? req.body.phones : {};

    // Primero se valida todo y solo después se aplica: un número malo no deja cambios a medias.
    const errors = [];
    const changes = new Map();
    for (const [id, raw] of Object.entries(phones)) {
      const p = record.participants.get(id);
      // A quien ya lo recibió no se le cambia; quien no tiene celular se corrige en el de su responsable.
      if (!p || p.guardianId || (p.status !== 'failed' && p.status !== 'pending')) continue;
      const phone = normalizePhone(raw);
      if (!E164.test(phone)) errors.push(`${p.name}: el teléfono debe estar en formato internacional.`);
      else changes.set(id, phone);
    }
    // Los hijos usan el celular (quizá corregido) de quien recibe sus mensajes.
    const ownPhone = (p) => changes.get(p.id) ?? p.phone;
    const finalPhones = [...record.participants.values()].map((p) => ({
      ...p,
      phone: p.guardianId ? ownPhone(record.participants.get(p.guardianId)) : ownPhone(p),
    }));
    for (const [id, phone] of changes) {
      const other = finalPhones.find((p) => p.id !== id && !p.guardianId && p.phone === phone);
      if (other) errors.push(`${record.participants.get(id).name} quedaría con el mismo celular que ${other.name}.`);
    }
    if (errors.length) return res.status(400).json({ error: errors[0], details: errors });

    // Los pendientes se revisan otra vez con Twilio antes de reenviar.
    const toSend = finalPhones.filter((p) => p.status === 'failed' || p.status === 'pending');
    const checks = await sender.preflight(toSend);
    const failed = checks.filter((c) => c.ok === false);
    if (failed.length) return blocked(res, checks, failed);

    for (const p of finalPhones) record.participants.get(p.id).phone = p.phone;

    record.busy = true;
    try {
      await sendPending(record, sender, { delayMs: smsDelayMs });
    } finally {
      record.busy = false;
    }
    return res.json(toView(record));
  });

  // Sorteo con ligas privadas (gratis, se mandan por WhatsApp). Cada liga lleva su
  // resultado cifrado con su propia llave; el servidor no guarda resultados ni llaves.
  app.post('/api/links', auth, limitWrites, async (req, res) => {
    const { participants, event } = validateDrawRequest(req.body, { maxParticipants });
    const { assignments, checks, failed } = await drawAndVerify(participants, event, { includeTwilio: false, channel: 'link' });
    if (failed.length) {
      console.warn(`[ligas] Bloqueado: ${failed.map((c) => c.id).join(', ')}`);
      return res.status(422).json({
        error: `No se creó ninguna liga porque algo no cuadra: ${failed[0].detail ?? failed[0].label}.`.replace('..', '.'),
        code: 'CHECKS_FAILED',
        checks,
      });
    }

    const byId = new Map(participants.map((p) => [p.id, p]));
    const extras = new Map(
      participants.map((p) => [
        p.id,
        {
          whatsapp: p.phone,
          sealed: sealResult({
            v: 1,
            name: p.name,
            to: byId.get(assignments.get(p.id)).name,
            guardian: p.guardianName ?? null,
            budget: event.budget || null,
            date: event.date || null,
            notes: event.notes || null,
          }),
        },
      ]),
    );
    const sealedOk = participants.every((p) => /^[\w-]+\.[\w-]{43}$/.test(extras.get(p.id).sealed));
    checks.push({ id: 'ligas', ok: sealedOk, label: 'Cada integrante tiene su propia liga cifrada' });
    if (!sealedOk) return res.status(500).json({ error: 'No se pudieron crear las ligas. Intenta de nuevo.' });

    const draw = links.create({ participants, checks, ttlDays: linkTtlDays });
    console.log(`[ligas] ${draw.drawId}: ${participants.length} ligas creadas`);
    return res.status(201).json(linkDrawView(draw, extras));
  });

  app.get('/api/links/:id', auth, (req, res) => {
    const draw = links.get(req.params.id);
    if (!draw) return res.status(404).json({ error: 'Este sorteo ya no está en el servidor.', code: 'DRAW_NOT_FOUND' });
    return res.json(linkDrawView(draw));
  });

  app.delete('/api/links/:id', auth, (req, res) => {
    links.delete(req.params.id);
    res.status(204).end();
  });

  // Lo llama la página de la liga al revelar el resultado: solo registra que se abrió.
  app.post('/api/open/:linkId', limitOpens, (req, res) => {
    const opened = links.open(String(req.params.linkId).slice(0, 64));
    if (!opened) return res.status(404).json({ error: 'Liga desconocida.' });
    return res.json(opened);
  });

  // Borra el sorteo de la memoria (ya no se podrá reintentar).
  app.delete('/api/draw/:id', auth, (req, res) => {
    deleteDraw(req.params.id);
    res.status(204).end();
  });

  app.use((_req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'El cuerpo de la petición no es JSON válido.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'La petición es demasiado grande.' });
    if (err.status && err.status < 500) {
      return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
    }
    console.error('[error]', err.message);
    return res.status(500).json({ error: 'Error interno del servidor.' });
  });

  return app;
}
