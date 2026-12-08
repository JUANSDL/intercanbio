import { useState } from 'react';

const COLORS = ['var(--rojo-navidad)', 'var(--dorado)', 'var(--verde-pino)', 'var(--rosa)', 'var(--anil)', 'var(--cempasuchil)'];
const SHAPES = ['strip', 'square', 'dot'];
const rand = (min, max) => min + Math.random() * (max - min);

/** Ráfaga de confeti que sale hacia arriba desde su contenedor y cae. Decorativa. */
export default function Confetti({ count = 56 }) {
  const [pieces] = useState(() =>
    Array.from({ length: count }, (_, i) => ({
      id: i,
      color: COLORS[i % COLORS.length],
      shape: SHAPES[i % SHAPES.length],
      style: {
        '--x': `${rand(-170, 170).toFixed(0)}px`,
        '--y': `${rand(-300, -110).toFixed(0)}px`,
        '--fall': `${rand(260, 520).toFixed(0)}px`,
        '--r': `${rand(-900, 900).toFixed(0)}deg`,
        '--d': `${rand(0, 0.18).toFixed(2)}s`,
        '--t': `${rand(1.7, 2.8).toFixed(2)}s`,
      },
    })),
  );

  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p) => (
        <span key={p.id} className={`confetti-piece is-${p.shape}`} style={{ ...p.style, background: p.color }} />
      ))}
    </div>
  );
}
