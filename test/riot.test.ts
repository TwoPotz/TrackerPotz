import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSession, needsLogin, parseRedirect, shardFor } from '../src/riot/auth';
import { riotApi, type RiotApi } from '../src/riot/api';
import { sameAccount } from '../src/riot/desktop';
import { http, HttpError } from '../src/riot/http';
import { breakdown, fetchCareer, peakTier, toCareerMatch, toInsights, toRank, type Career, type CareerMatch } from '../src/riot/career';
import { fetchLive } from '../src/riot/live';
import { likelyParties } from '../src/riot/parties';
import { toScoreboard } from '../src/riot/scoreboard';
import { computeStats, StatsLoader } from '../src/riot/stats';

afterEach(() => vi.unstubAllGlobals());
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const player = (Subject: string, TeamID: string, Incognito?: boolean) =>
  ({ Subject, TeamID, CharacterID: 'ABC', PlayerIdentity: { Incognito } });
const stub = (over: Record<string, unknown>) => ({
  corePlayer: async () => null, coreMatch: async () => null,
  pregamePlayer: async () => null, pregameMatch: async () => null,
  names: vi.fn(async (ids: string[]) => ids.map((i) => ({ Subject: i, GameName: i, TagLine: 'T' }))),
  ...over,
}) as unknown as RiotApi;

describe('auth', () => {
  it('extracts tokens only from the playvalorant.com redirect', () => {
    const f = '#access_token=a%2Eb&scope=openid&id_token=c&expires_in=3600';
    expect(parseRedirect(`https://playvalorant.com/opt_in${f}`)).toMatchObject({ accessToken: 'a.b', idToken: 'c' });
    expect(parseRedirect(`https://playvalorant.com/es-es/opt_in/${f}`)).not.toBeNull();
    expect(parseRedirect(`https://playvalorant.com.evil.io/opt_in${f}`)).toBeNull();
    expect(parseRedirect(`http://playvalorant.com/opt_in${f}`)).toBeNull();
    expect(parseRedirect('https://playvalorant.com/opt_in#error=access_denied')).toBeNull();
  });
  it('recognizes when Riot asks to sign in', () => {
    expect(needsLogin('https://authenticate.riotgames.com/?client_id=x')).toBe(true);
    expect(needsLogin('https://auth.riotgames.com/authorize?x')).toBe(false);
    expect(needsLogin('https://playvalorant.com/opt_in')).toBe(false);
  });
  it('maps LATAM and Brazil to the na shard and rejects unknown regions', () => {
    expect([shardFor('latam'), shardFor('br'), shardFor('eu')]).toEqual(['na', 'na', 'eu']);
    expect(() => shardFor('x.evil.io/')).toThrow();
    expect(() => shardFor('constructor')).toThrow();
  });
  it('builds the session and sends tokens only to Riot', async () => {
    const f = vi.fn(async (url: string, _init?: any) =>
      url.includes('entitlements') ? reply({ entitlements_token: 'E' })
      : url.includes('userinfo') ? reply({ sub: 'me' })
      : url.includes('riot-geo') ? reply({ affinities: { live: 'latam' } })
      : reply({ data: { riotClientVersion: 'v' } }));
    vi.stubGlobal('fetch', f);
    const s = await createSession({ accessToken: 'A', idToken: 'I' });
    expect(s).toMatchObject({ entitlement: 'E', puuid: 'me', region: 'latam', shard: 'na', clientVersion: 'v' });
    for (const [url, init] of f.mock.calls) {
      const isRiot = new URL(url).hostname.endsWith('.riotgames.com');
      expect('Authorization' in init.headers).toBe(isRiot);
    }
    f.mockClear();
    f.mockImplementation(async () => reply({}));
    await riotApi(s).corePlayer();
    expect(f.mock.calls[0][0]).toBe('https://glz-latam-1.na.a.pvp.net/core-game/v1/players/me');
  });
});

describe('http', () => {
  it('recognizes an expired token and does not leak the path', async () => {
    vi.stubGlobal('fetch', async () => reply({ errorCode: 'BAD_CLAIMS' }, 400));
    const e = await http('https://pd.na.a.pvp.net/mmr/secret').catch((x) => x);
    expect(e.expired).toBe(true);
    expect(e.message).not.toContain('secret');
  });
  it('tolerates bodies that are not JSON', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 503 }));
    await expect(http('https://x.y/z')).rejects.toMatchObject({ status: 503, expired: false });
  });
});

