import { buildMessage, smsSegments } from '../lib/message.js';

export default function EventDetails({ event, setEvent, participants }) {
  const set = (key) => (e) => setEvent((prev) => ({ ...prev, [key]: e.target.value }));
  const sampleGiver = participants[0]?.name || 'Lupe';
  const preview = buildMessage({ giverName: sampleGiver, receiverName: '▒▒▒▒▒▒', event });
  const { segments, unicode } = smsSegments(buildMessage({ giverName: sampleGiver, receiverName: 'Guadalupe', event }));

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

      <figure className="sms-preview">
        <figcaption>Así le llegará el SMS a {participants[0]?.name ? sampleGiver : 'cada persona'}</figcaption>
        <p className="bubble">{preview}</p>
        <small className="muted">
          {segments === 1 ? 'Cabe en 1 SMS' : `Se cobra como ${segments} SMS`} por persona
          {unicode ? ' (los acentos reducen el espacio a 70 caracteres por SMS)' : ''}.
        </small>
      </figure>
    </div>
  );
}
