import express from 'express';
import cors from 'cors';
import { createHash, timingSafeEqual } from 'node:crypto';
import { drawAssignments } from './draw.js';
import { validateDrawRequest, normalizePhone, E164 } from './validation.js';
import { createSmsSender } from './sms.js';
import { createDraw, getDraw, deleteDraw, purgeExpired, toView, sendPending, refreshDelivery } from './store.js';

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

export function createApp(env = process.env, { sender = createSmsSender(env), smsDelayMs = 500 } = {}) {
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

  app.get('/', (_req, res) => {
    res.type('text').send('API del intercambio de regalos. Usa /health para comprobar el estado.');
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, smsMode: sender.mode, accessKeyRequired: Boolean(accessKey), maxParticipants });
  });

  // Prueba: comprueba que el sorteo es posible. No guarda nada ni devuelve asignaciones.
  app.post('/api/dry-run', auth, limitWrites, (req, res) => {
    const { participants } = validateDrawRequest(req.body, { maxParticipants });
    const { method } = drawAssignments(participants);
    res.json({
      ok: true,
      participants: participants.length,
      restrictive: method === 'matching',
      message:
        method === 'matching'
          ? 'El sorteo es posible, aunque las restricciones dejan pocas combinaciones.'
          : 'El sorteo es posible con estas restricciones.',
    });
  });

  // Sorteo real: sortea, envía los SMS y devuelve solo el estado de cada envío.
  app.post('/api/draw', auth, limitWrites, requireSms, async (req, res) => {
    const { participants, event } = validateDrawRequest(req.body, { maxParticipants });
    const { assignments } = drawAssignments(participants);
    const record = createDraw({ participants, event, assignments, ttlHours });
    console.log(`[sorteo] ${record.id}: ${participants.length} participantes, enviando SMS…`);

    record.busy = true;
    try {
      await sendPending(record, sender, { delayMs: smsDelayMs });
    } finally {
      record.busy = false;
    }
    res.status(201).json(toView(record));
  });

  app.get('/api/draw/:id', auth, loadDraw, async (req, res) => {
    if (req.query.refresh === '1' && !req.draw.busy) await refreshDelivery(req.draw, sender);
    res.json(toView(req.draw));
  });

  // Reintenta solo a los fallidos; se puede corregir su teléfono sin volver a sortear.
  app.post('/api/draw/:id/retry', auth, limitWrites, requireSms, loadDraw, notBusy, async (req, res) => {
    const record = req.draw;
    const phones = req.body?.phones && typeof req.body.phones === 'object' ? req.body.phones : {};

    const errors = [];
    for (const [id, raw] of Object.entries(phones)) {
      const p = record.participants.get(id);
      if (!p) continue;
      const phone = normalizePhone(raw);
      if (p.status !== 'failed' && p.status !== 'pending') continue; // a quien ya lo recibió no se le cambia
      if (!E164.test(phone)) errors.push(`${p.name}: el teléfono debe estar en formato internacional.`);
      else p.phone = phone;
    }
    if (errors.length) return res.status(400).json({ error: errors[0], details: errors });

    record.busy = true;
    try {
      await sendPending(record, sender, { delayMs: smsDelayMs });
    } finally {
      record.busy = false;
    }
    return res.json(toView(record));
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
