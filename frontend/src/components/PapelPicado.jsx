const COLORS = ['var(--rosa)', 'var(--cempasuchil)', 'var(--anil)', 'var(--verde)', 'var(--morado)'];
const FLAG_W = 76;
const GAP = 10;
const TOP = 8;
const BODY = 66;
const TEETH = 6;

const circle = (cx, cy, r) => `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0`;
const diamond = (cx, cy, r) => `M${cx},${cy - r} L${cx + r},${cy} L${cx},${cy + r} L${cx - r},${cy} Z`;

/** Una banderita: contorno con picos abajo y figuras recortadas (fill-rule evenodd). */
function flagPath(x, variant) {
  const step = FLAG_W / TEETH;
  let outline = `M${x},${TOP} H${x + FLAG_W} V${TOP + BODY}`;
  for (let i = TEETH; i > 0; i--) {
    outline += ` L${x + (i - 0.5) * step},${TOP + BODY + 9} L${x + (i - 1) * step},${TOP + BODY}`;
  }
  outline += ' Z';

  const cx = x + FLAG_W / 2;
  const holes = [];
  if (variant % 2 === 0) {
    holes.push(circle(cx, 34, 9));
    for (const [dx, dy] of [[0, -16], [16, 0], [0, 16], [-16, 0]]) holes.push(circle(cx + dx, 34 + dy, 3));
  } else {
    holes.push(diamond(cx, 34, 12), diamond(cx, 34, 5));
    for (const dx of [-22, 22]) holes.push(circle(cx + dx, 22, 3.5));
  }
  for (const dx of [-24, -8, 8, 24]) holes.push(diamond(cx + dx, 62, 4));
  return `${outline} ${holes.join(' ')}`;
}

export default function PapelPicado({ count = 18 }) {
  const width = count * (FLAG_W + GAP) + GAP;
  return (
    <svg
      className="papel-picado"
      viewBox={`0 0 ${width} 90`}
      preserveAspectRatio="xMidYMin slice"
      aria-hidden="true"
      focusable="false"
    >
      <path d={`M0,6 Q${width / 2},14 ${width},6`} stroke="var(--ink)" strokeWidth="1.5" fill="none" opacity="0.5" />
      {Array.from({ length: count }, (_, i) => {
        const x = GAP + i * (FLAG_W + GAP);
        return (
          <path
            key={i}
            className="flag"
            style={{ '--i': i, transformOrigin: `${x + FLAG_W / 2}px ${TOP}px` }}
            d={flagPath(x, i)}
            fill={COLORS[i % COLORS.length]}
            fillRule="evenodd"
          />
        );
      })}
    </svg>
  );
}
