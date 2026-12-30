import { describe, expect, it, vi } from 'vitest';
import type { RiotApi } from '../src/riot/api';
import { fetchLive, parsePregame, reuse, type LiveMatch } from '../src/riot/live';
import { advance, failed, newTrack, nextProbe, waitFor, type Phase, type Track } from '../src/riot/polling';

const S = 1_000;
const ally = (Subject: string, CharacterSelectionState = '', over = {}) => ({
  Subject, CharacterID: CharacterSelectionState && 'JETT', CharacterSelectionState, CompetitiveTier: 0,
  PlayerIdentity: { Incognito: false }, ...over,
});
const pregame = (players: any[], over = {}) => ({
  ID: 'm', MapID: 'ascent', QueueID: 'competitive', PregameState: 'character_select_active',
  PhaseTimeRemainingNS: 60e9, AllyTeam: { TeamID: 'Blue', Players: players },
  EnemyTeamLockCount: 4, EnemyTeam: { TeamID: 'Red', Players: [ally('enemy', 'locked')] }, ...over,
});
const parse = (players: any[], over = {}, now = 0) => parsePregame(pregame(players, over), 'me', now);

describe('agent select parsing', () => {
  it('reads pick state, time left, side and provisional rank', () => {
    const m = parse([ally('a', 'locked'), ally('b', 'selected', { CompetitiveTier: 16 }), ally('me')], {}, 5_000);
    expect(m.players.map((p) => [p.puuid, p.pick, p.tier])).toEqual(
      [['me', 'none', undefined], ['a', 'locked', undefined], ['b', 'hovering', 16]]);
    expect(m.clock!.endsAt).toBe(65_000);
    expect(m.side).toBe('defense');
  });
  it('omits what it cannot know', () => {
    const m = parsePregame({ ID: 'm', QueueID: 'hurm', AllyTeam: { TeamID: 'Red', Players: [{ Subject: 'x' }] } }, 'me', 0);
    expect(m).toMatchObject({ side: undefined, clock: undefined, finished: false });
    expect(m.players[0]).toMatchObject({ pick: 'none', hidden: true, name: null });
  });
  it('carries nothing about the enemy team', () => {
    const a = parse([ally('me')]);
    expect(a).toEqual(parse([ally('me')], { EnemyTeam: null, EnemyTeamLockCount: 0 }));
    expect(a.players.map((p) => p.puuid)).toEqual(['me']);
  });
});

describe('unchanged polls', () => {
  it('returns the same object, and keeps the players that did not change', () => {
    const first = parse([ally('me'), ally('a')]);
    // Same deadline, read 200 ms late.
    expect(reuse(first, parse([ally('me'), ally('a')], { PhaseTimeRemainingNS: 57e9 }, 3_200))).toBe(first);
    const next = reuse(first, parse([ally('me'), ally('a', 'locked')]));
    expect(next.players[0]).toBe(first.players[0]);
    expect(next.players[1]).not.toBe(first.players[1]);
  });
  it('keeps the earliest deadline, also when Riot repeats a reading, and accepts an extension', () => {
    const first = parse([ally('me')]);
    expect(reuse(first, parse([ally('me')], {}, 30_000)).clock!.endsAt).toBe(60_000);
    expect(reuse(first, parse([ally('me')], { PhaseTimeRemainingNS: 20e9 }, 30_000)).clock!.endsAt).toBe(50_000);
    expect(reuse(first, parse([ally('me')], { PhaseTimeRemainingNS: 59e9 }, 30_000)).clock!.endsAt).toBe(89_000);
  });
});

