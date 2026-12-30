import { describe, expect, it } from 'vitest';
import type { LiveMatch, Player } from '../src/riot/live';
import { PartyTracker } from '../src/riot/parties';
import type { Stats } from '../src/riot/stats';
import { streakOf } from '../src/riot/streak';
import { canOpen, rowLabel, samePlayer, shownRr, shownStreak, teamAverage } from '../src/ui/teamStats';

const p = (puuid: string, over: Partial<Player> = {}): Player =>
  ({ puuid, enemy: false, hidden: false, isMe: false, agentId: 'jett', name: `${puuid}#1`, ...over });
const live = (players: Player[], over: Partial<LiveMatch> = {}): LiveMatch =>
  ({ id: 'm', phase: 'ingame', mapId: '', queue: 'competitive', players, ...over });
const past = (at: number, parties: Record<string, string>) =>
  ({ matchInfo: { gameStartMillis: at }, players: Object.entries(parties).map(([subject, partyId]) => ({ subject, partyId })) });

describe('party tracker', () => {
  it('keeps the numbers already shown when an earlier player turns out to have a party', () => {
    const t = new PartyTracker();
    const match = live([p('a'), p('b'), p('c'), p('d'), p('e')]);
    const loaded = [past(1, { c: '1', d: '1' })];
    expect(t.update(match, loaded)).toEqual({ c: 1, d: 1 });
    loaded.push(past(2, { a: '2', b: '2' }));
    expect(t.update(match, loaded)).toEqual({ a: 2, b: 2, c: 1, d: 1 });
    loaded.push(past(3, { e: '3', d: '3' }));
    expect(t.update(match, loaded)).toEqual({ a: 2, b: 2, c: 1, d: 1, e: 1 });
  });
  it('returns the same object while nothing changes, also with a fresh copy of the match', () => {
    const t = new PartyTracker();
    const loaded = [past(1, { a: '1', b: '1' })];
    const first = t.update(live([p('a'), p('b')]), loaded);
    expect(t.update(live([p('a'), p('b')]), loaded)).toBe(first);
    loaded.push(past(2, { a: '5', b: '5' }));
    expect(t.update(live([p('a'), p('b')]), loaded)).toBe(first);
  });
  it('reads each past match once', () => {
    let reads = 0;
    const d = { get players() { reads++; return [{ subject: 'a', partyId: '1' }, { subject: 'b', partyId: '1' }]; } };
    const t = new PartyTracker();
    for (let i = 0; i < 10; i++) t.update(live([p('a'), p('b')]), [d]);
    expect(reads).toBe(1);
  });
  it('lets the latest shared match decide, whatever the loading order', () => {
    const match = live([p('a'), p('b')]);
    const split = past(9, { a: '1', b: '2' }), joined = past(1, { a: '3', b: '3' });
    expect(new PartyTracker().update(match, [split, joined])).toEqual({});
    expect(new PartyTracker().update(match, [joined, split])).toEqual({});
    expect(new PartyTracker().update(match, [past(10, { a: '4', b: '4' }), split])).toEqual({ a: 1, b: 1 });
  });
  it('does not join through a third player two who were last seen apart', () => {
    const match = live([p('a'), p('b'), p('c')]);
    const loaded = [past(3, { a: '1', b: '1' }), past(2, { a: '2', c: '3' }), past(1, { b: '4', c: '4' })];
    expect(new PartyTracker().update(match, loaded)).toEqual({ a: 1, b: 1 });
    expect(new PartyTracker().update(match, [...loaded].reverse())).toEqual({ a: 1, b: 1 });
  });
  it('keeps numbers when the enemy team appears, and starts over in the next match', () => {
    const t = new PartyTracker();
    const loaded = [past(1, { c: '1', d: '1' })];
    const allies = ['a', 'b', 'c', 'd'].map((x) => p(x));
    t.update(live(allies, { phase: 'pregame' }), loaded);
    loaded.push(past(2, { a: '2', b: '2', x: '3', y: '3' }));
    const full = [...allies, p('x', { enemy: true }), p('y', { enemy: true })];
    expect(t.update(live(full), loaded)).toEqual({ a: 2, b: 2, c: 1, d: 1, x: 3, y: 3 });
    expect(t.update(live(full, { id: 'next' }), loaded)).toEqual({ a: 1, b: 1, c: 2, d: 2, x: 3, y: 3 });
  });
  it('never links hidden and named players, not even through a third one or an old number', () => {
    const t = new PartyTracker();
    const loaded = [past(1, { a: '1', b: '1', h: '1', i: '1' })];
    const h = (x: string) => p(x, { hidden: true, name: null });
    expect(t.update(live([p('a'), h('h'), p('b'), h('i')]), loaded)).toEqual({ a: 1, b: 1, h: 2, i: 2 });
    // c and d share 2 while named; once c hides, nothing carries that number over.
    const u = new PartyTracker();
    const more = [past(1, { c: '1', d: '1' })];
    u.update(live([p('a'), p('b'), p('c'), p('d')]), more);
    more.push(past(2, { a: '2', b: '2' }));
    expect(u.update(live([p('a'), p('b'), p('c'), p('d')]), more)).toEqual({ a: 2, b: 2, c: 1, d: 1 });
    expect(u.update(live([p('a'), p('b'), h('c'), p('d')]), more)).toEqual({ a: 1, b: 1 });
  });
});

