import { http, HttpError } from './http';
import type { Session } from './auth';

const CLIENT_PLATFORM =
  'ew0KCSJwbGF0Zm9ybVR5cGUiOiAiUEMiLA0KCSJwbGF0Zm9ybU9TIjogIldpbmRvd3MiLA0KCSJwbGF0Zm9ybU9TVmVyc2lvbiI6ICIxMC4wLjE5MDQyLjEuMjU2LjY0Yml0IiwNCgkicGxhdGZvcm1DaGlwc2V0IjogIlVua25vd24iDQp9';

/** Read-only. No call here changes the account or the match. */
export function riotApi(s: Session) {
  const headers = {
    Authorization: `Bearer ${s.accessToken}`,
    'X-Riot-Entitlements-JWT': s.entitlement,
    'X-Riot-ClientVersion': s.clientVersion,
    'X-Riot-ClientPlatform': CLIENT_PLATFORM,
  };
  const glz = `https://glz-${s.region}-1.${s.shard}.a.pvp.net`;
  const pd = `https://pd.${s.shard}.a.pvp.net`;
  const get = (url: string) => http(url, { headers });
  const orNull = (p: Promise<any>) =>
    p.catch((e) => { if (e instanceof HttpError && e.status === 404) return null; throw e; });

  return {
    pregamePlayer: () => orNull(get(`${glz}/pregame/v1/players/${s.puuid}`)),
    pregameMatch: (id: string) => orNull(get(`${glz}/pregame/v1/matches/${id}`)),
    corePlayer: () => orNull(get(`${glz}/core-game/v1/players/${s.puuid}`)),
    coreMatch: (id: string) => orNull(get(`${glz}/core-game/v1/matches/${id}`)),
    /** Only my own party: Riot doesn't share anyone else's. */
    partyPlayer: () => orNull(get(`${glz}/parties/v1/players/${s.puuid}`)),
    party: (id: string) => orNull(get(`${glz}/parties/v1/parties/${id}`)),
    names: (puuids: string[]) =>
      http(`${pd}/name-service/v2/players`, { method: 'PUT', headers, body: puuids }),
    mmr: (puuid: string) => get(`${pd}/mmr/v1/players/${puuid}`),
    competitiveUpdates: (puuid: string, count: number, from = 0) =>
      get(`${pd}/mmr/v1/players/${puuid}/competitiveupdates?startIndex=${from}&endIndex=${from + count}&queue=competitive`),
    history: (puuid: string, count: number, queue?: string) =>
      get(`${pd}/match-history/v1/history/${puuid}?startIndex=0&endIndex=${count}${queue ? `&queue=${queue}` : ''}`),
    matchDetails: (id: string) => get(`${pd}/match-details/v1/matches/${id}`),
  };
}
export type RiotApi = ReturnType<typeof riotApi>;
