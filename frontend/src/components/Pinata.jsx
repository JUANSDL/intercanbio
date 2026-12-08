const PICOS = ['var(--rojo-navidad)', 'var(--dorado)', 'var(--verde-pino)', 'var(--rosa)', 'var(--anil)', 'var(--cempasuchil)', 'var(--morado)'];
const TIRAS = ['var(--rosa)', 'var(--dorado)', 'var(--verde-pino)'];
const C = { x: 100, y: 132 };
const R = 36;
const TIP = 90;

const polar = (r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [C.x + r * Math.cos(a), C.y + r * Math.sin(a)];
};
const pt = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;

/** Piñata de siete picos colgando de un cordón, como en las posadas. */
export default function Pinata() {
  // Ningún pico apunta hacia arriba, para que el cordón llegue a la esfera.
  const angles = PICOS.map((_, i) => -90 + 360 / 14 + (i * 360) / 7);

  return (
    <svg className="pinata" viewBox="0 0 200 250" aria-hidden="true" focusable="false">
      <g className="pinata-swing">
        <line x1="100" y1="0" x2="100" y2={C.y - R + 2} stroke="var(--ink)" strokeWidth="1.5" opacity="0.5" />
        {angles.map((deg, i) => {
          const tip = polar(TIP, deg);
          const left = polar(R - 6, deg - 22);
          const right = polar(R - 6, deg + 22);
          // Franja clara a lo ancho del pico: puntos sobre sus dos lados.
          const along = (from, t) => [from[0] + (tip[0] - from[0]) * t, from[1] + (tip[1] - from[1]) * t];
          const band = [along(left, 0.42), along(right, 0.42), along(right, 0.56), along(left, 0.56)];
          return (
            <g key={deg}>
              {TIRAS.map((color, j) => (
                <line
                  key={color}
                  x1={tip[0]}
                  y1={tip[1]}
                  x2={tip[0] + (j - 1) * 5}
                  y2={tip[1] + 20 + j * 3}
                  stroke={color}
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              ))}
              <polygon points={[left, tip, right].map(pt).join(' ')} fill={PICOS[i]} />
              <polygon points={band.map(pt).join(' ')} fill="var(--paper)" opacity="0.85" />
            </g>
          );
        })}
        <clipPath id="pinata-esfera">
          <circle cx={C.x} cy={C.y} r={R} />
        </clipPath>
        <circle cx={C.x} cy={C.y} r={R} fill="var(--dorado)" />
        <path
          clipPath="url(#pinata-esfera)"
          d={`M${C.x - R},${C.y} ${Array.from({ length: 8 }, (_, i) => `l${(2 * R) / 16},-7 l${(2 * R) / 16},7`).join(' ')}`}
          fill="none"
          stroke="var(--rojo-navidad)"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <circle cx={C.x - 12} cy={C.y - 14} r={6} fill="var(--paper)" opacity="0.35" />
      </g>
    </svg>
  );
}
