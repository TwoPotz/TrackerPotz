import type { RiotApi } from './api';

export type Teammate = {
  puuid: string;
  isMe: boolean;
  /** El jugador activó ocultar su nombre: no se consulta ni nombre ni stats. */
  hidden: boolean;
  agentId: string;
  name: string | null;
};
export type LiveMatch = {
  id: string;
  phase: 'pregame' | 'ingame';
  mapId: string;
  queue: string;
  team: Teammate[];
};

function toTeam(players: any[], me: string): Teammate[] {
  return players
    .map((p) => {
      const isMe = p.Subject === me;
      return {
        puuid: p.Subject,
        isMe,
        // Ante la duda (campo ausente) se trata como oculto.
        hidden: !isMe && p.PlayerIdentity?.Incognito !== false,
        agentId: String(p.CharacterID ?? '').toLowerCase(),
        name: null,
      };
    })
    .sort((a, b) => Number(b.isMe) - Number(a.isMe));
}

export function parsePregame(m: any, me: string): LiveMatch {
  return {
    id: m.ID, phase: 'pregame', mapId: m.MapID ?? '', queue: m.QueueID ?? '',
    team: toTeam(m.AllyTeam?.Players ?? [], me),
  };
}

/** La respuesta trae a los diez jugadores; los rivales se descartan aquí. */
export function parseCore(m: any, me: string): LiveMatch {
  const players: any[] = m.Players ?? [];
  const myTeam = players.find((p) => p.Subject === me)?.TeamID;
  return {
    id: m.MatchID, phase: 'ingame', mapId: m.MapID ?? '', queue: m.MatchmakingData?.QueueID ?? '',
    team: toTeam(myTeam === undefined ? [] : players.filter((p) => p.TeamID === myTeam), me),
  };
}

export async function fetchLive(
  api: RiotApi, me: string, names: Map<string, string>,
): Promise<LiveMatch | null> {
  let live: LiveMatch | null = null;
  const core = await api.corePlayer();
  if (core?.MatchID) {
    const m = await api.coreMatch(core.MatchID);
    if (m && m.State !== 'CLOSED') live = parseCore(m, me);
  }
  if (!live) {
    const pre = await api.pregamePlayer();
    const m = pre?.MatchID ? await api.pregameMatch(pre.MatchID) : null;
    if (m) live = parsePregame(m, me);
  }
  if (!live) return null;

  const missing = live.team.filter((p) => !p.hidden && !names.has(p.puuid)).map((p) => p.puuid);
  if (missing.length) {
    for (const n of (await api.names(missing)) ?? []) {
      if (n.GameName) names.set(n.Subject, `${n.GameName}#${n.TagLine}`);
    }
  }
  return {
    ...live,
    team: live.team.map((p) => ({ ...p, name: p.hidden ? null : names.get(p.puuid) ?? null })),
  };
}
