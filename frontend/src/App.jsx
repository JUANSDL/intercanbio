import { useMemo, useRef, useState } from 'react';
import PapelPicado from './components/PapelPicado.jsx';
import Pinata from './components/Pinata.jsx';
import ServerPanel, { ENV_URL } from './components/ServerPanel.jsx';
import Participants from './components/Participants.jsx';
import EventDetails from './components/EventDetails.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import Results from './components/Results.jsx';
import Checklist from './components/Checklist.jsx';
import { apiRequest, cleanBaseUrl } from './lib/api.js';
import { phoneError } from './lib/phone.js';
import { useStoredState } from './lib/useStoredState.js';

const EMPTY_EVENT = { budget: '', date: '', notes: '' };

function localIssues(participants) {
  const issues = [];
  const missing = 3 - participants.length;
  if (participants.length === 0) issues.push('Agrega al menos 3 personas.');
  else if (missing > 0) issues.push(`Agrega ${missing} ${missing === 1 ? 'persona más' : 'personas más'} (mínimo 3).`);
  const phones = new Map();
  const names = new Map();
  const byId = new Map(participants.map((p) => [p.id, p]));
  for (const p of participants) {
    if (p.guardianId) {
      const guardian = byId.get(p.guardianId);
      if (!guardian || guardian.guardianId) issues.push(`${p.name}: elige a alguien con celular para recibir su mensaje.`);
      continue;
    }
    const err = phoneError(p.phone);
    if (err) issues.push(`${p.name}: ${err}`);
    else if (phones.has(p.phone)) issues.push(`${p.name} y ${phones.get(p.phone)} tienen el mismo celular.`);
    else phones.set(p.phone, p.name);
    const key = p.name.trim().toLocaleLowerCase('es');
    if (names.has(key)) issues.push(`Hay dos integrantes llamados "${p.name}".`);
    names.set(key, true);
  }
  return issues;
}