describe('live match', () => {
  it('separates allies and enemies, and never requests the names of hidden players on either team', async () => {
    const api = stub({
      corePlayer: async () => ({ MatchID: 'm' }),
      coreMatch: async () => ({ MatchID: 'm', State: 'IN_PROGRESS', MapID: 'x', Players: [
        player('rival', 'Red', false), player('rivalOculto', 'Red', true), player('oculto', 'Blue', true), player('dudoso', 'Blue'),
        player('friend', 'Blue', false), player('me', 'Blue', true)] }),
    });
    const live = await fetchLive(api, 'me', new Map());
    expect(live!.players.map((p) => [p.puuid, p.enemy, p.hidden, p.name])).toEqual([
      ['me', false, false, 'me#T'], ['oculto', false, true, null], ['dudoso', false, true, null],
      ['friend', false, false, 'friend#T'], ['rival', true, false, 'rival#T'], ['rivalOculto', true, true, null]]);
    expect(api.names).toHaveBeenCalledWith(['me', 'friend', 'rival']);
  });
  it('reads agent select and caches names', async () => {
    const api = stub({
      pregamePlayer: async () => ({ MatchID: 'p' }),
      pregameMatch: async () => ({ ID: 'p', AllyTeam: { Players: [player('me', 'Blue', false)] } }),
    });
    const names = new Map();
    expect((await fetchLive(api, 'me', names))!.phase).toBe('pregame');
    await fetchLive(api, 'me', names);
    expect(api.names).toHaveBeenCalledTimes(1);
  });
  it('returns null outside a match', async () => {
    expect(await fetchLive(stub({}), 'me', new Map())).toBeNull();
  });
});

describe('parties', () => {
  const p = (puuid: string, enemy = false, hidden = false) => ({ puuid, enemy, hidden, isMe: false, agentId: '', name: null });
  const live = (players: ReturnType<typeof p>[], queue = 'competitive') =>
    ({ id: 'm', phase: 'ingame' as const, mapId: '', queue, players });
  const past = (parties: Record<string, string>) =>
    ({ players: Object.entries(parties).map(([subject, partyId]) => ({ subject, partyId })) });
  it('joins teammates who shared a party in any recent match', () => {
    const match = live([p('a'), p('b'), p('c'), p('x', true), p('y', true)]);
    expect(likelyParties(match, [past({ a: '1', c: '1', b: '2' }), past({ x: '3', y: '3', a: '3' })]))
      .toEqual({ a: 1, c: 1, x: 2, y: 2 });
    expect(likelyParties(match, [past({ a: '1', b: '1' }), past({ b: '9', c: '9' })])).toEqual({ a: 1, b: 1, c: 1 });
    expect(likelyParties(match, [past({ a: '1', b: '2' }), { players: [{ subject: 'a' }, { subject: 'b' }] }])).toEqual({});
  });
  it('never links a hidden player to a named one', () => {
    const match = live([p('a'), p('b'), p('h1', false, true), p('h2', false, true)]);
    const together = past({ a: '1', b: '1', h1: '1', h2: '1' });
    expect(likelyParties(match, [together])).toEqual({ a: 1, b: 1, h1: 2, h2: 2 });
    expect(likelyParties(live([p('a'), p('h1', false, true)]), [together])).toEqual({});
  });
  it('ignores Deathmatch', () => {
    expect(likelyParties(live([p('a', true), p('b', true)], 'deathmatch'), [past({ a: '1', b: '1' })])).toEqual({});
  });
});

describe('stats', () => {
  const match = (won: boolean) => ({
    players: [{ subject: 'a', teamId: 'Blue', stats: { kills: 20, deaths: 10 } }, { subject: 'b', teamId: 'Red', stats: { kills: 5, deaths: 10 } }],
    teams: [{ teamId: 'Blue', won }, { teamId: 'Red', won: !won }],
    roundResults: [{ playerStats: [{ subject: 'a', damage: [{ headshots: 1, bodyshots: 2, legshots: 1 }] }] }],
  });
  it('computes K/D, HS% and win rate', () => {
    expect(computeStats([match(true), match(false)], 'a')).toEqual({ matches: 2, kd: 2, hs: 25, win: 50 });
    expect(computeStats([], 'a')).toEqual({ matches: 0, kd: null, hs: null, win: null });
  });
  it('fetches shared matches once and retries after a failure', async () => {
    const matchDetails = vi.fn(async () => match(true));
    const mmr = vi.fn(async () => ({ LatestCompetitiveUpdate: { TierAfterUpdate: 16 } }));
    mmr.mockRejectedValueOnce(new HttpError(429, '', 'h'));
    const loader = new StatsLoader({ mmr, matchDetails, history: async () => ({ History: [{ MatchID: 'm' }] }) } as unknown as RiotApi);
    await expect(loader.load('a')).rejects.toMatchObject({ status: 429 });
    const [a, b] = await Promise.all([loader.load('a'), loader.load('b')]);
    expect(a).toMatchObject({ tier: 16, kd: 2 });
    expect(b.win).toBe(0);
    expect(matchDetails).toHaveBeenCalledTimes(1);
  });
});

