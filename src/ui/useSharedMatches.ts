import { useEffect, useReducer, useRef, useState } from 'react';
import type { RiotApi } from '../riot/api';
import type { LiveMatch } from '../riot/live';
import { loadShared, PARTY_OWNER, type Histories } from '../riot/shared';
import type { StatsLoader } from '../riot/stats';

const RETRY_MS = 20_000;
const TRIES = 3;

/** Loads what tells who queued together. The number it returns changes when there's something new to look at. */
export function useSharedMatches(api: RiotApi, loader: StatsLoader, match: LiveMatch | null, onExpired: () => void): number {
  const [loaded, notify] = useReducer((n: number) => n + 1, 0);
  const [known] = useState(() => ({ matchId: '', histories: new Map() as Histories }));
  const latest = useRef(match);
  latest.current = match;
  // Picking an agent brings new player objects, but the same people.
  const roster = match && [match.id, match.queue, ...match.players.map((p) => `${p.puuid}:${p.hidden}:${p.mine}`)].join(' ');

  useEffect(() => {
    if (!roster) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { id } = latest.current!;
    if (known.matchId !== id) {
      known.matchId = id;
      known.histories.clear();
    }
    const run = async (tries: number) => {
      const complete = await loadShared(api, loader, latest.current!, known.histories, () => { if (alive) notify(); });
      if (alive && !complete && tries > 1) timer = setTimeout(() => attempt(tries - 1), RETRY_MS);
    };
    const attempt = (tries: number) => { if (latest.current) run(tries).catch(() => { if (alive) onExpired(); }); };
    attempt(TRIES);
    return () => {
      alive = false;
      clearTimeout(timer);
      loader.drop(PARTY_OWNER);
    };
  }, [api, loader, known, roster, onExpired]);
  return loaded;
}
