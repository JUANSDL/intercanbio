import { buildMessage, smsSegments } from '../lib/message.js';

export default function EventDetails({ event, setEvent, participants, channel = 'sms' }) {
  const set = (key) => (e) => setEvent((prev) => ({ ...prev, [key]: e.target.value }));
  const adult = participants.find((p) => !p.guardianId);
  const sampleGiver = adult?.name || 'Lupe';
  const preview = buildMessage({ giverName: sampleGiver, receiverName: '▒▒▒▒▒▒', event });
  const { segments, unicode } = smsSegments(buildMessage({ giverName: sampleGiver, receiverName: 'Guadalupe', event }));
  const child = participants.find((p) => p.guardianId && participants.some((q) => q.id === p.guardianId));
  const childGuardian = child && participants.find((q) => q.id === child.guardianId);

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

      {channel === 'link' ? (
        <p className="muted small">El presupuesto, la fecha y las notas aparecen en la liga de cada quien, debajo del nombre que le tocó.</p>
      ) : (
      <figure className="sms-preview">
        <figcaption>Así le llegará el SMS a {adult ? sampleGiver : 'cada persona'}</figcaption>
        <p className="bubble">{preview}</p>
        {child && (
          <>
            <figcaption>
              Y así le llegará a {childGuardian.name} el de {child.name}
            </figcaption>
            <p className="bubble">
              {buildMessage({ giverName: child.name, receiverName: '▒▒▒▒▒▒', event, guardianName: childGuardian.name })}
            </p>
          </>
        )}
        <small className="muted">
          {segments === 1 ? 'Cabe en 1 SMS' : `Se cobra como ${segments} SMS`} por persona
          {unicode ? ' (los acentos reducen el espacio a 70 caracteres por SMS)' : ''}.
        </small>
      </figure>
      )}
    </div>
  );
}
