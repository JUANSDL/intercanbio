import { formatDate } from '../lib/message.js';
import Gift from './Gift.jsx';

export default function EventDetails({ event, setEvent, participants }) {
  const set = (key) => (e) => setEvent((prev) => ({ ...prev, [key]: e.target.value }));
  const sample = participants.find((p) => !p.guardianId)?.name || 'Lupe';

  return (
    <div className="event">
      <div className="event-fields">
        <label className="field">
          <span>Presupuesto sugerido</span>
          <input value={event.budget} onChange={set('budget')} placeholder="$500 MXN" maxLength={40} />
        </label>
        <label className="field">
          <span>Fecha del intercambio</span>
          <input type="date" value={event.date} onChange={set('date')} />
        </label>
        <label className="field field-wide">
          <span>Notas o reglas</span>
          <textarea
            value={event.notes}
            onChange={set('notes')}
            rows={3}
            maxLength={300}
            placeholder="Nos vemos en casa de la abuela a las 8. Envuelto y con tarjeta."
          />
          <small>{event.notes.length}/300</small>
        </label>
      </div>

      <figure className="link-preview">
        <figcaption>Así verá {sample} su liga después de abrir el regalo</figcaption>
        <div className="link-preview-phone">
          <Gift size={56} />
          <p className="link-preview-lead">{sample}, te tocó regalarle a</p>
          <p className="link-preview-name">
            <span aria-hidden="true">▒▒▒▒▒▒</span>
            <span className="visually-hidden">(nombre oculto)</span>
          </p>
          {(event.budget || event.date || event.notes) && (
            <dl className="link-preview-details">
              {event.budget && (
                <div>
                  <dt>Presupuesto</dt>
                  <dd>{event.budget}</dd>
                </div>
              )}
              {event.date && (
                <div>
                  <dt>Fecha</dt>
                  <dd>{formatDate(event.date)}</dd>
                </div>
              )}
              {event.notes && (
                <div>
                  <dt>Notas</dt>
                  <dd>{event.notes}</dd>
                </div>
              )}
            </dl>
          )}
        </div>
      </figure>
    </div>
  );
}
