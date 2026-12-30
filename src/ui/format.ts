import { RECENT_MATCHES } from '../riot/stats';

export const QUEUES: Record<string, string> = {
  competitive: 'Competitive', unrated: 'Unrated', swiftplay: 'Swiftplay',
  spikerush: 'Spike Rush', deathmatch: 'Deathmatch', hurm: 'Team Deathmatch', ggteam: 'Escalation',
};
export const fmt = (n: number | null, digits: number, suffix = '') => (n === null ? '—' : n.toFixed(digits) + suffix);
export const signed = (n: number, digits: number) => (n > 0 ? '+' : '') + n.toFixed(digits);

export function ago(ms: number): string {
  if (!ms) return '';
  const min = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (min < 60) return `${min}m ago`;
  return min < 1440 ? `${Math.floor(min / 60)}h ago` : `${Math.floor(min / 1440)}d ago`;
}

/** The line under the map name: mode and server, or what is going on if Riot gives neither. */
export const matchLine = ({ queue, server }: { queue: string; server?: string }, phase: string) =>
  [QUEUES[queue] ?? queue, server && `${server} server`].filter(Boolean).join(' · ') || phase;

/** The line below the players. */
export const rowsNote = (parties: boolean) =>
  [`Last ${RECENT_MATCHES} competitive`, parties && 'Same number: likely party', 'Tap for career'].filter(Boolean).join(' · ');
