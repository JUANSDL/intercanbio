const ICON = { true: '✓', false: '✗', null: '!' };
const STATE = { true: 'is-ok', false: 'is-error', null: 'is-warn' };

/** Lista de comprobaciones del servidor: ✓ superada, ✗ bloquea el sorteo, ! solo aviso. Aparecen una por una. */
export default function Checklist({ checks }) {
  if (!checks?.length) return null;
  return (
    <ul className="checklist">
      {checks.map((c, i) => (
        <li key={c.id} className={STATE[String(c.ok)]} style={{ '--i': i }}>
          <span className="check-icon" aria-hidden="true">{ICON[String(c.ok)]}</span>
          <span>
            <span className="visually-hidden">{c.ok === true ? 'Correcto: ' : c.ok === false ? 'Problema: ' : 'Aviso: '}</span>
            {c.label}
            {c.detail && <span className="check-detail">{c.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