/** A fake Riot: queue, agent select and, unless someone dodges, a gap and a match. Counts requests. */
function world(over: { queue?: number; lock?: number; end?: number; core?: number; over?: number } = {}) {
  const at = { queue: 120 * S, lock: 185 * S, end: 200 * S, core: 208 * S, over: 208 * S + 35 * 60 * S, ...over };
  const w = { now: 0, requests: 0, names: [] as string[] };
  const count = <T,>(f: () => T) => async () => { w.requests++; return f(); };
  const inPre = () => w.now >= at.queue && w.now < at.end;
  const inCore = () => w.now >= at.core && w.now < at.over;
  const api = {
    pregamePlayer: count(() => (inPre() ? { MatchID: 'm' } : null)),
    pregameMatch: count(() => (inPre() ? pregame(
      ['me', 'a', 'b', 'c'].map((id) => ally(id, w.now >= at.lock ? 'locked' : '')).concat(
        ally('ghost', w.now >= at.lock ? 'locked' : '', { PlayerIdentity: { Incognito: true } })),
      { PhaseTimeRemainingNS: (at.queue + 80 * S - w.now) * 1e6 || 1 }) : null)),
    corePlayer: count(() => (inCore() ? { MatchID: 'm' } : null)),
    coreMatch: count(() => (inCore() ? { MatchID: 'm', State: 'IN_PROGRESS', MapID: 'ascent', Players:
      ['me', 'a', 'b', 'c', 'ghost', 'x'].map((Subject) => ({ Subject, TeamID: Subject === 'x' ? 'Red' : 'Blue', CharacterID: 'JETT',
        PlayerIdentity: { Incognito: Subject === 'ghost' } })) } : null)),
    names: async (ids: string[]) => { w.requests++; w.names.push(...ids); return ids.map((i) => ({ Subject: i, GameName: i, TagLine: 'T' })); },
  } as unknown as RiotApi;
  return { w, api, at };
}

async function run(sim: ReturnType<typeof world>, until: number) {
  const { w, api } = sim;
  let t = newTrack(0);
  const names = new Map<string, string>();
  const seen: { at: number; phase: Phase; match: LiveMatch | null; cancelled: boolean; requests: number }[] = [];
  for (let first = true; w.now < until; first = false) {
    const before = w.requests;
    t = advance(t, await fetchLive(api, 'me', names, first ? 'full' : nextProbe(t), t.match), w.now);
    seen.push({ at: w.now, phase: t.phase, match: t.match, cancelled: t.cancelled, requests: w.requests - before });
    w.now += waitFor(t, w.now);
  }
  return seen;
}

/** The polling before this module: a full check every 10, 5 or 30 seconds. */
async function runOld({ w, api }: ReturnType<typeof world>, until: number) {
  const names = new Map<string, string>();
  const seen: { at: number; phase: string | undefined; requests: number }[] = [];
  while (w.now < until) {
    const before = w.requests;
    const live = await fetchLive(api, 'me', names);
    seen.push({ at: w.now, phase: live?.phase, requests: w.requests - before });
    w.now += !live ? 10 * S : live.phase === 'pregame' ? 5 * S : 30 * S;
  }
  return seen;
}

