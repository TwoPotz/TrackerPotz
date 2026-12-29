import type { RiotApi } from './api';

export type Player = {
  puuid: string;
  isMe: boolean;
  enemy: boolean;
  /** El jugador activó ocultar su nombre: se muestran sus stats, pero su nombre nunca se consulta. */
  hidden: boolean;
  agentId: string;
  name: string | null;
};
export type LiveMatch = {
  id: string;
  phase: 'pregame' | 'ingame';
  mapId: string;
  queue: string;
  players: Player[];
};

function toPlayers(players: any[], me: string, myTeam?: string): Player[] {
  return players
    .map((p) => {
      const isMe = p.Subject === me;
      return {
        puuid: p.Subject,
        isMe,
        enemy: myTeam !== undefined && p.TeamID !== myTeam,
        // Ante la duda (campo ausente) se trata como oculto.
        hidden: !isMe && p.PlayerIdentity?.Incognito !== false,
        agentId: String(p.CharacterID ?? '').toLowerCase(),
        name: null,
      };
    })
    .sort((a, b) => Number(a.enemy) - Number(b.enemy) || Number(b.isMe) - Number(a.isMe));
}

export function parsePregame(m: any, me: string): LiveMatch {
  return {
    id: m.ID, phase: 'pregame', mapId: m.MapID ?? '', queue: m.QueueID ?? '',
    players: toPlayers(m.AllyTeam?.Players ?? [], me),
  };
}

/** Aliados primero, para que sus stats se carguen antes que las del rival. */
export function parseCore(m: any, me: string): LiveMatch {
  const players: any[] = m.Players ?? [];
  const myTeam = players.find((p) => p.Subject === me)?.TeamID;
  return {
    id: m.MatchID, phase: 'ingame', mapId: m.MapID ?? '', queue: m.MatchmakingData?.QueueID ?? '',
    players: myTeam === undefined ? [] : toPlayers(players, me, myTeam),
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

  const missing = live.players.filter((p) => !p.hidden && !names.has(p.puuid)).map((p) => p.puuid);
  if (missing.length) {
    for (const n of (await api.names(missing)) ?? []) {
      if (n.GameName) names.set(n.Subject, `${n.GameName}#${n.TagLine}`);
    }
  }
  return {
    ...live,
    players: live.players.map((p) => ({ ...p, name: p.hidden ? null : names.get(p.puuid) ?? null })),
  };
}
