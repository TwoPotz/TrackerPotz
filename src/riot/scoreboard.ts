import { numberRepeated } from './parties';

export type ScoreRow = {
  key: string;
  isMe: boolean;
  agentId: string;
  tier: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Per round, so they are null in modes where players respawn. */
  acs: number | null;
  adr: number | null;
  hs: number | null;
  /** Players with the same number queued together. */
  party: number | null;
  /** null if the mode has no real rounds or the match came without its kills. */
  impact: Impact | null;
};
export type Impact = {
  /** % of rounds with a kill, an assist, surviving, or a teammate killing whoever killed you. */
  kast: number | null;
  firstKills: number;
  firstDeaths: number;
  /** Rounds won as the last one alive against at least one enemy. */
  clutches: number;
  /** Rounds with three or more kills. */
  multikills: number;
  plants: number;
  defuses: number;
};
export type RoundEnd = 'elimination' | 'detonation' | 'defuse' | 'time' | 'surrender';
export type Scoreboard = {
  minutes: number;
  /** My team first. Deathmatch has a single group with everyone. */
  groups: { side: 'us' | 'them' | 'all'; rows: ScoreRow[] }[];
  /** Who won each round, in order; null if nobody did, so the next ones keep their number. */
  rounds: ('us' | 'them' | null)[];
  /** How each round ended and where the spike was planted, in the same order. */
  ends: { how: RoundEnd | null; site: string }[];
};

const ENDS: Record<string, RoundEnd> = {
  Elimination: 'elimination', Detonate: 'detonation', Defuse: 'defuse', Surrendered: 'surrender', '': 'time',
};
/** Players come back to life here, so anything counted per round would mean nothing. */
export const RESPAWN_QUEUES = ['deathmatch', 'hurm', 'ggteam', 'snowball'];
/** In a custom game the queue is empty, but everyone still is their own team. */
export const isDeathmatch = (d: any): boolean =>
  d.matchInfo?.queueID === 'deathmatch' || Boolean(d.players?.some((p: any) => p.subject && p.teamId === p.subject));
const TRADE_MS = 5000;
const SPIKE_MS = 45_000;

type Tally = {
  team: string; damage: number; head: number; shots: number;
  rounds: number; kast: number; impact: Omit<Impact, 'kast'>;
  // This round only.
  kills: number; dead: boolean; counted: boolean;
};

const newTally = (team: string): Tally => ({
  team, damage: 0, head: 0, shots: 0, rounds: 0, kast: 0,
  impact: { firstKills: 0, firstDeaths: 0, clutches: 0, multikills: 0, plants: 0, defuses: 0 },
  kills: 0, dead: false, counted: false,
});

const cache = new WeakMap<object, { me: string; board: Scoreboard }>();

/** No names: match history doesn't tell who was hiding theirs. Computed once per match, on demand. */
export function toScoreboard(d: any, me: string): Scoreboard {
  const known = cache.get(d);
  if (known?.me === me) return known.board;
  const board = build(d, me);
  cache.set(d, { me, board });
  return board;
}

