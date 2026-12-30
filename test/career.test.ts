import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RiotApi } from '../src/riot/api';
import { CareerCache, FRESH_MS, fetchCareer, toCareerMatch, toRank, toSession, type Career, type CareerMatch, type CareerQueue } from '../src/riot/career';
import { HttpError } from '../src/riot/http';
import * as scoreboard from '../src/riot/scoreboard';
import { StatsLoader } from '../src/riot/stats';

const HOUR = 3_600_000;
const SEASONS: string[] = [];
const detail = (queueID: string, startedAt: number, [head, body] = [1, 3], won = true) => ({
  matchInfo: { mapId: '/m', queueID, gameStartMillis: startedAt },
  players: [{ subject: 'me', teamId: 'Blue', characterId: 'AG', stats: { kills: 20, deaths: 10, assists: 3, score: 4400, roundsPlayed: 22 } }],
  teams: [{ teamId: 'Red', won: !won, roundsWon: 9 }, { teamId: 'Blue', won, roundsWon: 13 }],
  roundResults: [{ winningTeam: 'Blue', playerStats: [{ subject: 'me', damage: [{ damage: 100, headshots: head, bodyshots: body, legshots: 0 }] }] }],
});

/** Four matches, newest first: r1, u1, r2, u2 ('r' ranked, 'u' unrated). */
function setup() {
  const ids = ['r1', 'u1', 'r2', 'u2'];
  const queueOf = (id: string) => (id[0] === 'r' ? 'competitive' : 'unrated');
  const log: string[] = [];
  const updates = [{ MatchID: 'r1', TierAfterUpdate: 16, RankedRatingAfterUpdate: 54, RankedRatingEarned: 21, MatchStartTime: 9 }];
  const api = {
    competitiveUpdates: async () => { log.push('updates'); return { Matches: [...updates] }; },
    mmr: async () => { log.push('mmr'); return { QueueSkills: { competitive: { SeasonalInfoBySeasonID: { s: { CompetitiveTier: 18 } } } } }; },
    history: async (_: string, __: number, queue?: string) => {
      log.push(`history:${queue ?? 'all'}`);
      return { History: ids.filter((id) => !queue || queueOf(id) === queue).map((MatchID) => ({ MatchID })) };
    },
    matchDetails: async (id: string) => { log.push(id); return detail(queueOf(id), (100 - ids.indexOf(id)) * HOUR); },
  } as unknown as RiotApi;
  const loader = new StatsLoader(api);
  const cache = new CareerCache('me');
  const load = async (queue: CareerQueue) => {
    log.length = 0;
    const seen: Career[] = [];
    await fetchCareer(api, loader, 'me', queue, SEASONS, (c) => { seen.push(c); return true; }, cache);
    return seen;
  };
  return { api, ids, updates, log, cache, load };
}
const shown = (c: Career | null) => c?.matches.map((m) => m.id);

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('career loading', () => {
  it('shows the rank after a single request, and the peak once it is known', async () => {
    const { load, log } = setup();
    const seen = await load('competitive');
    expect(log).toEqual(['updates', 'history:competitive', 'mmr', 'r1', 'r2']);
    expect(seen[0]).toMatchObject({ rank: { tier: 16, rr: 54, peak: null }, matches: [] });
    expect(seen.at(-1)!.rank.peak).toBe(18);
  });
  it('shows what another mode loaded before asking anything, and then asks only for the history', async () => {
    const { load, log, cache } = setup();
    await load('all');
    expect(shown(cache.view('unrated', SEASONS))).toEqual(['u1', 'u2']);
    const seen = await load('unrated');
    expect(log).toEqual(['history:unrated']);
    expect(shown(seen[0])).toEqual(['u1', 'u2']);
    expect(cache.isFresh('all') && cache.isFresh('unrated')).toBe(true);
  });
  it('goes stale with time or when a match ends, and then loads only the new match', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { load, log, cache, ids, updates } = setup();
    await load('competitive');
    const before = cache.view('competitive', SEASONS);
    expect(cache.isFresh('competitive')).toBe(true);
    vi.setSystemTime(Date.now() + FRESH_MS);
    expect(cache.isFresh('competitive')).toBe(false);
    await load('competitive');
    expect(log).toEqual(['updates', 'history:competitive']);

    cache.invalidate();
    expect(cache.isFresh('competitive')).toBe(false);
    ids.unshift('r0');
    updates.unshift({ ...updates[0], MatchID: 'r0', RankedRatingAfterUpdate: 70, RankedRatingEarned: 16 });
    const seen = await load('competitive');
    expect(log).toEqual(['updates', 'history:competitive', 'r0']);
    // The list never empties, and the matches already processed are the same objects.
    expect(seen.map((c) => c.matches.length)).toEqual([2, 2, 2, 3]);
    expect(seen.at(-1)!.matches[1]).toBe(before!.matches[0]);
    expect(seen.at(-1)!.rank.rr).toBe(70);
  });
  it('returns the same object if a refresh brings nothing new to the list', async () => {
    const { load, cache } = setup();
    await load('competitive');
    const before = cache.view('competitive', SEASONS)!;
    expect(cache.view('competitive', SEASONS)).toBe(before);
    cache.invalidate();
    await load('competitive');
    expect(cache.view('competitive', SEASONS)!.matches).toEqual(before.matches);
  });
  it('adds the RR that Riot publishes after the match', async () => {
    const { load, cache, updates } = setup();
    await load('competitive');
    expect(cache.view('competitive', SEASONS)!.matches.map((m) => m.rr)).toEqual([21, null]);
    updates.push({ ...updates[0], MatchID: 'r2', RankedRatingEarned: -14 });
    cache.invalidate();
    await load('competitive');
    expect(cache.view('competitive', SEASONS)!.matches.map((m) => m.rr)).toEqual([21, -14]);
  });
  it('keeps the rank when the history fails, and asks for it again next time', async () => {
    const { load, api, cache, log } = setup();
    const history = api.history;
    api.history = async () => { throw new HttpError(503, '', 'h'); };
    await expect(load('competitive')).rejects.toThrow('503');
    expect(cache.view('competitive', SEASONS)!.rank.tier).toBe(16);
    expect(cache.isFresh('competitive')).toBe(false);
    api.history = history;
    await load('competitive');
    expect(log).toEqual(['history:competitive', 'mmr', 'r1', 'r2']);
  });
  it('asks the loader to put the live match first', async () => {
    const { api } = setup();
    const match = vi.fn(async (_id: string, _priority?: 'low') => detail('competitive', 1));
    await fetchCareer(api, { match }, 'me', 'competitive', [], () => true);
    expect(match.mock.calls).toEqual([['r1', 'low'], ['r2', 'low']]);
  });
});

