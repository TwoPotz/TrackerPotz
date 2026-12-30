import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { riotApi } from '../src/riot/api';
import { createSession } from '../src/riot/auth';
import { fetchCareer, type Career, type CareerQueue } from '../src/riot/career';
import { fetchLive, type LiveMatch } from '../src/riot/live';
import { likelyParties } from '../src/riot/parties';
import { StatsLoader, type Stats } from '../src/riot/stats';
import { AGENTS, FakeRiot, MAPS, MODES, uid, type PastPlayer } from './fakeRiot';

/**
 * Whole sessions against a simulated Riot. The comment above a test says what broke before.
 */
const NOW = Date.UTC(2026, 11, 1, 20);
const MIN = 60_000, DAY = 86_400_000;
const ALLIES = ['me', 'a1', 'a2', 'a3', 'a4'], ENEMIES = ['e1', 'e2', 'e3', 'e4', 'e5'];

let riot: FakeRiot;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  riot = new FakeRiot();
  vi.stubGlobal('fetch', riot.fetch);
});
afterEach(() => {
  // Holds in every scenario: only reads, and never the name of a hidden player outside my party.
  const hidden = [...riot.accounts.values()].filter((a) => a.incognito && ![riot.me, ...riot.partyMates].some((x) => a.id === uid(x))).map((a) => a.id);
  const asked = riot.namesRequested().filter((id) => hidden.includes(id));
  vi.unstubAllGlobals();
  vi.useRealTimers();
  expect(riot.forbidden).toEqual([]);
  expect(asked).toEqual([]);
});

/** Waits for a promise while the simulated clock runs, whatever waits or retries the code adds. */
async function run<T>(p: Promise<T>, limitMs = 5 * MIN): Promise<T> {
  let done = false;
  const end = () => { done = true; };
  p.then(end, end);
  for (let t = 0; !done && t < limitMs; t += 100) await vi.advanceTimersByTimeAsync(100);
  if (!done) throw new Error('Never finished');
  return p;
}

/** The app without its screens: the same calls Live.tsx makes on each poll. */
function app() {
  const api = riotApi(riot.session());
  const loader = new StatsLoader(api);
  const names = new Map<string, string>();
  const me = uid(riot.me);
  const mine = { matchId: '', members: new Set<string>() };
  const live = () => run(fetchLive(api, me, names, 'full', null, mine));
  const stats = (label: string): Promise<Stats> => run(loader.load(uid(label)));
  /** One poll that waits for everyone's stats. */
  const poll = async () => {
    const match = await live();
    await run(loader.show((match?.players ?? []).map((p) => p.puuid)).catch(() => {}));
    return { match, stats: loader.getSnapshot() };
  };
  const career = async (queue: CareerQueue = 'competitive') => {
    const seen: Career[] = [];
    await run(fetchCareer(api, loader, me, queue, [], (c) => seen.push(c) > 0));
    return seen.at(-1)!;
  };
  return { api, loader, names, live, stats, poll, career };
}

const side = (labels: string[], team: string, over: Partial<PastPlayer> = {}): PastPlayer[] =>
  labels.map((id) => ({ id, team, ...over }));
/** `n` old matches in which everyone in `labels` played. */
const history = (labels: string[], n: number, prefix = labels[0], queue = 'competitive') => {
  for (let i = 0; i < n; i++) {
    riot.past({
      id: `${prefix}-${i}`, queue, startedAt: NOW - DAY - i * 60 * MIN,
      players: [...side(labels, 'Blue'), ...side([`${prefix}-rival`], 'Red')],
    });
  }
};
const find = (m: LiveMatch | null, label: string) => m!.players.find((p) => p.puuid === uid(label));

