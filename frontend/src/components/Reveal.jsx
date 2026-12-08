import { useEffect, useState } from 'react';
import PapelPicado from './PapelPicado.jsx';
import Pinata from './Pinata.jsx';
import { formatDate } from '../lib/message.js';
import { parseRevealHash, unsealResult } from '../lib/reveal.js';

const when = (iso) =>
  new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

/** Página que ve cada integrante al abrir su liga privada. */
export default function Reveal() {
  const [link] = useState(() => parseRevealHash());
  const [result, setResult] = useState(null);
  const [state, setState] = useState(link ? 'loading' : 'broken'); // loading | ask | shown | broken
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
    setState('shown');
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


  return (
    <div className="reveal-page">
      <PapelPicado count={12} />
      <main className="reveal">
        {state === 'loading' && <p className="reveal-lead">Abriendo tu liga…</p>}

        {state === 'broken' && (
          <>
            <h1 className="reveal-title">Esta liga no se pudo abrir</h1>
            <p className="reveal-lead">
              Parece que se cortó al copiarla. Pídele a quien organizó el intercambio que te la mande otra vez, completa.
            </p>
          </>
        )}

        {state === 'ask' && (
          <>
            <Pinata />
            <h1 className="reveal-title">Esta liga es para {result.name}</h1>
            <p className="reveal-lead">
              {result.guardian
                ? `${result.guardian}: aquí está a quién le toca regalarle a ${result.name}. Ábranla juntos y guarden el secreto.`
                : `Si no eres ${result.name}, ciérrala sin abrir: arruinarías la sorpresa.`}
            </p>
            <button type="button" className="btn btn-primary btn-big" onClick={reveal}>
              {result.guardian ? `Ver a quién le regala ${result.name}` : `Soy ${result.name}, ver a quién le regalo`}
            </button>
          </>
        )}

        {state === 'shown' && (
          <>
            <p className="reveal-lead">{result.guardian ? `A ${result.name} le tocó regalarle a` : `${result.name}, te tocó regalarle a`}</p>
            <p className="reveal-name">{result.to}</p>
            <dl className="reveal-details">
              {result.budget && (
                <div>
                  <dt>Presupuesto</dt>
                  <dd>{result.budget}</dd>
                </div>
              )}
              {result.date && (
                <div>
                  <dt>Fecha</dt>
                  <dd>{formatDate(result.date)}</dd>
                </div>
              )}
              {result.notes && (
                <div>
                  <dt>Notas</dt>
                  <dd>{result.notes}</dd>
                </div>
              )}
            </dl>
            <p className="reveal-foot">Es secreto: no se lo cuentes a nadie. Puedes volver a abrir esta liga cuando quieras.</p>
            {earlierOpen && (
              <p className="note warn">
                Esta liga ya se había abierto antes ({when(earlierOpen)}). Si no {result.guardian ? 'fueron ustedes' : 'la abriste tú'},
                avísale a quien organizó el intercambio.
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
