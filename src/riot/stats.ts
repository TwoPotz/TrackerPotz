import type { RiotApi } from './api';
import { HttpError } from './http';
import { DroppedError, RequestQueue, type Claim } from './queue';
import { streakOf } from './streak';

/** Each match detail weighs hundreds of KB: five is the balance on mobile data. */
export const RECENT_MATCHES = 5;

export type Stats = {
  tier: number | null;
  /** After their latest ranked game; missing without a rank. */
  rr?: number;
  matches: number;
  kd: number | null;
  hs: number | null;
  win: number | null;
  /** Results in a row counting back from the newest match: 3 is three wins, -2 two losses. Only once every match has loaded. */
  streak?: number;
  /** Present while more matches are on their way: the numbers will still change. */
  loading?: true;
};
export type StatsSnapshot = Readonly<Record<string, Stats | 'error'>>;

/** Room for the 50 matches of ten players plus four Career modes of 20, with some to spare. */
const MAX_MATCHES = 150;
const MAX_PLAYERS = 100;
/** Longer than agent select, shorter than a match: stats this old are asked for again when the next match appears. */
const STALE_MS = 10 * 60_000;

export function computeStats(details: any[], puuid: string): Omit<Stats, 'tier' | 'rr' | 'streak' | 'loading'> {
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

type Entry = {
  /** Kept if a later request fails or is dropped, so trying again doesn't ask for it twice. */
  recent?: { tier: number | null; rr?: number; ids: string[] };
  stats?: Stats | 'error';
  job?: Promise<Stats>;
  /** When the final stats arrived. */
  at?: number;
};

/** Career's requests go after every rank and first match on the live screen, but before the rest. */
const CAREER: Claim = { owner: 'career', rank: 150 };

/**
 * Loads all players at once through a small shared queue: first every rank, then everyone's latest
 * match, then the one before... Shared matches are requested once.
 */
export class StatsLoader {
  private queue = new RequestQueue();
  private players = new Map<string, Entry>();
  /** Least recently used first. */
  private matches = new Map<string, any>();
  private shown: string[] = [];
  private snapshot: StatsSnapshot = {};
  private listeners = new Set<() => void>();
  private notifying = false;
  /** The matches in memory, up to MAX_MATCHES. Always the same array. */
  readonly loaded: any[] = [];

  constructor(private api: RiotApi) {}

  /** With getSnapshot, ready for useSyncExternalStore. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Stats so far of the players on screen. A new object only when something changed. */
  getSnapshot = (): StatsSnapshot => this.snapshot;

  /**
   * Sets who is on screen, most important first; call it on every poll, which also retries failures.
   * Queued requests of players no longer listed are dropped. Rejects only if the token expired.
   */
  async show(puuids: string[]): Promise<void> {
    const gone = this.shown.filter((id) => !puuids.includes(id));
    const changed = gone.length > 0 || puuids.some((id) => !this.shown.includes(id));
    this.shown = [...puuids];
    for (const id of gone) this.drop(id);
    if (changed) {
      for (const id of puuids) this.expire(id);
      this.publish();
    }
    await Promise.all(puuids.map((id, i) => this.load(id, i).catch((e) => {
      if (e instanceof HttpError && e.expired) throw e;
    })));
  }

  /** Everyone may have played since: asks again for the rank and any new match, showing the old stats meanwhile. */
  private expire(puuid: string) {
    const entry = this.players.get(puuid);
    if (entry?.at === undefined || Date.now() - entry.at < STALE_MS) return;
    entry.recent = entry.job = entry.at = undefined;
  }

  /** Resolves with the final stats. Rejects with DroppedError if `show` leaves the player out meanwhile. */
  load(puuid: string, order = 0): Promise<Stats> {
    const entry = this.players.get(puuid) ?? {};
    touch(this.players, puuid, entry);
    // Without this, a friend's matches could leave memory, and their party number with them.
    for (const id of entry.recent?.ids ?? []) {
      if (this.matches.has(id)) touch(this.matches, id, this.matches.get(id));
    }
    if (entry.job) return entry.job;
    const job: Promise<Stats> = this.fetchStats(puuid, entry, order, () => entry.job === job);
    entry.job = job;
    job.catch(() => {
      if (entry.job !== job) return;
      entry.job = undefined;
      if (typeof entry.stats !== 'object') this.update(puuid, entry, 'error');
    });
    for (const [id, old] of this.players) {
      if (this.players.size <= MAX_PLAYERS) break;
      if (!this.shown.includes(id) && (!old.job || isFinal(old.stats))) this.players.delete(id);
    }
    return job;
  }

  private async fetchStats(puuid: string, entry: Entry, order: number, current: () => boolean): Promise<Stats> {
    if (!entry.recent) {
      // Rank and latest matches in a single request, instead of one for each.
      const updates = await this.request(`recent/${puuid}`,
        () => this.api.competitiveUpdates(puuid, RECENT_MATCHES).catch(rethrowUnless404), { owner: puuid, rank: order });
      const list: any[] = updates?.Matches ?? [];
      entry.recent = {
        tier: list[0]?.TierAfterUpdate ?? null,
        // Below Iron 1 (tier 3) there's no rank yet, so its RR means nothing.
        rr: list[0]?.TierAfterUpdate >= 3 ? list[0].RankedRatingAfterUpdate : undefined,
        ids: list.slice(0, RECENT_MATCHES).map((m) => m.MatchID),
      };
    } else {
      await null; // `current` needs the job to be assigned.
    }
    const { tier, rr, ids } = entry.recent;
    const details: any[] = ids.map((id) => this.matches.get(id));
    const stats = (): Stats => ({ tier, rr, ...computeStats(details, puuid) });
    // Dropped while the first request was on its way: what it brought is kept, but nothing else is requested.
    if (!current()) throw new DroppedError();
    // Stats already on screen stay until the new ones are complete.
    const partial = !isFinal(entry.stats);
    if (partial && details.some((d) => !d)) this.update(puuid, entry, { ...stats(), loading: true });
    // Every match is waited for, so one failure doesn't throw away the rest.
    const results = await Promise.allSettled(ids.map(async (id, i) => {
      if (details[i]) return;
      details[i] = await this.match(id, { owner: puuid, rank: 100 * (i + 1) + order }).catch(rethrowUnless404);
      if (partial && current()) this.update(puuid, entry, { ...stats(), loading: true });
    }));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    const final: Stats = { ...stats(), streak: streakOf(details, puuid) || undefined };
    entry.at = Date.now();
    this.update(puuid, entry, final);
    return final;
  }

  /** A match without the data the app doesn't use. By default it counts as Career's. */
  match(id: string, claim: Claim = CAREER): Promise<any> {
    const known = this.matches.get(id);
    if (known) {
      touch(this.matches, id, known);
      return Promise.resolve(known);
    }
    return this.request(`match/${id}`, async () => {
      const match = slim(await this.api.matchDetails(id));
      this.matches.set(id, match);
      this.loaded.push(match);
      if (this.matches.size > MAX_MATCHES) {
        const [oldest, old] = this.matches.entries().next().value!;
        this.matches.delete(oldest);
        this.loaded.splice(this.loaded.indexOf(old), 1);
      }
      return match;
    }, claim);
  }

  /** Runs any Riot request under the same limit; a key already in progress is shared. By default it counts as Career's. */
  request<T>(key: string, send: () => Promise<T>, claim: Claim = CAREER): Promise<T> {
    return this.queue.add(key, send, claim);
  }

  /** Drops what an owner (a player ID or 'career') has queued. Requests already sent finish and are kept. */
  drop(owner: string) {
    const entry = this.players.get(owner);
    if (entry && !isFinal(entry.stats)) entry.job = undefined;
    this.queue.drop(owner);
  }

  private update(puuid: string, entry: Entry, stats: Stats | 'error') {
    entry.stats = stats;
    if (this.shown.includes(puuid)) this.publish();
  }

  private publish() {
    const next: Record<string, Stats | 'error'> = {};
    for (const id of this.shown) {
      const stats = this.players.get(id)?.stats;
      if (stats) next[id] = stats;
    }
    this.snapshot = next;
    if (this.notifying) return;
    this.notifying = true;
    // A shared match updates several players: one render for all of them.
    setTimeout(() => {
      this.notifying = false;
      for (const listener of [...this.listeners]) listener();
    });
  }
}

const isFinal = (stats: Entry['stats']) => typeof stats === 'object' && !stats.loading;

function touch<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
}

