import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authRequest, carriesToken, createSession, explain, parseRedirect, renewSession, type Session,
} from '../src/riot/auth';
import { HttpError } from '../src/riot/http';
import { SessionKeeper, type Renew } from '../src/riot/session';
import { StatsLoader } from '../src/riot/stats';

const MIN = 60_000;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const jwt = (body: object) => `h.${btoa(JSON.stringify(body)).replace(/=+$/, '')}.s`;
const session = (accessToken: string, over: Partial<Session> = {}): Session =>
  ({ accessToken, entitlement: 'E', puuid: 'me', region: 'na', shard: 'na', clientVersion: 'v', ...over });
const tokenOf = (init: any) => init.headers.Authorization?.replace('Bearer ', '');

/** Fake Riot that accepts only the tokens in `valid`. */
function riot(valid: Set<string>) {
  const f = vi.fn(async (_url: string, init: any) =>
    valid.has(tokenOf(init)) ? reply({ History: [] }) : reply({ errorCode: 'BAD_CLAIMS' }, 400));
  vi.stubGlobal('fetch', f);
  return f;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('sign-in request', () => {
  it('uses a different nonce each time and rejects the answer to another attempt', () => {
    const a = authRequest(), b = authRequest();
    expect(a.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(a.nonce).not.toBe(b.nonce);
    expect(new URL(a.url).searchParams.get('nonce')).toBe(a.nonce);
    const url = `https://playvalorant.com/opt_in#access_token=A&id_token=${jwt({ nonce: a.nonce })}&expires_in=3600`;
    expect(parseRedirect(url, a.nonce)).toMatchObject({ accessToken: 'A', expiresAt: Date.now() + 60 * MIN });
    expect(parseRedirect(url, b.nonce)).toBeNull();
    // Rejected, but still must not load.
    expect(carriesToken(url)).toBe(true);
    expect(carriesToken('https://auth.riotgames.com/logout')).toBe(false);
  });
});

describe('creating the session', () => {
  const id = jwt({ sub: 'me', nonce: 'n' });
  const good = (url: string) =>
    url.includes('entitlements') ? { entitlements_token: 'E' }
    : url.includes('riot-geo') ? { affinities: { live: 'eu' } }
    : url.includes('userinfo') ? { sub: 'me' } : { data: { riotClientVersion: 'v2' } };
  const latency = (ms: number) => vi.fn(async (url: string, _init?: any) => {
    await new Promise((r) => setTimeout(r, ms));
    return reply(good(url));
  });

  it('takes one round trip and two requests when the version is already there', async () => {
    const f = latency(100);
    vi.stubGlobal('fetch', f);
    const start = Date.now();
    const job = createSession({ accessToken: 'A', idToken: id }, Promise.resolve('v')).then((s) => [s, Date.now() - start]);
    await vi.runAllTimersAsync();
    expect(await job).toEqual([expect.objectContaining({ puuid: 'me', shard: 'eu', clientVersion: 'v' }), 100]);
    expect(f.mock.calls.map(([u]) => new URL(u).hostname).sort())
      .toEqual(['entitlements.auth.riotgames.com', 'riot-geo.pas.si.riotgames.com']);
  });
  it('asks for the version again if the early request failed', async () => {
    vi.stubGlobal('fetch', latency(0));
    const job = createSession({ accessToken: 'A', idToken: id }, Promise.reject(new TypeError('x')));
    await vi.runAllTimersAsync();
    expect((await job).clientVersion).toBe('v2');
  });
  it('repeats a failed request once, not more, and never repeats a rejection', async () => {
    const run = async (status: number) => {
      const f = vi.fn(async (url: string) => (url.includes('entitlements') ? reply({}, status) : reply(good(url))));
      vi.stubGlobal('fetch', f);
      const job = createSession({ accessToken: 'A', idToken: id }).catch((e) => e);
      await vi.runAllTimersAsync();
      return [await job, f.mock.calls.filter(([u]) => u.includes('entitlements')).length];
    };
    expect(await run(503)).toEqual([expect.any(HttpError), 2]);
    expect(await run(403)).toEqual([expect.any(HttpError), 1]);
    expect(await run(429)).toEqual([expect.any(HttpError), 1]);
  });
  it('explains what went wrong', async () => {
    vi.stubGlobal('fetch', async (url: string) => reply(url.includes('riot-geo') ? {} : good(url)));
    const noValorant = await createSession({ accessToken: 'A', idToken: id }).catch((e) => e);
    expect(explain(noValorant)).toMatch(/no Valorant region/);
    expect(explain(new HttpError(503, '', 'h'))).toMatch(/maintenance/);
    expect(explain(new TypeError('Network request failed'))).toMatch(/internet/);
  });
  it('renews with the same region, survives a hung catalog and refuses another account', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      (url.includes('valorant-api') ? new Promise(() => {}) : reply(good(url))));
    const renewed = renewSession(session('A', { region: 'latam' }), { accessToken: 'B', idToken: id });
    const other = renewSession(session('A', { puuid: 'other' }), { accessToken: 'B', idToken: id });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await renewed).toMatchObject({ accessToken: 'B', region: 'latam', clientVersion: 'v' });
    expect(await other).toBeNull();
  });
});