function build(d: any, me: string): Scoreboard {
  const players: any[] = (d.players ?? []).filter((p: any) => p.stats);
  const results: any[] = d.roundResults ?? [];
  const queue = d.matchInfo?.queueID ?? '';
  const deathmatch = isDeathmatch(d);
  const perRound = !deathmatch && !RESPAWN_QUEUES.includes(queue);
  const myTeam = players.find((p) => p.subject === me)?.teamId;
  const parties = numberRepeated(players.map((p) => (deathmatch ? undefined : p.partyId)));
  // In Deathmatch everyone is their own team.
  const tallies = new Map<string, Tally>(players.map((p) => [p.subject, newTally(deathmatch ? p.subject : p.teamId)]));

  let hasDamage = false, hasKills = false;
  for (const r of results) {
    for (const s of r.playerStats ?? []) {
      hasDamage ||= Boolean(s.damage);
      hasKills ||= Boolean(s.kills);
      const t = tallies.get(s.subject);
      if (!t) continue;
      for (const hit of s.damage ?? []) {
        // Hurting yourself or a teammate isn't damage dealt.
        if (tallies.get(hit.receiver)?.team === t.team) continue;
        t.damage += hit.damage ?? 0;
        t.head += hit.headshots ?? 0;
        t.shots += (hit.headshots ?? 0) + (hit.bodyshots ?? 0) + (hit.legshots ?? 0);
      }
    }
    if (perRound) countRound(r, tallies);
  }

  const rows = (list: any[]): ScoreRow[] => list
    .sort((a, b) => b.p.stats.score - a.p.stats.score)
    .map(({ p, party }, i) => {
      const t = tallies.get(p.subject)!;
      const rounds = perRound ? p.stats.roundsPlayed : 0;
      return {
        key: String(i),
        isMe: p.subject === me,
        agentId: String(p.characterId ?? '').toLowerCase(),
        tier: p.competitiveTier ?? 0,
        kills: p.stats.kills, deaths: p.stats.deaths, assists: p.stats.assists,
        acs: rounds ? p.stats.score / rounds : null,
        adr: rounds && hasDamage ? t.damage / rounds : null,
        hs: t.shots ? (100 * t.head) / t.shots : null,
        party,
        impact: perRound && hasKills ? { kast: t.rounds ? (100 * t.kast) / t.rounds : null, ...t.impact } : null,
      };
    });
  const minutes = Math.round((d.matchInfo?.gameLengthMillis ?? 0) / 60_000);
  const all = players.map((p, i) => ({ p, party: parties[i] }));
  if (deathmatch) return { minutes, groups: [{ side: 'all', rows: rows(all) }], rounds: [], ends: [] };

  const teams = new Set(players.map((p) => p.teamId));
  return {
    minutes,
    groups: [
      { side: 'us', rows: rows(all.filter(({ p }) => p.teamId === myTeam)) },
      { side: 'them', rows: rows(all.filter(({ p }) => p.teamId !== myTeam)) },
    ],
    rounds: results.map((r) => (!teams.has(r.winningTeam) ? null : r.winningTeam === myTeam ? 'us' : 'them')),
    ends: results.map((r) => ({ how: ENDS[r.roundResultCode] ?? null, site: r.plantSite ?? '' })),
  };
}

function countRound(r: any, tallies: Map<string, Tally>) {
  const planter = tallies.get(r.bombPlanter), defuser = tallies.get(r.bombDefuser);
  if (planter) planter.impact.plants++;
  if (defuser) defuser.impact.defuses++;

  const present: Tally[] = [];
  const kills: any[] = [];
  for (const s of r.playerStats ?? []) {
    const t = tallies.get(s.subject);
    if (t) present.push(t);
    if (s.kills) kills.push(...s.kills);
  }
  // Rounds handed over by a surrender were never played: everyone would "survive" them.
  if (r.roundResultCode === 'Surrendered' && !kills.length) return;
  kills.sort((a, b) => a.roundTime - b.roundTime);

  const alive = new Map<string, number>();
  for (const t of present) {
    t.kills = 0;
    t.dead = t.counted = false;
    alive.set(t.team, (alive.get(t.team) ?? 0) + 1);
  }
  // Someone dying after the round is decided doesn't make the last teammate a hero.
  const decided = r.roundResultCode === 'Defuse' && r.defuseRoundTime ? r.defuseRoundTime
    : r.roundResultCode === 'Detonate' && r.plantRoundTime ? r.plantRoundTime + SPIKE_MS : Infinity;
  let opened = false;
  let clutcher: Tally | undefined;
  kills.forEach((k, i) => {
    const killer = tallies.get(k.killer), victim = tallies.get(k.victim);
    if (!victim) return;
    if (killer && killer.team !== victim.team) {
      if (!opened) {
        opened = true;
        killer.impact.firstKills++;
        victim.impact.firstDeaths++;
      }
      killer.kills++;
      killer.counted = true;
      for (const id of k.assistants ?? []) {
        const helper = tallies.get(id);
        if (helper && helper.team !== victim.team) helper.counted = true;
      }
      for (let j = i - 1; j >= 0 && k.roundTime - kills[j].roundTime <= TRADE_MS; j--) {
        const traded = tallies.get(kills[j].victim);
        if (kills[j].killer === k.victim && traded?.team === killer.team) traded.counted = true;
      }
    }
    if (victim.dead) return;
    victim.dead = true;
    alive.set(victim.team, (alive.get(victim.team) ?? 1) - 1);
    if (clutcher || k.roundTime >= decided || alive.get(r.winningTeam) !== 1) return;
    if (present.some((t) => t.team !== r.winningTeam && !t.dead)) {
      clutcher = present.find((t) => t.team === r.winningTeam && !t.dead);
    }
  });
  if (clutcher) clutcher.impact.clutches++;
  for (const t of present) {
    t.rounds++;
    if (t.counted || !t.dead) t.kast++;
    if (t.kills >= 3) t.impact.multikills++;
  }
}