describe('a full session', () => {
  it('goes from idle to agent select, the gap, the match and a second match', async () => {
    [...ALLIES, ...ENEMIES].forEach((p) => history([p], 5));
    const { live, poll } = app();
    expect(await live()).toBeNull();

    riot.agentSelect({ id: 'm1', allies: ALLIES, enemies: ENEMIES });
    let match = (await poll()).match!;
    expect(match).toMatchObject({ phase: 'pregame', queue: 'competitive', mapId: MAPS.ascent.toLowerCase() });
    expect(match.players.map((p) => p.agentId)).toEqual(['', '', '', '', '']);
    riot.hover('a1', AGENTS.jett.toUpperCase());
    expect(find(await live(), 'a1')!.agentId).toBe(AGENTS.jett);
    ALLIES.forEach((p) => riot.lock(p, AGENTS.sage));
    expect((await live())!.players.every((p) => p.agentId === AGENTS.sage)).toBe(true);

    riot.gap();
    expect(await live()).toBeNull();
    const before = riot.log.length;
    riot.inGame();
    const first = await poll();
    match = first.match!;
    expect(match).toMatchObject({ phase: 'ingame', id: uid('m1') });
    expect(match.players[0].isMe).toBe(true);
    expect(match.players.map((p) => p.enemy)).toEqual([...Array(5).fill(false), ...Array(5).fill(true)]);
    expect(Object.values(first.stats)).toHaveLength(10);
    expect(Object.values(first.stats).every((s) => s !== 'error' && s.matches === 5)).toBe(true);
    // Only the enemies were missing: rank and five matches each, plus names and the match itself.
    expect(riot.log.length - before).toBeLessThanOrEqual(2 + 1 + 5 * 6);

    riot.endMatch(Array(13).fill('Blue'));
    expect(await live()).toBeNull();
    riot.agentSelect({ id: 'm2', allies: ['me', 'a1', 'n1', 'n2', 'n3'], enemies: ['a2', 'n4', 'n5', 'n6', 'n7'] });
    match = (await live())!;
    expect(match).toMatchObject({ phase: 'pregame', id: uid('m2') });
    expect(find(match, 'a2')).toBeUndefined();
    riot.inGame();
    expect(find(await live(), 'a2')!.enemy).toBe(true);
  });

  it('drops a dodged lobby and starts the next one clean', async () => {
    const { live } = app();
    riot.agentSelect({ id: 'dodged', allies: ALLIES });
    await live();
    riot.idle();
    expect(await live()).toBeNull();
    riot.agentSelect({ id: 'next', allies: ['me', 'b1', 'b2', 'b3', 'b4'] });
    const next = await live();
    expect(next!.id).toBe(uid('next'));
    expect(find(next, 'a1')).toBeUndefined();
  });

  it('finds the new lobby while the old match still answers CLOSED', async () => {
    const { api, live } = app();
    riot.agentSelect({ id: 'new', allies: ALLIES });
    const old = { MatchID: 'old', State: 'CLOSED', Players: [{ Subject: uid('me'), TeamID: 'Blue' }] };
    vi.spyOn(api, 'corePlayer').mockResolvedValue({ MatchID: 'old' });
    vi.spyOn(api, 'coreMatch').mockResolvedValue(old);
    expect(await live()).toMatchObject({ phase: 'pregame', id: uid('new') });
  });

  it('drops a player who leaves the match', async () => {
    const { live } = app();
    riot.inGame({ id: 'm', seats: [...ALLIES.map((label) => ({ label, team: 'Blue' })), { label: 'e1', team: 'Red' }] });
    expect((await live())!.players).toHaveLength(6);
    riot.leave('a4');
    expect((await live())!.players).toHaveLength(5);
  });

  it('keeps loading stats after the match ends', async () => {
    history(ALLIES, 2);
    riot.latencyMs = 300;
    const { loader, live } = app();
    riot.agentSelect({ id: 'm', allies: ALLIES });
    riot.inGame();
    const jobs = (await live())!.players.map((p) => loader.load(p.puuid));
    riot.endMatch(Array(13).fill('Blue'));
    expect(await live()).toBeNull();
    expect((await run(Promise.all(jobs))).every((s) => s.matches >= 2)).toBe(true);
  });
});