/**
 * Keeps only what computeStats, Career, the scoreboard and parties use; the rest would waste memory.
 * Nobody looks at damage round by round, so each player's total for the match goes in the first round,
 * without what they did to themselves or to teammates. Kills stay in their round.
 */
export function slim(d: any) {
  // JSON brings a new copy of each ID every time it appears; sharing one saves almost half the memory.
  const ids = new Map<string, string>(d.players?.map((p: any) => [p.subject, p.subject]));
  const shared = (id: any) => ids.get(id) ?? id;
  const teamOf = new Map<string, string>(d.players?.map((p: any) =>
    [p.subject, d.matchInfo?.queueID === 'deathmatch' ? p.subject : p.teamId]));
  const totals = new Map<string, any>();
  for (const round of d.roundResults ?? []) {
    for (const s of round.playerStats ?? []) {
      if (!s.damage) continue;
      let t = totals.get(s.subject);
      if (!t) totals.set(s.subject, (t = { damage: 0, headshots: 0, bodyshots: 0, legshots: 0 }));
      for (const hit of s.damage) {
        if (teamOf.has(hit.receiver) && teamOf.get(hit.receiver) === teamOf.get(s.subject)) continue;
        t.damage += hit.damage ?? 0;
        t.headshots += hit.headshots ?? 0;
        t.bodyshots += hit.bodyshots ?? 0;
        t.legshots += hit.legshots ?? 0;
      }
    }
  }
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
    roundResults: d.roundResults?.map((r: any, i: number) => ({
      winningTeam: r.winningTeam, roundResultCode: r.roundResultCode, plantSite: r.plantSite,
      bombPlanter: shared(r.bombPlanter), bombDefuser: shared(r.bombDefuser),
      plantRoundTime: r.plantRoundTime, defuseRoundTime: r.defuseRoundTime,
      playerStats: r.playerStats?.map((s: any) => ({
        subject: shared(s.subject),
        ...(i === 0 && totals.has(s.subject) && { damage: [totals.get(s.subject)] }),
        kills: s.kills?.map((k: any) => ({
          roundTime: k.roundTime, killer: shared(k.killer), victim: shared(k.victim), assistants: k.assistants?.map(shared),
        })),
      })),
    })),
  };
}

export function rethrowUnless404(e: unknown) {
  if (e instanceof HttpError && e.status === 404) return null;
  throw e;
}
