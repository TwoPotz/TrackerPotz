import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { riotApi } from '../src/riot/api';
import { fetchLive } from '../src/riot/live';
import { likelyParties } from '../src/riot/parties';
import { loadShared } from '../src/riot/shared';
import { StatsLoader } from '../src/riot/stats';
import { FakeRiot, uid } from './fakeRiot';

const HOUR = 3_600_000;
const EVERYONE = ['me', 'a1', 'a2', 'e1', 'e2'];
const team = (id: string) => (id[0] === 'e' ? 'Red' : 'Blue');
let riot: FakeRiot;

beforeEach(() => {
  riot = new FakeRiot();
  vi.stubGlobal('fetch', riot.fetch);
  // Each has played their last five ranked games without the others.
  for (const id of EVERYONE) {
    for (let i = 0; i < 5; i++) {
      riot.past({ id: `${id}-${i}`, queue: 'competitive', startedAt: Date.now() - (i + 1) * HOUR, players: [{ id, team: 'Blue' }] });
    }
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(riot.forbidden).toEqual([]);
});

/** A past match; labels joined with + queued together. */
const played = (id: string, hoursAgo: number, queue: string, ...groups: string[]) => riot.past({
  id, queue, startedAt: Date.now() - hoursAgo * HOUR,
  players: groups.flatMap((g) => g.split('+').map((p) => ({ id: p, team: team(p), party: g }))),
});

/** Labels grouped by party, as the live screen would show them. */
async function shown(queue = 'competitive', custom = false) {
  riot.inGame({ id: 'm', queue, custom, seats: EVERYONE.map((label) => ({ label, team: team(label) })) });
  const api = riotApi(riot.session());
  const loader = new StatsLoader(api);
  const match = (await fetchLive(api, uid('me'), new Map()))!;
  await loader.show(match.players.map((p) => p.puuid));
  expect(await loadShared(api, loader, match, new Map(), () => {})).toBe(true);
  const parties = likelyParties(match, loader.loaded);
  return [...new Set(Object.values(parties))].map((n) => EVERYONE.filter((p) => parties[uid(p)] === n).join('+'));
}

describe('who queued together', () => {
  it('always shows my own party, even the first time we play', async () => {
    riot.partyMates = ['a1'];
    expect(await shown()).toEqual(['me+a1']);
  });
  it('shows my party even if one of us hides their name', async () => {
    riot.partyMates = ['a1'];
    riot.player('a1', { incognito: true });
    expect(await shown()).toEqual(['me+a1']);
  });
  it('trusts Riot over the past about my party', async () => {
    riot.partyMates = ['a1'];
    played('x', 1, 'competitive', 'me+a2', 'a1');
    expect(await shown()).toEqual(['me+a1']);
  });
  it('finds other parties in any mode and beyond the last five ranked games', async () => {
    played('x', 30, 'unrated', 'a1+a2');
    played('y', 40, 'competitive', 'e1+e2');
    expect(await shown()).toEqual(['a1+a2', 'e1+e2']);
  });
  it('goes by the latest match two players shared', async () => {
    played('old', 40, 'unrated', 'e1+e2');
    played('new', 30, 'swiftplay', 'e1', 'e2');
    expect(await shown()).toEqual([]);
  });
  it('never links a hidden player outside my party to a named one, nor asks for the match they shared', async () => {
    riot.player('e2', { incognito: true });
    played('x', 30, 'unrated', 'e1+e2');
    expect(await shown()).toEqual([]);
    expect(riot.requests('details').some((r) => r.id === uid('x'))).toBe(false);
  });
  it('doesn’t take the lobby of a custom game for a party', async () => {
    riot.partyMates = ['a1', 'a2', 'e1', 'e2'];
    expect(await shown('', true)).toEqual([]);
  });
  it('asks for one history per player and only the shared matches', async () => {
    played('x', 30, 'unrated', 'e1+e2');
    await shown();
    expect(riot.requests('history')).toHaveLength(EVERYONE.length);
    expect(riot.requests('details').filter((r) => r.id === uid('x'))).toHaveLength(1);
    expect(riot.requests('details')).toHaveLength(26);
  });
  it('says so if a history fails, so it can be asked again', async () => {
    riot.inGame({ id: 'm', seats: EVERYONE.map((label) => ({ label, team: team(label) })) });
    const api = riotApi(riot.session());
    const loader = new StatsLoader(api);
    const match = (await fetchLive(api, uid('me'), new Map()))!;
    riot.fail({ on: 'history', id: 'e1', status: 403 });
    const histories = new Map();
    expect(await loadShared(api, loader, match, histories, () => {})).toBe(false);
    riot.recover();
    expect(await loadShared(api, loader, match, histories, () => {})).toBe(true);
    expect(riot.requests('history')).toHaveLength(EVERYONE.length + 1);
  });
});
