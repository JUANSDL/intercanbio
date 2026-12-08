import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'node:url';
import { drawAssignments, verifyAssignments } from './draw.js';
import { validateDrawRequest } from './validation.js';
import { createLinkStore, linkDrawView, sealResult } from './links.js';

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const SEALED = /^[\w-]+\.[\w-]{43}$/;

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

/** Limitador simple por IP con ventana fija. */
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

/** Lo que va cifrado dentro de la liga de cada integrante. */
const resultFor = (p, receiver, event) => ({
  v: 1,
  name: p.name,
  to: receiver.name,
  guardian: p.guardianName ?? null,
  budget: event.budget || null,
  date: event.date || null,
  notes: event.notes || null,
});

export function createApp(
  env = process.env,
  { links = createLinkStore(env.LINKS_FILE || fileURLToPath(new URL('../data/ligas.json', import.meta.url))) } = {},
) {
  const maxParticipants = Number(env.MAX_PARTICIPANTS) > 0 ? Number(env.MAX_PARTICIPANTS) : 60;
  const linkTtlDays = Number(env.LINK_TTL_DAYS) > 0 ? Number(env.LINK_TTL_DAYS) : 60;

  const app = express();
  app.set('trust proxy', 1); // Render/Railway/túneles van detrás de un proxy.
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

  const limitWrites = rateLimit({ windowMs: 15 * 60_000, max: Number(env.RATE_LIMIT_MAX) || 30 });
  const limitOpens = rateLimit({ windowMs: 15 * 60_000, max: 120 });

  /**
   * Sortea y revisa TODO antes de crear las ligas. Las comprobaciones con
   * ok: false bloquean el sorteo.
   */
  function drawAndVerify(participants, event) {
    const checks = [
      {
        id: 'datos',
        ok: true,
        label: `${participants.length} integrantes sin nombres ni números de WhatsApp repetidos, todos en formato válido`,
      },
    ];
    const { assignments, method } = drawAssignments(participants);
    checks.push(...verifyAssignments(participants, assignments));

    const dependents = participants.filter((p) => p.guardianId);
    if (dependents.length) {
      checks.push({
        id: 'responsables',
        ok: dependents.every((p) => assignments.get(p.id) !== p.guardianId),
        label: `Las ligas de ${dependents.map((p) => p.name).join(', ')} le llegan a quien los cuida, y a ninguno le tocó regalarle a esa persona`,
      });
    }
    return { assignments, method, checks, failed: checks.filter((c) => c.ok === false) };
  }

  const blocked = (res, checks, failed) =>
    res.status(422).json({
      error: `No se creó ninguna liga porque algo no cuadra: ${failed[0].detail ?? failed[0].label}.`.replace('..', '.'),
      code: 'CHECKS_FAILED',
      checks,
    });

  app.get('/', (_req, res) => {
    res.type('text').send('API del intercambio de regalos. Usa /health para comprobar el estado.');
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, maxParticipants });
  });

  // Prueba: comprueba que el sorteo es posible. No guarda nada ni devuelve asignaciones.
  app.post('/api/dry-run', limitWrites, (req, res) => {
    const { participants, event } = validateDrawRequest(req.body, { maxParticipants });
    const { method, checks, failed } = drawAndVerify(participants, event);
    if (failed.length) return blocked(res, checks, failed);
    return res.json({
      ok: true,
      participants: participants.length,
      restrictive: method === 'matching',
      checks,
      message:
        method === 'matching'
          ? 'Todo cuadra: el sorteo es posible, aunque las restricciones dejan pocas combinaciones.'
          : 'Todo cuadra: el sorteo es posible y está listo.',
    });
  });

  // Sorteo: cada liga lleva su resultado cifrado con su propia llave; el servidor
  // no guarda resultados, llaves ni teléfonos.
  app.post('/api/links', limitWrites, (req, res) => {
    const { participants, event } = validateDrawRequest(req.body, { maxParticipants });
    const { assignments, checks, failed } = drawAndVerify(participants, event);
    if (failed.length) {
      console.warn(`[ligas] Bloqueado: ${failed.map((c) => c.id).join(', ')}`);
      return blocked(res, checks, failed);
    }

    const byId = new Map(participants.map((p) => [p.id, p]));
    const extras = new Map(
      participants.map((p) => [
        p.id,
        { whatsapp: p.phone, sealed: sealResult(resultFor(p, byId.get(assignments.get(p.id)), event)) },
      ]),
    );
    const sealedOk = participants.every((p) => SEALED.test(extras.get(p.id).sealed));
    checks.push({ id: 'ligas', ok: sealedOk, label: 'Cada integrante tiene su propia liga cifrada' });
    if (!sealedOk) return res.status(500).json({ error: 'No se pudieron crear las ligas. Intenta de nuevo.' });

    const draw = links.create({ participants, checks, ttlDays: linkTtlDays });
    console.log(`[ligas] ${draw.drawId}: ${participants.length} ligas creadas`);
    return res.status(201).json(linkDrawView(draw, extras));
  });

  // El drawId es un UUID aleatorio: solo lo conoce quien hizo el sorteo.
  app.get('/api/links/:id', (req, res) => {
    const draw = links.get(req.params.id);
    if (!draw) return res.status(404).json({ error: 'Este sorteo ya no está en el servidor.', code: 'DRAW_NOT_FOUND' });
    return res.json(linkDrawView(draw));
  });

  app.delete('/api/links/:id', (req, res) => {
    links.delete(req.params.id);
    res.status(204).end();
  });

  // Lo llama la página de la liga al revelar el resultado: solo registra que se abrió.
  app.post('/api/open/:linkId', limitOpens, (req, res) => {
    const opened = links.open(String(req.params.linkId).slice(0, 64));
    if (!opened) return res.status(404).json({ error: 'Liga desconocida.' });
    return res.json(opened);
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
