import type { RiotApi } from './api';
import { computeStats, rethrowUnless404, type StatsLoader } from './stats';

export const CAREER_MATCHES = 10;

export type CareerMatch = {
  id: string;
  mapId: string;
  queue: string;
  startedAt: number;
  agentId: string;
  /** null en Deathmatch, donde no hay equipos. */
  result: 'win' | 'loss' | 'draw' | null;
  score: string;
  kills: number;
  deaths: number;
  assists: number;
  hs: number | null;
  /** RR ganados o perdidos; null si no es competitiva. */
  rr: number | null;
};
export type Career = {
  tier: number | null;
  rr: number | null;
  /** Sin contar Deathmatch, que distorsiona K/D y victorias. */
  summary: { matches: number; kd: number | null; hs: number | null; win: number | null };
  matches: CareerMatch[];
};

export function toCareerMatch(id: string, d: any, me: string, rr: number | null): CareerMatch | null {
  const p = d?.players?.find((x: any) => x.subject === me);
  if (!p?.stats) return null;
  const queue = d.matchInfo?.queueID ?? '';
  const teams: any[] = d.teams ?? [];
  const mine = teams.find((t) => t.teamId === p.teamId);
  const other = teams.find((t) => t.teamId !== p.teamId);
  const isTeamMode = queue !== 'deathmatch' && mine && other;
  return {
    id, queue, rr,
    mapId: d.matchInfo?.mapId ?? '',
    startedAt: d.matchInfo?.gameStartMillis ?? 0,
    agentId: String(p.characterId ?? '').toLowerCase(),
    result: !isTeamMode ? null : mine.won ? 'win' : other.won ? 'loss' : 'draw',
    score: isTeamMode ? `${mine.numPoints ?? mine.roundsWon}–${other.numPoints ?? other.roundsWon}` : '',
    kills: p.stats.kills,
    deaths: p.stats.deaths,
    assists: p.stats.assists,
    hs: computeStats([d], me).hs,
  };
}

/** Llama a onUpdate tras cada partida para que la lista se vaya llenando. */
export async function fetchCareer(
  api: RiotApi, loader: StatsLoader, me: string, onUpdate: (c: Career) => void,
): Promise<void> {
  const updates = await api.competitiveUpdates(me, CAREER_MATCHES).catch(rethrowUnless404);
  const history = await api.history(me, CAREER_MATCHES).catch(rethrowUnless404);
  const rrById = new Map<string, number>(
    (updates?.Matches ?? []).map((m: any) => [m.MatchID, m.RankedRatingEarned]),
  );
  const latest = updates?.Matches?.[0];
  const matches: CareerMatch[] = [];
  const counted: any[] = [];
  const publish = () => onUpdate({
    tier: latest?.TierAfterUpdate ?? null,
    rr: latest?.RankedRatingAfterUpdate ?? null,
    summary: computeStats(counted, me),
    matches: [...matches],
  });
  for (const { MatchID } of history?.History ?? []) {
    const detail = await loader.match(MatchID).catch(rethrowUnless404);
    const match = toCareerMatch(MatchID, detail, me, rrById.get(MatchID) ?? null);
    if (!match) continue;
    matches.push(match);
    if (match.result) counted.push(detail);
    publish();
  }
  publish();
}
