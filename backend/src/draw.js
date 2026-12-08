import { randomInt } from 'node:crypto';

export const MAX_SHUFFLE_ATTEMPTS = 1000;

export class DrawError extends Error {
  constructor(message, code = 'DRAW_IMPOSSIBLE') {
    super(message);
    this.name = 'DrawError';
    this.code = code;
    this.status = 422;
  }
}

/** Fisher-Yates en el sitio, con aleatoriedad criptográfica. */
function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Para cada participante, el conjunto de personas a las que sí puede regalarle:
 * todos menos él mismo y menos sus restricciones.
 */
function buildAllowed(participants) {
  const ids = participants.map((p) => p.id);
  const allowed = new Map();
  for (const p of participants) {
    const excluded = new Set(p.exclusions);
    allowed.set(p.id, new Set(ids.filter((id) => id !== p.id && !excluded.has(id))));
  }
  return allowed;
}

/** Errores evidentes, con el nombre de la persona afectada para que sean fáciles de corregir. */
function precheck(participants, allowed) {
  if (participants.length < 3) {
    throw new DrawError('Se necesitan al menos 3 participantes para que el sorteo sea secreto.', 'TOO_FEW');
  }
  for (const p of participants) {
    if (allowed.get(p.id).size === 0) {
      throw new DrawError(
        `${p.name} no tiene a nadie a quien regalarle con las restricciones actuales. Quita alguna de sus restricciones.`,
      );
    }
  }
  for (const receiver of participants) {
    const someoneCanGive = participants.some((g) => allowed.get(g.id).has(receiver.id));
    if (!someoneCanGive) {
      throw new DrawError(
        `Nadie puede regalarle a ${receiver.name} con las restricciones actuales. Quita alguna restricción que lo incluya.`,
      );
    }
  }
}

/**
 * Emparejamiento bipartito (Kuhn) con el orden barajado. Sirve para dos cosas:
 * comprobar si el sorteo es posible y, si lo es pero las restricciones son tan
 * estrictas que la mezcla aleatoria no da con una combinación, encontrar una.
 */
function randomizedMatching(ids, allowed) {
  const giverOfReceiver = new Map();
  const options = new Map(ids.map((g) => [g, shuffle([...allowed.get(g)])]));

  const assign = (giver, visited) => {
    for (const receiver of options.get(giver)) {
      if (visited.has(receiver)) continue;
      visited.add(receiver);
      const current = giverOfReceiver.get(receiver);
      if (current === undefined || assign(current, visited)) {
        giverOfReceiver.set(receiver, giver);
        return true;
      }
    }
    return false;
  };

  for (const giver of shuffle([...ids])) {
    if (!assign(giver, new Set())) return null;
  }
  return new Map([...giverOfReceiver].map(([receiver, giver]) => [giver, receiver]));
}

/**
 * Revisión independiente del resultado, antes de enviar nada. No confía en el
 * algoritmo: vuelve a comprobar cada regla desde cero. Devuelve la lista de
 * comprobaciones (sin revelar ninguna asignación).
 */
export function verifyAssignments(participants, assignments) {
  const ids = new Set(participants.map((p) => p.id));
  const givers = [...assignments.keys()];
  const receivers = [...assignments.values()];
  const n = participants.length;

  const everyoneGives = givers.length === n && participants.every((p) => assignments.has(p.id));
  const receiversKnown = receivers.every((r) => ids.has(r));
  const everyoneReceives = new Set(receivers).size === n && receiversKnown;
  const nobodySelf = participants.every((p) => assignments.get(p.id) !== p.id);
  const restrictionsOk = participants.every((p) => !p.exclusions.includes(assignments.get(p.id)));

  return [
    { id: 'regalan', ok: everyoneGives, label: `Los ${n} integrantes tienen a quién regalarle, una sola vez cada uno` },
    { id: 'reciben', ok: everyoneReceives, label: 'Cada integrante recibe exactamente un regalo, sin duplicados' },
    { id: 'propio', ok: nobodySelf, label: 'A nadie le tocó regalarse a sí mismo' },
    { id: 'restricciones', ok: restrictionsOk, label: 'Se respetan todas las restricciones' },
  ];
}

/**
 * Sortea quién le regala a quién.
 *
 * @param {{id: string, name: string, exclusions: string[]}[]} participants
 * @returns {{ assignments: Map<string, string>, method: 'shuffle' | 'matching' }}
 *   assignments: id de quien regala -> id de quien recibe. NUNCA se debe registrar
 *   ni enviar al cliente.
 */
export function drawAssignments(participants, { maxAttempts = MAX_SHUFFLE_ATTEMPTS } = {}) {
  const allowed = buildAllowed(participants);
  precheck(participants, allowed);

  const givers = participants.map((p) => p.id);

  // 1) Mezcla Fisher-Yates y se reintenta hasta que la combinación sea válida.
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const receivers = shuffle([...givers]);
    if (givers.every((giver, i) => allowed.get(giver).has(receivers[i]))) {
      return {
        assignments: new Map(givers.map((giver, i) => [giver, receivers[i]])),
        method: 'shuffle',
      };
    }
  }

  // 2) Tras 1000 intentos: o es imposible, o las restricciones son muy estrictas.
  const matching = randomizedMatching(givers, allowed);
  if (!matching) {
    throw new DrawError(
      `No hay ninguna combinación posible con estas restricciones (se probaron ${maxAttempts} mezclas y una búsqueda completa). Quita algunas restricciones e inténtalo de nuevo.`,
    );
  }
  return { assignments: matching, method: 'matching' };
}
