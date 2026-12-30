import { transport } from './transport';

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

export async function http(url: string, { method = 'GET', headers = {}, body }: Options = {}): Promise<any> {
  const { status, text } = await transport(url, {
    method,
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* página de error HTML */ }
  // Solo el host: la ruta lleva identificadores de jugadores.
  if (status < 200 || status >= 300) throw new HttpError(status, String(json?.errorCode ?? ''), url.split('/')[2]);
  return json;
}
