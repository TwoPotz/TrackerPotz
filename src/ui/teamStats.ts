import type { Player } from '../riot/live';
import type { Stats } from '../riot/stats';
import { fmt } from './format';

/** Stats may arrive in parts: while `loading`, a null field is still on its way. */
export type TeamStats = Stats & { loading?: boolean; streak?: number | null };
export type StatsState = Record<string, TeamStats | 'error' | undefined>;

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Average K/D and rank of one team, from the players known so far. Unranked players have no rank to average. */
export function teamAverage(players: Player[], stats: StatsState, enemy: boolean) {
  const known = players.flatMap((p) => {
    const r = stats[p.puuid];
    return p.enemy === enemy && r && r !== 'error' ? [r] : [];
  });
  const tier = mean(known.flatMap((r) => (r.tier ? [r.tier] : [])));
  return { kd: mean(known.flatMap((r) => (r.kd === null ? [] : [r.kd]))), tier: tier === null ? null : Math.round(tier) };
}

/** Two in a row happens all the time; from three it says something. */
export const shownStreak = (streak?: number | null) =>
  streak && Math.abs(streak) >= 3 ? { won: streak > 0, count: Math.abs(streak) } : null;

/** Each poll brings new player objects, so they are compared by what the row shows. */
export const samePlayer = (a: Player, b: Player) =>
  a.puuid === b.puuid && a.name === b.name && a.agentId === b.agentId
  && a.hidden === b.hidden && a.enemy === b.enemy && a.isMe === b.isMe;

/** What VoiceOver reads for a whole row. */
export function rowLabel(p: Player, stats: StatsState[string], agent: string, rank: string | null, party?: number): string {
  const name = p.hidden ? 'Hidden player' : p.name?.split('#')[0] || 'Unknown player';
  const parts = [p.isMe ? `You, ${name}` : name, agent, rank, party ? `party ${party}` : null];
  if (stats === 'error') parts.push('stats failed to load, retrying');
  else if (!stats) parts.push('loading stats');
  else if (stats.kd === null && stats.hs === null && stats.win === null) {
    parts.push(stats.loading ? 'loading stats' : 'no recent competitive matches');
  } else {
    if (stats.kd !== null) parts.push(`K/D ${fmt(stats.kd, 2)}`);
    if (stats.hs !== null) parts.push(`headshots ${fmt(stats.hs, 0, '%')}`);
    if (stats.win !== null) parts.push(`wins ${fmt(stats.win, 0, '%')}`);
    const streak = shownStreak(stats.streak);
    if (streak) parts.push(`${streak.won ? 'won' : 'lost'} the last ${streak.count}`);
  }
  return parts.filter(Boolean).join(', ');
}