describe('privacy', () => {
  it('asks for no enemy data in agent select, even if Riot sends the enemy team', async () => {
    [...ALLIES, ...ENEMIES].forEach((p) => history([p], 1));
    riot.agentSelect({ id: 'm', allies: ALLIES, enemies: ENEMIES, over: { leakEnemies: true } });
    const { match } = await app().poll();
    expect(match!.players.map((p) => p.puuid).sort()).toEqual(ALLIES.map(uid).sort());
    expect(ENEMIES.filter((e) => riot.touched(e))).toEqual([]);
  });

  it('hides players who are hidden or whose setting is missing, with stats', async () => {
    riot.player('a1', { incognito: true });
    history(['a1'], 2);
    riot.inGame({
      id: 'm', seats: [
        { label: 'me', team: 'Blue' }, { label: 'a1', team: 'Blue' },
        { label: 'a2', team: 'Blue', over: { PlayerIdentity: undefined } },
      ],
    });
    const { match, stats } = await app().poll();
    expect(find(match, 'a1')).toMatchObject({ hidden: true, name: null });
    expect(find(match, 'a2')).toMatchObject({ hidden: true, name: null });
    expect(stats[uid('a1')]).toMatchObject({ matches: 2 });
    expect(riot.namesRequested()).toEqual([uid('me')]);
  });

  it('names hidden players of my own party, and nobody else hidden, from agent select to the match', async () => {
    for (const p of ['a1', 'a2', 'e1']) riot.player(p, { incognito: true });
    riot.partyMates = ['a1'];
    const names = async () => (await live())!.players.filter((p) => p.name).map((p) => p.puuid);
    const { live } = app();
    riot.agentSelect({ id: 'm', allies: ['me', 'a1', 'a2'] });
    expect(await names()).toEqual(['me', 'a1'].map(uid));
    riot.inGame({ id: 'm', seats: [
      ...['me', 'a1', 'a2'].map((label) => ({ label, team: 'Blue' })), { label: 'e1', team: 'Red' },
    ] });
    expect(await names()).toEqual(['me', 'a1'].map(uid));
    expect(riot.namesRequested()).toEqual(['me', 'a1'].map(uid));
  });

  it('stops showing a name as soon as the player hides it', async () => {
    const { live } = app();
    riot.agentSelect({ id: 'm', allies: ALLIES });
    expect(find(await live(), 'a1')!.name).toBe('a1#FAKE');
    riot.player('a1', { incognito: true });
    riot.log.length = 0;
    expect(find(await live(), 'a1')).toMatchObject({ hidden: true, name: null });
    expect(riot.namesRequested()).toEqual([]);
    riot.player('a1', { incognito: false });
    expect(find(await live(), 'a1')!.name).toBe('a1#FAKE');
  });

  it('keeps no names from the match history', async () => {
    riot.player('a1', { gameName: 'TopSecret', incognito: true });
    history(['me', 'a1'], 2);
    const { career, stats, loader } = app();
    await stats('a1');
    expect(JSON.stringify([await career(), loader.loaded])).not.toContain('TopSecret');
  });
});