const st = (over: Partial<Stats> = {}): Stats => ({ tier: 16, matches: 5, kd: 1.2, hs: 24, win: 60, ...over });

describe('team screen', () => {
  it('averages only what is known, leaving unranked players out of the rank', () => {
    const players = [p('a'), p('b'), p('c'), p('x', { enemy: true })];
    const stats = { a: st({ tier: 14, kd: 1 }), b: st({ tier: 17, kd: null, loading: true }), c: st({ tier: 0, kd: 2 }), x: 'error' as const };
    expect(teamAverage(players, stats, false)).toEqual({ kd: 1.5, tier: 16 });
    expect(teamAverage(players, stats, true)).toEqual({ kd: null, tier: null });
  });
  it('compares players by content, since each poll builds new ones', () => {
    expect(samePlayer(p('a'), p('a'))).toBe(true);
    expect(samePlayer(p('a'), p('a', { agentId: 'sova' }))).toBe(false);
    expect(samePlayer(p('a', { name: null }), p('a'))).toBe(false);
  });
  it('counts the streak from the newest match and ends it at a draw', () => {
    const d = (me: boolean, them: boolean) => ({ players: [{ subject: 'a', teamId: 'B' }], teams: [{ teamId: 'B', won: me }, { teamId: 'R', won: them }] });
    const w = d(true, false), l = d(false, true), draw = d(false, false);
    expect(streakOf([w, w, w, l, w], 'a')).toBe(3);
    expect(streakOf([l, l, w], 'a')).toBe(-2);
    expect(streakOf([l, draw, l], 'a')).toBe(-1);
    expect(streakOf([draw, w], 'a')).toBe(0);
    expect(streakOf([], 'a')).toBe(0);
    expect(shownStreak(p('a'), 2)).toBeNull();
    expect(shownStreak(p('a'), -3)).toEqual({ won: false, count: 3 });
    expect(shownStreak(p('a', { hidden: true }), -3)).toBeNull();
  });
  it('shows the RR of hidden players only where no leaderboard could turn it into a name', () => {
    const hidden = p('a', { hidden: true });
    expect(shownRr(hidden, st({ rr: 54 }))).toBe(54);
    expect(shownRr(hidden, st({ tier: 24, rr: 54 }))).toBeNull();
    expect(shownRr(p('a'), st({ tier: 24, rr: 54 }))).toBe(54);
    expect(shownRr(p('a'), st())).toBeNull();
    expect(rowLabel(p('Ana', { level: 87 }), st({ rr: 0 }), 'Jett', 'Gold 2')).toMatch(/^Ana, level 87, Jett, Gold 2 0 RR,/);
  });
  it('opens the career only of players who show their name', () => {
    expect(canOpen(p('a', { name: 'Ana#1' }))).toBe(true);
    expect(canOpen(p('a', { name: 'Ana#1', hidden: true }))).toBe(false);
    expect(canOpen(p('a', { name: null }))).toBe(false);
  });
  it('describes each row in one sentence, without a hidden name', () => {
    expect(rowLabel(p('Ana', { isMe: true }), st({ streak: 4 }), 'Jett', 'Platinum 2', 1))
      .toBe('You, Ana, Jett, Platinum 2, party 1, K/D 1.20, headshots 24%, wins 60%, won the last 4');
    expect(rowLabel(p('Ana', { hidden: true }), undefined, 'Sova', null)).toBe('Hidden player, Sova, loading stats');
    expect(rowLabel(p('Ana'), st({ kd: null, hs: null, win: null, loading: true }), 'Sova', 'Gold 2')).toBe('Ana, Sova, Gold 2, loading stats');
    expect(rowLabel(p('Ana'), st({ kd: null, hs: null, win: null }), 'Sova', 'Gold 2')).toMatch(/no recent competitive matches$/);
    expect(rowLabel(p('Ana'), 'error', 'Sova', null)).toMatch(/retrying$/);
  });
});
