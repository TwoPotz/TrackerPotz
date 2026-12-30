import { describe, expect, it } from 'vitest';
import { DEMO_AGENT_SELECT, DEMO_CONTENT, DEMO_MATCH, demoCareer } from '../src/riot/demo';
import { toScoreboard } from '../src/riot/scoreboard';

const player = (subject: string, teamId: string, over = {}) => ({
  subject, teamId, characterId: 'AG', stats: { kills: 0, deaths: 0, assists: 0, score: 0, roundsPlayed: 1, ...over },
});
const US = ['me', 'a', 'b'], THEM = ['x', 'y', 'z'];
const kill = (roundTime: number, killer: string, victim: string, ...assistants: string[]) => ({ roundTime, killer, victim, assistants });
const round = (winningTeam: string, kills: any[] = [], over: any = {}) => ({
  winningTeam, roundResultCode: 'Elimination',
  playerStats: [...US, ...THEM].map((subject) => ({ subject, damage: [], kills: kills.filter((k) => k.killer === subject) })),
  ...over,
});
const match = (roundResults: any[], queueID = 'competitive') => ({
  matchInfo: { queueID }, roundResults,
  players: [...US.map((id, i) => player(id, 'Blue', { score: 9 - i, roundsPlayed: roundResults.length })),
    ...THEM.map((id, i) => player(id, 'Red', { score: 9 - i, roundsPlayed: roundResults.length }))],
});
const rowsOf = (d: any) => toScoreboard(d, 'me').groups.flatMap((g) => g.rows);
/** Rows in the order me, a, b, x, y, z. */
const impact = (...rounds: any[]) => rowsOf(match(rounds)).map((r) => r.impact!);

describe('scoreboard numbers', () => {
  it('leaves damage to yourself and teammates out of ADR and HS%', () => {
    const hit = (receiver: string, damage: number, headshots: number, bodyshots: number) => ({ receiver, damage, headshots, bodyshots, legshots: 0 });
    const r = round('Blue');
    r.playerStats[0].damage = [hit('x', 100, 1, 1), hit('me', 60, 0, 1), hit('a', 40, 0, 2)] as any;
    const [me, a] = rowsOf(match([r]));
    expect(me).toMatchObject({ adr: 100, hs: 50 });
    expect(a).toMatchObject({ adr: 0, hs: null });
  });
  it('keeps round numbers when a round has no winner', () => {
    const s = toScoreboard(match([round('Blue'), round(''), round('Red', [], { roundResultCode: 'Defuse', plantSite: 'B' })]), 'me');
    expect(s.rounds).toEqual(['us', null, 'them']);
    expect(s.ends[2]).toEqual({ how: 'defuse', site: 'B' });
  });
  it('gives no per-round numbers where players respawn', () => {
    for (const queue of ['deathmatch', 'hurm']) {
      expect(rowsOf(match([round('Blue', [kill(1, 'me', 'x')])], queue))[0]).toMatchObject({ acs: null, adr: null, impact: null });
    }
  });
  it('survives a remake and matches without kills or codes', () => {
    expect(rowsOf(match([]))[0]).toMatchObject({ acs: null, adr: null, hs: null, impact: null });
    const bare = match([{ winningTeam: 'Red', playerStats: [{ subject: 'me' }] }]);
    expect(rowsOf(bare)[0].impact).toBeNull();
    expect(toScoreboard(bare, 'me').ends).toEqual([{ how: null, site: '' }]);
    expect(toScoreboard({ players: [], roundResults: null }, 'me').rounds).toEqual([]);
  });
  it('computes each match once', () => {
    const d = match([round('Blue')]);
    expect(toScoreboard(d, 'me')).toBe(toScoreboard(d, 'me'));
    expect(toScoreboard(d, 'x').groups[0].rows.some((r) => r.isMe)).toBe(true);
  });
});

