import type { RiotApi } from './api';
import { HttpError } from './http';
import type { LiveMatch } from './live';
import { comparable } from './parties';
import { rethrowUnless404, type StatsLoader } from './stats';

/** A single page of Riot's match history, with every mode. */
const HISTORY = 20;
/** Each detail weighs hundreds of KB, and players who queue together share the same latest match. */
const MAX_DETAILS = 10;
export const PARTY_OWNER = 'parties';
/** After every rank and the first matches; the histories are light, and say which details are worth it. */
const HISTORY_RANK = 160, DETAILS_RANK = 250;

/** Matches of each player, newest first. */
export type Histories = Map<string, string[]>;

/**
 * Loads the latest match that each pair of teammates played together, in any mode, so PartyTracker can tell
 * whether they were in the same party. The five ranked games behind the stats miss most of them.
 * Returns false if something failed and is worth another try.
 */
export async function loadShared(
  api: RiotApi, loader: StatsLoader, { players, queue }: LiveMatch, histories: Histories, onLoaded: () => void,
): Promise<boolean> {
  if (queue === 'deathmatch') return true;
  let complete = true;
  const failed = (e: unknown) => {
    if (e instanceof HttpError && e.expired) throw e;
    complete = false;
  };
  const useful = players.filter((p) => players.some((x) => x !== p && comparable(p, x)));
  await Promise.all(useful.filter((p) => !histories.has(p.puuid)).map(async ({ puuid }, i) => {
    try {
      const found = await loader.request(`history/${puuid}`,
        () => api.history(puuid, HISTORY).catch(rethrowUnless404), { owner: PARTY_OWNER, rank: HISTORY_RANK + i });
      histories.set(puuid, (found?.History ?? []).map((m: any) => m.MatchID));
    } catch (e) { failed(e); }
  }));

  const wanted = new Set<string>();
  useful.forEach((a, i) => {
    const theirs = histories.get(a.puuid) ?? [];
    for (const b of useful.slice(i + 1)) {
      if (!comparable(a, b)) continue;
      const other = new Set(histories.get(b.puuid));
      const latest = theirs.find((id) => other.has(id));
      if (latest) wanted.add(latest);
    }
  });
  await Promise.all([...wanted].slice(0, MAX_DETAILS).map(async (id, i) => {
    try {
      await loader.match(id, { owner: PARTY_OWNER, rank: DETAILS_RANK + i }).catch(rethrowUnless404);
      onLoaded();
    } catch (e) { failed(e); }
  }));
  return complete;
}
