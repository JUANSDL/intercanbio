import { useState } from 'react';
import { normalizePhone, phoneError } from '../lib/phone.js';

const STATUS = {
  delivered: { label: 'Entregado', className: 'is-ok' },
  sent: { label: 'Enviado', className: 'is-ok' },
  pending: { label: 'Pendiente', className: 'is-idle' },
  failed: { label: 'No se envió', className: 'is-error' },
};

const dateTime = (iso) =>
  new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

export default function Results({ draw, defaultCode, busy, onRetry, onRefresh, onFinish, expired }) {
  const [phones, setPhones] = useState({});
  const [phoneErrors, setPhoneErrors] = useState({});
  const failed = draw.results.filter((r) => r.status === 'failed' || r.status === 'pending');
  const ok = draw.summary.sent + draw.summary.delivered;

  function retry() {
    const corrected = {};
    const errors = {};
    for (const r of failed) {
      const raw = phones[r.id];
      if (!raw?.trim()) continue;
      const phone = normalizePhone(raw, defaultCode);
      const msg = phoneError(phone);
      if (msg) errors[r.id] = msg;
      else corrected[r.id] = phone;
    }
    setPhoneErrors(errors);
    if (Object.keys(errors).length) return;
    onRetry(corrected);
    setPhones({});
  }

  return (
    <div className="results">
      <p className="results-summary">
        {failed.length === 0
          ? `Listo: los ${draw.summary.total} mensajes salieron.`
          : `${ok} de ${draw.summary.total} mensajes salieron. ${failed.length === 1 ? 'Falta 1' : `Faltan ${failed.length}`}.`}
      </p>
      <p className="muted">
        "Enviado" significa que Twilio aceptó el mensaje. Usa "Comprobar entrega" un par de minutos después para saber si
        llegó al celular.
      </p>

      <ul className="status-list">
        {draw.results.map((r) => {
          const status = STATUS[r.status] ?? STATUS.pending;
          const canFix = r.status === 'failed' || r.status === 'pending';
          return (
            <li key={r.id}>
              <div className="status-line">
                <span className={`dot ${status.className}`} aria-hidden="true" />
                <span className="status-name">{r.name}</span>
                <span className="status-text">
                  {r.status === 'failed' ? `Error al enviar: ${r.error ?? 'sin detalle'}` : `${status.label} correctamente`}
                </span>
              </div>
              {canFix && !expired && (
                <label className="field fix-phone">
                  <span>Corregir celular de {r.name} (opcional, ahora {r.phone})</span>
                  <input
                    type="tel"
                    value={phones[r.id] ?? ''}
                    placeholder="Número nuevo, p. ej. 55 1234 5678"
                    onChange={(e) => setPhones({ ...phones, [r.id]: e.target.value })}
                  />
                  {phoneErrors[r.id] && <small className="field-error">{phoneErrors[r.id]}</small>}
                </label>
              )}
            </li>
          );
        })}
      </ul>

      {expired ? (
        <p className="note error">
          Este sorteo ya no está en el servidor, así que no se puede reenviar. Si alguien no recibió su mensaje, tendrán que
          sortear de nuevo.
        </p>
      ) : (
        <p className="muted">Puedes reintentar los envíos hasta el {dateTime(draw.expiresAt)} o hasta que el servidor se reinicie.</p>
      )}

      <div className="row">
        {failed.length > 0 && !expired && (
          <button type="button" className="btn btn-primary" onClick={retry} disabled={Boolean(busy)}>
            {busy === 'retry' ? 'Reenviando…' : `Reintentar ${failed.length === 1 ? 'el envío fallido' : `los ${failed.length} envíos fallidos`}`}
          </button>
        )}
        {!expired && (
          <button type="button" className="btn btn-quiet" onClick={onRefresh} disabled={Boolean(busy)}>
            {busy === 'refresh' ? 'Comprobando…' : 'Comprobar entrega'}
          </button>
        )}
        <button type="button" className="btn btn-quiet" onClick={onFinish} disabled={Boolean(busy)}>
          {expired ? 'Ocultar' : 'Terminar y borrar del servidor'}
        </button>
      </div>
    </div>
  );
}
