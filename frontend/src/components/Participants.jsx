import { useId, useRef, useState } from 'react';
import { COUNTRIES, formatPhone, normalizePhone, phoneError } from '../lib/phone.js';

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `p${Date.now()}${Math.random().toString(16).slice(2)}`);
const sameName = (a, b) => a.trim().toLocaleLowerCase('es') === b.trim().toLocaleLowerCase('es');

/** Quién puede recibir los mensajes de alguien sin celular: integrantes con celular propio. */
const guardianCandidates = (participants, selfId) => participants.filter((p) => p.id !== selfId && !p.guardianId);

function validate({ name, phone, noPhone, guardianId }, participants, defaultCode, ignoreId) {
  const errors = {};
  const cleanName = name.trim().replace(/\s+/g, ' ');
  if (!cleanName) errors.name = 'Escribe el nombre.';
  else if (cleanName.length > 40) errors.name = 'Máximo 40 caracteres.';
  else if (participants.some((p) => p.id !== ignoreId && sameName(p.name, cleanName))) {
    errors.name = 'Ya hay alguien con ese nombre. Agrega una inicial para distinguirlos.';
  }

  if (noPhone) {
    const guardian = participants.find((p) => p.id === guardianId);
    const dependents = participants.filter((p) => ignoreId && p.guardianId === ignoreId);
    if (dependents.length) {
      errors.phone = `Necesita celular: recibe los mensajes de ${dependents.map((p) => p.name).join(', ')}.`;
    } else if (!guardian || guardian.id === ignoreId || guardian.guardianId) {
      errors.phone = 'Elige quién recibirá su mensaje.';
    }
    return { errors, name: cleanName, phone: '', guardianId: guardian?.id ?? null };
  }

  const normalized = normalizePhone(phone, defaultCode);
  const phoneMsg = phoneError(normalized);
  const owner = participants.find((p) => p.id !== ignoreId && !p.guardianId && p.phone === normalized);
  if (phoneMsg) errors.phone = phoneMsg;
  else if (owner) {
    errors.phone = `Ese celular ya es de ${owner.name}. Si es de un niño sin celular, marca "No tiene celular" y elige a ${owner.name}.`;
  }
  return { errors, name: cleanName, phone: normalized, guardianId: null };
}

