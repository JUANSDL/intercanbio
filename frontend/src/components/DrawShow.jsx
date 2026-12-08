import Confetti from './Confetti.jsx';

const MAX_CARDS = 8;

/**
 * Animación del sorteo: las tarjetas con los nombres se revuelven y, al terminar,
 * se abren en abanico y se voltean "selladas". No muestra ningún resultado.
 */
export default function DrawShow({ phase, names }) {
  const cards = names.slice(0, MAX_CARDS);
  const n = cards.length;
  const done = phase === 'done';

  return (
    <div className={`draw-show is-${phase}`} role="status" aria-live="assertive">
      <div className="draw-show-panel">
        {done && <Confetti count={44} />}
        <div className="deck" style={{ '--n': n }}>
          {cards.map((name, i) => (
            <div key={`${name}-${i}`} className="deck-card" style={{ '--i': i, '--dir': i % 2 ? -1 : 1 }}>
              <div className="deck-card-inner">
                <span className="deck-face deck-front">{name}</span>
                <span className="deck-face deck-back" />
              </div>
            </div>
          ))}
        </div>
        <p className="draw-show-title">
          {done ? `¡Listo! ${names.length} ligas selladas` : 'Revolviendo los nombres…'}
        </p>
        <p className="draw-show-sub">
          {done ? 'Cada quien solo podrá ver la suya.' : 'Nadie, ni siquiera tú, verá quién le tocó a quién.'}
        </p>
      </div>
    </div>
  );
}
