import type { RiotApi } from './api';
import { isDeathmatch, RESPAWN_QUEUES, toScoreboard, type Scoreboard } from './scoreboard';
import { rethrowUnless404 } from './stats';

/** A single page of Riot's match history. */
export const CAREER_MATCHES = 20;
/** Within this time nothing is asked again, unless a live match ends or the user refreshes. */
export const FRESH_MS = 3 * 60_000;
const MIN_MAP_GAMES = 2;
const MIN_TREND_GAMES = 4;
const WEEK_MS = 7 * 86_400_000;
/** Between match starts; longer than any match, so a pause this long is a new session. */
const SESSION_GAP_MS = 2 * 3_600_000;
/** From Immortal on, RR keeps growing across tiers instead of restarting at each one. */
const IMMORTAL = 24;

export type CareerQueue = 'competitive' | 'unrated' | 'swiftplay' | 'all';

export type CareerMatch = {
  id: string;
  mapId: string;
  queue: string;
  startedAt: number;
  agentId: string;
  /** null in Deathmatch, which has no teams. */
  result: 'win' | 'loss' | 'draw' | null;
  score: string;
  kills: number;
  deaths: number;
  assists: number;
  hs: number | null;
  /** Hits behind `hs`, so several matches average by hit and not by match. */
  hits?: { head: number; total: number };
  /** Average combat score per round; null where players respawn. */
  acs: number | null;
  /** RR won or lost; null if the match isn't competitive. */
  rr: number | null;
  /** Built the first time it's read, when the match is opened. */
  readonly scoreboard: Scoreboard;
};
/** `value` puts every rank on one scale, 100 per tier. */
export type RrPoint = { tier: number; rr: number; value: number };
export type Rank = {
  tier: number | null; rr: number | null; peak: number | null; week: { rr: number; games: number };
  /** After each ranked game, oldest first. */
  history?: RrPoint[];
};
export type Totals = { kills: number; deaths: number; wins: number; losses: number; kd: number | null; hs: number | null; win: number | null };
export type Insights = {
  streak: { result: 'win' | 'loss'; count: number } | null;
  bestMap: { mapId: string; win: number; games: number } | null;
  hsTrend: { delta: number; games: number } | null;
};
/** Totals, insights and the chart leave out Deathmatch, which would skew them. */
export type Career = { rank: Rank; totals: Totals; insights: Insights; matches: CareerMatch[] };

/** StatsLoader, seen from here. */
export type MatchSource = { match(id: string): Promise<any>; drop?(owner: string): void };

export function toCareerMatch(id: string, d: any, me: string, rr: number | null): CareerMatch | null {
  const p = d?.players?.find((x: any) => x.subject === me);
  if (!p?.stats) return null;
  const queue = d.matchInfo?.queueID ?? '';
  const teams: any[] = d.teams ?? [];
  const mine = teams.find((t) => t.teamId === p.teamId);
  const other = teams.find((t) => t.teamId !== p.teamId);
  const isTeamMode = !isDeathmatch(d) && mine && other;
  const hits = countHits(d, me);
  let scoreboard: Scoreboard | undefined;
  return {
    id, queue, rr,
    mapId: String(d.matchInfo?.mapId ?? '').toLowerCase(),
    startedAt: d.matchInfo?.gameStartMillis ?? 0,
    agentId: String(p.characterId ?? '').toLowerCase(),
    result: !isTeamMode ? null : mine.won ? 'win' : other.won ? 'loss' : 'draw',
    score: isTeamMode ? `${mine.numPoints ?? mine.roundsWon}–${other.numPoints ?? other.roundsWon}` : '',
    kills: p.stats.kills,
    deaths: p.stats.deaths,
    assists: p.stats.assists,
    hits,
    hs: hits.total ? (100 * hits.head) / hits.total : null,
    acs: p.stats.roundsPlayed && !isDeathmatch(d) && !RESPAWN_QUEUES.includes(queue) ? p.stats.score / p.stats.roundsPlayed : null,
    get scoreboard() { return (scoreboard ??= toScoreboard(d, me)); },
  };
}

function countHits(d: any, me: string) {
  let head = 0, total = 0;
  for (const round of d.roundResults ?? []) {
    for (const hit of round.playerStats?.find((x: any) => x.subject === me)?.damage ?? []) {
      head += hit.headshots;
      total += hit.headshots + hit.bodyshots + hit.legshots;
    }
  }
  return { head, total };
}