describe('modes', () => {
  it('handles Deathmatch, where every player is their own team', async () => {
    const people = ['me', ...Array.from({ length: 11 }, (_, i) => `d${i}`)];
    riot.inGame({ id: 'm', queue: 'deathmatch', mode: MODES.deathmatch, seats: people.map((label) => ({ label, team: uid(label) })) });
    const { live, loader } = app();
    const match = (await live())!;
    expect(match.players.filter((p) => !p.enemy).map((p) => p.puuid)).toEqual([uid('me')]);
    expect(likelyParties(match, loader.loaded)).toEqual({});
  });

  it('handles the range: one player, no queue', async () => {
    riot.inGame({ id: 'm', custom: true, map: MAPS.range, mode: MODES.range, seats: [{ label: 'me', team: 'Blue' }] });
    expect(await app().live()).toMatchObject({ queue: '', mapId: MAPS.range.toLowerCase(), players: [{ isMe: true, enemy: false }] });
  });

  it('handles a custom game with uneven teams, unknown agents and maps', async () => {
    riot.agentSelect({ id: 'm', custom: true, map: '/Game/Maps/New/New', allies: ['me'], enemies: ['e1', 'e2'] });
    riot.inGame();
    riot.hover('e1', 'NEW-AGENT');
    const match = await app().live();
    expect(match).toMatchObject({ queue: '', mapId: '/Game/Maps/New/New'.toLowerCase() });
    expect(find(match, 'e1')!.agentId).toBe('new-agent');
  });

  it('reports Team Deathmatch and unknown queues as team modes, with points as the score', async () => {
    const teams = [
      { teamId: 'Blue', won: true, roundsPlayed: 1, roundsWon: 1, numPoints: 100 },
      { teamId: 'Red', won: false, roundsPlayed: 1, roundsWon: 0, numPoints: 87 }];
    const players = [...side(['me'], 'Blue'), ...side(['e1'], 'Red')];
    riot.past({ id: 'tdm', queue: 'hurm', mode: MODES.hurm, startedAt: NOW - DAY, players, rounds: ['Blue'], over: { teams } });
    riot.past({ id: 'odd', queue: 'brandnew', startedAt: NOW - 2 * DAY, players });
    const { matches } = await app().career('all');
    expect(matches.map((m) => [m.queue, m.result, m.score])).toEqual([['hurm', 'win', '100–87'], ['brandnew', 'win', '13–7']]);
  });

  it('survives matches without teams, rounds or length, and players without stats', async () => {
    riot.past({
      id: 'thin', queue: '', startedAt: NOW - DAY, lengthMs: null, over: { teams: null, roundResults: null },
      players: [...side(['me'], 'Blue'), { id: 'watcher', team: 'Red', observer: true }],
    });
    const { matches: [m] } = await app().career('all');
    expect(m).toMatchObject({ result: null, score: '', hs: null });
    expect(m.scoreboard.groups.flatMap((g) => g.rows)).toHaveLength(1);
    expect(m.scoreboard.minutes).toBe(0);
  });

  // Before, career.ts and scoreboard.ts:30 only recognize Deathmatch by its queue. In a custom one queueID is '' and each player is their own
  // "team", so it counts as a win or loss against a random rival and gets into the averages.
  it('leaves a custom Deathmatch out of the averages', async () => {
    riot.past({
      id: 'cdm', queue: '', mode: MODES.deathmatch, startedAt: NOW - DAY, rounds: [uid('e1')],
      players: ['me', 'e1', 'e2'].map((id) => ({ id, team: uid(id) })),
    });
    const { matches, totals } = await app().career('all');
    expect(matches[0].result).toBeNull();
    expect(totals).toMatchObject({ kills: 0, losses: 0 });
  });

  // Before, live.ts lists coaches (IsCoach) as if they played: an 11th row, which also breaks the no-scroll layout.
  it('leaves coaches out of the live teams', async () => {
    riot.inGame({
      id: 'm', custom: true, seats: [
        ...ALLIES.map((label) => ({ label, team: 'Blue' })), ...ENEMIES.map((label) => ({ label, team: 'Red' })),
        { label: 'coach', team: 'Blue', over: { IsCoach: true } }],
    });
    expect((await app().live())!.players).toHaveLength(10);
  });

  // Before, content.ts keys maps by exact text; agents are compared in lower case, maps aren't.
  it('finds a map whose ID arrives in different case', async () => {
    const catalog: Record<string, any[]> = {
      agents: [], maps: [{ mapUrl: MAPS.ascent, displayName: 'Ascent' }], seasons: [],
      competitivetiers: [{ uuid: 't', tiers: [] }],
    };
    const content = await loadFrom(catalog);
    riot.inGame({ id: 'm', map: MAPS.ascent.toLowerCase(), seats: [{ label: 'me', team: 'Blue' }] });
    expect(content.maps[(await app().live())!.mapId]?.name).toBe('Ascent');
  });

  // Before, content.ts uses Promise.all: one failing catalog drops the agents, maps and ranks that did arrive.
  it('keeps the rest of the catalog when one part fails', async () => {
    const content = await loadFrom({ agents: [{ uuid: 'x', displayName: 'Jett' }], maps: [], competitivetiers: [{ uuid: 't', tiers: [] }] });
    expect(content.agents.x.name).toBe('Jett');
  });
});

async function loadFrom(catalog: Record<string, any[]>) {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = catalog[new URL(url).pathname.split('/')[2]];
    return new Response(JSON.stringify({ data }), { status: data ? 200 : 503 });
  });
  // The catalog stays in memory: each test needs its own.
  vi.resetModules();
  const { loadContent } = await import('../src/riot/content');
  try { return await run(loadContent()); } finally { vi.stubGlobal('fetch', riot.fetch); }
}

