import type { RiotApi } from './api';
import { HttpError } from './http';
import { serverCity } from './server';

/** An ally's pick in agent select. */
export type Pick = 'none' | 'hovering' | 'locked';

export type Player = {
  puuid: string;
  isMe: boolean;
  enemy: boolean;
  /**
   * The player chose to hide their name: their stats are shown, but their name is never requested.
   * False for my own party, whose members I already know.
   */
  hidden: boolean;
  agentId: string;
  name: string | null;
  /** Queued with me: Riot says so. Absent if I'm on my own. */
  mine?: true;
  /** Account level, unless the player hides it: Valorant has a setting for it, separate from the name's. */
  level?: number;
  /** Agent select only. */
  pick?: Pick;
  /** Rank sent with agent select, if any. It fills in until the player's stats load. */
  tier?: number;
};
/** Countdown of agent select. `remaining` and `state` are Riot's raw values, kept to tell a new reading from a repeated one. */
export type Clock = { endsAt: number; remaining: number; state: string };
export type LiveMatch = {
  id: string;
  phase: 'pregame' | 'ingame';
  mapId: string;
  queue: string;
  /** City where the match is hosted, if Riot says it. */
  server?: string;
  players: Player[];
  /** Agent select only. */
  clock?: Clock;
  /** Agent select only: Riot says that picking is over. */
  finished?: boolean;
};

/** What to ask in one poll. Everything except `full` relies on what the previous poll found. */
export type Probe = 'full' | 'idle' | 'pregame' | 'core' | 'coreMatch';

function toPlayers(players: any[], me: string, myTeam?: string): Player[] {
  return players
    .map((p) => {
      const isMe = p.Subject === me;
      return {
        puuid: p.Subject,
        isMe,
        enemy: myTeam !== undefined && p.TeamID !== myTeam,
        // When in doubt (missing field), treat the player as hidden.
        hidden: !isMe && p.PlayerIdentity?.Incognito !== false,
        agentId: String(p.CharacterID ?? '').toLowerCase(),
        name: null,
        level: p.PlayerIdentity?.AccountLevel > 0 && (isMe || p.PlayerIdentity.HideAccountLevel === false)
          ? p.PlayerIdentity.AccountLevel : undefined,
      };
    })
    .sort((a, b) => Number(a.enemy) - Number(b.enemy) || Number(b.isMe) - Number(a.isMe));
}

/** Riot doesn't always write map IDs in the same case. */
const mapId = (m: any) => String(m.MapID ?? '').toLowerCase();

const PICKS: Record<string, Pick> = { selected: 'hovering', locked: 'locked' };
const MAX_CLOCK_MS = 10 * 60_000;

function parseClock(m: any, now: number): Clock | undefined {
  const remaining = m.PhaseTimeRemainingNS;
  const ms = remaining / 1e6;
  if (typeof remaining !== 'number' || !(ms > 0 && ms < MAX_CLOCK_MS)) return undefined;
  return { endsAt: now + ms, remaining, state: String(m.PregameState ?? '') };
}

/** The enemy team's fields are ignored on purpose, even its lock count: enemies show up only in the match. */
export function parsePregame(m: any, me: string, now = Date.now()): LiveMatch {
  const raw: any[] = m.AllyTeam?.Players ?? [];
  const bySubject = new Map(raw.map((p) => [p.Subject, p]));
  return {
    id: m.ID, phase: 'pregame', mapId: mapId(m), queue: m.QueueID ?? '', server: serverCity(m.GamePodID),
    players: toPlayers(raw, me).map((p) => {
      const { CharacterSelectionState, CompetitiveTier } = bySubject.get(p.puuid);
      const pick = p.agentId ? PICKS[CharacterSelectionState] ?? 'none' : 'none';
      return { ...p, pick, tier: CompetitiveTier > 0 ? CompetitiveTier : undefined };
    }),
    clock: parseClock(m, now),
    finished: m.PregameState === 'character_select_finished',
  };
}

/** Allies first, so their stats load before the enemy team's. */
export function parseCore(m: any, me: string): LiveMatch {
  // Custom games list coaches as players.
  const players = (m.Players ?? []).filter((p: any) => !p.IsCoach || p.Subject === me);
  const myTeam = players.find((p: any) => p.Subject === me)?.TeamID;
  return {
    id: m.MatchID, phase: 'ingame', mapId: mapId(m), queue: m.MatchmakingData?.QueueID ?? '', server: serverCity(m.GamePodID),
    players: myTeam === undefined ? [] : toPlayers(players, me, myTeam),
  };
}

/** Who is in my party, asked once per match. */
export type MyParty = { matchId: string; members: Set<string> };

