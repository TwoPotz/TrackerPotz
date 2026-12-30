import type { LiveMatch } from './live';

/** Player ID → party number, starting at 1. Players on their own are absent. */
export type Parties = Record<string, number>;

/** Numbers the values that repeat, in order of appearance; the rest get null. */
export function numberRepeated(values: (string | undefined)[]): (number | null)[] {
  const numbers = new Map<string, number>();
  return values.map((v) => {
    if (!v || values.filter((x) => x === v).length < 2) return null;
    if (!numbers.has(v)) numbers.set(v, numbers.size + 1);
    return numbers.get(v)!;
  });
}

/**
 * Riot doesn't share parties during a match, so they are inferred: teammates who were in the same
 * party in a recent match are probably queued together now.
 */
export function likelyParties(match: LiveMatch, recent: any[]): Parties {
  if (match.queue === 'deathmatch') return {};
  const group = new Map(match.players.map((p) => [p.puuid, p.puuid]));
  for (const d of recent) {
    const partyOf = new Map<string, string>((d?.players ?? []).map((p: any) => [p.subject, p.partyId]));
    match.players.forEach((a, i) => {
      const party = partyOf.get(a.puuid);
      if (!party) return;
      for (const b of match.players.slice(i + 1)) {
        // Linking a hidden player to a named one would help identify them, so they never mix.
        if (partyOf.get(b.puuid) !== party || a.enemy !== b.enemy || a.hidden !== b.hidden) continue;
        const from = group.get(b.puuid)!, to = group.get(a.puuid)!;
        for (const [id, g] of group) if (g === from) group.set(id, to);
      }
    });
  }
  const numbers = numberRepeated(match.players.map((p) => group.get(p.puuid)));
  return Object.fromEntries(match.players.flatMap((p, i) => (numbers[i] ? [[p.puuid, numbers[i]]] : [])));
}
