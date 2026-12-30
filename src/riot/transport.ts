export type Transport = (
  url: string, init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; text: string; /** Raw Retry-After header, if the server sent one. */ retryAfter?: string | null }>;

const TIMEOUT_MS = 15_000;

export const transport: Transport = async (url, init) => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init, credentials: 'omit', signal: abort.signal,
      // Riot's API doesn't redirect, and following one could take the token to another server.
      redirect: 'error',
    });
    return { status: res.status, text: await res.text(), retryAfter: res.headers.get('retry-after') };
  } finally {
    clearTimeout(timer);
  }
};
