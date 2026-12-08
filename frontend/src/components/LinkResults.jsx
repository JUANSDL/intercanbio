import { useState } from 'react';
import Checklist from './Checklist.jsx';
import { buildRevealUrl, whatsappText, whatsappUrl } from '../lib/reveal.js';

const dateTime = (iso) =>
  new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

function Progress({ label, value, total, tone }) {
  return (
    <div className={`progress is-${tone}`}>
      <div className="progress-text">
        <span>{label}</span>
        <strong>
          {value} de {total}
        </strong>
      </div>
      <div className="progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={value}>
        <span className="progress-fill" style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

/** Lista de ligas privadas para mandar por WhatsApp. Nunca muestra a quién le tocó quién. */
export default function LinkResults({ draw, apiUrl, busy, onMarkSent, onRefresh, onFinish }) {
  const [copied, setCopied] = useState(null);
  const total = draw.summary.total;
  const sent = draw.results.filter((r) => r.sentAt).length;
  const hasLinks = draw.results.every((r) => r.sealed);

  const linkFor = (r) => buildRevealUrl({ linkId: r.linkId, sealed: r.sealed, apiUrl });
  const textFor = (r) => whatsappText({ name: r.name, deliversTo: r.deliversTo, url: linkFor(r) });

  async function copy(r) {
    try {
      await navigator.clipboard.writeText(textFor(r));
      setCopied(r.id);
      onMarkSent(r.id);
    } catch {
      window.prompt('Copia el mensaje:', textFor(r));
    }
  }

  return (
    <div className="results">
      <div className={`verdict ${draw.complete ? 'is-ok' : 'is-error'}`} role="status">
        <p className="verdict-title">
          ¡Sorteo listo! Los {total} integrantes fueron sorteados sin duplicados y cada quien tiene su liga privada.
        </p>
        <p>
          Cada integrante regala exactamente una vez y recibe exactamente un regalo, nadie se tocó a sí mismo y se
          respetaron todas las restricciones. Ahora manda a cada quien su liga por WhatsApp.
        </p>
        <Checklist checks={draw.checks} />
      </div>

      <p className="note warn">
        No abras las ligas tú: verías el resultado de esa persona. Si alguien abre una liga antes que su dueño, al dueño le
        aparece un aviso con la fecha en que se abrió.
      </p>

      <div className="progress-group">
        <Progress label="Enviadas" value={sent} total={total} tone="sent" />
        <Progress label="Ya vieron su resultado" value={draw.summary.opened} total={total} tone="opened" />
      </div>

      <ul className="status-list">
        {draw.results.map((r, i) => (
          <li key={r.id} style={{ '--i': i }}>
            <div className="status-line">
              <span
                key={r.status === 'opened' ? 'opened' : r.sentAt ? 'sent' : 'idle'}
                className={`dot ${r.status === 'opened' ? 'is-ok' : r.sentAt ? 'is-sent' : 'is-idle'}`}
                aria-hidden="true"
              />
              <span className="status-name">
                {r.name}
                {r.deliversTo && <span className="status-via">al WhatsApp de {r.deliversTo}</span>}
              </span>
              <span className="status-text">
                {r.status === 'opened'
                  ? `Ya la abrió (${dateTime(r.openedAt)})`
                  : r.sentAt
                    ? 'Enviada, sin abrir'
                    : 'Falta enviarla'}
              </span>
            </div>
            {hasLinks && (
              <div className="link-actions">
                <a
                  className="btn btn-whatsapp btn-small"
                  href={whatsappUrl(r.whatsapp, textFor(r))}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => onMarkSent(r.id)}
                >
                  {r.sentAt ? 'Mandar otra vez por WhatsApp' : 'Mandar por WhatsApp'}
                </a>
                <button type="button" className="btn btn-quiet btn-small" onClick={() => copy(r)}>
                  {copied === r.id ? 'Mensaje copiado' : 'Copiar mensaje'}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <p className="muted">
        Las ligas funcionan aunque el servidor esté apagado. Solo para ver quién ya abrió la suya hace falta que esté
        encendido. El registro se guarda hasta el {new Date(draw.expiresAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}.
      </p>

      <div className="row">
        <button type="button" className="btn btn-quiet" onClick={onRefresh} disabled={Boolean(busy)}>
          {busy === 'refresh' ? 'Actualizando…' : 'Ver quién ya la abrió'}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onFinish} disabled={Boolean(busy)}>
          Terminar y borrar de esta página
        </button>
      </div>
    </div>
  );
}
