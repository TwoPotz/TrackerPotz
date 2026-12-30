import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { HttpError } from '../riot/http';
import type { Player } from '../riot/live';
import type { StatsLoader } from '../riot/stats';

/** With the same players, failed ones aren't asked for again before this, however fast the match is polled. */
const RETRY_MS = 15_000;

/** Stats of the given players as they load. Call `retry` on every poll: it asks again for the ones that failed. */
export function useStats(loader: StatsLoader, players: Player[] | undefined, onExpired: () => void) {
  const stats = useSyncExternalStore(loader.subscribe, loader.getSnapshot, loader.getSnapshot);
  // Picking an agent brings new player objects, but the same people.
  const roster = players?.map((p) => p.puuid).join(' ') ?? '';
  const ids = useMemo(() => (roster ? roster.split(' ') : []), [roster]);
  const askedAt = useRef(0);

  const ask = useCallback(() => {
    askedAt.current = Date.now();
    loader.show(ids).catch((e) => { if (e instanceof HttpError && e.expired) onExpired(); });
  }, [loader, ids, onExpired]);
  const retry = useCallback(() => {
    if (Date.now() - askedAt.current >= RETRY_MS) ask();
  }, [ask]);

  useEffect(ask, [ask]);
  // Leaving the screen drops what is still queued.
  useEffect(() => () => { loader.show([]).catch(() => {}); }, [loader]);
  return { stats, retry };
}
