/**
 * Ligas privadas: https://…/intercanbio/#ver=<linkId>.<datos>.<llave>&api=<servidor>
 * Todo va después del "#", así que el navegador nunca lo manda a GitHub Pages:
 * el resultado se descifra aquí mismo, en el teléfono de quien abre la liga.
 */

const PREFIX = '#ver=';

export const isRevealLink = (hash = window.location.hash) => hash.startsWith(PREFIX);

export function buildRevealUrl({ linkId, sealed, apiUrl }) {
  const page = `${window.location.origin}${window.location.pathname}`;
  const api = apiUrl ? `&api=${encodeURIComponent(apiUrl)}` : '';
  return `${page}${PREFIX}${linkId}.${sealed}${api}`;
}

export function parseRevealHash(hash = window.location.hash) {
  if (!isRevealLink(hash)) return null;
  const [token, ...rest] = hash.slice(PREFIX.length).split('&');
  const [linkId, data, key] = token.split('.');
  if (!linkId || !data || !key) return null;
  const params = new URLSearchParams(rest.join('&'));
  return { linkId, data, key, apiUrl: params.get('api') || null };
}

const fromB64url = (text) => {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

/** Descifra el resultado (AES-256-GCM: 12 bytes de IV + datos + etiqueta). */
export async function unsealResult({ data, key }) {
  const bytes = fromB64url(data);
  const cryptoKey = await crypto.subtle.importKey('raw', fromB64url(key), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, cryptoKey, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

/** Mensaje de WhatsApp que acompaña a la liga (no dice a quién le tocó). */
export function whatsappText({ name, deliversTo, url }) {
  const intro = deliversTo
    ? `¡Hola ${deliversTo}! Esta liga es para ${name}: ya se realizó el sorteo del intercambio familiar. Ábranla juntos para ver a quién le toca regalarle a ${name}`
    : `¡Hola ${name}! Ya se realizó el sorteo del intercambio familiar. Abre tu liga para ver a quién te toca regalarle (solo tú debes abrirla)`;
  return `${intro}:\n${url}`;
}

export const whatsappUrl = (phone, text) => `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
