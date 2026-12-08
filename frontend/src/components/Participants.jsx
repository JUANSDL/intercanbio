import { useId, useRef, useState } from 'react';
import { COUNTRIES, formatPhone, normalizePhone, phoneError } from '../lib/phone.js';

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `p${Date.now()}${Math.random().toString(16).slice(2)}`);
const sameName = (a, b) => a.trim().toLocaleLowerCase('es') === b.trim().toLocaleLowerCase('es');

function validate({ name, phone }, participants, defaultCode, ignoreId) {
  const errors = {};
  const cleanName = name.trim().replace(/\s+/g, ' ');
  if (!cleanName) errors.name = 'Escribe el nombre.';
  else if (cleanName.length > 40) errors.name = 'Máximo 40 caracteres.';
  else if (participants.some((p) => p.id !== ignoreId && sameName(p.name, cleanName))) {
    errors.name = 'Ya hay alguien con ese nombre. Agrega una inicial para distinguirlos.';
  }
  const normalized = normalizePhone(phone, defaultCode);
  const phoneMsg = phoneError(normalized);
  if (phoneMsg) errors.phone = phoneMsg;
  return { errors, name: cleanName, phone: normalized };
}

function AddParticipant({ participants, onAdd, defaultCode, setDefaultCode }) {
  const [form, setForm] = useState({ name: '', phone: '' });
  const [errors, setErrors] = useState({});
  const nameRef = useRef(null);
  const ids = useId();

  function submit(e) {
    e.preventDefault();
    const result = validate(form, participants, defaultCode);
    setErrors(result.errors);
    if (Object.keys(result.errors).length) return;
    onAdd({ id: newId(), name: result.name, phone: result.phone, exclusions: [] });
    setForm({ name: '', phone: '' });
    nameRef.current?.focus();
  }

  return (
    <form className="add-form" onSubmit={submit} noValidate>
      <label className="field">
        <span>Nombre</span>
        <input
          ref={nameRef}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="Tía Lupe"
          autoComplete="off"
          maxLength={40}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? `${ids}-name` : undefined}
        />
        {errors.name && <small id={`${ids}-name`} className="field-error">{errors.name}</small>}
      </label>

      <div className="field phone-field">
        <label htmlFor={`${ids}-phone`}>Celular</label>
        <div className="phone-inputs">
          <select
            aria-label="Lada del país"
            value={defaultCode}
            onChange={(e) => setDefaultCode(e.target.value)}
          >
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>{c.label}</option>
            ))}
          </select>
          <input
            id={`${ids}-phone`}
            type="tel"
            inputMode="tel"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="55 1234 5678"
            autoComplete="off"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={`${ids}-phone-help`}
          />
        </div>
        <small id={`${ids}-phone-help`} className={errors.phone ? 'field-error' : undefined}>
          {errors.phone ?? 'Sin lada se usa la del país elegido. Para otro país, escríbelo con +.'}
        </small>
      </div>

      <button type="submit" className="btn btn-secondary">Agregar</button>
    </form>
  );
}