/** Marks my own party and shows their names, even if hidden. Enemies are left out: in custom games the whole lobby is one party. */
async function markMyParty(api: RiotApi, me: string, live: LiveMatch, mine: MyParty): Promise<LiveMatch> {
  if (live.players.filter((p) => !p.enemy).length < 2) return live;
  if (mine.matchId !== live.id) {
    try {
      const id = (await api.partyPlayer())?.CurrentPartyID;
      const members: string[] = ((id ? await api.party(id) : null)?.Members ?? []).map((p: any) => p.Subject);
      // A party without me in it isn't mine.
      mine.members = new Set(members.includes(me) ? members : []);
      mine.matchId = live.id;
    } catch (e) {
      if (e instanceof HttpError && e.expired) throw e;
      // Without it they stay hidden for now, and the next poll asks again.
      return live;
    }
  }
  const ours = live.players.filter((p) => !p.enemy && mine.members.has(p.puuid));
  if (ours.length < 2) return live;
  // A custom game has no queue, and there the party is the whole lobby.
  const queued = live.queue !== '';
  return {
    ...live,
    players: live.players.map((p) => (ours.includes(p) ? { ...p, hidden: false, ...(queued && { mine: true as const }) } : p)),
  };
}

/**
 * `previous` is the match found by the last poll; probes other than `full` use its ID to skip requests.
 * When a match seems to be over, this looks for the next one in the same call.
 */
export async function fetchLive(
  api: RiotApi, me: string, names: Map<string, string>, probe: Probe = 'full', previous: LiveMatch | null = null,
  mine: MyParty = { matchId: '', members: new Set() },
): Promise<LiveMatch | null> {
  if (!previous && probe !== 'idle') probe = 'full';
  const found = await find(api, me, probe, previous);
  // A probe that only confirmed the previous match has nothing new to name.
  if (!found || found === previous) return found;
  const live = await markMyParty(api, me, found, mine);

  const missing = live.players.filter((p) => !p.hidden && !names.has(p.puuid)).map((p) => p.puuid);
  if (missing.length) {
    // Names are the least of it: without them the match is still worth showing, and the next poll asks again.
    const answer = await api.names(missing).catch((e) => { if (e instanceof HttpError && e.expired) throw e; return null; });
    for (const n of answer ?? []) names.set(n.Subject, n.GameName ? `${n.GameName}#${n.TagLine}` : '');
    // Players without a name in the answer aren't asked for again on every poll.
    if (answer) for (const id of missing) if (!names.has(id)) names.set(id, '');
  }
  return {
    ...live,
    players: live.players.map((p) => ({ ...p, name: p.hidden ? null : names.get(p.puuid) || null })),
  };
}

async function find(api: RiotApi, me: string, probe: Probe, previous: LiveMatch | null): Promise<LiveMatch | null> {
  const coreMatch = async (id: string) => {
    const m = await api.coreMatch(id);
    return m && m.State !== 'CLOSED' ? parseCore(m, me) : null;
  };
  const pregameMatch = async (id: string) => {
    const m = await api.pregameMatch(id);
    return m ? parsePregame(m, me) : null;
  };

  let over: string | undefined;
  if (probe === 'pregame') {
    const live = await pregameMatch(previous!.id);
    if (live) return live;
  } else if (probe === 'coreMatch') {
    const live = await coreMatch(previous!.id);
    if (live) return live;
    over = previous!.id;
  }

  if (probe !== 'idle') {
    const id = (await api.corePlayer())?.MatchID;
    if (probe === 'core' && (id ? previous!.phase === 'ingame' && id === previous!.id : previous!.phase === 'pregame')) {
      return previous;
    }
    const live = id && id !== over ? await coreMatch(id) : null;
    if (live) return live;
  }
  const id = (await api.pregamePlayer())?.MatchID;
  return id ? pregameMatch(id) : null;
}

/** Below this, a difference in the countdown is network delay. */
const JITTER_MS = 1_000;
/** Above this, the countdown was really extended. */
const EXTENDED_MS = 10_000;

/**
 * Every reading arrives late, so it can only overestimate the time left: the earliest deadline is the best one.
 * It also covers Riot repeating the same reading in several polls.
 */
function settleClock(prev?: Clock, next?: Clock): Clock | undefined {
  if (!prev || !next || prev.state !== next.state) return next;
  const later = next.endsAt - prev.endsAt;
  return next.remaining === prev.remaining || (later > -JITTER_MS && later < EXTENDED_MS) ? prev : next;
}

function sameFields<T extends object>(a: T, b: T): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T>;
  return [...keys].every((k) => a[k] === b[k]);
}

/** Returns `prev` itself if nothing changed, and keeps the objects of unchanged players, so React can skip them. */
export function reuse(prev: LiveMatch | null, next: LiveMatch): LiveMatch {
  if (prev === next || prev?.id !== next.id || prev.phase !== next.phase) return next;
  const before = new Map(prev.players.map((p) => [p.puuid, p]));
  const players = next.players.map((p) => {
    const old = before.get(p.puuid);
    return old && sameFields(old, p) ? old : p;
  });
  const samePlayers = players.length === prev.players.length && players.every((p, i) => p === prev.players[i]);
  const merged = { ...next, players: samePlayers ? prev.players : players, clock: settleClock(prev.clock, next.clock) };
  return sameFields(prev, merged) ? prev : merged;
}