describe('stats', () => {
  it('gives an unranked player without history empty stats, not an error', async () => {
    riot.player('new', { tier: null });
    expect(await app().stats('new')).toEqual({ tier: null, matches: 0, kd: null, hs: null, win: null });
  });

  it('accepts 404 for rank and history', async () => {
    riot.fail({ on: ['updates'], status: 404 });
    expect(await app().stats('ghost')).toMatchObject({ tier: null, matches: 0 });
  });

  it('downloads a shared match once and asks for nothing again on the next poll', async () => {
    history(ALLIES, 5);
    ENEMIES.forEach((p) => history([p], 5));
    riot.agentSelect({ id: 'm', allies: ALLIES, enemies: ENEMIES });
    riot.inGame();
    const { poll } = app();
    await poll();
    expect(riot.requests('details')).toHaveLength(5 + 25);
    expect(riot.requests('updates', 'mmr', 'history', 'names')).toHaveLength(10 + 1);
    // The next poll only checks the match.
    riot.log.length = 0;
    await poll();
    expect(riot.log).toHaveLength(2);
  });

  it('recovers after a 5xx, a lost connection or a timeout', async () => {
    history(['a1'], 2);
    const { stats } = app();
    for (const fault of [{ status: 503 }, { network: true }]) {
      riot.fail({ on: ['updates', 'details'], ...fault });
      await stats('a1').catch(() => {});
      riot.recover();
    }
    riot.latencyMs = 20_000;
    await stats('a1').catch(() => {});
    riot.latencyMs = 0;
    expect(await stats('a1')).toMatchObject({ matches: 2 });
  });

  it('reports an expired token as expired, and works with the new one', async () => {
    const old = app();
    riot.expireToken();
    await expect(old.live()).rejects.toMatchObject({ expired: true });
    await expect(old.stats('a1')).rejects.toMatchObject({ expired: true });
    expect(await app().live()).toBeNull();
  });

  // Before, stats.ts lets the 404 of one match through (career.ts handles it), so the player shows "Retrying…" forever and
  // every poll repeats their requests.
  it('shows a player whose history has one match without details', async () => {
    history(['a1'], 3);
    riot.forget('a1-1');
    expect(await app().stats('a1')).toMatchObject({ matches: 2 });
  });

  // Before, stats.ts caches a player for as long as the app is open: after a match, everyone keeps the old rank and K/D.
  it('updates my rank and stats in the next match', async () => {
    history(['me'], 2);
    const { poll } = app();
    riot.agentSelect({ id: 'm1', allies: ALLIES, enemies: ENEMIES });
    riot.inGame();
    expect((await poll()).stats[uid('me')]).toMatchObject({ tier: 12, matches: 2 });
    await vi.advanceTimersByTimeAsync(40 * MIN);
    riot.player('me', { tier: 13 });
    riot.endMatch(Array(13).fill('Blue'));
    await poll();
    await vi.advanceTimersByTimeAsync(10 * MIN);
    riot.agentSelect({ id: 'm2', allies: ALLIES, enemies: ENEMIES });
    expect((await poll()).stats[uid('me')]).toMatchObject({ tier: 13, matches: 3 });
  });

  // Before, http.ts turns a broken 200 body into null, which here means "no rank", and stats.ts caches it for the session.
  it('does not take a broken answer for an unranked player', async () => {
    history(['a1'], 1);
    riot.fail({ on: 'updates', times: 1, status: 200, text: '{"Subject": "x", "Mat' });
    const { stats } = app();
    await stats('a1').catch(() => {});
    expect(await stats('a1')).toMatchObject({ tier: 12 });
  });

  // Before, stats.ts is first come, first served, with no way to drop players: after a dodge, the new lobby waits for the old one.
  it('loads the new lobby before the players left over from a dodged one', async () => {
    ALLIES.forEach((p) => history([p], 5));
    history(['b1'], 5);
    const { live, loader, stats } = app();
    riot.latencyMs = 100;
    riot.agentSelect({ id: 'dodged', allies: ALLIES });
    const old = [loader.show((await live())!.players.map((p) => p.puuid))];
    riot.agentSelect({ id: 'next', allies: ['me', 'b1'] });
    const next = loader.show((await live())!.players.map((p) => p.puuid));
    await stats('b1');
    // Ten are for this lobby; the old one alone needs 25.
    expect(riot.requests('details').length).toBeLessThan(25);
    await run(Promise.allSettled([...old, next]));
  });

  // Nothing reads Retry-After: after a 429, stats.ts goes straight on to the next player, and all ten get rejected.
  it('sends nothing to the stats server while Riot asks to wait', async () => {
    riot.fail({ on: 'updates', times: 1, status: 429, retryAfter: 10 });
    riot.inGame({ id: 'm', seats: ALLIES.map((label) => ({ label, team: 'Blue' })) });
    const start = Date.now();
    await app().poll();
    expect(riot.requests('updates', 'details').filter((e) => e.at < start + 9_000).length).toBeLessThanOrEqual(3);
  });

  // The same with an expired token: the queue still asks for the other players with a token that can't work.
  it('stops after the first expired token', async () => {
    const { poll } = app();
    riot.inGame({ id: 'm', seats: ALLIES.map((label) => ({ label, team: 'Blue' })) });
    riot.fail({ on: ['updates', 'details'], status: 400, code: 'BAD_CLAIMS' });
    await poll();
    expect(riot.requests('updates', 'details').length).toBeLessThanOrEqual(3);
  });
});

