import { transport } from './transport';

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, host: string) {
    super(`HTTP ${status}${code ? ` (${code})` : ''} from ${host}`);
  }
  /** Riot answers 400 BAD_CLAIMS, not 401, when the token expires. */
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
  try { json = text ? JSON.parse(text) : null; } catch { /* HTML error page */ }
  // Host only: the path contains player IDs.
  if (status < 200 || status >= 300) throw new HttpError(status, String(json?.errorCode ?? ''), url.split('/')[2]);
  return json;
}
