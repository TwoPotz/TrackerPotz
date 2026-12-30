import type { RiotApi } from './api';
import { HttpError } from './http';

/** Each match detail weighs hundreds of KB: five is the balance on mobile data. */
export const RECENT_MATCHES = 5;

export type Stats = {
  tier: number | null;
  matches: number;
  kd: number | null;
  hs: number | null;
  win: number | null;
};

export function computeStats(details: any[], puuid: string): Omit<Stats, 'tier'> {
  let kills = 0, deaths = 0, head = 0, shots = 0, wins = 0, matches = 0;
  for (const d of details) {
    const p = d?.players?.find((x: any) => x.subject === puuid);
    if (!p?.stats) continue;
    matches++;
    kills += p.stats.kills;
    deaths += p.stats.deaths;
    if (d.teams?.find((t: any) => t.teamId === p.teamId)?.won) wins++;
    for (const round of d.roundResults ?? []) {
      const mine = round.playerStats?.find((x: any) => x.subject === puuid);
      for (const hit of mine?.damage ?? []) {
        head += hit.headshots;
        shots += hit.headshots + hit.bodyshots + hit.legshots;
      }
    }
  }
  return {
    matches,
    kd: matches ? kills / Math.max(deaths, 1) : null,
    hs: shots ? (100 * head) / shots : null,
    win: matches ? (100 * wins) / matches : null,
  };
}

/** Loads players one at a time to avoid a 429, reusing shared matches. */
export class StatsLoader {
  private players = new Map<string, Promise<Stats>>();
  private details = new Map<string, Promise<any>>();
  /** Every match loaded so far. */
  readonly loaded: any[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private api: RiotApi) {}

  load(puuid: string): Promise<Stats> {
    let job = this.players.get(puuid);
    if (!job) {
      job = this.queue.then(() => this.fetchStats(puuid));
      this.queue = job.catch(() => {});
      this.players.set(puuid, job);
      job.catch(() => this.players.delete(puuid));
    }
    return job;
  }

  private async fetchStats(puuid: string): Promise<Stats> {
    const mmr = await this.api.mmr(puuid).catch(rethrowUnless404);
    const tier = mmr?.LatestCompetitiveUpdate?.TierAfterUpdate ?? null;
    const history = await this.api.history(puuid, RECENT_MATCHES, 'competitive').catch(rethrowUnless404);
    const details: any[] = [];
    for (const { MatchID } of history?.History ?? []) details.push(await this.match(MatchID));
    return { tier, ...computeStats(details, puuid) };
  }

  match(id: string): Promise<any> {
    let job = this.details.get(id);
    if (!job) {
      job = this.api.matchDetails(id).then((d) => {
        const match = slim(d);
        this.loaded.push(match);
        return match;
      });
      this.details.set(id, job);
      job.catch(() => this.details.delete(id));
    }
    return job;
  }
}

/** Keeps only what computeStats, Career, the scoreboard and parties use; the rest would waste memory. */
function slim(d: any) {
  return {
    matchInfo: d.matchInfo && {
      mapId: d.matchInfo.mapId, queueID: d.matchInfo.queueID, gameStartMillis: d.matchInfo.gameStartMillis,
      gameLengthMillis: d.matchInfo.gameLengthMillis,
    },
    teams: d.teams?.map((t: any) => ({
      teamId: t.teamId, won: t.won, roundsWon: t.roundsWon, numPoints: t.numPoints,
    })),
    players: d.players?.map((p: any) => ({
      subject: p.subject, teamId: p.teamId, partyId: p.partyId, characterId: p.characterId, competitiveTier: p.competitiveTier,
      stats: p.stats && { kills: p.stats.kills, deaths: p.stats.deaths, assists: p.stats.assists,
        score: p.stats.score, roundsPlayed: p.stats.roundsPlayed },
    })),
    roundResults: d.roundResults?.map((r: any) => ({
      winningTeam: r.winningTeam,
      playerStats: r.playerStats?.map((s: any) => ({ subject: s.subject, damage: s.damage })),
    })),
  };
}

export function rethrowUnless404(e: unknown) {
  if (e instanceof HttpError && e.status === 404) return null;
  throw e;
}
