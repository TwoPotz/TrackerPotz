import type { LiveMatch, Player } from './live';

/** Player ID → party number, starting at 1. Players on their own are absent. */
export type Parties = Record<string, number>;

/** Numbers the values that repeat, in order of appearance; the rest get null. */
export function numberRepeated(values: (string | undefined)[]): (number | null)[] {
  const count = new Map<string, number>();
  for (const v of values) if (v) count.set(v, (count.get(v) ?? 0) + 1);
  const numbers = new Map<string, number>();
  return values.map((v) => {
    if (!v || count.get(v)! < 2) return null;
    if (!numbers.has(v)) numbers.set(v, numbers.size + 1);
    return numbers.get(v)!;
  });
}

/** What the latest match that two players shared says about them. */
type Evidence = { at: number; together: boolean };

/**
 * Whether past matches may link two players. Linking a hidden player to a named one would help identify them,
 * so they never mix. My own party is already known, so nothing about it is inferred.
 */
export const comparable = (a: Player, b: Player) => a.enemy === b.enemy && a.hidden === b.hidden && !a.mine && !b.mine;
const pair = (i: number, j: number) => (i < j ? `${i}-${j}` : `${j}-${i}`);

/**
 * During a match Riot only tells my own party, so the rest are inferred: teammates who were in the same
 * party in a recent match are probably queued together now. The latest match two players shared
 * decides, so a party that has since split up doesn't count.
 *
 * Each past match is read once, and a party keeps its number while more of them load.
 */
export class PartyTracker {
  private matchId = '';
  private roster = '';
  private hidden = new Map<string, boolean>();
  private seen = new WeakSet<object>();
  private evidence = new Map<string, Evidence>();
  private parties: Parties = {};

  /** Returns the same object while nothing changes. */
  update(match: LiveMatch, recent: any[]): Parties {
    const { players } = match;
    let changed = this.follow(match);
    if (match.queue === 'deathmatch') return this.parties;
    for (const d of recent) {
      if (!d || this.seen.has(d)) continue;
      this.seen.add(d);
      if (this.read(d, players)) changed = true;
    }
    if (!changed) return this.parties;
    const next = this.number(players, this.groups(players));
    const ids = Object.keys(next);
    const same = ids.length === Object.keys(this.parties).length && ids.every((id) => next[id] === this.parties[id]);
    return same ? this.parties : (this.parties = next);
  }

  /** Starts over with a new match; within one, only the players may change (the enemy team appears). */
  private follow({ id, queue, players }: LiveMatch): boolean {
    const roster = [queue, ...players.map((p) => `${p.puuid}:${p.enemy}:${p.hidden}:${p.mine}`)].join();
    if (id === this.matchId && roster === this.roster) return false;
    // A number carried over from when the player was named would give them away.
    const revealed = players.some((p) => (this.hidden.get(p.puuid) ?? p.hidden) !== p.hidden);
    if (id !== this.matchId || revealed || queue === 'deathmatch') this.parties = {};
    this.matchId = id;
    this.roster = roster;
    this.hidden = new Map(players.map((p) => [p.puuid, p.hidden]));
    this.seen = new WeakSet();
    this.evidence.clear();
    return true;
  }

  private read(d: any, players: Player[]): boolean {
    const partyOf = new Map<string, string>((d.players ?? []).map((p: any) => [p.subject, p.partyId]));
    const at = d.matchInfo?.gameStartMillis ?? 0;
    const present = players.flatMap((p, i) => (partyOf.get(p.puuid) ? [i] : []));
    let changed = false;
    present.forEach((i, n) => {
      for (const j of present.slice(n + 1)) {
        if (!comparable(players[i], players[j])) continue;
        const known = this.evidence.get(pair(i, j));
        if (known && known.at >= at) continue;
        const together = partyOf.get(players[i].puuid) === partyOf.get(players[j].puuid);
        this.evidence.set(pair(i, j), { at, together });
        if (known?.together !== together) changed = true;
      }
    });
    return changed;
  }

  /** Joins pairs from the newest evidence back, never putting together two players last seen apart. */
  private groups(players: Player[]): number[][] {
    const ours = players.flatMap((p, i) => (p.mine ? [i] : []));
    const groupOf = players.map((p, i) => (p.mine ? ours : [i]));
    const links = [...this.evidence].filter(([, e]) => e.together).sort(([, a], [, b]) => b.at - a.at);
    for (const [key] of links) {
      const [i, j] = key.split('-').map(Number);
      const a = groupOf[i], b = groupOf[j];
      if (a === b || a.some((x) => b.some((y) => this.evidence.get(pair(x, y))?.together === false))) continue;
      a.push(...b);
      for (const x of b) groupOf[x] = a;
    }
    return [...new Set(groupOf)].filter((g) => g.length > 1);
  }

  /** A group keeps a number its members already show; new ones take the lowest that is free. */
  private number(players: Player[], groups: number[][]): Parties {
    const taken = new Set<number>();
    const kept = groups.map((g) => {
      const n = g.map((i) => this.parties[players[i].puuid]).filter((x) => x && !taken.has(x)).sort((a, b) => a - b)[0];
      if (n) taken.add(n);
      return n;
    });
    const next: Parties = {};
    groups.forEach((g, k) => {
      let n = kept[k];
      if (!n) {
        for (n = 1; taken.has(n);) n++;
        taken.add(n);
      }
      for (const i of g) next[players[i].puuid] = n;
    });
    return next;
  }
}

export const likelyParties = (match: LiveMatch, recent: any[]): Parties => new PartyTracker().update(match, recent);
