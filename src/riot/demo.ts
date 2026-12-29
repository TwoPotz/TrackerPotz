import { toInsights, type Career, type CareerMatch, type CareerQueue } from './career';
import type { Content } from './content';
import type { LiveMatch } from './live';
import type { Stats } from './stats';

const mate = (puuid: string, name: string | null, agentId: string, enemy = false) =>
  ({ puuid, name, agentId, enemy, isMe: puuid === 'me', hidden: name === null });

export const DEMO_MATCH: LiveMatch = {
  id: 'demo', phase: 'ingame', mapId: 'ascent', queue: 'competitive',
  players: [
    mate('me', 'You#LAN', 'jett'), mate('b', 'Bruma#1234', 'sova'), mate('c', 'QuiteALongName#LAS', 'killjoy'),
    mate('d', null, 'omen'), mate('e', 'Kiro#EUW', 'sage'),
    mate('f', 'Vela#777', 'jett', true), mate('g', null, 'sova', true), mate('h', 'Rook#LAN', 'omen', true),
    mate('i', 'Nube#BR1', 'sage', true), mate('j', 'Tiza#0001', 'killjoy', true),
  ],
};
export const DEMO_CONTENT: Content = {
  agents: Object.fromEntries(['Jett', 'Sova', 'Killjoy', 'Omen', 'Sage'].map((n) => [n.toLowerCase(), { name: n, icon: '' }])),
  maps: Object.fromEntries(['Ascent', 'Bind', 'Haven', 'Split'].map((n) => [n.toLowerCase(), { name: n, image: '' }])),
  tiers: Object.fromEntries([[0, 'Unranked'], [13, 'Gold 2'], [16, 'Platinum 2'], [18, 'Diamond 1']]
    .map(([t, name]) => [t, { name: String(name), icon: '', color: '#98989d' }])),
  preAscendantSeasons: [],
};
export const DEMO_STATS: Record<string, Stats> = {
  me: { tier: 16, matches: 5, kd: 1.12, hs: 24, win: 60 },
  b: { tier: 13, matches: 5, kd: 0.94, hs: 18, win: 40 },
  c: { tier: 18, matches: 5, kd: 1.31, hs: 29, win: 80 },
  d: { tier: 16, matches: 5, kd: 1.05, hs: 20, win: 60 },
  g: { tier: 18, matches: 5, kd: 1.26, hs: 27, win: 60 },
  f: { tier: 16, matches: 5, kd: 1.2, hs: 22, win: 60 },
  h: { tier: 13, matches: 5, kd: 0.88, hs: 15, win: 40 },
  i: { tier: 16, matches: 5, kd: 1.03, hs: 19, win: 40 },
  j: { tier: 13, matches: 5, kd: 0.97, hs: 21, win: 60 },
  e: { tier: 0, matches: 0, kd: null, hs: null, win: null },
};

const played = (
  id: string, mapId: string, agentId: string, queue: string, result: CareerMatch['result'], score: string,
  [kills, deaths, assists]: number[], hs: number, acs: number, rr: number | null, hoursAgo: number,
): CareerMatch => ({
  id, mapId, agentId, queue, result, score, kills, deaths, assists, hs, acs: acs || null, rr,
  startedAt: Date.now() - hoursAgo * 3_600_000,
});
const DEMO_MATCHES = [
  played('1', 'ascent', 'jett', 'competitive', 'win', '13–9', [22, 15, 4], 27, 262, 21, 2),
  played('2', 'ascent', 'jett', 'competitive', 'win', '13–11', [21, 18, 6], 26, 231, 18, 3),
  played('3', 'haven', 'sova', 'deathmatch', null, '', [31, 28, 5], 30, 0, null, 5),
  played('4', 'bind', 'jett', 'competitive', 'loss', '11–13', [17, 18, 6], 22, 204, -16, 26),
  played('5', 'split', 'sage', 'swiftplay', 'win', '5–2', [9, 5, 7], 24, 219, null, 27),
  played('6', 'haven', 'omen', 'unrated', 'draw', '14–14', [20, 19, 9], 25, 198, null, 28),
  played('7', 'ascent', 'jett', 'competitive', 'loss', '7–13', [15, 16, 2], 20, 187, -19, 50),
  played('8', 'haven', 'sova', 'competitive', 'win', '13–6', [19, 11, 8], 23, 246, 22, 52),
];

export function demoCareer(queue: CareerQueue): Career {
  const matches = DEMO_MATCHES.filter((m) => queue === 'all' || m.queue === queue);
  const counted = matches.filter((m) => m.result);
  const sum = (f: (m: CareerMatch) => number) => counted.reduce((n, m) => n + f(m), 0);
  const kills = sum((m) => m.kills), deaths = sum((m) => m.deaths), wins = sum((m) => Number(m.result === 'win'));
  return {
    rank: { tier: 16, rr: 54, peak: 18, week: { rr: 26, games: 5 } },
    totals: {
      kills, deaths, wins, losses: sum((m) => Number(m.result === 'loss')),
      kd: kills / deaths, win: (100 * wins) / counted.length, hs: sum((m) => m.hs ?? 0) / counted.length,
    },
    insights: toInsights(matches),
    matches,
  };
}

/** Los datos de la demo son inventados, pero los iconos son los del juego. */
export function withRealIcons(real: Content): Content {
  const icons = new Map(Object.values(real.agents).map((a) => [a.name, a.icon]));
  const images = new Map(Object.values(real.maps).map((m) => [m.name, m.image]));
  return {
    ...DEMO_CONTENT,
    maps: Object.fromEntries(
      Object.entries(DEMO_CONTENT.maps).map(([id, m]) => [id, { ...m, image: images.get(m.name) ?? '' }]),
    ),
    tiers: real.tiers,
    agents: Object.fromEntries(
      Object.entries(DEMO_CONTENT.agents).map(([id, a]) => [id, { ...a, icon: icons.get(a.name) ?? '' }]),
    ),
  };
}