function ParticipantRow({ participant, participants, onUpdate, onRemove, onAddExclusion, onRemoveExclusion, defaultCode }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: participant.name, phone: participant.phone });
  const [errors, setErrors] = useState({});
  const others = participants.filter((p) => p.id !== participant.id);
  const available = others.filter((p) => !participant.exclusions.includes(p.id));
  const byId = new Map(participants.map((p) => [p.id, p]));

  function save(e) {
    e.preventDefault();
    const result = validate(draft, participants, defaultCode, participant.id);
    setErrors(result.errors);
    if (Object.keys(result.errors).length) return;
    onUpdate(participant.id, { name: result.name, phone: result.phone });
    setEditing(false);
  }

  return (
    <li className="person">
      {editing ? (
        <form className="person-edit" onSubmit={save} noValidate>
          <label className="field">
            <span>Nombre</span>
            <input value={draft.name} maxLength={40} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoFocus />
            {errors.name && <small className="field-error">{errors.name}</small>}
          </label>
          <label className="field">
            <span>Celular</span>
            <input type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
            {errors.phone && <small className="field-error">{errors.phone}</small>}
          </label>
          <div className="row">
            <button type="submit" className="btn btn-secondary btn-small">Guardar</button>
            <button
              type="button"
              className="btn btn-quiet btn-small"
              onClick={() => {
                setDraft({ name: participant.name, phone: participant.phone });
                setErrors({});
                setEditing(false);
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="person-head">
          <div>
            <p className="person-name">{participant.name}</p>
            <p className="person-phone">{formatPhone(participant.phone)}</p>
          </div>
          <div className="row">
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setEditing(true)}>Editar</button>
            <button
              type="button"
              className="btn btn-quiet btn-small btn-danger"
              onClick={() => onRemove(participant.id)}
              aria-label={`Quitar a ${participant.name}`}
            >
              Quitar
            </button>
          </div>
        </div>
      )}

      <div className="restrictions">
        <span className="restrictions-label">No le puede tocar:</span>
        {participant.exclusions.length === 0 && <span className="muted">nadie en especial</span>}
        {participant.exclusions.map((id) =>
          byId.has(id) ? (
            <span key={id} className="chip">
              {byId.get(id).name}
              <button
                type="button"
                onClick={() => onRemoveExclusion(participant.id, id)}
                aria-label={`Permitir que a ${participant.name} le toque ${byId.get(id).name}`}
              >
                ×
              </button>
            </span>
          ) : null,
        )}
        {available.length > 0 && (
          <select
            className="chip-select"
            value=""
            onChange={(e) => e.target.value && onAddExclusion(participant.id, e.target.value)}
            aria-label={`Agregar a alguien que no le puede tocar a ${participant.name}`}
          >
            <option value="">+ Agregar…</option>
            {available.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}
      </div>
    </li>
  );
}

export default function Participants({ participants, setParticipants, defaultCode, setDefaultCode }) {
  const [mutual, setMutual] = useState(true);

  const update = (id, changes) => setParticipants((list) => list.map((p) => (p.id === id ? { ...p, ...changes } : p)));

  const remove = (id) =>
    setParticipants((list) =>
      list.filter((p) => p.id !== id).map((p) => ({ ...p, exclusions: p.exclusions.filter((x) => x !== id) })),
    );

  const addExclusion = (ownerId, otherId) =>
    setParticipants((list) =>
      list.map((p) => {
        if (p.id === ownerId && !p.exclusions.includes(otherId)) return { ...p, exclusions: [...p.exclusions, otherId] };
        if (mutual && p.id === otherId && !p.exclusions.includes(ownerId)) return { ...p, exclusions: [...p.exclusions, ownerId] };
        return p;
      }),
    );

  const removeExclusion = (ownerId, otherId) =>
    setParticipants((list) =>
      list.map((p) => (p.id === ownerId ? { ...p, exclusions: p.exclusions.filter((x) => x !== otherId) } : p)),
    );

  const sharedPhones = participants.filter((p, i) => participants.findIndex((q) => q.phone === p.phone) !== i);

  return (
    <>
      <AddParticipant
        participants={participants}
        onAdd={(p) => setParticipants((list) => [...list, p])}
        defaultCode={defaultCode}
        setDefaultCode={setDefaultCode}
      />

      {participants.length === 0 ? (
        <p className="empty">
          Agrega a cada persona con su celular. Hacen falta al menos 3 para que nadie pueda adivinar quién le tocó.
        </p>
      ) : (
        <>
          <div className="list-head">
            <p>
              <strong>{participants.length}</strong> {participants.length === 1 ? 'persona' : 'personas'}
            </p>
            {participants.length > 1 && (
              <label className="check">
                <input type="checkbox" checked={mutual} onChange={(e) => setMutual(e.target.checked)} />
                Restricciones nuevas en ambos sentidos (útil para parejas)
              </label>
            )}
          </div>
          <ul className="people">
            {participants.map((p) => (
              <ParticipantRow
                key={p.id}
                participant={p}
                participants={participants}
                onUpdate={update}
                onRemove={remove}
                onAddExclusion={addExclusion}
                onRemoveExclusion={removeExclusion}
                defaultCode={defaultCode}
              />
            ))}
          </ul>
          {sharedPhones.length > 0 && (
            <p className="note warn">
              {sharedPhones.map((p) => p.name).join(', ')} comparte celular con alguien más: esa persona recibirá ambos mensajes.
            </p>
          )}
        </>
      )}
    </>
  );
}