describe('impact', () => {
  it('counts first kills by time, multikills, plants and defuses', () => {
    const [me, a, , x] = impact(round('Blue', [kill(30, 'me', 'y'), kill(10, 'a', 'x'), kill(40, 'me', 'z'), kill(50, 'me', 'x')],
      { bombPlanter: 'a', bombDefuser: 'x' }));
    expect(me).toMatchObject({ firstKills: 0, multikills: 1 });
    expect(a).toMatchObject({ firstKills: 1, plants: 1, defuses: 0 });
    expect(x).toMatchObject({ firstDeaths: 1, defuses: 1 });
  });
  it('gives KAST for a kill, assist, survival or a trade within five seconds', () => {
    const kast = (...kills: any[]) => impact(round('Red', kills)).map((i) => i.kast);
    expect(kast(kill(0, 'x', 'me'), kill(5000, 'a', 'x'))[0]).toBe(100);
    expect(kast(kill(0, 'x', 'me'), kill(5001, 'a', 'x'))[0]).toBe(0);
    expect(kast(kill(0, 'a', 'x', 'me'), kill(9000, 'y', 'me'))[0]).toBe(100);
    expect(kast(kill(0, 'x', 'a'))[0]).toBe(100);
  });
  it('ignores surrendered rounds that were never played', () => {
    const [me] = impact(round('Red', [kill(0, 'x', 'me')]), round('Red', [], { roundResultCode: 'Surrendered' }));
    expect(me.kast).toBe(0);
  });
  it('credits the clutch only to the last one alive of the winning team', () => {
    const last = [kill(1, 'x', 'a'), kill(2, 'x', 'b'), kill(3, 'me', 'x'), kill(4, 'me', 'y'), kill(5, 'me', 'z')];
    expect(impact(round('Blue', last)).map((i) => i.clutches)).toEqual([1, 0, 0, 0, 0, 0]);
    expect(impact(round('Red', last.slice(0, 2))).map((i) => i.clutches)).toEqual([0, 0, 0, 0, 0, 0]);
    // Already won when the second teammate fell.
    const late = round('Blue', [kill(1, 'x', 'a'), kill(90_000, 'x', 'b')], { roundResultCode: 'Defuse', defuseRoundTime: 80_000 });
    expect(impact(late)[0].clutches).toBe(0);
  });
});

describe('demo', () => {
  const { matches, totals } = demoCareer('all');
  it('has numbers that add up', () => {
    expect(matches.map((m) => m.score)).toEqual(['13–9', '13–11', '', '11–13', '5–2', '14–14', '7–13', '13–6']);
    for (const m of matches.filter((x) => x.result)) {
      const [us, them] = m.scoreboard.groups.map((g) => ({
        kills: g.rows.reduce((n, r) => n + r.kills, 0), deaths: g.rows.reduce((n, r) => n + r.deaths, 0),
      }));
      expect([us.kills, us.deaths]).toEqual([them.deaths, them.kills]);
      expect(m.scoreboard.rounds.filter((r) => r === 'us').length).toBe(Number(m.score.split('–')[0]));
    }
    expect(totals.wins + totals.losses).toBe(6);
    expect(demoCareer('all')).toBe(demoCareer('all'));
  });
  it('shows agent select with allies only, in every state', () => {
    expect(DEMO_AGENT_SELECT.players.some((p) => p.enemy)).toBe(false);
    expect(new Set(DEMO_AGENT_SELECT.players.map((p) => p.pick))).toEqual(new Set(['locked', 'hovering', 'none']));
    for (const p of DEMO_AGENT_SELECT.players) expect(Boolean(p.agentId)).toBe(p.pick !== 'none');
    for (const p of DEMO_MATCH.players) expect(DEMO_CONTENT.agents[p.agentId]).toBeDefined();
  });
});

describe('demo careers of other players', () => {
  it('tell the same matches from their side', () => {
    const mine = demoCareer('all').matches;
    const ally = demoCareer('all', 'b').matches, enemy = demoCareer('all', 'f').matches;
    expect(ally.map((m) => m.result)).toEqual(mine.map((m) => m.result));
    const opposite = { win: 'loss', loss: 'win', draw: 'draw' };
    expect(enemy.map((m) => m.result)).toEqual(mine.map((m) => m.result && opposite[m.result]));
    for (const m of ally) expect(m.scoreboard.groups.flatMap((g) => g.rows).filter((r) => r.isMe)).toHaveLength(1);
    expect(demoCareer('competitive', 'e')).toMatchObject({ rank: { tier: 0, rr: null }, matches: [] });
    expect(demoCareer('competitive', 'f').rank.history!.at(-1)).toMatchObject({ tier: 16, rr: 5 });
  });
});
