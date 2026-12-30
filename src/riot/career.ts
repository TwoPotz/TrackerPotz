import type { RiotApi } from './api';
import { toScoreboard, type Scoreboard } from './scoreboard';
import { computeStats, rethrowUnless404, type StatsLoader } from './stats';

/** Una sola página del historial de Riot. */
export const CAREER_MATCHES = 20;
const MIN_MAP_GAMES = 2;
const MIN_TREND_GAMES = 4;
const WEEK_MS = 7 * 86_400_000;

export type CareerQueue = 'competitive' | 'unrated' | 'swiftplay' | 'all';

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
  /** Puntuación media de combate por ronda. */
  acs: number | null;
  /** RR ganados o perdidos; null si no es competitiva. */
  rr: number | null;
  scoreboard: Scoreboard;
};
export type Rank = { tier: number | null; rr: number | null; peak: number | null; week: { rr: number; games: number } };
export type Totals = { kills: number; deaths: number; wins: number; losses: number; kd: number | null; hs: number | null; win: number | null };
export type Insights = {
  streak: { result: 'win' | 'loss'; count: number } | null;
  bestMap: { mapId: string; win: number; games: number } | null;
  hsTrend: { delta: number; games: number } | null;
};
/** Totales, insights y gráfica no cuentan Deathmatch, que los distorsiona. */
export type Career = { rank: Rank; totals: Totals; insights: Insights; matches: CareerMatch[] };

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
    acs: p.stats.roundsPlayed ? p.stats.score / p.stats.roundsPlayed : null,
    scoreboard: toScoreboard(d, me),
  };
}

/** Rango máximo. Antes de Ascendant (episodio 5), Immortal empezaba tres niveles más abajo. */
export function peakTier(mmr: any, preAscendantSeasons: string[]): number | null {
  const seasons = mmr?.QueueSkills?.competitive?.SeasonalInfoBySeasonID ?? {};
  let peak = 0;
  for (const [id, info] of Object.entries<any>(seasons)) {
    const shift = preAscendantSeasons.includes(id) ? 3 : 0;
    for (const raw of [info?.CompetitiveTier ?? 0, ...Object.keys(info?.WinsByTier ?? {}).map(Number)]) {
      peak = Math.max(peak, raw >= 21 ? raw + shift : raw);
    }
  }
  return peak || null;
}

export function toRank(updates: any, mmr: any, preAscendantSeasons: string[], now: number): Rank {
  const all: any[] = updates?.Matches ?? [];
  const week = all.filter((m) => now - m.MatchStartTime < WEEK_MS);
  const tier = all[0]?.TierAfterUpdate ?? null;
  return {
    tier,
    rr: all[0]?.RankedRatingAfterUpdate ?? null,
    peak: Math.max(peakTier(mmr, preAscendantSeasons) ?? 0, tier ?? 0) || null,
    week: { rr: week.reduce((sum, m) => sum + m.RankedRatingEarned, 0), games: week.length },
  };
}

/** Las partidas llegan de la más reciente a la más antigua. */
export function toInsights(matches: CareerMatch[]): Insights {
  const played = matches.filter((m) => m.result);
  const first = played[0]?.result;
  let streak: Insights['streak'] = null;
  if (first === 'win' || first === 'loss') {
    const end = played.findIndex((m) => m.result !== first);
    streak = { result: first, count: end < 0 ? played.length : end };
  }

  const maps = new Map<string, { wins: number; games: number }>();
  for (const m of played) {
    const entry = maps.get(m.mapId) ?? { wins: 0, games: 0 };
    entry.games++;
    if (m.result === 'win') entry.wins++;
    maps.set(m.mapId, entry);
  }
  const best = [...maps]
    .map(([mapId, x]) => ({ mapId, win: (100 * x.wins) / x.games, games: x.games }))
    .filter((x) => x.games >= MIN_MAP_GAMES && x.win > 0)
    .sort((a, b) => b.win - a.win || b.games - a.games)[0];

  const hs = played.flatMap((m) => (m.hs === null ? [] : [m.hs]));
  const half = Math.floor(hs.length / 2);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    streak,
    bestMap: best ?? null,
    hsTrend: hs.length >= MIN_TREND_GAMES
      ? { delta: mean(hs.slice(0, half)) - mean(hs.slice(half, half * 2)), games: half }
      : null,
  };
}

export type Breakdown = { id: string; games: number; win: number; kd: number };

/** Lo más jugado por agente o mapa, sin contar Deathmatch. */
export function breakdown(matches: CareerMatch[], by: 'agentId' | 'mapId', limit = 3): Breakdown[] {
  const groups = new Map<string, CareerMatch[]>();
  for (const m of matches) {
    if (m.result) groups.set(m[by], [...(groups.get(m[by]) ?? []), m]);
  }
  return [...groups]
    .map(([id, ms]) => ({
      id,
      games: ms.length,
      win: (100 * ms.filter((m) => m.result === 'win').length) / ms.length,
      kd: ms.reduce((n, m) => n + m.kills, 0) / Math.max(1, ms.reduce((n, m) => n + m.deaths, 0)),
    }))
    .sort((a, b) => b.games - a.games || b.win - a.win)
    .slice(0, limit);
}

/** Llama a onUpdate tras cada partida para que la vista se vaya llenando; si devuelve false, se detiene. */
export async function fetchCareer(
  api: RiotApi, loader: StatsLoader, me: string, queue: CareerQueue,
  preAscendantSeasons: string[], onUpdate: (c: Career) => boolean,
): Promise<void> {
  const updates = await api.competitiveUpdates(me, CAREER_MATCHES).catch(rethrowUnless404);
  const mmr = await api.mmr(me).catch(rethrowUnless404);
  const history = await api.history(me, CAREER_MATCHES, queue === 'all' ? undefined : queue).catch(rethrowUnless404);
  const rank = toRank(updates, mmr, preAscendantSeasons, Date.now());
  const rrById = new Map<string, number>((updates?.Matches ?? []).map((m: any) => [m.MatchID, m.RankedRatingEarned]));
  const matches: CareerMatch[] = [];
  const counted: any[] = [];

  const publish = () => {
    const played = matches.filter((m) => m.result);
    const sum = (f: (m: CareerMatch) => number) => played.reduce((n, m) => n + f(m), 0);
    const { kd, hs, win } = computeStats(counted, me);
    return onUpdate({
      rank,
      totals: {
        kd, hs, win,
        kills: sum((m) => m.kills), deaths: sum((m) => m.deaths),
        wins: sum((m) => Number(m.result === 'win')), losses: sum((m) => Number(m.result === 'loss')),
      },
      insights: toInsights(matches),
      matches: [...matches],
    });
  };

  if (!publish()) return;
  for (const { MatchID } of history?.History ?? []) {
    const detail = await loader.match(MatchID).catch(rethrowUnless404);
    const match = toCareerMatch(MatchID, detail, me, rrById.get(MatchID) ?? null);
    if (!match) continue;
    matches.push(match);
    if (match.result) counted.push(detail);
    if (!publish()) return;
  }
}
