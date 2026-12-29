import type { Content } from './content';
import type { LiveMatch } from './live';
import type { Stats } from './stats';

const mate = (puuid: string, name: string | null, agentId: string) =>
  ({ puuid, name, agentId, isMe: puuid === 'me', hidden: name === null });

export const DEMO_MATCH: LiveMatch = {
  id: 'demo', phase: 'ingame', mapId: 'ascent', queue: 'competitive',
  team: [
    mate('me', 'Tú#LAN', 'jett'), mate('b', 'Bruma#1234', 'sova'), mate('c', 'NombreBastanteLargo#LAS', 'killjoy'),
    mate('d', null, 'omen'), mate('e', 'Kiro#EUW', 'sage'),
  ],
};
export const DEMO_CONTENT: Content = {
  agents: Object.fromEntries(['Jett', 'Sova', 'Killjoy', 'Omen', 'Sage'].map((n) => [n.toLowerCase(), { name: n, icon: '' }])),
  maps: { ascent: 'Ascent' },
  tiers: { 0: 'Sin rango', 13: 'Oro 2', 16: 'Platino 2', 18: 'Diamante 1' },
};
export const DEMO_STATS: Record<string, Stats> = {
  me: { tier: 16, matches: 5, kd: 1.12, hs: 24, win: 60 },
  b: { tier: 13, matches: 5, kd: 0.94, hs: 18, win: 40 },
  c: { tier: 18, matches: 5, kd: 1.31, hs: 29, win: 80 },
  e: { tier: 0, matches: 0, kd: null, hs: null, win: null },
};
