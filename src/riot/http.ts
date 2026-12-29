export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, host: string) {
    super(`HTTP ${status}${code ? ` (${code})` : ''} from ${host}`);
  }
  /** Riot responde 400 BAD_CLAIMS, no 401, cuando caduca el token. */
  get expired() {
    return this.status === 401 || this.code === 'BAD_CLAIMS';
  }
}

type Options = { method?: string; headers?: Record<string, string>; body?: unknown };

const TIMEOUT_MS = 15_000;

export async function http(url: string, { method = 'GET', headers = {}, body }: Options = {}): Promise<any> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      signal: abort.signal,
    });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* página de error HTML */ }
    // Solo el host: la ruta lleva identificadores de jugadores.
    if (!res.ok) throw new HttpError(res.status, String(json?.errorCode ?? ''), url.split('/')[2]);
    return json;
  } finally {
    clearTimeout(timer);
  }
}
