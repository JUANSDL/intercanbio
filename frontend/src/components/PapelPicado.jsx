const COLORS = ['var(--rojo-navidad)', 'var(--verde-pino)', 'var(--dorado)', 'var(--rosa)', 'var(--anil)'];
const FLAG_W = 76;
const FLAG_H = 90;
const GAP = 10;
const TOP = 8;
const BODY = 66;
const TEETH = 6;
const CX = FLAG_W / 2;
const CY = 34;

/** Contorno de una banderita con picos abajo, en coordenadas locales (x = 0). */
function outline() {
  const step = FLAG_W / TEETH;
  let d = `M0,${TOP} H${FLAG_W} V${TOP + BODY}`;
  for (let i = TEETH; i > 0; i--) {
    d += ` L${(i - 0.5) * step},${TOP + BODY + 9} L${(i - 1) * step},${TOP + BODY}`;
  }
  return `${d} Z`;
}

function starPoints(cx, cy, outer, inner, tips) {
  const points = [];
  for (let i = 0; i < tips * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / tips;
    points.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return points.join(' ');
}

// Figuras que se recortan del papel: en negro lo que se quita, en blanco lo que queda.
const MOTIFS = {
  estrella: (
    <>
      <polygon points={starPoints(CX, CY, 16, 6.5, 5)} />
      {[-22, 22].map((dx) => (
        <circle key={dx} cx={CX + dx} cy={20} r={2.5} />
      ))}
    </>
  ),
  nochebuena: (
    <>
      {Array.from({ length: 6 }, (_, i) => (
        <ellipse key={i} cx={CX} cy={CY - 9} rx={4} ry={9} transform={`rotate(${i * 60} ${CX} ${CY})`} />
      ))}
      <circle cx={CX} cy={CY} r={3} fill="white" />
    </>
  ),
  arbol: (
    <>
      <polygon points={`${CX},15 ${CX + 11},29 ${CX + 6},29 ${CX + 15},44 ${CX - 15},44 ${CX - 6},29 ${CX - 11},29`} />
      <rect x={CX - 3} y={44} width={6} height={6} />
    </>
  ),
  campana: (
    <>
      <path d={`M${CX},16 c-8,0 -11,7 -11,14 v7 l-5,7 h32 l-5,-7 v-7 c0,-7 -3,-14 -11,-14 z`} />
      <circle cx={CX} cy={48} r={3} />
    </>
  ),
};
const ORDER = ['estrella', 'nochebuena', 'arbol', 'campana'];

export default function PapelPicado({ count = 18 }) {
  const width = count * (FLAG_W + GAP) + GAP;
  const d = outline();
  return (
    <svg
      className="papel-picado"
      viewBox={`0 0 ${width} 90`}
      preserveAspectRatio="xMidYMin slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {Object.entries(MOTIFS).map(([name, shape]) => (
          <mask key={name} id={`picado-${name}`} maskUnits="userSpaceOnUse" x="0" y="0" width={FLAG_W} height={FLAG_H}>
            <rect width={FLAG_W} height={FLAG_H} fill="white" />
            <g fill="black">
              {shape}
              {[-24, -8, 8, 24].map((dx) => (
                <polygon key={dx} points={`${CX + dx},58 ${CX + dx + 4},62 ${CX + dx},66 ${CX + dx - 4},62`} />
              ))}
            </g>
          </mask>
        ))}
      </defs>
      <path d={`M0,6 Q${width / 2},14 ${width},6`} stroke="var(--ink)" strokeWidth="1.5" fill="none" opacity="0.5" />
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(${GAP + i * (FLAG_W + GAP)} 0)`}>
          <path
            className="flag"
            style={{ '--i': i }}
            d={d}
            fill={COLORS[i % COLORS.length]}
            mask={`url(#picado-${ORDER[i % ORDER.length]})`}
          />
        </g>
      ))}
    </svg>
  );
}
