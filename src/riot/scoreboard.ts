import { numberRepeated } from './parties';
import { computeStats } from './stats';

export type ScoreRow = {
  key: string;
  isMe: boolean;
  agentId: string;
  tier: number;
  kills: number;
  deaths: number;
  assists: number;
  acs: number | null;
  adr: number | null;
  hs: number | null;
  /** Players with the same number queued together. */
  party: number | null;
};
export type Scoreboard = {
  minutes: number;
  /** My team first. Deathmatch has a single group with everyone. */
  groups: { side: 'us' | 'them' | 'all'; rows: ScoreRow[] }[];
  /** Who won each round, in order. */
  rounds: ('us' | 'them')[];
};

/** No names: match history doesn't tell who was hiding theirs. */
export function toScoreboard(d: any, me: string): Scoreboard {
  const players: any[] = (d.players ?? []).filter((p: any) => p.stats);
  const myTeam = players.find((p) => p.subject === me)?.teamId;
  const deathmatch = d.matchInfo?.queueID === 'deathmatch';
  const parties = numberRepeated(players.map((p) => (deathmatch ? undefined : p.partyId)));
  const row = (p: any, i: number): ScoreRow => {
    const rounds = p.stats.roundsPlayed;
    let damage = 0;
    for (const r of d.roundResults ?? []) {
      for (const hit of r.playerStats?.find((x: any) => x.subject === p.subject)?.damage ?? []) damage += hit.damage ?? 0;
    }
    return {
      key: String(i),
      isMe: p.subject === me,
      agentId: String(p.characterId ?? '').toLowerCase(),
      tier: p.competitiveTier ?? 0,
      kills: p.stats.kills, deaths: p.stats.deaths, assists: p.stats.assists,
      acs: rounds ? p.stats.score / rounds : null,
      adr: rounds && damage ? damage / rounds : null,
      hs: computeStats([d], p.subject).hs,
      party: parties[players.indexOf(p)],
    };
  };
  const rows = (list: any[]) => [...list].sort((a, b) => b.stats.score - a.stats.score).map(row);
  const minutes = Math.round((d.matchInfo?.gameLengthMillis ?? 0) / 60_000);
  if (deathmatch) {
    return { minutes, groups: [{ side: 'all', rows: rows(players) }], rounds: [] };
  }
  return {
    minutes,
    groups: [
      { side: 'us', rows: rows(players.filter((p) => p.teamId === myTeam)) },
      { side: 'them', rows: rows(players.filter((p) => p.teamId !== myTeam)) },
    ],
    rounds: (d.roundResults ?? []).filter((r: any) => r.winningTeam)
      .map((r: any) => (r.winningTeam === myTeam ? 'us' : 'them')),
  };
}
