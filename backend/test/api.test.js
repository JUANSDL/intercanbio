import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

// Emisor falso que guarda los mensajes para verificar el contenido sin Twilio.
const outbox = [];
const failing = new Set();
const sender = {
  mode: 'mock',
  async send({ to, body }) {
    if (failing.has(to)) throw Object.assign(new Error('fail'), { code: 21211 });
    outbox.push({ to, body });
    return { sid: `SM${outbox.length}` };
  },
  async status(sid) {
    return { status: 'delivered', errorCode: null, sid };
  },
};

const participants = [
  { id: 'a', name: 'Ana', phone: '+52 55 1111 1111', exclusions: ['b'] },
  { id: 'b', name: 'Beto', phone: '+525522222222', exclusions: ['a'] },
  { id: 'c', name: 'Caro', phone: '+52 (55) 3333-3333', exclusions: [] },
  { id: 'd', name: 'Dani', phone: '0052 55 4444 4444', exclusions: [] },
];
const event = { budget: '$500 MXN', date: '2026-12-24', notes: 'Envuelve el regalo con papel reciclado.' };

let server;
let base;
const logs = [];
const originalLog = console.log;
const originalWarn = console.warn;

before(async () => {
  console.log = (...args) => logs.push(args.join(' '));
  console.warn = (...args) => logs.push(args.join(' '));
  const app = createApp({ ALLOWED_ORIGIN: 'https://familia.github.io', ACCESS_KEY: 'secreto' }, { sender, smsDelayMs: 5 });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  console.log = originalLog;
  console.warn = originalWarn;
  server.close();
});

const call = (path, { method = 'POST', body, key = 'secreto', origin } = {}) =>
  fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(key ? { 'X-Access-Key': key } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

test('exige la clave de acceso', async () => {
  const res = await call('/api/dry-run', { body: { participants, event }, key: '' });
  assert.equal(res.status, 401);
});

test('CORS: permite GitHub Pages y localhost, rechaza otros orígenes', async () => {
  const ok = await call('/health', { method: 'GET', origin: 'https://familia.github.io' });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://familia.github.io');
  const local = await call('/health', { method: 'GET', origin: 'http://localhost:5173' });
  assert.equal(local.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const evil = await call('/health', { method: 'GET', origin: 'https://otro-sitio.com' });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
});

test('dry-run valida sin enviar ni revelar resultados', async () => {
  const res = await call('/api/dry-run', { body: { participants, event } });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.equal(outbox.length, 0);
  assert.deepEqual(Object.keys(data).sort(), ['message', 'ok', 'participants', 'restrictive']);
});

test('dry-run imposible devuelve un error claro', async () => {
  const bad = participants.map((p) => ({ ...p, exclusions: p.id === 'a' ? ['b', 'c', 'd'] : p.exclusions }));
  const res = await call('/api/dry-run', { body: { participants: bad, event } });
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /Ana no tiene a nadie/);
});

test('valida teléfonos y nombres repetidos', async () => {
  const bad = [...participants, { id: 'e', name: 'ana', phone: '5512345678', exclusions: [] }];
  const res = await call('/api/dry-run', { body: { participants: bad, event } });
  const data = await res.json();
  assert.equal(res.status, 400);
  assert.equal(data.details.length, 2);
});

test('sorteo real: envía un SMS a cada quien y no filtra asignaciones', async () => {
  failing.add('+525544444444');
  const res = await call('/api/draw', { body: { participants, event } });
  const data = await res.json();
  assert.equal(res.status, 201);

  // Respuesta: solo estado por participante.
  const json = JSON.stringify(data);
  assert.doesNotMatch(json, /regalarle|receiver|assign/i);
  assert.equal(data.summary.sent, 3);
  assert.equal(data.summary.failed, 1);
  assert.equal(data.results.find((r) => r.id === 'd').status, 'failed');

  // Mensajes: formato correcto, nadie se saca a sí mismo, restricciones respetadas.
  assert.equal(outbox.length, 3);
  const ana = outbox.find((m) => m.to === '+525511111111');
  assert.match(
    ana.body,
    /^¡Hola Ana! Ya se realizó el sorteo del intercambio familiar\. Te tocó regalarle a: (Caro|Dani)\. Presupuesto: \$500 MXN\. Fecha: 24 de diciembre de 2026\. Envuelve el regalo con papel reciclado\.$/,
  );

  // Consola: ningún log revela a quién le tocó quién.
  for (const line of logs) assert.doesNotMatch(line, /regalarle|→|->/);

  // Reintento solo a los fallidos, con teléfono corregido y sin volver a sortear.
  failing.clear();
  const before = outbox.length;
  const retry = await call(`/api/draw/${data.drawId}/retry`, { body: { phones: { d: '+52 55 4444 4445' } } });
  const retried = await retry.json();
  assert.equal(retry.status, 200);
  assert.equal(outbox.length, before + 1);
  assert.equal(outbox.at(-1).to, '+525544444445');
  assert.equal(retried.summary.failed, 0);
  assert.equal(retried.results.find((r) => r.id === 'd').attempts, 2);

  // Las asignaciones no cambian: los 4 mensajes juntos forman una asignación válida.
  const giftees = outbox.map((m) => m.body.match(/regalarle a: (\w+)/)[1]);
  assert.equal(new Set(giftees).size, 4);

  const status = await call(`/api/draw/${data.drawId}?refresh=1`, { method: 'GET' });
  assert.equal((await status.json()).summary.delivered, 4);

  const del = await call(`/api/draw/${data.drawId}`, { method: 'DELETE' });
  assert.equal(del.status, 204);
  const gone = await call(`/api/draw/${data.drawId}/retry`, { body: {} });
  assert.equal(gone.status, 404);
});