describe('session renewal', () => {
  /** Makes a session old enough that a rejection means it expired. */
  const age = () => vi.advanceTimersByTimeAsync(2 * MIN);

  it('hides the expiry: simultaneous requests share one renewal and repeat once', async () => {
    const f = riot(new Set(['B']));
    const renew = vi.fn<Renew>(async () => { await new Promise((r) => setTimeout(r, 500)); return session('B'); });
    const keeper = new SessionKeeper(session('A'), renew);
    await age();
    const all = Promise.all([keeper.api.mmr('x'), keeper.api.mmr('y'), keeper.api.history('z', 5)]);
    await vi.advanceTimersByTimeAsync(500);
    expect(await all).toHaveLength(3);
    expect(renew).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(6);
    expect(keeper.getStatus()).toBe('ok');
  });

  it('keeps the loaded stats through a renewal', async () => {
    const valid = new Set(['A']);
    const f = riot(valid);
    const keeper = new SessionKeeper(session('A'), async () => session('B'));
    const loader = new StatsLoader(keeper.api);
    await loader.load('p1');
    await age();
    valid.clear(); valid.add('B');
    await loader.load('p2');
    f.mockClear();
    await loader.load('p1');
    await loader.load('p2');
    expect(f).not.toHaveBeenCalled();
  });

  it('renews five minutes early without making the request wait', async () => {
    riot(new Set(['A', 'B']));
    const renew = vi.fn<Renew>(() => new Promise(() => {}));
    const keeper = new SessionKeeper(session('A', { expiresAt: Date.now() + 60 * MIN }), renew);
    await vi.advanceTimersByTimeAsync(54 * MIN);
    await keeper.api.mmr('x');
    expect(renew).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2 * MIN);
    await keeper.api.mmr('x');
    await keeper.api.mmr('x');
    expect(renew).toHaveBeenCalledTimes(1);
  });

  it('renews before asking when the token is known to have run out', async () => {
    const f = riot(new Set(['B']));
    const keeper = new SessionKeeper(session('A', { expiresAt: Date.now() + 60 * MIN }), async () => session('B'));
    await vi.advanceTimersByTimeAsync(180 * MIN);
    await keeper.api.mmr('x');
    expect(f.mock.calls.map(([, init]) => tokenOf(init))).toEqual(['B']);
  });

  it('stops for good when Riot asks to sign in, and resumes after a normal sign-in', async () => {
    const f = riot(new Set(['C']));
    const renew = vi.fn<Renew>(async () => 'signin');
    const keeper = new SessionKeeper(session('A'), renew);
    const seen: string[] = [];
    keeper.subscribe(() => seen.push(keeper.getStatus()));
    await age();
    for (let i = 0; i < 50; i++) {
      await expect(keeper.api.mmr('x')).rejects.toMatchObject({ expired: true });
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(renew).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(1);
    keeper.adopt(session('C'));
    await keeper.api.mmr('x');
    expect(seen).toEqual(['signin', 'ok']);
  });

  it('waits longer after each network failure and then recovers', async () => {
    const f = riot(new Set(['B']));
    let online = false;
    const renew = vi.fn<Renew>(async () => { if (!online) throw new TypeError('offline'); return session('B'); });
    const keeper = new SessionKeeper(session('A'), renew);
    await age();
    // Ten minutes of polling every 5 s, as in agent select.
    for (let i = 0; i < 120; i++) {
      await keeper.api.pregamePlayer().catch(() => {});
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(renew.mock.calls.length).toBeLessThanOrEqual(13);
    expect(f).toHaveBeenCalledTimes(1);
    expect(keeper.getStatus()).toBe('offline');
    online = true;
    await vi.advanceTimersByTimeAsync(MIN);
    await keeper.api.pregamePlayer();
    expect(keeper.getStatus()).toBe('ok');
  });

  it('does not alarm while an early renewal fails but the token still works', async () => {
    const f = riot(new Set(['A']));
    const keeper = new SessionKeeper(session('A', { expiresAt: Date.now() + 60 * MIN }), async () => 'offline');
    await vi.advanceTimersByTimeAsync(56 * MIN);
    await keeper.api.mmr('x');
    await keeper.api.mmr('x');
    expect(keeper.getStatus()).toBe('ok');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('does not loop when Riot rejects every new token', async () => {
    const f = riot(new Set());
    let n = 0;
    const renew = vi.fn<Renew>(async () => session(`T${n++}`));
    const keeper = new SessionKeeper(session('A'), renew);
    await age();
    for (let i = 0; i < 50; i++) {
      await keeper.api.mmr('x').catch(() => {});
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(renew).toHaveBeenCalledTimes(2);
    expect(f).toHaveBeenCalledTimes(3);
    expect(keeper.getStatus()).toBe('signin');
  });

  it('releases waiting requests when the player signs in during a stuck renewal', async () => {
    riot(new Set(['C']));
    let late: (s: Session) => void = () => {};
    const keeper = new SessionKeeper(session('A'), () => new Promise((r) => { late = r; }));
    await age();
    const waiting = keeper.api.mmr('x');
    await vi.advanceTimersByTimeAsync(0);
    keeper.adopt(session('C'));
    await waiting;
    late(session('old'));
    await vi.advanceTimersByTimeAsync(0);
    await keeper.api.mmr('x');
    expect(keeper.getStatus()).toBe('ok');
  });

  it('without a renewer (Windows) reports the expiry and follows the session it is given', async () => {
    const f = riot(new Set(['B']));
    const keeper = new SessionKeeper(session('A'));
    await expect(keeper.api.mmr('x')).rejects.toMatchObject({ expired: true });
    await expect(keeper.api.mmr('x')).rejects.toMatchObject({ expired: true });
    expect(f).toHaveBeenCalledTimes(1);
    expect(keeper.getStatus()).toBe('ok');
    keeper.adopt(session('B'));
    await keeper.api.mmr('x');
  });

  it('does not touch other errors', async () => {
    vi.stubGlobal('fetch', async () => reply({}, 503));
    const renew = vi.fn<Renew>();
    const keeper = new SessionKeeper(session('A'), renew);
    await expect(keeper.api.mmr('x')).rejects.toMatchObject({ status: 503 });
    expect(renew).not.toHaveBeenCalled();
  });
});