describe('names', () => {
  // Before, live.ts awaits the names without a catch: if only the name service fails, the whole match disappears or never shows up.
  it('shows the match when the name service is down', async () => {
    riot.agentSelect({ id: 'm', allies: ALLIES });
    riot.fail({ on: 'names', status: 503 });
    expect((await app().live())!.players).toHaveLength(5);
  });

  // Before, live.ts doesn't remember an empty name, so one such player means one more request on every poll (5 s in agent select).
  it('asks only once for an account without a name', async () => {
    riot.player('a1', { gameName: '', tagLine: '' });
    riot.agentSelect({ id: 'm', allies: ALLIES });
    const { live } = app();
    for (let i = 0; i < 5; i++) await live();
    expect(riot.requests('names')).toHaveLength(1);
  });
});

describe('career', () => {
  const ranked = (id: string, startedAt: number, winner: string, rr = 0, over: Partial<PastPlayer> = {}) =>
    riot.past({ id, startedAt, winner, rr: { me: rr }, players: [...side(['me'], 'Blue', over), ...side(['e1'], 'Red')] });

  it('adds up RR by elapsed time, whatever the time zone', async () => {
    ranked('in', NOW - 7 * DAY + MIN, 'Blue', 20);
    ranked('out', NOW - 7 * DAY - MIN, 'Blue', 25);
    const zone = process.env.TZ;
    try {
      for (const tz of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
        process.env.TZ = tz;
        expect((await app().career()).rank.week).toEqual({ rr: 20, games: 1 });
      }
    } finally {
      if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
    }
  });

  it('ends a streak at a draw', async () => {
    ranked('1', NOW - 1 * DAY, 'Blue');
    ranked('2', NOW - 2 * DAY, 'draw');
    ranked('3', NOW - 3 * DAY, 'Blue');
    const { insights, totals } = await app().career();
    expect(insights.streak).toEqual({ result: 'win', count: 1 });
    expect(totals).toMatchObject({ wins: 2, losses: 0 });
    ranked('0', NOW - MIN, 'draw');
    expect((await app().career()).insights.streak).toBeNull();
  });

  it('is empty, not broken, for a new account', async () => {
    riot.player('me', { tier: null });
    expect(await app().career()).toMatchObject({
      rank: { tier: null, rr: null, peak: null, week: { rr: 0, games: 0 } }, matches: [], totals: { kd: null } });
  });

  it('needs at most 24 requests, and four to refresh', async () => {
    for (let i = 0; i < 25; i++) ranked(`r${i}`, NOW - (i + 1) * 60 * MIN, 'Blue');
    const { career } = app();
    expect((await career()).matches).toHaveLength(20);
    expect(riot.log.length).toBeLessThanOrEqual(24);
    riot.log.length = 0;
    await career();
    expect(riot.log.length).toBeLessThanOrEqual(4);
  });

  it('reuses in Live the matches that Career downloaded', async () => {
    history(['me'], 5);
    const { career, stats } = app();
    await career();
    await stats('me');
    expect(riot.requests('details')).toHaveLength(5);
  });

  // Before, career.ts reads a single page of 20 updates, so anyone with more ranked games in a week gets a wrong "RR · 7 DAYS".
  it('counts every ranked game of the last 7 days', async () => {
    for (let i = 0; i < 25; i++) ranked(`r${i}`, NOW - (i + 1) * 5 * 60 * MIN, 'Blue', 10);
    expect((await app().career()).rank.week).toEqual({ rr: 250, games: 25 });
  });
});

describe('sign-in', () => {
  it('creates a session that the game servers accept', async () => {
    const s = await run(createSession({ accessToken: riot.session().accessToken, idToken: 'id' }));
    expect(s).toMatchObject({ puuid: uid('me'), region: 'eu', shard: 'eu' });
    expect(await run(fetchLive(riotApi(s), s.puuid, new Map()))).toBeNull();
  });
});
