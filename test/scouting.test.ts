import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Content } from '../src/riot/content';
import type { LiveMatch, Player } from '../src/riot/live';
import { composition, scoutTeam, streakOf } from '../src/riot/scouting';

const role = (name: string) => ({ name, icon: '' });
const content: Content = {
  agents: {
    jett: { name: 'Jett', icon: '', role: role('Duelist') }, raze: { name: 'Raze', icon: '', role: role('Duelist') },
    omen: { name: 'Omen', icon: '', role: role('Controller') }, clove: { name: 'Clove', icon: '', role: role('Controller') },
    sova: { name: 'Sova', icon: '', role: role('Initiator') }, sage: { name: 'Sage', icon: '', role: role('Sentinel') },
    brandnew: { name: 'New', icon: '' },
  },
  maps: {}, tiers: {}, preAscendantSeasons: [],
};
const p = (puuid: string, agentId = '', over: Partial<Player> = {}): Player =>
  ({ puuid, agentId, isMe: puuid === 'me', enemy: false, hidden: false, name: `${puuid}#T`, ...over });
const live = (players: Player[], over: Partial<LiveMatch> = {}): LiveMatch =>
  ({ id: 'm', phase: 'pregame', mapId: 'ascent', queue: 'competitive', players, ...over });
/** One past match; every listed player is on the same team. */
const game = (time: number, won: boolean | null, agents: Record<string, string>, mapId = 'bind', queueID = 'competitive') => ({
  matchInfo: { mapId, queueID, gameStartMillis: time },
  teams: [{ teamId: 'Blue', won: won === true }, { teamId: 'Red', won: won === false }],
  players: Object.entries(agents).map(([subject, characterId]) =>
    ({ subject, characterId, teamId: 'Blue', stats: { kills: 20, deaths: 10 } })),
});
const stats = (matches: number) => ({ tier: 16, matches, kd: 1, hs: 20, win: 50 });
const scout = (match: LiveMatch, loaded: any[], st = {}, meLocked = false) =>
  scoutTeam({ match, stats: st, loaded, content, meLocked });

describe('composition', () => {
  it('counts roles and lists the missing and repeated ones', () => {
    expect(composition(['jett', 'raze', 'omen', 'sova', ''], content.agents)).toMatchObject({
      roles: [{ name: 'Controller', count: 1 }, { name: 'Duelist', count: 2 }, { name: 'Initiator', count: 1 }, { name: 'Sentinel', count: 0 }],
      missing: ['Sentinel'], repeated: ['Duelist'], undecided: 1,
    });
  });
  it('says nothing without role data', () => {
    expect(composition(['jett'], {})).toBeNull();
    expect(composition(['jett', 'brandnew'], content.agents)).toBeNull();
    expect(composition(['jett', 'unheard-of'], content.agents)).toBeNull();
    expect(scout(live([p('me')], { queue: 'hurm' }), []).composition).toBeNull();
  });
});

describe('allies', () => {
  it('gives the record on the current pick within the last matches, newest first', () => {
    const loaded = [
      game(1, true, { a: 'JETT' }), // Older than the sample: known only through a teammate.
      game(3, false, { a: 'sova' }), game(5, true, { a: 'JETT' }), game(4, true, { a: 'JETT' }),
      game(9, false, { a: 'JETT' }, 'bind', 'deathmatch'),
    ];
    const [a] = scout(live([p('a', 'jett')]), loaded, { a: stats(3) }).allies;
    expect(a).toMatchObject({
      sample: 3, loading: false, pick: { games: 2, wins: 2, losses: 0, kd: 2 }, streak: { result: 'win', count: 2 },
      recentAgents: [{ agentId: 'jett', games: 2 }, { agentId: 'sova', games: 1 }],
    });
    expect(scout(live([p('a', 'sage')]), loaded, { a: stats(3) }).allies[0].pick).toMatchObject({ games: 0 });
  });
  it('claims nothing until that player has loaded', () => {
    const loaded = [game(1, true, { a: 'jett' })];
    for (const state of [undefined, 'error']) {
      expect(scout(live([p('a', 'jett')]), loaded, { a: state }).allies[0])
        .toMatchObject({ loading: true, sample: 0, pick: null, recentAgents: [], streak: null });
    }
  });
  it('shows only the pick of a hidden player, and never their name', () => {
    const loaded = [game(2, true, { h: 'jett' }), game(1, true, { h: 'sova' })];
    const [h] = scout(live([p('h', 'jett', { hidden: true, name: 'leak#1' })]), loaded, { h: stats(2) }).allies;
    expect(h).toMatchObject({ name: null, recentAgents: [], streak: null, sample: 2, pick: { games: 1, wins: 1 } });
  });
  it('never includes enemies', () => {
    const match = live([p('me', 'jett'), p('x', 'sage', { enemy: true })], { phase: 'ingame' });
    const result = scout(match, [game(1, true, { x: 'sage' })], { x: stats(1) });
    expect(result.allies.map((a) => a.puuid)).toEqual(['me']);
    expect(result.composition!.missing).toContain('Sentinel');
  });
  it('counts streaks from two equal results', () => {
    const r = (...xs: ('win' | 'loss' | 'draw')[]) => streakOf(xs.map((result) => ({ result })));
    expect([r(), r('win'), r('draw', 'draw'), r('win', 'loss')]).toEqual([null, null, null, null]);
    expect(r('loss', 'loss', 'draw')).toEqual({ result: 'loss', count: 2 });
    expect(r('win', 'win', 'win')).toEqual({ result: 'win', count: 3 });
  });
});

