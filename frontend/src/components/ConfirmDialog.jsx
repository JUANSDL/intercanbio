import { useEffect, useRef } from 'react';
import { formatPhone } from '../lib/phone.js';

export default function ConfirmDialog({ open, participants, hasPreviousDraw, smsMode, channel = 'sms', onConfirm, onCancel }) {
  const links = channel === 'link';
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className="dialog" onCancel={onCancel} aria-labelledby="confirm-title">
      <h2 id="confirm-title">{links ? `¿Sortear y crear ${participants.length} ligas?` : `¿Sortear y enviar ${participants.length} SMS?`}</h2>
      <p>
        {links
          ? 'Cada persona tendrá su liga privada para mandársela por WhatsApp. Nadie verá los resultados en esta página, ni siquiera tú.'
          : 'Cada persona recibirá un mensaje con el nombre de quien le tocó. Nadie verá los resultados en esta página, ni siquiera tú, así que revisa bien los números.'}
      </p>
      {!links && smsMode === 'mock' && <p className="note warn">El servidor está en modo simulación: no se enviarán SMS reales.</p>}
      {hasPreviousDraw && (
        <p className="note warn">
          Ya hiciste un sorteo antes. Si sorteas de nuevo, todos {links ? 'necesitarán una liga nueva' : 'recibirán un mensaje nuevo'} con otra
          persona: avisa a la familia que solo vale el último.
        </p>
      )}
      <ul className="confirm-list">
        {participants.map((p) => (
          <li key={p.id}>
            <span>{p.name}</span>
            <span className="muted">
              {p.guardianId
                ? `al ${links ? 'WhatsApp' : 'celular'} de ${participants.find((q) => q.id === p.guardianId)?.name ?? '?'}`
                : formatPhone(p.phone)}
            </span>
          </li>
        ))}
      </ul>
      <div className="row row-end">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancelar</button>
        <button type="button" className="btn btn-primary" onClick={onConfirm} autoFocus>
          {links ? `Sortear y crear ${participants.length} ligas` : `Sortear y enviar ${participants.length} SMS`}
        </button>
      </div>
    </dialog>
  );
}
