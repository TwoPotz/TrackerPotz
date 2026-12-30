import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RiotApi } from '../src/riot/api';
import { http, HttpError, retryAfterMs } from '../src/riot/http';
import { DroppedError } from '../src/riot/queue';
import { toScoreboard } from '../src/riot/scoreboard';
import { computeStats, slim, StatsLoader, type Stats } from '../src/riot/stats';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const detail = (...ids: string[]) => ({
  players: ids.map((subject) => ({ subject, teamId: 'Blue', partyId: 'x', stats: { kills: 20, deaths: 10, assists: 1, score: 4000, roundsPlayed: 2 } })),
  teams: [{ teamId: 'Blue', won: true }],
  roundResults: [1, 2].map((n) => ({
    winningTeam: 'Blue',
    playerStats: ids.map((subject) => ({ subject, damage: [{ damage: 100 * n, headshots: 1, bodyshots: n, legshots: 0 }, { damage: 40, headshots: 0, bodyshots: 1, legshots: 1 }] })),
  })),
});

/** Every request takes 100 ms. By default each player has two matches of their own. */
function setup(over: { matches?: (p: string) => string[]; fail?: (key: string) => Error | undefined } = {}) {
  const sent: string[] = [];
  let active = 0;
  const state = { peak: 0 };
  const reply = async (key: string, value: () => unknown) => {
    sent.push(key);
    state.peak = Math.max(state.peak, ++active);
    await new Promise((r) => setTimeout(r, 100));
    active--;
    const error = over.fail?.(key);
    if (error) throw error;
    return value();
  };
  const matches = over.matches ?? ((p: string) => [`${p}1`, `${p}2`]);
  const api = {
    competitiveUpdates: (p: string) => reply(p, () => ({ Matches: matches(p).map((MatchID) => ({ MatchID, TierAfterUpdate: 16 })) })),
    matchDetails: (id: string) => reply(id, () => detail(id[0], 'z')),
  } as unknown as RiotApi;
  return { loader: new StatsLoader(api), sent, state };
}

