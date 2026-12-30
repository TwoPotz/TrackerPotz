import { useCallback, useEffect, useRef, useState } from 'react';
import { HttpError } from '../riot/http';
import type { Player } from '../riot/live';
import type { StatsLoader } from '../riot/stats';
import type { StatsState } from './Team';
import { isForeground } from './foreground';

/** A failed player isn't asked for again before this, however fast the match is polled. */
const RETRY_MS = 15_000;

/**
 * Stats of the given players. It's the only code of the Live tab that knows how stats load.
 * `retry` asks again for the players that failed; call it on every poll.
 */
export function useStats(loader: StatsLoader, players: Player[] | undefined, onExpired: () => void) {
  const [stats, setStats] = useState<StatsState>({});
  /** Players already asked for, and from when a failed one can be asked for again. */
  const asked = useRef(new Map<string, number>());
  const current = useRef(loader);
  const latest = useRef({ players, onExpired });
  latest.current = { players, onExpired };

  const retry = useCallback(() => {
    if (current.current !== loader || !isForeground()) return;
    for (const { puuid } of latest.current.players ?? []) {
      if ((asked.current.get(puuid) ?? 0) > Date.now()) continue;
      asked.current.set(puuid, Infinity);
      loader.load(puuid).then(
        (r) => { if (current.current === loader) setStats((prev) => ({ ...prev, [puuid]: r })); },
        (e) => {
          if (current.current !== loader) return;
          asked.current.set(puuid, Date.now() + RETRY_MS);
          if (e instanceof HttpError && e.expired) latest.current.onExpired();
          else setStats((prev) => (prev[puuid] === 'error' ? prev : { ...prev, [puuid]: 'error' }));
        },
      );
    }
  }, [loader]);

  // A new session brings a new loader: ask again, but keep showing what was loaded.
  useEffect(() => {
    current.current = loader;
    asked.current = new Map();
  }, [loader]);
  useEffect(retry, [retry, players]);

  return { stats, retry };
}