/** Campo de celular, o "no tiene celular: su mensaje le llega a…". */
function PhoneOrGuardian({ value, onChange, candidates, error, defaultCode, setDefaultCode, ids }) {
  return (
    <div className="field phone-field">
      <label htmlFor={`${ids}-phone`}>{value.noPhone ? 'Su mensaje le llega a' : 'Celular'}</label>
      {value.noPhone ? (
        <select
          id={`${ids}-phone`}
          value={value.guardianId ?? ''}
          onChange={(e) => onChange({ ...value, guardianId: e.target.value || null })}
          aria-invalid={Boolean(error)}
          aria-describedby={`${ids}-phone-help`}
        >
          <option value="">Elige a quién…</option>
          {candidates.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      ) : (
        <div className="phone-inputs">
          {setDefaultCode && (
            <select aria-label="Lada del país" value={defaultCode} onChange={(e) => setDefaultCode(e.target.value)}>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </select>
          )}
          <input
            id={`${ids}-phone`}
            type="tel"
            inputMode="tel"
            value={value.phone}
            onChange={(e) => onChange({ ...value, phone: e.target.value })}
            placeholder="55 1234 5678"
            autoComplete="off"
            aria-invalid={Boolean(error)}
            aria-describedby={`${ids}-phone-help`}
          />
        </div>
      )}
      <small id={`${ids}-phone-help`} className={error ? 'field-error' : undefined}>
        {error ??
          (value.noPhone
            ? candidates.length
              ? 'Esa persona verá a quién le toca regalarle. Para no arruinarle su sorpresa, nunca le tocará regalarle a ella.'
              : 'Primero agrega a quien recibirá su mensaje (con su celular).'
            : 'Sin lada se usa la del país elegido. Para otro país, escríbelo con +.')}
      </small>
      <label className="check check-small">
        <input
          type="checkbox"
          checked={value.noPhone}
          onChange={(e) => onChange({ ...value, noPhone: e.target.checked })}
        />
        No tiene celular (p. ej. un niño)
      </label>
    </div>
  );
}

const EMPTY_FORM = { name: '', phone: '', noPhone: false, guardianId: null };

function AddParticipant({ participants, onAdd, defaultCode, setDefaultCode }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const nameRef = useRef(null);
  const ids = useId();

  function submit(e) {
    e.preventDefault();
    const result = validate(form, participants, defaultCode);
    setErrors(result.errors);
    if (Object.keys(result.errors).length) return;
    onAdd({ id: newId(), name: result.name, phone: result.phone, guardianId: result.guardianId, exclusions: [] });
    setForm(EMPTY_FORM);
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

      <PhoneOrGuardian
        value={form}
        onChange={setForm}
        candidates={guardianCandidates(participants)}
        error={errors.phone}
        defaultCode={defaultCode}
        setDefaultCode={setDefaultCode}
        ids={ids}
      />

      <button type="submit" className="btn btn-secondary">Agregar</button>
    </form>
  );
}

function ParticipantRow({ participant, participants, onUpdate, onRemove, onAddExclusion, onRemoveExclusion, defaultCode }) {
  const initialDraft = () => ({
    name: participant.name,
    phone: participant.phone ?? '',
    noPhone: Boolean(participant.guardianId),
    guardianId: participant.guardianId ?? null,
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initialDraft);
  const [errors, setErrors] = useState({});
  const ids = useId();
  const byId = new Map(participants.map((p) => [p.id, p]));
  const guardian = participant.guardianId ? byId.get(participant.guardianId) : null;
  const dependents = participants.filter((p) => p.guardianId === participant.id);
  const available = participants.filter(
    (p) => p.id !== participant.id && p.id !== participant.guardianId && !participant.exclusions.includes(p.id),
  );

  function save(e) {
    e.preventDefault();
    const result = validate(draft, participants, defaultCode, participant.id);
    setErrors(result.errors);
    if (Object.keys(result.errors).length) return;
    onUpdate(participant.id, { name: result.name, phone: result.phone, guardianId: result.guardianId });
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
          <PhoneOrGuardian
            value={draft}
            onChange={setDraft}
            candidates={guardianCandidates(participants, participant.id)}
            error={errors.phone}
            defaultCode={defaultCode}
            ids={ids}
          />
          <div className="row">
            <button type="submit" className="btn btn-secondary btn-small">Guardar</button>
            <button
              type="button"
              className="btn btn-quiet btn-small"
              onClick={() => {
                setDraft(initialDraft());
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
            {participant.guardianId ? (
              <p className={guardian ? 'person-phone' : 'person-phone field-error'}>
                {guardian ? `Sin celular: su mensaje le llega a ${guardian.name}` : 'Sin celular: elige quién recibirá su mensaje'}
              </p>
            ) : (
              <p className="person-phone">
                {participant.phone ? formatPhone(participant.phone) : 'Falta el celular'}
                {dependents.length > 0 && `, también recibe el de ${dependents.map((p) => p.name).join(' y ')}`}
              </p>
            )}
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
        {guardian && (
          <span className="chip chip-fixed" title="Automática: esa persona recibe su mensaje">
            {guardian.name} (recibe su mensaje)
          </span>
        )}
        {participant.exclusions.length === 0 && !guardian && <span className="muted">nadie en especial</span>}
        {participant.exclusions.map((id) =>
          byId.has(id) && id !== participant.guardianId ? (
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

  const remove = (id) => {
    const person = participants.find((p) => p.id === id);
    const dependents = participants.filter((p) => p.guardianId === id);
    if (
      dependents.length &&
      !window.confirm(
        `${person.name} recibe el mensaje de ${dependents.map((p) => p.name).join(' y ')}. Si la quitas, tendrás que elegir a otra persona para ${dependents.length === 1 ? 'ese mensaje' : 'esos mensajes'}. ¿Quitarla?`,
      )
    ) {
      return;
    }
    setParticipants((list) =>
      list
        .filter((p) => p.id !== id)
        .map((p) => ({
          ...p,
          exclusions: p.exclusions.filter((x) => x !== id),
          guardianId: p.guardianId === id ? '' : p.guardianId,
        })),
    );
  };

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
        </>
      )}
    </>
  );
}
