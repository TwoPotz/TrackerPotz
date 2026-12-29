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
  maps: { ascent: 'Ascent' },
  tiers: { 0: 'Unranked', 13: 'Gold 2', 16: 'Platinum 2', 18: 'Diamond 1' },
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

/** Los datos de la demo son inventados, pero los iconos son los del juego. */
export function withRealIcons(real: Content): Content {
  const icons = new Map(Object.values(real.agents).map((a) => [a.name, a.icon]));
  return {
    ...DEMO_CONTENT,
    agents: Object.fromEntries(
      Object.entries(DEMO_CONTENT.agents).map(([id, a]) => [id, { ...a, icon: icons.get(a.name) ?? '' }]),
    ),
  };
}
