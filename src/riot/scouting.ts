import type { Content, Role } from './content';
import type { LiveMatch, Player } from './live';
import type { Stats } from './stats';

/** Everything here comes from matches already downloaded for the stats: no function makes a request. */

export type Tally = { games: number; wins: number; losses: number; kd: number };
export type Streak = { result: 'win' | 'loss'; count: number };
export type AllyScout = {
  puuid: string;
  isMe: boolean;
  hidden: boolean;
  name: string | null;
  /** '' while they haven't chosen. */
  agentId: string;
  /** Their stats haven't arrived yet, or failed and are being retried. */
  loading: boolean;
  /** How many of their latest competitive matches these figures cover. */
  sample: number;
  /** Results on the agent they are hovering or have locked, within the sample. */
  pick: Tally | null;
  /** Most played first. Always empty for hidden players. */
  recentAgents: { agentId: string; games: number }[];
  /** Two or more equal results in a row. Always null for hidden players. */
  streak: Streak | null;
};
export type Composition = {
  roles: (Role & { count: number })[];
  /** Roles nobody has picked. */
  missing: string[];
  /** Roles picked more than once. */
  repeated: string[];
  /** Allies without an agent. */
  undecided: number;
};
export type Fill = { agentId: string; role: string; record: Tally };
export type TeamScout = {
  /** null without role data or in modes where roles don't matter. */
  composition: Composition | null;
  /** The user's own agents that would cover a missing role. Only during agent select. */
  fills: Fill[];
  /** The user's record on this map, or null if no loaded match was played on it. */
  map: Tally | null;
  allies: AllyScout[];
};

type Input = {
  match: LiveMatch;
  stats: Record<string, Stats | 'error' | undefined>;
  /** `StatsLoader.loaded`. */
  loaded: any[];
  content: Content;
  /** The user has locked their agent, so suggestions are no use. */
  meLocked?: boolean;
};

/** Modes with normal rules; the rest would distort agent and map records. */
const STANDARD = ['competitive', 'unrated', 'swiftplay'];
const NO_ROLES = ['deathmatch', 'hurm', 'ggteam'];
const MAX_RECENT_AGENTS = 3;
const MAX_FILLS = 2;

type Game = { agentId: string; mapId: string; startedAt: number; result: 'win' | 'loss' | 'draw'; kills: number; deaths: number };

/** A player's loaded matches, newest first. */
function gamesOf(puuid: string, loaded: any[], queues: string[]): Game[] {
  const games: Game[] = [];
  for (const d of loaded) {
    if (!queues.includes(d?.matchInfo?.queueID)) continue;
    const p = d.players?.find((x: any) => x.subject === puuid);
    if (!p?.stats) continue;
    const teams: any[] = d.teams ?? [];
    games.push({
      agentId: String(p.characterId ?? '').toLowerCase(),
      mapId: String(d.matchInfo.mapId ?? '').toLowerCase(),
      startedAt: d.matchInfo.gameStartMillis ?? 0,
      result: teams.find((t) => t.teamId === p.teamId)?.won ? 'win' : teams.some((t) => t.won) ? 'loss' : 'draw',
      kills: p.stats.kills,
      deaths: p.stats.deaths,
    });
  }
  return games.sort((a, b) => b.startedAt - a.startedAt);
}

function tally(games: Game[]): Tally {
  const sum = (f: (g: Game) => number) => games.reduce((n, g) => n + f(g), 0);
  return {
    games: games.length,
    wins: sum((g) => Number(g.result === 'win')),
    losses: sum((g) => Number(g.result === 'loss')),
    kd: sum((g) => g.kills) / Math.max(1, sum((g) => g.deaths)),
  };
}

function groupByAgent(games: Game[]): Map<string, Game[]> {
  const groups = new Map<string, Game[]>();
  for (const g of games) {
    if (g.agentId) groups.set(g.agentId, [...(groups.get(g.agentId) ?? []), g]);
  }
  return groups;
}

export function streakOf(games: { result: Game['result'] }[]): Streak | null {
  const first = games[0]?.result;
  if (first !== 'win' && first !== 'loss') return null;
  const end = games.findIndex((g) => g.result !== first);
  const count = end < 0 ? games.length : end;
  return count >= 2 ? { result: first, count } : null;
}

