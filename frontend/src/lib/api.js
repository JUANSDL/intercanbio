export class ApiError extends Error {
  constructor(message, { status = 0, code = null, details = [], data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.data = data;
  }
}

export const cleanBaseUrl = (url) => String(url ?? '').trim().replace(/\/+$/, '');

/**
 * Llama a la API del backend.
 * El aviso de ngrok para navegadores se salta con su cabecera; es inofensiva en otros hosts.
 */
export async function apiRequest(baseUrl, path, { method = 'GET', body, accessKey, timeoutMs = 120_000 } = {}) {
  const base = cleanBaseUrl(baseUrl);
  if (!base) throw new ApiError('Falta la dirección del servidor. Escríbela en "Servidor".');
  if (!/^https?:\/\//.test(base)) throw new ApiError('La dirección del servidor debe empezar con https:// (o http:// en local).');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = { 'ngrok-skip-browser-warning': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessKey) headers['X-Access-Key'] = accessKey;

  let response;
  try {
    response = await fetch(base + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ApiError('El servidor tardó demasiado en responder. Si está en un plan gratuito puede estar despertando: espera un minuto y vuelve a intentarlo.');
    }
    throw new ApiError(
      'No se pudo conectar con el servidor. Revisa la dirección, que el servidor esté encendido y que ALLOWED_ORIGIN incluya esta página.',
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(data?.error || `El servidor respondió con un error (${response.status}).`, {
      status: response.status,
      code: data?.code ?? null,
      details: data?.details ?? [],
      data,
    });
  }
  return data;
}
