import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createLinkStore } from '../src/links.js';

// Emisor falso que guarda los mensajes para verificar el contenido sin Twilio.
const outbox = [];
const failing = new Set();
const fatal = new Set();
let preflightProblem = null;
const sender = {
  mode: 'mock',
  async preflight() {
    return [{ id: 'twilio-numeros', ok: !preflightProblem, label: 'Números válidos en Twilio', detail: preflightProblem }];
  },
  async send({ to, body }) {
    if (fatal.has(to)) throw Object.assign(new Error('auth'), { code: 20003 });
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
  const app = createApp({ ALLOWED_ORIGIN: 'https://familia.github.io', ACCESS_KEY: 'secreto' }, { sender, smsDelayMs: 5, links: createLinkStore(null) });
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

// Texto que solo aparece dentro de un SMS (revelaría a quién le tocó quién).
const SECRET = /regalarle a:|receiver|assign/i;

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

test('dry-run revisa todo sin enviar ni revelar resultados', async () => {
  const res = await call('/api/dry-run', { body: { participants, event } });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.equal(outbox.length, 0);
  assert.deepEqual(Object.keys(data).sort(), ['checks', 'message', 'ok', 'participants', 'restrictive']);
  assert.deepEqual(
    data.checks.map((c) => c.id),
    ['datos', 'regalan', 'reciben', 'propio', 'restricciones', 'mensajes', 'twilio-numeros'],
  );
  assert.ok(data.checks.every((c) => c.ok === true));
  assert.doesNotMatch(JSON.stringify(data), SECRET);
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

test('rechaza celulares repetidos', async () => {
  const dup = [...participants, { id: 'e', name: 'Eva', phone: '+52 55 1111 1111', exclusions: [] }];
  const res = await call('/api/dry-run', { body: { participants: dup, event } });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Eva y Ana tienen el mismo celular/);
});

test('si la revisión con Twilio falla, no se envía ningún SMS', async () => {
  preflightProblem = 'Revisa el número de: Caro.';
  const res = await call('/api/draw', { body: { participants, event } });
  const data = await res.json();
  preflightProblem = null;
  assert.equal(res.status, 422);
  assert.equal(data.code, 'CHECKS_FAILED');
  assert.match(data.error, /No se envió ningún mensaje.*Caro/);
  assert.equal(data.drawId, undefined);
  assert.equal(outbox.length, 0);
});

test('un error de cuenta detiene el lote en vez de fallar con todos', async () => {
  fatal.add('+525511111111'); // Ana es la primera de la lista
  const res = await call('/api/draw', { body: { participants, event } });
  const data = await res.json();
  fatal.clear();
  assert.equal(res.status, 201);
  assert.equal(outbox.length, 0);
  assert.equal(data.complete, false);
  assert.equal(data.summary.failed, 1);
  assert.equal(data.summary.pending, 3);
  assert.match(data.results.find((r) => r.id === 'b').error, /No se intentó/);
  await call(`/api/draw/${data.drawId}`, { method: 'DELETE' });
});

test('sorteo real: envía un SMS a cada quien y no filtra asignaciones', async () => {
  failing.add('+525544444444');
  const res = await call('/api/draw', { body: { participants, event } });
  const data = await res.json();
  assert.equal(res.status, 201);

  // Respuesta: solo estado por participante y las comprobaciones superadas.
  assert.doesNotMatch(JSON.stringify(data), SECRET);
  assert.ok(data.checks.every((c) => c.ok === true));
  assert.equal(data.summary.sent, 3);
  assert.equal(data.summary.failed, 1);
  assert.equal(data.complete, false);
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

  // Un número corregido no puede repetir el de otro integrante.
  const dupRetry = await call(`/api/draw/${data.drawId}/retry`, { body: { phones: { d: '+52 55 3333 3333' } } });
  assert.equal(dupRetry.status, 400);
  assert.equal(outbox.length, 3);

  // Reintento solo a los fallidos, con teléfono corregido y sin volver a sortear.
  failing.clear();
  const retry = await call(`/api/draw/${data.drawId}/retry`, { body: { phones: { d: '+52 55 4444 4445' } } });
  const retried = await retry.json();
  assert.equal(retry.status, 200);
  assert.equal(outbox.length, 4);
  assert.equal(outbox.at(-1).to, '+525544444445');
  assert.equal(retried.summary.failed, 0);
  assert.equal(retried.complete, true);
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

test('integrantes sin celular: su mensaje le llega a su mamá y nunca les toca regalarle a ella', async () => {
  const family = [
    { id: 'l', name: 'Lupe', phone: '+52 55 7777 7777', exclusions: [] },
    { id: 'm', name: 'Mateo', phone: '', guardianId: 'l', exclusions: [] },
    { id: 's', name: 'Sofi', phone: '', guardianId: 'l', exclusions: [] },
    { id: 'x', name: 'Xavi', phone: '+52 55 8888 0000', exclusions: [] },
    { id: 'y', name: 'Yola', phone: '+52 55 9999 9999', exclusions: [] },
  ];

  // Errores claros: responsable inexistente o sin celular propio.
  const noGuardian = family.map((p) => (p.id === 'm' ? { ...p, guardianId: 'zzz' } : p));
  let res = await call('/api/dry-run', { body: { participants: noGuardian, event } });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Mateo: elige a otro integrante/);
  const chained = family.map((p) => (p.id === 's' ? { ...p, guardianId: 'm' } : p));
  res = await call('/api/dry-run', { body: { participants: chained, event } });
  assert.match((await res.json()).error, /Mateo no tiene/);

  res = await call('/api/dry-run', { body: { participants: family, event } });
  const dry = await res.json();
  assert.equal(res.status, 200);
  assert.ok(dry.checks.find((c) => c.id === 'responsables').ok);

  failing.add('+525588880000'); // Xavi falla para probar el reintento
  const start = outbox.length;
  res = await call('/api/draw', { body: { participants: family, event } });
  const data = await res.json();
  assert.equal(res.status, 201);
  assert.equal(data.results.find((r) => r.id === 'm').deliversTo, 'Lupe');

  const sent = outbox.slice(start);
  const toLupe = sent.filter((m) => m.to === '+525577777777');
  assert.equal(toLupe.length, 3);
  const mateo = toLupe.find((m) => m.body.includes('para Mateo'));
  assert.match(mateo.body, /^¡Hola Lupe! Este mensaje es para Mateo\. Ya se realizó el sorteo del intercambio familiar\. A Mateo le tocó regalarle a: (Sofi|Xavi|Yola)\./);
  const sofi = toLupe.find((m) => m.body.includes('para Sofi'));
  assert.doesNotMatch(sofi.body, /regalarle a: Lupe/);

  // Reintento de Xavi con su número corregido.
  failing.clear();
  res = await call(`/api/draw/${data.drawId}/retry`, { body: { phones: { x: '+52 55 8888 8888' } } });
  const retried = await res.json();
  assert.equal(retried.complete, true);
  await call(`/api/draw/${data.drawId}`, { method: 'DELETE' });
});