describe('career', () => {
  const detail = (queueID: string, mine: any, other: any) => ({
    matchInfo: { mapId: '/m', queueID, gameStartMillis: 1 },
    players: [{ subject: 'me', teamId: 'Blue', characterId: 'AG', stats: { kills: 20, deaths: 10, assists: 3, score: 4400, roundsPlayed: 22 } }],
    teams: [{ teamId: 'Red', ...other }, { teamId: 'Blue', ...mine }],
    roundResults: [],
  });
  it('tells win, loss, draw and Deathmatch apart', () => {
    const result = (q: string, a: boolean, b: boolean) => {
      const m = toCareerMatch('x', detail(q, { won: a, roundsWon: 13 }, { won: b, roundsWon: 9 }), 'me', null)!;
      return [m.result, m.score];
    };
    expect(result('competitive', true, false)).toEqual(['win', '13–9']);
    expect(result('competitive', false, true)).toEqual(['loss', '13–9']);
    expect(result('competitive', false, false)).toEqual(['draw', '13–9']);
    expect(result('deathmatch', true, false)).toEqual([null, '']);
  });
  it('joins RR with its match, leaves Deathmatch out of averages and skips deleted matches', async () => {
    const details: Record<string, any> = {
      a: detail('competitive', { won: true, roundsWon: 13 }, { won: false, roundsWon: 9 }),
      dm: detail('deathmatch', { won: false }, { won: true }),
    };
    const history = vi.fn(async (..._: unknown[]) => ({ History: [{ MatchID: 'a' }, { MatchID: 'gone' }, { MatchID: 'dm' }] }));
    const api = {
      history, mmr: async () => null,
      competitiveUpdates: async () => ({ Matches: [{ MatchID: 'a', TierAfterUpdate: 16, RankedRatingAfterUpdate: 54, RankedRatingEarned: 21 }] }),
      matchDetails: async (id: string) => { if (!details[id]) throw new HttpError(404, '', 'h'); return details[id]; },
    } as unknown as RiotApi;
    const seen: Career[] = [];
    await fetchCareer(api, new StatsLoader(api), 'me', 'all', [], (c) => seen.push(c) > 0);
    const last = seen.at(-1)!;
    expect(last).toMatchObject({ rank: { tier: 16, rr: 54, peak: 16 }, totals: { kills: 20, wins: 1, losses: 0, kd: 2, win: 100 } });
    expect(last.matches.map((m) => [m.id, m.rr, m.agentId])).toEqual([['a', 21, 'ag'], ['dm', null, 'ag']]);
    expect(last.matches[0].acs).toBe(200);
    expect(history.mock.calls[0][2]).toBeUndefined();
  });
  it('stops when the view wants no more data', async () => {
    const matchDetails = vi.fn();
    const api = {
      mmr: async () => null, competitiveUpdates: async () => null, matchDetails,
      history: async () => ({ History: [{ MatchID: 'a' }] }),
    } as unknown as RiotApi;
    await fetchCareer(api, new StatsLoader(api), 'me', 'unrated', [], () => false);
    expect(matchDetails).not.toHaveBeenCalled();
  });
  it('corrects peak rank from seasons before Ascendant', () => {
    const mmr = (id: string, tier: number) => ({ QueueSkills: { competitive: { SeasonalInfoBySeasonID: { [id]: { CompetitiveTier: 0, WinsByTier: { [tier]: 1, 5: 2 } } } } } });
    expect(peakTier(mmr('old', 21), ['old'])).toBe(24);
    expect(peakTier(mmr('new', 21), ['old'])).toBe(21);
    expect(peakTier(mmr('old', 18), ['old'])).toBe(18);
    expect(peakTier(null, [])).toBeNull();
  });
  it('adds up RR from the last 7 days only', () => {
    const now = 1e12, day = 864e5;
    const m = (d: number, rr: number) => ({ MatchStartTime: now - d * day, RankedRatingEarned: rr, TierAfterUpdate: 12, RankedRatingAfterUpdate: 40 });
    expect(toRank({ Matches: [m(1, 20), m(6, -5), m(8, 30)] }, null, [], now).week).toEqual({ rr: 15, games: 2 });
  });
  it('groups by agent, sorts by matches and skips Deathmatch', () => {
    const g = (agentId: string, result: CareerMatch['result'], kills: number) => ({ agentId, result, kills, deaths: 10 }) as CareerMatch;
    expect(breakdown([g('x', 'win', 5), g('y', 'win', 20), g('y', 'loss', 10), g('z', null, 40)], 'agentId')).toEqual([
      { id: 'y', games: 2, win: 50, kd: 1.5 }, { id: 'x', games: 1, win: 100, kd: 0.5 }]);
  });
  it('computes streak, best map and trend without Deathmatch', () => {
    const g = (result: CareerMatch['result'], mapId: string, hs: number) => ({ result, mapId, hs }) as CareerMatch;
    const i = toInsights([g(null, 'z', 90), g('win', 'a', 30), g('win', 'a', 28), g('loss', 'b', 20), g('win', 'c', 22)]);
    expect(i.streak).toEqual({ result: 'win', count: 2 });
    expect(i.bestMap).toEqual({ mapId: 'a', win: 100, games: 2 });
    expect(i.hsTrend).toEqual({ delta: 8, games: 2 });
    expect(toInsights([])).toEqual({ streak: null, bestMap: null, hsTrend: null });
  });
});