describe('the user', () => {
  const loaded = [
    game(1, true, { me: 'omen' }), game(2, true, { me: 'omen' }, 'ascent'), game(3, false, { me: 'omen' }, 'ascent', 'unrated'),
    game(4, true, { me: 'clove' }), game(5, null, { me: 'sage' }, 'ascent'), game(6, true, { me: 'jett' }),
    game(7, true, { me: 'clove' }, 'ascent', 'spikerush'),
  ];
  const team = (mine: string) => live([p('me', mine), p('a', 'raze'), p('b', 'sova')]);
  it('suggests their best free agent for each missing role', () => {
    const { fills } = scout(team(''), loaded);
    // Omen has three games; Clove's single win isn't enough to go first.
    expect(fills.map((f) => [f.agentId, f.role, f.record.wins, f.record.games])).toEqual([['omen', 'Controller', 2, 3], ['sage', 'Sentinel', 0, 1]]);
    const taken = live([p('me'), p('a', 'omen'), p('b', 'sova')]);
    expect(scout(taken, loaded).fills.map((f) => f.agentId)).toEqual(['jett', 'sage']);
  });
  it('suggests nothing if switching opens a gap, after locking or once the match starts', () => {
    expect(scout(team('jett'), loaded).fills).toHaveLength(2);
    expect(scout(team('sage'), loaded).fills).toEqual([]);
    expect(scout(team('jett'), loaded, {}, true).fills).toEqual([]);
    expect(scout({ ...team('jett'), phase: 'ingame' }, loaded).fills).toEqual([]);
  });
  it('gives their record on the map, counting draws and leaving out other modes', () => {
    expect(scout(team(''), loaded).map).toMatchObject({ games: 3, wins: 1, losses: 1 });
    expect(scout({ ...team(''), mapId: 'haven' }, loaded).map).toBeNull();
    expect(scout({ ...team(''), mapId: '' }, [game(1, true, { me: 'omen' }, '')]).map).toBeNull();
  });
});

describe('content', () => {
  const DATA: Record<string, unknown> = {
    agents: [
      { uuid: 'j', displayName: 'Jett', displayIcon: 'i', role: { displayName: 'Duelist', displayIcon: 'r' }, abilities: ['big'] },
      { uuid: 'n', displayName: 'New', displayIcon: 'i', role: null }],
    maps: [{ mapUrl: '/a', displayName: 'Ascent', listViewIcon: null }],
    competitivetiers: [{ tiers: [] }, { tiers: [{ tier: 3, tierName: 'IRON 1', color: 'aabbccff', largeIcon: null }] }],
  };
  const part = (url: string) => new URL(url).pathname.split('/').pop()!;
  const serve = (fail: (name: string, nth: number) => number | null = () => null) => {
    const counts: Record<string, number> = {};
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const name = part(url);
      const status = fail(name, (counts[name] = (counts[name] ?? 0) + 1));
      return status ? new Response('{}', { status }) : new Response(JSON.stringify({ data: DATA[name] }));
    }));
    return counts;
  };
  // A fresh module each time: downloaded parts stay in memory.
  const load = async () => { vi.resetModules(); return import('../src/riot/content'); };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('keeps only the needed fields, with an optional role, and downloads once per launch', async () => {
    const counts = serve();
    const { loadContent } = await load();
    const updates: Content[] = [];
    const c = await loadContent((x) => updates.push(x));
    expect(c.agents).toEqual({ j: { name: 'Jett', icon: 'i', role: { name: 'Duelist', icon: 'r' } }, n: { name: 'New', icon: 'i' } });
    expect(c.maps).toEqual({ '/a': { name: 'Ascent', image: '' } });
    expect(c.tiers).toEqual({ 3: { name: 'Iron 1', icon: '', color: '#aabbcc' } });
    expect(updates).toHaveLength(3);
    expect(updates.at(-1)).toEqual(c);
    expect(await loadContent()).toEqual(c);
    expect(counts).toEqual({ agents: 1, maps: 1, competitivetiers: 1 });
  });
  it('retries a passing failure', async () => {
    const counts = serve((name, nth) => (name === 'agents' && nth < 3 ? 503 : null));
    const job = (await load()).loadContent();
    await vi.runAllTimersAsync();
    expect((await job).agents.j.name).toBe('Jett');
    expect(counts).toEqual({ agents: 3, maps: 1, competitivetiers: 1 });
  });
  it('gives what it has if one part fails, and asks only for that part next time', async () => {
    let down = true;
    const counts = serve((name) => (down && name === 'maps' ? 404 : null));
    const { loadContent } = await load();
    const c = await loadContent();
    expect([Object.keys(c.agents).length, c.maps]).toEqual([2, {}]);
    down = false;
    expect((await loadContent()).maps['/a'].name).toBe('Ascent');
    expect(counts).toEqual({ agents: 1, maps: 2, competitivetiers: 1 });
  });
  it('throws if nothing could be downloaded, and keeps the seasons list stable', async () => {
    serve(() => 404);
    const { loadContent, EMPTY_CONTENT } = await load();
    await expect(loadContent()).rejects.toMatchObject({ status: 404 });
    serve();
    expect((await loadContent()).preAscendantSeasons).toBe(EMPTY_CONTENT.preAscendantSeasons);
    expect(new Set(EMPTY_CONTENT.preAscendantSeasons).size).toBe(17);
  });
});
