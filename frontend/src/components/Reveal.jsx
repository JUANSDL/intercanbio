import { useEffect, useState } from 'react';
import PapelPicado from './PapelPicado.jsx';
import Gift from './Gift.jsx';
import Confetti from './Confetti.jsx';
import { formatDate } from '../lib/message.js';
import { parseRevealHash, unsealResult } from '../lib/reveal.js';

const when = (iso) =>
  new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Página que ve cada integrante al abrir su liga privada. */
export default function Reveal() {
  const [link] = useState(() => parseRevealHash());
  const [result, setResult] = useState(null);
  const [state, setState] = useState(link ? 'loading' : 'broken'); // loading | ask | opening | shown | broken
  const [earlierOpen, setEarlierOpen] = useState(null);

  useEffect(() => {
    if (!link) return;
    unsealResult(link)
      .then((r) => {
        setResult(r);
        setState('ask');
      })
      .catch(() => setState('broken'));
  }, [link]);

  async function reveal() {
    if (state !== 'ask') return;
    const quick = reducedMotion();
    setState(quick ? 'shown' : 'opening');
    if (!quick) setTimeout(() => setState('shown'), 1050);
    if (!link.apiUrl) return;
    // Solo avisa al servidor que esta liga ya se abrió; si no responde, el resultado se ve igual.
    try {
      const res = await fetch(`${link.apiUrl}/api/open/${encodeURIComponent(link.linkId)}`, {
        method: 'POST',
        headers: { 'ngrok-skip-browser-warning': '1' },
      });
      const body = await res.json();
      if (res.ok && !body.firstOpen) setEarlierOpen(body.openedAt);
    } catch {
      /* sin conexión con el servidor: no pasa nada */
    }
  }

  const details = result && [
    result.budget && ['Presupuesto', result.budget],
    result.date && ['Fecha', formatDate(result.date)],
    result.notes && ['Notas', result.notes],
  ].filter(Boolean);

  return (
    <div className="reveal-page">
      <PapelPicado count={12} />
      {/* El confeti sigue cayendo mientras aparece el resultado. */}
      {(state === 'opening' || state === 'shown') && <Confetti count={70} />}
      <main className={`reveal is-${state}`}>
        {state === 'loading' && <p className="reveal-lead">Abriendo tu liga…</p>}

        {state === 'broken' && (
          <>
            <h1 className="reveal-title">Esta liga no se pudo abrir</h1>
            <p className="reveal-lead">
              Parece que se cortó al copiarla. Pídele a quien organizó el intercambio que te la mande otra vez, completa.
            </p>
          </>
        )}

        {(state === 'ask' || state === 'opening') && (
          <>
            <h1 className="reveal-title">Esta liga es para {result.name}</h1>
            <p className="reveal-lead">
              {result.guardian
                ? `${result.guardian}: aquí está a quién le toca regalarle a ${result.name}. Ábranla juntos y guarden el secreto.`
                : `Si no eres ${result.name}, ciérrala sin abrir: arruinarías la sorpresa.`}
            </p>
            <button
              type="button"
              className="gift-button"
              onClick={reveal}
              disabled={state === 'opening'}
              aria-label={result.guardian ? `Abrir el regalo de ${result.name}` : `Soy ${result.name}, abrir mi regalo`}
            >
              <Gift size={190} state={state === 'opening' ? 'opening' : 'idle'} />
            </button>
            <button type="button" className="btn btn-primary btn-big reveal-cta" onClick={reveal} disabled={state === 'opening'}>
              {result.guardian ? `Abrir el regalo de ${result.name}` : `Soy ${result.name}, abrir mi regalo`}
            </button>
          </>
        )}

        {state === 'shown' && (
          <div className="reveal-shown">
            <p className="reveal-lead" style={{ '--i': 0 }}>
              {result.guardian ? `A ${result.name} le tocó regalarle a` : `${result.name}, te tocó regalarle a`}
            </p>
            <p className="reveal-name">{result.to}</p>
            {details.length > 0 && (
              <dl className="reveal-details" style={{ '--i': 2 }}>
                {details.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="reveal-foot" style={{ '--i': 3 }}>
              Es secreto: no se lo cuentes a nadie. Puedes volver a abrir esta liga cuando quieras.
            </p>
            {earlierOpen && (
              <p className="note warn" style={{ '--i': 4 }}>
                Esta liga ya se había abierto antes ({when(earlierOpen)}). Si no {result.guardian ? 'fueron ustedes' : 'la abriste tú'},
                avísale a quien organizó el intercambio.
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
