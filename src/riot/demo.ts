import { toInsights, type Career, type CareerMatch, type CareerQueue } from './career';
import type { ScoreRow, Scoreboard } from './scoreboard';
import type { Content } from './content';
import type { LiveMatch } from './live';
import type { Parties } from './parties';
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

export const DEMO_PARTIES: Parties = { me: 1, b: 1, f: 2, h: 2, i: 2 };

function demoScoreboard(m: Omit<CareerMatch, 'scoreboard'>): Scoreboard {
  const line = (key: string, agentId: string, tier: number, kills: number, deaths: number, acs: number): ScoreRow =>
    ({ key, agentId, tier, kills, deaths, assists: 5, acs, adr: acs * 0.65, hs: 14 + (acs % 13), isMe: false, party: null });
  const me: ScoreRow = { ...line('me', m.agentId, 16, m.kills, m.deaths, m.acs ?? 210), assists: m.assists, hs: m.hs, isMe: true, party: 1 };
  const others = ['sova', 'killjoy', 'omen', 'sage', 'jett'].filter((a) => a !== m.agentId).slice(0, 4);
  const byAcs = (rows: ScoreRow[]) => rows.sort((a, b) => (b.acs ?? 0) - (a.acs ?? 0));
  const us = byAcs([me, ...others.map((a, i) => ({ ...line(a, a, [13, 18, 16, 0][i], 18 - i * 3, 14 + i, 240 - i * 31), party: i === 0 ? 1 : null }))]);
  const them = byAcs(['jett', 'sova', 'omen', 'sage', 'killjoy'].map((a, i) => ({ ...line(`e${a}`, a, [16, 13, 18, 16, 13][i], 21 - i * 3, 15 + i, 251 - i * 27), party: i < 3 ? 2 : null })));
  if (!m.result) return { minutes: 9, groups: [{ side: 'all', rows: byAcs([...us, ...them]).map((r) => ({ ...r, party: null })) }], rounds: [] };
  let [ours, theirs] = m.score.split('–').map(Number);
  const rounds: Scoreboard['rounds'] = [];
  // Alternates the rounds; the last one goes to the winner.
  while (ours + theirs > 0) {
    const mine = ours >= theirs;
    rounds.unshift(mine ? 'us' : 'them');
    if (mine) ours--; else theirs--;
  }
  return { minutes: 34, groups: [{ side: 'us', rows: us }, { side: 'them', rows: them }], rounds };
}

const played = (
  id: string, mapId: string, agentId: string, queue: string, result: CareerMatch['result'], score: string,
  [kills, deaths, assists]: number[], hs: number, acs: number, rr: number | null, hoursAgo: number,
): CareerMatch => {
  const match = {
    id, mapId, agentId, queue, result, score, kills, deaths, assists, hs, acs: acs || null, rr,
    startedAt: Date.now() - hoursAgo * 3_600_000,
  };
  return { ...match, scoreboard: demoScoreboard(match) };
};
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

/** The demo data is made up, but the icons are the game's own. */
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
