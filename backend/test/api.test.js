import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { createLinkStore } from '../src/links.js';

const dir = mkdtempSync(join(tmpdir(), 'ligas-'));
const file = join(dir, 'ligas.json');

const participants = [
  { id: 'a', name: 'Ana', phone: '+52 55 1111 1111', exclusions: ['b'] },
  { id: 'b', name: 'Beto', phone: '+525522222222', exclusions: ['a'] },
  { id: 'c', name: 'Caro', phone: '+1 (555) 123-4567', exclusions: [] },
  { id: 'lupe', name: 'Lupe', phone: '0052 55 1234 5678', exclusions: [] },
  { id: 'mateo', name: 'Mateo', guardianId: 'lupe', exclusions: [] },
  { id: 'sofi', name: 'Sofi', guardianId: 'lupe', exclusions: [] },
];
const event = { budget: '$500', date: '2026-12-24', notes: 'En casa de la abuela' };

let server;
let base;
const logs = [];
const originalLog = console.log;
const originalWarn = console.warn;

before(async () => {
  console.log = (...args) => logs.push(args.join(' '));
  console.warn = (...args) => logs.push(args.join(' '));
  const app = createApp({ ALLOWED_ORIGIN: 'https://familia.github.io', RATE_LIMIT_MAX: '1000' }, { links: createLinkStore(file) });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  console.log = originalLog;
  console.warn = originalWarn;
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (path, { method = 'POST', body, origin } = {}) =>
  fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

function unseal(sealed) {
  const [data, key] = sealed.split('.').map((s) => Buffer.from(s, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(data.length - 16));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(12, data.length - 16)), decipher.final()]).toString('utf8'));
}

test('CORS: permite GitHub Pages y localhost, rechaza otros orígenes', async () => {
  const ok = await call('/health', { method: 'GET', origin: 'https://familia.github.io' });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://familia.github.io');
  const local = await call('/health', { method: 'GET', origin: 'http://localhost:5173' });
  assert.equal(local.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const evil = await call('/health', { method: 'GET', origin: 'https://otro-sitio.com' });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
});

test('la prueba revisa todo sin guardar ni revelar resultados', async () => {
  const res = await call('/api/dry-run', { body: { participants, event } });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(data).sort(), ['checks', 'message', 'ok', 'participants', 'restrictive']);
  assert.deepEqual(
    data.checks.map((c) => c.id),
    ['datos', 'regalan', 'reciben', 'propio', 'restricciones', 'responsables'],
  );
  assert.ok(data.checks.every((c) => c.ok === true));
  assert.doesNotMatch(JSON.stringify(data), /sealed|"to"/);
});

test('sorteo imposible: error claro y ninguna liga', async () => {
  const bad = participants.map((p) => (p.id === 'a' ? { ...p, exclusions: ['b', 'c', 'lupe', 'mateo', 'sofi'] } : p));
  for (const path of ['/api/dry-run', '/api/links']) {
    const res = await call(path, { body: { participants: bad, event } });
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.match(body.error, /Ana no tiene a nadie/);
    assert.ok(!JSON.stringify(body).includes('sealed'));
  }
});

test('valida números y nombres repetidos', async () => {
  let res = await call('/api/dry-run', {
    body: { participants: [...participants, { id: 'e', name: 'ana', phone: '5512345678' }], event },
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).details.length, 2);

  res = await call('/api/dry-run', {
    body: { participants: [...participants, { id: 'e', name: 'Eva', phone: '+52 55 1111 1111' }], event },
  });
  assert.match((await res.json()).error, /Eva y Ana tienen el mismo WhatsApp/);
});

test('integrantes sin WhatsApp: responsable inexistente o sin número propio', async () => {
  const noGuardian = participants.map((p) => (p.id === 'mateo' ? { ...p, guardianId: 'zzz' } : p));
  let res = await call('/api/dry-run', { body: { participants: noGuardian, event } });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Mateo: elige a otro integrante/);
  const chained = participants.map((p) => (p.id === 'sofi' ? { ...p, guardianId: 'mateo' } : p));
  res = await call('/api/dry-run', { body: { participants: chained, event } });
  assert.match((await res.json()).error, /Mateo no tiene/);
});

test('crea una liga cifrada por persona sin que el servidor guarde resultados', async () => {
  for (let round = 0; round < 25; round++) {
    const res = await call('/api/links', { body: { participants, event } });
    assert.equal(res.status, 201);
    const view = await res.json();
    assert.equal(view.results.length, 6);
    assert.ok(view.complete);

    const results = view.results.map((r) => ({ ...r, secret: unseal(r.sealed) }));
    assert.equal(new Set(results.map((r) => r.secret.to)).size, 6, 'cada quien recibe exactamente un regalo');
    for (const r of results) {
      assert.equal(r.secret.name, r.name);
      assert.notEqual(r.secret.to, r.name);
      assert.equal(r.secret.budget, '$500');
    }
    assert.notEqual(results.find((r) => r.name === 'Ana').secret.to, 'Beto');
    for (const kid of ['Mateo', 'Sofi']) {
      const r = results.find((x) => x.name === kid);
      assert.equal(r.deliversTo, 'Lupe');
      assert.equal(r.whatsapp, '+525512345678');
      assert.equal(r.secret.guardian, 'Lupe');
      assert.notEqual(r.secret.to, 'Lupe', 'a los niños nunca les toca su mamá');
    }
    assert.equal(results.find((r) => r.name === 'Caro').whatsapp, '+15551234567');

    // El archivo solo tiene nombres, ids y fechas.
    const saved = readFileSync(file, 'utf8');
    for (const r of results) {
      const [data, key] = r.sealed.split('.');
      assert.ok(!saved.includes(key) && !saved.includes(data), 'no guarda ligas');
    }
    assert.ok(!saved.includes('+52') && !saved.includes('+1555'), 'no guarda teléfonos');

    if (round > 0) continue;

    // La consulta posterior no devuelve las ligas.
    const status = await (await call(`/api/links/${view.drawId}`, { method: 'GET' })).json();
    assert.ok(status.results.every((r) => !r.sealed && !r.whatsapp));
    assert.equal(status.summary.opened, 0);

    // Abrir una liga se registra una sola vez.
    const ana = results.find((r) => r.name === 'Ana');
    const first = await (await call(`/api/open/${ana.linkId}`)).json();
    assert.equal(first.firstOpen, true);
    const second = await (await call(`/api/open/${ana.linkId}`)).json();
    assert.equal(second.firstOpen, false);
    assert.equal(second.openedAt, first.openedAt);
    const after1 = await (await call(`/api/links/${view.drawId}`, { method: 'GET' })).json();
    assert.equal(after1.summary.opened, 1);

    // El registro sobrevive a un reinicio.
    assert.ok(createLinkStore(file).get(view.drawId).participants.find((p) => p.name === 'Ana').openedAt);
    assert.equal((await call('/api/open/inventada')).status, 404);

    assert.equal((await call(`/api/links/${view.drawId}`, { method: 'DELETE' })).status, 204);
    assert.equal((await call(`/api/links/${view.drawId}`, { method: 'GET' })).status, 404);
  }
  assert.doesNotMatch(logs.join('\n'), /regal|"to"|\+52/i, 'los logs no revelan resultados ni teléfonos');
});