/** Peak rank. Before Ascendant (episode 5), Immortal started three tiers lower. */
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
  return {
    tier: all[0]?.TierAfterUpdate ?? null,
    rr: all[0]?.RankedRatingAfterUpdate ?? null,
    // The updates count too: `mmr` is asked only once, and the rank may have gone up since.
    peak: Math.max(peakTier(mmr, preAscendantSeasons) ?? 0, ...all.map((m) => m.TierAfterUpdate ?? 0)) || null,
    week: { rr: week.reduce((sum, m) => sum + m.RankedRatingEarned, 0), games: week.length },
    // Below Iron 1 (tier 3) there's no rank yet.
    history: all.filter((m) => m.TierAfterUpdate >= 3).reverse().map((m) => ({
      tier: m.TierAfterUpdate, rr: m.RankedRatingAfterUpdate,
      value: Math.min(m.TierAfterUpdate, IMMORTAL) * 100 + m.RankedRatingAfterUpdate,
    })),
  };
}

export function toTotals(matches: CareerMatch[]): Totals {
  let games = 0, kills = 0, deaths = 0, wins = 0, losses = 0, head = 0, shots = 0;
  for (const m of matches) {
    if (!m.result) continue;
    games++;
    kills += m.kills;
    deaths += m.deaths;
    if (m.result === 'win') wins++;
    if (m.result === 'loss') losses++;
    head += m.hits?.head ?? 0;
    shots += m.hits?.total ?? 0;
  }
  return {
    kills, deaths, wins, losses,
    kd: games ? kills / Math.max(deaths, 1) : null,
    hs: shots ? (100 * head) / shots : null,
    win: games ? (100 * wins) / games : null,
  };
}

/** Matches arrive newest first. */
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

/** Most played agents or maps, leaving out Deathmatch. */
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

export type Session = { games: number; wins: number; losses: number; kd: number; /** null without ranked games. */ rr: number | null };

/** The latest matches played without a long pause; null if there's only one, which its own row already tells. */
export function toSession(matches: CareerMatch[]): Session | null {
  const played = matches.filter((m) => m.result);
  const end = played.findIndex((m, i) => i > 0 && played[i - 1].startedAt - m.startedAt > SESSION_GAP_MS);
  const session = end < 0 ? played : played.slice(0, end);
  if (session.length < 2) return null;
  const { wins, losses, kd } = toTotals(session);
  const rr = session.flatMap((m) => (m.rr === null ? [] : [m.rr]));
  return { games: session.length, wins, losses, kd: kd ?? 0, rr: rr.length ? rr.reduce((a, b) => a + b, 0) : null };
}

/**
 * What Career already knows about one player. Every mode shares it, so changing mode shows at once the matches
 * another mode loaded, and each match is processed only once.
 */
export class CareerCache {
  private jobs = new Map<string, { at: number; job: Promise<any> }>();
  private values = new Map<string, any>();
  private known = new Map<string, { detail: any; match: CareerMatch }>();
  private views = new Map<CareerQueue, Career>();
  private rank: { from: unknown[]; rank: Rank } | null = null;
  /** Modes loaded to the end. */
  private done = new Set<CareerQueue>();

  constructor(readonly me: string) {}

  /** Asks again only what is older than maxAge; two callers share the same request. */
  request(key: string, maxAge: number, fetch: () => Promise<any>): Promise<any> {
    const last = this.jobs.get(key);
    if (last && Date.now() - last.at < maxAge) return last.job;
    const entry = { at: Date.now(), job: fetch().catch(rethrowUnless404) };
    this.jobs.set(key, entry);
    entry.job.then(
      (value) => this.values.set(key, value),
      () => { if (this.jobs.get(key) === entry) this.jobs.delete(key); },
    );
    return entry.job;
  }

  /** New matches may exist. What is known stays visible until the next load. */
  invalidate(everything = false) {
    for (const key of this.jobs.keys()) if (everything || key !== 'mmr') this.jobs.delete(key);
    this.done.clear();
  }

  /** True if loading this mode would neither ask nor change anything. */
  isFresh(queue: CareerQueue): boolean {
    return this.done.has(queue) && ['updates', queue].every((key) => {
      const last = this.jobs.get(key);
      return last !== undefined && Date.now() - last.at < FRESH_MS;
    });
  }

