/**
 * Caja de regalo con moño. state: 'static' (quieta), 'idle' (se mueve sola de vez
 * en cuando, invitando a abrirla) u 'opening' (se sacude y sale volando la tapa).
 */
export default function Gift({ size = 180, state = 'static' }) {
  return (
    <svg
      className={`gift is-${state}`}
      viewBox="0 0 200 200"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <ellipse className="gift-shadow" cx="100" cy="190" rx="62" ry="6" />
      <g className="gift-all">
        <g className="gift-body">
          <rect x="40" y="98" width="120" height="86" rx="8" fill="var(--rojo-navidad)" />
          <g fill="#fff" opacity="0.28">
            <circle cx="60" cy="118" r="4" />
            <circle cx="76" cy="146" r="3" />
            <circle cx="58" cy="166" r="3.5" />
            <circle cx="128" cy="120" r="3" />
            <circle cx="142" cy="148" r="4" />
            <circle cx="124" cy="170" r="3" />
          </g>
          <rect x="92" y="98" width="16" height="86" fill="var(--dorado)" />
        </g>
        <g className="gift-lid">
          <path d="M100 78 C 72 38, 44 66, 100 78 Z" fill="var(--dorado)" stroke="#b98010" strokeWidth="3" />
          <path d="M100 78 C 128 38, 156 66, 100 78 Z" fill="var(--dorado)" stroke="#b98010" strokeWidth="3" />
          <rect x="30" y="76" width="140" height="28" rx="7" fill="#a20d25" />
          <rect x="92" y="76" width="16" height="28" fill="var(--dorado)" />
          <circle cx="100" cy="77" r="8" fill="#c98a12" />
        </g>
      </g>
    </svg>
  );
}