function scoutAlly(p: Player, stats: Input['stats'][string], loaded: any[]): AllyScout {
  const ready = stats !== undefined && stats !== 'error';
  // Teammates' matches can include older games of this player; only the ones behind their stats count as "last N".
  const games = ready ? gamesOf(p.puuid, loaded, ['competitive']).slice(0, stats.matches) : [];
  return {
    puuid: p.puuid, isMe: p.isMe, hidden: p.hidden, name: p.hidden ? null : p.name, agentId: p.agentId,
    loading: !ready,
    sample: games.length,
    pick: p.agentId && games.length ? tally(games.filter((g) => g.agentId === p.agentId)) : null,
    // What else a hidden player plays, or how their last games went, could help recognize them.
    recentAgents: p.hidden ? [] : [...groupByAgent(games)]
      .map(([agentId, gs]) => ({ agentId, games: gs.length }))
      .sort((a, b) => b.games - a.games)
      .slice(0, MAX_RECENT_AGENTS),
    streak: p.hidden ? null : streakOf(games),
  };
}

export function composition(agentIds: string[], agents: Content['agents']): Composition | null {
  const roles = new Map<string, Role & { count: number }>();
  for (const { role } of Object.values(agents)) {
    if (role && !roles.has(role.name)) roles.set(role.name, { ...role, count: 0 });
  }
  if (!roles.size) return null;
  for (const id of agentIds) {
    // An agent too new for the catalog: "missing roles" would be a guess.
    if (id && !agents[id]?.role) return null;
    const role = roles.get(agents[id]?.role?.name ?? '');
    if (role) role.count++;
  }
  const list = [...roles.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    roles: list,
    missing: list.filter((r) => r.count === 0).map((r) => r.name),
    repeated: list.filter((r) => r.count > 1).map((r) => r.name),
    undecided: agentIds.filter((id) => !id).length,
  };
}

/** Pulls small samples toward 50 %, so one lucky win doesn't beat a solid record. */
const score = (t: Tally) => (t.wins + (t.games - t.wins - t.losses) / 2 + 2) / (t.games + 4);

/** The user's best agent for each missing role, tried at least twice if there is one. */
function suggestFills(missing: string[], taken: string[], games: Game[], agents: Content['agents']): Fill[] {
  const options = [...groupByAgent(games)]
    .filter(([agentId]) => !taken.includes(agentId))
    .flatMap(([agentId, gs]) => {
      const role = agents[agentId]?.role?.name;
      return role && missing.includes(role) ? [{ agentId, role, record: tally(gs) }] : [];
    })
    .sort((a, b) => Number(b.record.games > 1) - Number(a.record.games > 1)
      || score(b.record) - score(a.record) || b.record.kd - a.record.kd);
  return options.filter((x, i) => options.findIndex((y) => y.role === x.role) === i).slice(0, MAX_FILLS);
}

/** Reads the user's own team. Enemies are never included. */
export function scoutTeam({ match, stats, loaded, content, meLocked = false }: Input): TeamScout {
  const team = match.players.filter((p) => !p.enemy);
  const picks = team.map((p) => p.agentId);
  const comp = NO_ROLES.includes(match.queue) ? null : composition(picks, content.agents);
  const me = team.find((p) => p.isMe);
  const mine = me ? gamesOf(me.puuid, loaded, STANDARD) : [];
  const onMap = mine.filter((g) => g.mapId && g.mapId === match.mapId);

  const myRole = content.agents[me?.agentId ?? '']?.role?.name;
  // Switching away from the only agent of a role would just open another gap.
  const canSwitch = match.phase === 'pregame' && !meLocked && (!myRole || comp?.repeated.includes(myRole));
  return {
    composition: comp,
    fills: comp && canSwitch ? suggestFills(comp.missing, picks, mine, content.agents) : [],
    map: onMap.length ? tally(onMap) : null,
    allies: team.map((p) => scoutAlly(p, stats[p.puuid], loaded)),
  };
}
