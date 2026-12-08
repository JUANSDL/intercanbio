import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawAssignments, verifyAssignments, DrawError } from '../src/draw.js';

const people = (names, exclusions = {}) =>
  names.map((name) => ({ id: name, name, exclusions: exclusions[name] ?? [] }));

function assertValid(participants, assignments) {
  const receivers = new Set();
  for (const p of participants) {
    const r = assignments.get(p.id);
    assert.ok(r, `${p.name} no tiene asignación`);
    assert.notEqual(r, p.id, `${p.name} se sacó a sí mismo`);
    assert.ok(!p.exclusions.includes(r), `${p.name} recibió a alguien restringido`);
    receivers.add(r);
  }
  assert.equal(receivers.size, participants.length, 'alguien recibe más de un regalo');
}

test('nadie se saca a sí mismo y cada quien recibe un solo regalo', () => {
  const ps = people(['Ana', 'Beto', 'Caro', 'Dani', 'Eva', 'Fer', 'Gabo']);
  for (let i = 0; i < 500; i++) assertValid(ps, drawAssignments(ps).assignments);
});

test('respeta las restricciones', () => {
  const ps = people(['Ana', 'Beto', 'Caro', 'Dani'], { Ana: ['Beto'], Beto: ['Ana'], Caro: ['Dani'], Dani: ['Caro'] });
  for (let i = 0; i < 200; i++) assertValid(ps, drawAssignments(ps).assignments);
});

test('con restricciones muy estrictas encuentra la única combinación', () => {
  // Solo existe el ciclo Ana→Beto→Caro→Dani→Eva→Ana.
  const names = ['Ana', 'Beto', 'Caro', 'Dani', 'Eva'];
  const ex = Object.fromEntries(names.map((n, i) => [n, names.filter((_, j) => j !== (i + 1) % names.length)]));
  const ps = people(names, ex);
  const { assignments } = drawAssignments(ps, { maxAttempts: 5 });
  assertValid(ps, assignments);
  assert.equal(assignments.get('Eva'), 'Ana');
});

test('error claro si es imposible', () => {
  const ps = people(['Ana', 'Beto', 'Caro', 'Dani'], { Ana: ['Caro', 'Dani'], Beto: ['Caro', 'Dani'], Caro: ['Ana', 'Beto'], Dani: ['Ana', 'Beto'] });
  // Ana y Beto solo pueden regalarse entre ellos; Caro y Dani igual: es posible (2 parejas).
  assertValid(ps, drawAssignments(ps).assignments);

  const impossible = people(['Ana', 'Beto', 'Caro'], { Ana: ['Beto'], Caro: ['Beto'] });
  assert.throws(() => drawAssignments(impossible), (err) => err instanceof DrawError && /Beto/.test(err.message));

  // Todos tienen opciones y todos pueden recibir, pero Ana, Beto y Caro solo pueden
  // regalarle a Ana o a Beto: 3 personas para 2 destinos.
  const hall = people(['Ana', 'Beto', 'Caro', 'Dani', 'Eva'], {
    Ana: ['Caro', 'Dani', 'Eva'],
    Beto: ['Caro', 'Dani', 'Eva'],
    Caro: ['Dani', 'Eva'],
    Dani: ['Ana', 'Beto'],
    Eva: ['Ana', 'Beto', 'Caro'],
  });
  assert.throws(() => drawAssignments(hall), (err) => err instanceof DrawError && /ninguna combinación/.test(err.message));
});

test('pide al menos 3 participantes', () => {
  assert.throws(() => drawAssignments(people(['Ana', 'Beto'])), /al menos 3/);
});

test('la revisión independiente detecta resultados inválidos', () => {
  const ps = people(['Ana', 'Beto', 'Caro'], { Ana: ['Caro'] });
  assert.ok(verifyAssignments(ps, drawAssignments(ps).assignments).every((c) => c.ok));

  const failed = (pairs) => verifyAssignments(ps, new Map(pairs)).filter((c) => !c.ok).map((c) => c.id);
  assert.deepEqual(failed([['Ana', 'Beto'], ['Beto', 'Beto'], ['Caro', 'Ana']]), ['reciben', 'propio']);
  assert.deepEqual(failed([['Ana', 'Caro'], ['Beto', 'Ana'], ['Caro', 'Beto']]), ['restricciones']);
  assert.deepEqual(failed([['Ana', 'Beto'], ['Beto', 'Caro']]), ['regalan', 'reciben']);
});

test('a los hijos nunca les toca regalarle a quien recibe sus mensajes', async () => {
  const { validateDrawRequest } = await import('../src/validation.js');
  const { participants } = validateDrawRequest({
    participants: [
      { id: 'l', name: 'Lupe', phone: '+525577777777' },
      { id: 'm', name: 'Mateo', guardianId: 'l' },
      { id: 's', name: 'Sofi', guardianId: 'l' },
      { id: 'x', name: 'Xavi', phone: '+525588888888' },
    ],
  });
  assert.equal(participants.find((p) => p.id === 'm').phone, '+525577777777');
  for (let i = 0; i < 300; i++) {
    const { assignments } = drawAssignments(participants);
    assertValid(participants, assignments);
    assert.notEqual(assignments.get('m'), 'l');
    assert.notEqual(assignments.get('s'), 'l');
  }
});