describe('career figures', () => {
  it('builds the scoreboard only when the match is opened, and once', () => {
    const build = vi.spyOn(scoreboard, 'toScoreboard');
    const m = toCareerMatch('x', detail('competitive', 1), 'me', null)!;
    expect(build).not.toHaveBeenCalled();
    expect(m.scoreboard).toBe(m.scoreboard);
    expect(m.scoreboard.rounds).toEqual(['us']);
    expect(build).toHaveBeenCalledTimes(1);
  });
  it('averages headshots by hit, not by match', () => {
    const cache = new CareerCache('me');
    cache.add('a', detail('unrated', 2, [1, 0]));
    cache.add('b', detail('unrated', 1, [0, 9]));
    return cache.request('updates', 1, async () => null).then(() => {
      expect(cache.view('all', SEASONS)!.totals).toMatchObject({ hs: 10, kd: 2, win: 100, wins: 2, losses: 0 });
    });
  });
  it('sums up the last session, without Deathmatch', () => {
    const g = (hours: number, result: CareerMatch['result'], rr: number | null) =>
      ({ startedAt: hours * HOUR, result, rr, kills: 10, deaths: 10 }) as CareerMatch;
    expect(toSession([g(50, null, null), g(49, 'win', 20), g(48, 'loss', -15), g(40, 'win', 18)]))
      .toEqual({ games: 2, wins: 1, losses: 1, kd: 1, rr: 5 });
    expect(toSession([g(49, 'win', null), g(48, 'win', null)])!.rr).toBeNull();
    expect(toSession([g(49, 'win', 20), g(40, 'win', 18)])).toBeNull();
  });
  it('puts ranks on one scale, oldest first, and leaves placements out', () => {
    const m = (tier: number, rr: number) => ({ TierAfterUpdate: tier, RankedRatingAfterUpdate: rr, RankedRatingEarned: 0, MatchStartTime: 0 });
    const { history } = toRank({ Matches: [m(26, 210), m(25, 95), m(16, 10), m(15, 90), m(0, 0)] }, null, [], 0);
    expect(history!.map((p) => p.value)).toEqual([1590, 1610, 2495, 2610]);
  });
});
