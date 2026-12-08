import { createCipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const b64url = (buf) => buf.toString('base64url');

/**
 * Cifra el resultado de UNA persona con una llave nueva (AES-256-GCM).
 * Devuelve "datos.llave": la liga lleva ambas partes después del "#", así que
 * el resultado nunca pasa por el servidor de GitHub Pages ni queda guardado en
 * este servidor; solo quien tiene la liga puede verlo.
 */
export function sealResult(result) {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(result), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return `${b64url(Buffer.concat([iv, encrypted]))}.${b64url(key)}`;
}

/**
 * Registro de ligas: SOLO nombres, ids y cuándo se abrió cada una (nada de
 * resultados). Se guarda en un archivo para que sobreviva a reinicios del servidor.
 */
export function createLinkStore(file = null) {
  let draws = {};
  if (file) {
    try {
      draws = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      draws = {};
    }
  }

  const save = () => {
    if (!file) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(draws, null, 1));
      renameSync(`${file}.tmp`, file);
    } catch (err) {
      console.warn('[ligas] No se pudo guardar el registro:', err.message);
    }
  };

  const findLink = (linkId) => {
    for (const draw of Object.values(draws)) {
      const person = draw.participants.find((p) => p.linkId === linkId);
      if (person) return { draw, person };
    }
    return null;
  };

  return {
    create({ participants, checks, ttlDays }) {
      const now = Date.now();
      const draw = {
        drawId: randomUUID(),
        channel: 'link',
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + ttlDays * 86_400_000).toISOString(),
        checks,
        participants: participants.map((p) => ({
          id: p.id,
          name: p.name,
          deliversTo: p.guardianName ?? null,
          linkId: randomBytes(16).toString('base64url'),
          openedAt: null,
        })),
      };
      draws[draw.drawId] = draw;
      // Tope de sorteos guardados: se descartan los más viejos.
      const ids = Object.keys(draws).sort((x, y) => draws[x].createdAt.localeCompare(draws[y].createdAt));
      for (const old of ids.slice(0, Math.max(0, ids.length - 200))) delete draws[old];
      save();
      return draw;
    },
    get(drawId) {
      const draw = draws[drawId];
      if (draw && Date.parse(draw.expiresAt) <= Date.now()) {
        delete draws[drawId];
        save();
        return null;
      }
      return draw ?? null;
    },
    delete(drawId) {
      const existed = Boolean(draws[drawId]);
      delete draws[drawId];
      if (existed) save();
      return existed;
    },
    /** Marca la liga como abierta. Devuelve cuándo se abrió por primera vez. */
    open(linkId) {
      const found = findLink(linkId);
      if (!found) return null;
      const firstOpen = !found.person.openedAt;
      if (firstOpen) {
        found.person.openedAt = new Date().toISOString();
        save();
        console.log(`[ligas] ${found.person.name} abrió su liga`);
      }
      return { firstOpen, openedAt: found.person.openedAt };
    },
  };
}

/** Vista para quien organiza: estado de cada liga, sin resultados. */
export function linkDrawView(draw, extras = null) {
  const results = draw.participants.map((p) => ({
    id: p.id,
    name: p.name,
    deliversTo: p.deliversTo,
    linkId: p.linkId,
    status: p.openedAt ? 'opened' : 'ready',
    openedAt: p.openedAt,
    // La liga cifrada y el WhatsApp solo se entregan al crear el sorteo; el servidor no los guarda.
    ...(extras?.get(p.id) ?? {}),
  }));
  const opened = results.filter((r) => r.status === 'opened').length;
  return {
    drawId: draw.drawId,
    channel: 'link',
    createdAt: draw.createdAt,
    expiresAt: draw.expiresAt,
    checks: draw.checks,
    summary: { total: results.length, opened, ready: results.length - opened },
    complete: draw.checks.every((c) => c.ok !== false),
    results,
  };
}
