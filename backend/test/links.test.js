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
const sender = { mode: 'disabled', preflight: async () => [], send: async () => assert.fail('no debe enviar SMS') };

const participants = [
  { id: 'a', name: 'Ana', phone: '+525511111111', exclusions: ['b'] },
  { id: 'b', name: 'Beto', phone: '+525522222222', exclusions: ['a'] },
  { id: 'c', name: 'Caro', phone: '+15551234567', exclusions: [] },
  { id: 'lupe', name: 'Lupe', phone: '+525512345678', exclusions: [] },
  { id: 'mateo', name: 'Mateo', guardianId: 'lupe', exclusions: [] },
];
const event = { budget: '$500', date: '2026-12-24', notes: 'En casa de la abuela' };

let server;
let base;
const logs = [];
const originalLog = console.log;

before(async () => {
  console.log = (...args) => logs.push(args.join(' '));
  const app = createApp({ ACCESS_KEY: 'secreto' }, { sender, links: createLinkStore(file) });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  console.log = originalLog;
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (path, { method = 'POST', body, key = 'secreto' } = {}) =>
  fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Access-Key': key } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

function unseal(sealed) {
  const [data, key] = sealed.split('.').map((s) => Buffer.from(s, 'base64url'));
  const iv = data.subarray(0, 12);
  const tag = data.subarray(data.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(12, data.length - 16)), decipher.final()]).toString('utf8'));
}

test('la prueba en modo ligas no requiere Twilio', async () => {
  const res = await call('/api/dry-run', { body: { participants, event, channel: 'link' } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(!body.checks.some((c) => c.id.startsWith('twilio')));
});

test('crea una liga cifrada por persona sin que el servidor guarde resultados', async () => {
  const res = await call('/api/links', { body: { participants, event } });
  assert.equal(res.status, 201);
  const view = await res.json();
  assert.equal(view.results.length, 5);
  assert.ok(view.complete);

  const results = view.results.map((r) => ({ ...r, secret: unseal(r.sealed) }));
  const receivers = results.map((r) => r.secret.to);
  assert.equal(new Set(receivers).size, 5, 'cada quien recibe exactamente un regalo');
  for (const r of results) {
    assert.equal(r.secret.name, r.name);
    assert.notEqual(r.secret.to, r.name);
    assert.equal(r.secret.budget, '$500');
  }
  const ana = results.find((r) => r.name === 'Ana');
  assert.notEqual(ana.secret.to, 'Beto');
  const mateo = results.find((r) => r.name === 'Mateo');
  assert.equal(mateo.deliversTo, 'Lupe');
  assert.equal(mateo.whatsapp, '+525512345678');
  assert.equal(mateo.secret.guardian, 'Lupe');
  assert.notEqual(mateo.secret.to, 'Lupe');

  // El archivo y los registros solo tienen nombres, ids y fechas.
  const saved = readFileSync(file, 'utf8');
  for (const r of results) {
    assert.ok(!saved.includes(r.sealed.split('.')[1]), 'no guarda llaves');
    assert.ok(!saved.includes(r.sealed.split('.')[0]), 'no guarda datos cifrados');
  }
  assert.ok(!saved.includes('+52'), 'no guarda teléfonos');
  assert.ok(!logs.join('\n').match(/regal|"to"/i));

  // La consulta posterior no devuelve las ligas.
  const status = await (await call(`/api/links/${view.drawId}`, { method: 'GET' })).json();
  assert.ok(status.results.every((r) => !r.sealed && !r.whatsapp));
  assert.equal(status.summary.opened, 0);

  // Abrir una liga se registra una sola vez y sin clave de acceso.
  const first = await (await call(`/api/open/${ana.linkId}`, { key: '' })).json();
  assert.equal(first.firstOpen, true);
  const second = await (await call(`/api/open/${ana.linkId}`, { key: '' })).json();
  assert.equal(second.firstOpen, false);
  assert.equal(second.openedAt, first.openedAt);
  const after1 = await (await call(`/api/links/${view.drawId}`, { method: 'GET' })).json();
  assert.equal(after1.summary.opened, 1);
  assert.equal(after1.results.find((r) => r.name === 'Ana').status, 'opened');

  // El registro sobrevive a un reinicio.
  const reloaded = createLinkStore(file);
  assert.ok(reloaded.get(view.drawId).participants.find((p) => p.name === 'Ana').openedAt);

  assert.equal((await call('/api/open/inventada', { key: '' })).status, 404);
  assert.equal((await call(`/api/links/${view.drawId}`, { method: 'GET', key: '' })).status, 401);
});

test('no crea ligas si el sorteo es imposible', async () => {
  const impossible = [
    { id: 'a', name: 'Ana', phone: '+525511111111', exclusions: ['b', 'c'] },
    { id: 'b', name: 'Beto', phone: '+525522222222', exclusions: [] },
    { id: 'c', name: 'Caro', phone: '+525533333333', exclusions: [] },
  ];
  const res = await call('/api/links', { body: { participants: impossible, event } });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.ok(!JSON.stringify(body).includes('sealed'));
});
