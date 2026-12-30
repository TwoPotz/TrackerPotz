import { transport, type Transport } from './transport';

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, host: string) {
    super(`HTTP ${status}${code ? ` (${code})` : ''} from ${host}`);
  }
  /** Riot answers 400 BAD_CLAIMS, not 401, when the token expires. */
  get expired() {
    return this.status === 401 || this.code === 'BAD_CLAIMS';
  }
}

/** Longer pauses than this fail at once instead of leaving the screen waiting; nothing is sent meanwhile. */
const MAX_WAIT_MS = 30_000;
const BACKOFF_MS = 5_000;
const MAX_RETRIES = 3;
const JITTER_MS = 750;

/** One per host: after a 429 every request to that host waits, not only the one that failed. */
type Gate = { until: number; strikes: number };
const gates = new Map<string, Gate>();

/** Retry-After is either seconds or a date. Never under a second, so retries can't pile up. */
export function retryAfterMs(value: string | null | undefined, now = Date.now()): number | null {
  if (!value) return null;
  const ms = /^\s*\d+\s*$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isNaN(ms) ? null : Math.max(1000, ms);
}

async function send(host: string, url: string, init: Parameters<Transport>[1]) {
  let gate = gates.get(host);
  if (!gate) gates.set(host, (gate = { until: 0, strikes: 0 }));
  for (let retries = 0; ; retries++) {
    for (let left; (left = gate.until - Date.now()) > 0;) {
      if (left > MAX_WAIT_MS) throw new HttpError(429, '', host);
      // The jitter spreads the restart, so waiting requests don't all leave together.
      await new Promise((r) => setTimeout(r, left! + Math.random() * JITTER_MS));
    }
    const sentAt = Date.now();
    const res = await transport(url, init);
    // Requests already in flight when the pause began belong to the same strike.
    const first = sentAt >= gate.until;
    if (res.status !== 429) {
      if (first) gate.strikes = 0;
      return res;
    }
    const asked = retryAfterMs(res.retryAfter);
    if (first) gate.strikes++;
    if (first || asked !== null) {
      gate.until = Math.max(gate.until, Date.now() + (asked ?? BACKOFF_MS * 2 ** Math.min(gate.strikes - 1, 4)));
    }
    if (retries === MAX_RETRIES) return res;
  }
}

type Options = { method?: string; headers?: Record<string, string>; body?: unknown };

export async function http(url: string, { method = 'GET', headers = {}, body }: Options = {}): Promise<any> {
  // Host only: the path contains player IDs.
  const host = url.split('/')[2];
  const { status, text } = await send(host, url, {
    method,
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  let broken = false;
  try { json = text ? JSON.parse(text) : null; } catch { broken = true; }
  if (status < 200 || status >= 300) throw new HttpError(status, String(json?.errorCode ?? ''), host);
  // Cut off on the way: taking it for an empty answer would mean "no rank" or "no match".
  if (broken) throw new HttpError(status, 'BAD_JSON', host);
  return json;
}