  finish(queue: CareerQueue) { this.done.add(queue); }
  has(id: string) { return this.known.has(id); }

  /** Start of the newest match known; tells whether the one just played has arrived. */
  newest(): number {
    return Math.max(0, ...[...this.known.values()].map((x) => x.match.startedAt));
  }

  add(id: string, detail: any) {
    const match = toCareerMatch(id, detail, this.me, this.rrById().get(id) ?? null);
    if (match) this.known.set(id, { detail, match });
  }

  /** Riot may publish a match before its RR. */
  updateRr() {
    const rr = this.rrById();
    for (const [id, { detail, match }] of this.known) {
      if (rr.has(id) && rr.get(id) !== match.rr) this.add(id, detail);
    }
  }

  private rrById() {
    return new Map<string, number>((this.values.get('updates')?.Matches ?? []).map((m: any) => [m.MatchID, m.RankedRatingEarned]));
  }

  /** Everything known about a mode, or null if there's nothing yet. Without changes it returns the same object. */
  view(queue: CareerQueue, preAscendantSeasons: string[]): Career | null {
    if (!this.values.has('updates')) return null;
    const from = [this.values.get('updates'), this.values.get('mmr'), preAscendantSeasons];
    if (!this.rank || from.some((x, i) => x !== this.rank!.from[i])) {
      const rank = toRank(from[0], from[1], preAscendantSeasons, Date.now());
      // Until mmr arrives, the peak isn't known.
      this.rank = { from, rank: this.values.has('mmr') ? rank : { ...rank, peak: null } };
    }
    const { rank } = this.rank;
    const matches = this.values.has(queue)
      ? historyIds(this.values.get(queue)).flatMap((id) => this.known.get(id)?.match ?? [])
      : [...this.known.values()].map((x) => x.match).filter((m) => queue === 'all' || m.queue === queue)
        .sort((a, b) => b.startedAt - a.startedAt).slice(0, CAREER_MATCHES);
    const last = this.views.get(queue);
    if (last && last.rank === rank && last.matches.length === matches.length && matches.every((m, i) => m === last.matches[i])) return last;
    const view = { rank, totals: toTotals(matches), insights: toInsights(matches), matches };
    this.views.set(queue, view);
    return view;
  }
}

const historyIds = (history: any): string[] => (history?.History ?? []).map((x: any) => x.MatchID);

/**
 * Rank first, then the matches already known, then the missing ones, newest first.
 * Calls onUpdate after each step; stops if it returns false.
 */
export async function fetchCareer(
  api: RiotApi, loader: MatchSource, me: string, queue: CareerQueue,
  preAscendantSeasons: string[], onUpdate: (c: Career) => boolean, cache = new CareerCache(me),
): Promise<void> {
  const publish = () => onUpdate(cache.view(queue, preAscendantSeasons)!);

  await cache.request('updates', FRESH_MS, async () => {
    const first = await api.competitiveUpdates(me, CAREER_MATCHES);
    const list: any[] = first?.Matches ?? [];
    // Riot gives 20 per page, and some people play more ranked games than that in a week.
    if (list.length < CAREER_MATCHES || Date.now() - list.at(-1).MatchStartTime >= WEEK_MS) return first;
    const second = await api.competitiveUpdates(me, CAREER_MATCHES, CAREER_MATCHES).catch(rethrowUnless404);
    return { ...first, Matches: [...list, ...(second?.Matches ?? [])] };
  });
  cache.updateRr();
  if (!publish()) return;
  const history = await cache.request(queue, FRESH_MS, () => api.history(me, CAREER_MATCHES, queue === 'all' ? undefined : queue));
  if (!publish()) return;
  // Only for the peak, which `updates` keeps current afterwards.
  await cache.request('mmr', Infinity, () => api.mmr(me));
  if (!publish()) return;

  // The loader decides how many go at once and gives way to the live match.
  let wanted = true;
  await Promise.all(historyIds(history).filter((id) => !cache.has(id)).map(async (id) => {
    cache.add(id, await loader.match(id).catch(rethrowUnless404));
    if (wanted && cache.has(id)) wanted = publish();
  }));
  if (!wanted) return;
  cache.finish(queue);
}