describe('scoreboard', () => {
  const p = (subject: string, teamId: string, score: number) => ({
    subject, teamId, characterId: 'AG', competitiveTier: 12, gameName: 'secret', stats: { kills: 1, deaths: 1, assists: 1, score, roundsPlayed: 2 },
  });
  const d = (queueID: string) => ({
    matchInfo: { queueID, gameLengthMillis: 1_800_000 },
    players: [p('rival', 'Red', 900), p('me', 'Blue', 400), p('friend', 'Blue', 600)],
    teams: [],
    roundResults: ['Blue', 'Red'].map((winningTeam) => ({
      winningTeam, playerStats: [{ subject: 'me', damage: [{ damage: 150, headshots: 1, bodyshots: 1, legshots: 0 }] }],
    })),
  });
  it('puts my team first, sorts by score and exposes no identities', () => {
    const s = toScoreboard(d('competitive'), 'me');
    expect(s.groups.map((g) => [g.side, g.rows.map((r) => r.acs)])).toEqual([['us', [300, 200]], ['them', [450]]]);
    expect(s.groups[0].rows[1]).toMatchObject({ isMe: true, adr: 150, hs: 50 });
    expect(s.rounds).toEqual(['us', 'them']);
    expect(s.minutes).toBe(30);
    expect(JSON.stringify(s)).not.toMatch(/secret|rival|friend/);
  });
  it('numbers parties without exposing their IDs', () => {
    const m = d('competitive');
    const withParty = { ...m, players: m.players.map((x) => ({ ...x, partyId: x.teamId === 'Blue' ? 'party-id' : 'solo-id' })) };
    const s = toScoreboard(withParty, 'me');
    expect(s.groups.map((g) => g.rows.map((r) => r.party))).toEqual([[1, 1], [null]]);
    expect(JSON.stringify(s)).not.toMatch(/party-id|solo-id/);
  });
  it('groups everyone together in Deathmatch', () => {
    const s = toScoreboard(d('deathmatch'), 'me');
    expect(s.groups).toHaveLength(1);
    expect(s.groups[0].rows).toHaveLength(3);
    expect(s.rounds).toEqual([]);
  });
});

describe('Windows', () => {
  it('resets the view only if the account or region changes', () => {
    const a = { accessToken: '1', entitlement: 'e', puuid: 'p', region: 'na', shard: 'na', clientVersion: 'v' };
    expect(sameAccount(a, { ...a, accessToken: '2' })).toBe(true);
    expect(sameAccount(a, { ...a, puuid: 'q' })).toBe(false);
    expect(sameAccount(a, null)).toBe(false);
    expect(sameAccount(null, null)).toBe(true);
  });
});