describe('polling', () => {
  vi.useFakeTimers({ now: 0 });
  const sync = <T extends ReturnType<typeof world>>(sim: T) => {
    // parsePregame reads the clock through Date.now.
    let now = 0;
    Object.defineProperty(sim.w, 'now', { get: () => now, set: (v) => { now = v; vi.setSystemTime(v); } });
    vi.setSystemTime(0);
    return sim;
  };

  it('makes fewer requests than before in every phase of a match', async () => {
    const until = 208 * S + 36 * 60 * S;
    const a = sync(world()); const after = await run(a, until);
    const b = sync(world()); const before = await runOld(b, until);
    const slice = (seen: { at: number; requests: number }[], from: number, to: number) =>
      seen.filter((x) => x.at >= from && x.at < to).reduce((n, x) => n + x.requests, 0);
    const { queue, end, core, over } = a.at;
    const table = ([['queue', 0, queue], ['agent select', queue, end], ['gap', end, core], ['match', core, over], ['total', 0, until]] as const)
      .map(([name, from, to]) => ({ name, before: slice(before, from, to), after: slice(after, from, to) }));
    if (process.env.SHOW) {
      const found = (seen: any[], phase: string, t: number) => (seen.find((x) => x.phase === phase).at - t) / S;
      console.table(table);
      console.log('match found after (s): before', found(before, 'ingame', core), 'after', found(after, 'ingame', core));
    }
    for (const row of table) if (row.name !== 'gap') expect(row.after, row.name).toBeLessThan(row.before);
  });

  it('notices agent select and the match sooner, whatever the timing', async () => {
    const delay = async (runner: typeof run | typeof runOld, phase: string, shift: number) => {
      const sim = sync(world({ queue: 120 * S + shift, core: 208 * S + shift }));
      const seen = await runner(sim, 260 * S);
      return (seen as { at: number; match?: LiveMatch | null; phase?: string }[])
        .find((x) => (x.match?.phase ?? x.phase) === phase)!.at - (phase === 'pregame' ? sim.at.queue : sim.at.core);
    };
    for (const phase of ['pregame', 'ingame']) {
      const shifts = Array.from({ length: 30 }, (_, i) => i * 500);
      const stat = async (runner: typeof run | typeof runOld) => {
        const all: number[] = [];
        for (const shift of shifts) all.push(await delay(runner, phase, shift));
        return { mean: all.reduce((x, y) => x + y, 0) / all.length / S, worst: Math.max(...all) / S };
      };
      const before = await stat(runOld), after = await stat(run);
      if (process.env.SHOW) console.log(phase, { before, after });
      expect(after.mean).toBeLessThan(before.mean);
      expect(after.worst).toBeLessThan(before.worst);
    }
  });

  it('never goes over the old request rate in any phase', () => {
    // Requests that each probe costs when nothing changes.
    const cost = (phase: Phase, probe: string): number => probe !== 'full' ? 1 : phase === 'pregame' || phase === 'closing' ? 3 : 2;
    const rate = (phase: Phase) => {
      const t: Track = { ...newTrack(0), phase };
      const requests = Array.from({ length: 60 }, (_, polls) => cost(phase, nextProbe({ ...t, polls }))).reduce((x, y) => x + y, 0);
      return (requests * 60 * S) / (60 * waitFor(t, 0));
    };
    expect(rate('idle')).toBeLessThan(12);
    expect(rate('pregame')).toBeLessThan(36);
    expect(rate('closing')).toBeLessThan(36);
    expect(rate('starting')).toBeLessThan(36);
    expect(rate('ingame')).toBeLessThan(4);
  });

  it('goes from agent select to the match without ever leaving the match', async () => {
    const sim = sync(world());
    const seen = await run(sim, 300 * S);
    const phases = seen.map((x) => x.phase).filter((p, i, all) => p !== all[i - 1]);
    expect(phases).toEqual(['idle', 'pregame', 'closing', 'starting', 'ingame']);
    expect(seen.filter((x) => x.phase === 'starting').every((x) => x.match?.phase === 'pregame')).toBe(true);
    expect(sim.w.names).toEqual(['me', 'a', 'b', 'c', 'x']);
  });

  it('reports a dodge right away in the middle of agent select', async () => {
    const seen = await run(sync(world({ end: 150 * S, core: Infinity })), 260 * S);
    expect(seen.some((x) => x.phase === 'starting')).toBe(false);
    const gone = seen.find((x) => x.at >= 150 * S)!;
    expect(gone).toMatchObject({ phase: 'idle', match: null, cancelled: true });
    expect(gone.at).toBeLessThanOrEqual(153 * S);
    expect(seen.at(-1)!.cancelled).toBe(false);
  });

  it('gives up waiting for the match after a dodge in the last seconds', async () => {
    const seen = await run(sync(world({ core: Infinity })), 300 * S);
    const idle = seen.find((x) => x.at > 200 * S && x.phase === 'idle')!;
    expect(idle).toMatchObject({ match: null, cancelled: true });
    expect(idle.at).toBeLessThan(240 * S);
  });

  it('claims nothing about an agent select that ended long ago', () => {
    const t = advance(newTrack(0), parse([ally('me')]), 0);
    expect(advance(t, null, 20 * 60 * S)).toMatchObject({ phase: 'idle', match: null, cancelled: false });
  });

  it('keeps the match and backs off on errors, more so when rate limited', () => {
    let t = advance(newTrack(0), parse([ally('me')]), 0);
    const waits = [1, 2, 3, 4, 5, 6].map(() => { t = failed(t); return waitFor(t, 0) / S; });
    expect(waits).toEqual([5, 10, 20, 40, 60, 60]);
    expect(t.match).not.toBeNull();
    expect(waitFor(failed(newTrack(0)), 0, true)).toBe(15 * S);
    expect(waitFor(advance(t, t.match, 0), 0)).toBe(3 * S);
  });

  it('asks once for players whose name Riot does not return', async () => {
    const names = vi.fn(async () => []);
    const api = { pregamePlayer: async () => ({ MatchID: 'm' }), pregameMatch: async () => pregame([ally('me')]),
      corePlayer: async () => null, names } as unknown as RiotApi;
    const cache = new Map<string, string>();
    await fetchLive(api, 'me', cache);
    expect((await fetchLive(api, 'me', cache))!.players[0].name).toBeNull();
    expect(names).toHaveBeenCalledTimes(1);
  });
});