describe('loader', () => {
  it('asks for every rank first, then matches newest first, three at a time', async () => {
    const { loader, sent, state } = setup();
    loader.show(['a', 'b', 'c', 'd']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual(['a', 'b', 'c', 'd', 'a1', 'b1', 'c1', 'd1', 'a2', 'b2', 'c2', 'd2']);
    expect(state.peak).toBe(3);
  });
  it('publishes the rank, then partial stats, then the final ones', async () => {
    const { loader } = setup();
    const seen: unknown[] = [];
    loader.subscribe(() => seen.push(loader.getSnapshot().a));
    loader.show(['a']);
    await vi.advanceTimersByTimeAsync(1000);
    const partial = seen.filter(Boolean).map((s: any) => [s.tier, s.matches, s.kd, s.loading]);
    // Both matches arrive together, so they are a single notification.
    expect(partial).toEqual([[16, 0, null, true], [16, 2, 2, undefined]]);
    const before = loader.getSnapshot();
    loader.show(['a']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(loader.getSnapshot()).toBe(before);
  });
  it('drops queued work when the match changes and resumes without repeating requests', async () => {
    const { loader, sent } = setup();
    loader.show(['a', 'b', 'c', 'd']);
    const dropped = expect(loader.load('d')).rejects.toBeInstanceOf(DroppedError);
    await vi.advanceTimersByTimeAsync(50);
    loader.show([]);
    await dropped;
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual(['a', 'b', 'c']);
    expect(loader.getSnapshot()).toEqual({});
    loader.show(['a']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual(['a', 'b', 'c', 'a1', 'a2']);
    expect(loader.getSnapshot().a).toMatchObject({ tier: 16, matches: 2 });
  });
  it('shows a player again while their request is still on its way, without a second one', async () => {
    const { loader, sent } = setup();
    loader.show(['a']);
    await vi.advanceTimersByTimeAsync(50);
    loader.show([]);
    loader.show(['a']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual(['a', 'a1', 'a2']);
    expect(loader.getSnapshot().a).toMatchObject({ matches: 2 });
  });
  it('keeps a shared match while someone still needs it', async () => {
    const { loader, sent } = setup({ matches: () => ['m', 'n'] });
    loader.show(['a', 'b']);
    await vi.advanceTimersByTimeAsync(150);
    loader.show(['b']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual(['a', 'b', 'm', 'n']);
    expect(loader.loaded).toHaveLength(2);
  });
  it('keeps what arrived when one match fails, retries only that one and skips deleted matches', async () => {
    let broken = true;
    const { loader, sent } = setup({
      matches: () => ['a1', 'a2', 'gone'],
      fail: (k) => (k === 'gone' ? new HttpError(404, '', 'h') : k === 'a2' && broken ? new HttpError(500, '', 'h') : undefined),
    });
    await Promise.all([loader.show(['a']), vi.advanceTimersByTimeAsync(1000)]);
    expect(loader.getSnapshot().a).toMatchObject({ matches: 1, loading: true });
    broken = false;
    sent.length = 0;
    loader.show(['a']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual(['a2', 'gone']);
    expect(loader.getSnapshot().a).toEqual({ tier: 16, matches: 2, kd: 2, hs: expect.any(Number), win: 100, streak: 2 });
  });
  it('refreshes everyone in the next match, keeping the old stats on screen meanwhile', async () => {
    let played = ['a2', 'a1'];
    const { loader, sent } = setup({ matches: () => played });
    loader.show(['a']);
    await vi.advanceTimersByTimeAsync(1000);
    // From agent select to the match, nothing is asked again.
    loader.show(['a', 'b']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent.filter((x) => x === 'a')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(40 * 60_000);
    played = ['a3', 'a2', 'a1'];
    sent.length = 0;
    loader.show(['a']);
    await vi.advanceTimersByTimeAsync(50);
    expect(loader.getSnapshot().a).toMatchObject({ matches: 2 });
    expect((loader.getSnapshot().a as Stats).loading).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual(['a', 'a3']);
    expect(loader.getSnapshot().a).toMatchObject({ matches: 3 });
  });
  it('surfaces an expired token and does not send the rest', async () => {
    const { loader, sent } = setup({ fail: () => new HttpError(400, 'BAD_CLAIMS', 'h') });
    const shown = expect(loader.show(['a', 'b', 'c', 'd', 'e', 'f'])).rejects.toMatchObject({ expired: true });
    await vi.advanceTimersByTimeAsync(1000);
    await shown;
    expect(sent).toHaveLength(3);
  });
  it('bounds memory and forgets the least recently used match first', async () => {
    const { loader, sent } = setup();
    const all = Promise.all(Array.from({ length: 150 }, (_, i) => loader.match(`m${i}`)));
    await vi.advanceTimersByTimeAsync(10_000);
    await all;
    const { loaded } = loader;
    const first = await loader.match('m0');
    loader.match('new');
    await vi.advanceTimersByTimeAsync(1000);
    expect(loader.loaded).toBe(loaded);
    expect(loaded).toHaveLength(150);
    expect(loaded).toContain(first);
    sent.length = 0;
    loader.match('m1');
    loader.match('m2');
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual(['m1']);
  });
  it('gives the same stats and scoreboard from the reduced match', () => {
    const raw = { matchInfo: { queueID: 'competitive' }, ...detail('a', 'b') };
    expect(computeStats([slim(raw)], 'a')).toEqual(computeStats([raw], 'a'));
    expect(toScoreboard(slim(raw), 'a')).toEqual(toScoreboard(raw, 'a'));
  });
});

describe('429', () => {
  const stub = (host: string, replies: [number, string?][]) => {
    const at: number[] = [];
    const start = Date.now();
    vi.stubGlobal('fetch', vi.fn(async () => {
      at.push(Date.now() - start);
      const [status, after] = replies.shift() ?? [200];
      return new Response('{}', { status, headers: after ? { 'Retry-After': after } : {} });
    }));
    vi.spyOn(Math, 'random').mockReturnValue(0);
    return { at, url: `https://${host}/x` };
  };
  it('waits what Retry-After says, and every request to the host waits too', async () => {
    const { at, url } = stub('one', [[429, '7']]);
    const a = http(url);
    await vi.advanceTimersByTimeAsync(1000);
    const b = http(url);
    const other = http('https://elsewhere/x');
    await vi.advanceTimersByTimeAsync(10_000);
    await Promise.all([a, b, other]);
    expect(at).toEqual([0, 1000, 7000, 7000]);
  });
  it('counts a burst as one strike, doubles the pause and gives up in the end', async () => {
    const { at, url } = stub('two', Array.from({ length: 9 }, () => [429]));
    const both = Promise.all([http(url), http(url)].map((p) => expect(p).rejects.toMatchObject({ status: 429 })));
    await vi.advanceTimersByTimeAsync(60_000);
    await both;
    // After the pause, one request tries first; the other sees the new pause and keeps waiting.
    expect(at).toEqual([0, 0, 5000, 15_000, 35_000]);
  });
  it('fails at once, without sending, if the pause is too long', async () => {
    const { at, url } = stub('three', [[429, '600']]);
    await expect(http(url)).rejects.toMatchObject({ status: 429 });
    await expect(http(url)).rejects.toMatchObject({ status: 429 });
    expect(at).toHaveLength(1);
  });
  it('reads Retry-After as seconds or a date', () => {
    expect(retryAfterMs('3')).toBe(3000);
    expect(retryAfterMs('Thu, 01 Jan 1970 00:00:10 GMT', 4000)).toBe(6000);
    expect(retryAfterMs('soon')).toBeNull();
    expect(retryAfterMs(undefined)).toBeNull();
  });
});
