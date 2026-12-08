import { useState } from 'react';
import { apiRequest, cleanBaseUrl } from '../lib/api.js';

const ENV_URL = cleanBaseUrl(import.meta.env.VITE_API_URL);

const MODE_TEXT = {
  twilio: 'Conectado. Los SMS se envían con Twilio.',
  mock: 'Conectado en modo simulación: no se envían SMS reales.',
  disabled: 'Conectado, pero Twilio no está configurado: solo puedes probar el sorteo.',
};

export default function ServerPanel({ apiOverride, setApiOverride, accessKey, setAccessKey, health, setHealth }) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(null);
  const effectiveUrl = cleanBaseUrl(apiOverride) || ENV_URL;

  async function check() {
    setChecking(true);
    setError(null);
    try {
      setHealth(await apiRequest(effectiveUrl, '/health', { timeoutMs: 90_000 }));
    } catch (err) {
      setHealth(null);
      setError(err.message);
    } finally {
      setChecking(false);
    }
  }

  const statusClass = error ? 'is-error' : health ? 'is-ok' : 'is-idle';
  const summary = error
    ? 'No se pudo conectar'
    : health
      ? health.smsMode === 'twilio'
        ? 'Servidor conectado'
        : health.smsMode === 'mock'
          ? 'Servidor en simulación'
          : 'Servidor sin Twilio'
      : effectiveUrl
        ? 'Servidor sin comprobar'
        : 'Falta configurar el servidor';

  return (
    <details className="server" open={!effectiveUrl || Boolean(error)}>
      <summary>
        <span className={`dot ${statusClass}`} aria-hidden="true" />
        {summary}
      </summary>

      <div className="server-body">
        <label className="field">
          <span>Dirección del servidor</span>
          <input
            type="url"
            inputMode="url"
            placeholder={ENV_URL || 'https://mi-intercambio.onrender.com'}
            value={apiOverride}
            onChange={(e) => {
              setApiOverride(e.target.value);
              setHealth(null);
            }}
            spellCheck="false"
            autoComplete="off"
          />
          <small>
            {ENV_URL
              ? `Si la dejas vacía se usa ${ENV_URL}. Pega aquí la de ngrok o Cloudflare Tunnel para usar otra.`
              : 'Pega la URL de Render/Railway, o la de ngrok o Cloudflare Tunnel si el servidor corre en tu computadora.'}
          </small>
        </label>

        <label className="field">
          <span>Clave de acceso {health && !health.accessKeyRequired && <em>(este servidor no la pide)</em>}</span>
          <input
            type="password"
            value={accessKey}
            onChange={(e) => setAccessKey(e.target.value)}
            autoComplete="off"
            placeholder="La que pusiste en ACCESS_KEY"
          />
          <small>Se guarda solo mientras esta pestaña esté abierta.</small>
        </label>

        <div className="row">
          <button type="button" className="btn btn-quiet" onClick={check} disabled={checking || !effectiveUrl}>
            {checking ? 'Comprobando…' : 'Comprobar conexión'}
          </button>
          {health && <p className="note ok" role="status">{MODE_TEXT[health.smsMode] ?? 'Conectado.'}</p>}
          {error && <p className="note error" role="alert">{error}</p>}
        </div>
      </div>
    </details>
  );
}

export { ENV_URL };