export default function App() {
  const [participants, setParticipants] = useStoredState('intercambio.participants', []);
  const [event, setEvent] = useStoredState('intercambio.event', EMPTY_EVENT);
  const [defaultCode, setDefaultCode] = useStoredState('intercambio.country', '+52');
  const [apiOverride, setApiOverride] = useStoredState('intercambio.apiUrl', '');
  const [accessKey, setAccessKey] = useStoredState('intercambio.accessKey', '', window.sessionStorage);
  const [draw, setDraw] = useStoredState('intercambio.lastDraw', null);

  const [health, setHealth] = useState(null);
  const [busy, setBusy] = useState(null); // 'dry' | 'draw' | 'retry' | 'refresh' | 'finish'
  const [dryRun, setDryRun] = useState(null); // { ok, message, checks, signature }
  const [error, setError] = useState(null); // { message, details, checks }
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [expired, setExpired] = useState(false);
  const resultsRef = useRef(null);

  const apiUrl = cleanBaseUrl(apiOverride) || ENV_URL;
  const issues = localIssues(participants);
  const payload = useMemo(
    () => ({
      participants: participants.map(({ id, name, phone, guardianId, exclusions }) =>
        guardianId ? { id, name, guardianId, exclusions } : { id, name, phone, exclusions },
      ),
      event,
    }),
    [participants, event],
  );
  // Cualquier cambio en integrantes o detalles obliga a revisar de nuevo antes de enviar.
  const signature = JSON.stringify(payload);
  const dryRunCurrent = Boolean(dryRun) && dryRun.signature === signature;
  const verified = dryRunCurrent && dryRun.ok;

  async function call(kind, path, options) {
    setBusy(kind);
    setError(null);
    try {
      return await apiRequest(apiUrl, path, { accessKey, ...options });
    } catch (err) {
      if (err.code === 'DRAW_NOT_FOUND') setExpired(true);
      setError({ message: err.message, details: err.details?.length > 1 ? err.details : [], checks: err.data?.checks });
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function runDryRun() {
    setDryRun(null);
    setBusy('dry');
    setError(null);
    try {
      const data = await apiRequest(apiUrl, '/api/dry-run', { method: 'POST', body: payload, accessKey });
      setDryRun({ ok: true, message: data.message, checks: data.checks, signature });
    } catch (err) {
      if (err.status === 422) setDryRun({ ok: false, message: err.message, checks: err.data?.checks, signature });
      else setError({ message: err.message, details: err.details?.length > 1 ? err.details : [] });
    } finally {
      setBusy(null);
    }
  }

  async function runDraw() {
    setConfirmOpen(false);
    const data = await call('draw', '/api/draw', { method: 'POST', body: payload, timeoutMs: 180_000 + participants.length * 3000 });
    if (!data) {
      setDryRun(null); // algo dejó de cuadrar: hay que volver a revisar
      return;
    }
    setExpired(false);
    setDraw(data);
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  async function retry(phones) {
    const data = await call('retry', `/api/draw/${draw.drawId}/retry`, { method: 'POST', body: { phones } });
    if (!data) return;
    setDraw(data);
    // Guarda también los números corregidos en la lista, para el próximo intercambio.
    if (Object.keys(phones).length) {
      setParticipants((list) => list.map((p) => (phones[p.id] ? { ...p, phone: phones[p.id] } : p)));
    }
  }

  async function refresh() {
    const data = await call('refresh', `/api/draw/${draw.drawId}?refresh=1`);
    if (data) setDraw(data);
  }

  async function finish() {
    if (!expired) {
      const ok = window.confirm('Se borrará el sorteo del servidor y ya no podrás reintentar envíos. ¿Continuar?');
      if (!ok) return;
      setBusy('finish');
      try {
        await apiRequest(apiUrl, `/api/draw/${draw.drawId}`, { method: 'DELETE', accessKey });
      } catch {
        // Si el servidor ya no lo tiene, da igual: igual vence solo.
      } finally {
        setBusy(null);
      }
    }
    setDraw(null);
    setExpired(false);
  }

  function startOver() {
    const ok = window.confirm('Se borrarán los participantes y los detalles del intercambio de esta página. ¿Continuar?');
    if (!ok) return;
    setParticipants([]);
    setEvent(EMPTY_EVENT);
    setDryRun(null);
    setError(null);
  }

  const canSend = issues.length === 0 && Boolean(apiUrl) && !busy;
  const canDraw = canSend && verified;

  return (
    <>
      <header className="hero">
        <PapelPicado />
        <div className="hero-text">
          <Pinata />
          <h1>Intercambio de regalos</h1>
          <p>
            Anota a la familia, sortea y a cada quien le llega por SMS a quién le regala. Nadie ve los resultados en
            pantalla, ni siquiera quien organiza.
          </p>
        </div>
      </header>

      <main className="page">
        <ServerPanel
          apiOverride={apiOverride}
          setApiOverride={setApiOverride}
          accessKey={accessKey}
          setAccessKey={setAccessKey}
          health={health}
          setHealth={setHealth}
        />

        <section className="step" aria-labelledby="step-people">
          <div className="step-head">
            <span className="step-number" aria-hidden="true">1</span>
            <h2 id="step-people">¿Quiénes participan?</h2>
          </div>
          <Participants
            participants={participants}
            setParticipants={setParticipants}
            defaultCode={defaultCode}
            setDefaultCode={setDefaultCode}
          />
        </section>

        <section className="step" aria-labelledby="step-event">
          <div className="step-head">
            <span className="step-number" aria-hidden="true">2</span>
            <h2 id="step-event">Detalles del intercambio</h2>
          </div>
          <EventDetails event={event} setEvent={setEvent} participants={participants} />
        </section>

        <section className="step step-draw" aria-labelledby="step-draw">
          <div className="step-head">
            <span className="step-number" aria-hidden="true">3</span>
            <h2 id="step-draw">Sorteo</h2>
          </div>

          {issues.length > 0 && (
            <ul className="issues">
              {issues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          )}
          {!apiUrl && <p className="note warn">Configura la dirección del servidor arriba para poder sortear.</p>}

          <div className="draw-actions">
            <button type="button" className={`btn ${verified ? 'btn-quiet' : 'btn-secondary'}`} onClick={runDryRun} disabled={!canSend}>
              {busy === 'dry' ? 'Revisando…' : verified ? 'Revisar de nuevo' : 'Probar sorteo (sin enviar)'}
            </button>
            <button type="button" className="btn btn-primary btn-big" onClick={() => setConfirmOpen(true)} disabled={!canDraw}>
              {busy === 'draw'
                ? `Enviando ${participants.length} SMS…`
                : draw
                  ? 'Sortear de nuevo y enviar SMS'
                  : 'Realizar sorteo y enviar SMS'}
            </button>
          </div>
          <p className="muted small">
            {verified
              ? 'Todo cuadra. Al enviar, el servidor vuelve a revisar todo y, si algo no cuadra, no envía ningún mensaje.'
              : 'Primero prueba el sorteo: revisa integrantes, duplicados, restricciones y Twilio sin enviar nada ni mostrar resultados. El botón de enviar se activa cuando todo cuadra.'}
          </p>

          <div aria-live="polite">
            {dryRun && (
              <div className={`note ${!dryRunCurrent ? 'warn' : dryRun.ok ? 'ok' : 'error'}`}>
                <p>
                  {dryRunCurrent
                    ? dryRun.message
                    : 'Cambiaste algo desde la última prueba: vuelve a probar el sorteo antes de enviar.'}
                </p>
                {dryRunCurrent && <Checklist checks={dryRun.checks} />}
              </div>
            )}
            {busy === 'draw' && (
              <p className="note">Enviando los mensajes uno por uno. Con {participants.length} personas tarda unos {Math.ceil(participants.length * 0.7)} segundos.</p>
            )}
            {error && (
              <div className="note error" role="alert">
                <p>{error.message}</p>
                {error.details.length > 0 && (
                  <ul>
                    {error.details.map((d) => <li key={d}>{d}</li>)}
                  </ul>
                )}
                <Checklist checks={error.checks} />
              </div>
            )}
          </div>
        </section>

        {draw && (
          <section className="step step-results" ref={resultsRef} aria-labelledby="step-results">
            <div className="step-head">
              <span className="step-number" aria-hidden="true">4</span>
              <h2 id="step-results">Envíos</h2>
            </div>
            <Results
              key={draw.drawId}
              draw={draw}
              defaultCode={defaultCode}
              busy={busy}
              expired={expired}
              onRetry={retry}
              onRefresh={refresh}
              onFinish={finish}
            />
          </section>
        )}

        <footer className="footer">
          <p className="muted small">
            Los participantes y detalles se guardan solo en este navegador.{' '}
            {participants.length > 0 && (
              <button type="button" className="link" onClick={startOver}>Empezar otro intercambio</button>
            )}
          </p>
        </footer>
      </main>

      <ConfirmDialog
        open={confirmOpen}
        participants={participants}
        hasPreviousDraw={Boolean(draw)}
        smsMode={health?.smsMode}
        onConfirm={runDraw}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
