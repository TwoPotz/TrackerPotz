import { http } from './http';

export const AUTHORIZE_URL =
  'https://auth.riotgames.com/authorize?redirect_uri=https%3A%2F%2Fplayvalorant.com%2Fopt_in' +
  '&client_id=play-valorant-web-prod&response_type=token%20id_token&nonce=1&scope=account%20openid';
export const LOGOUT_URL = 'https://auth.riotgames.com/logout';

export type Tokens = { accessToken: string; idToken: string };
/** Vive solo en memoria: nunca se escribe en disco ni en logs. */
export type Session = {
  accessToken: string;
  entitlement: string;
  puuid: string;
  region: string;
  shard: string;
  clientVersion: string;
};

/** Tokens del redirect final de Riot, o null si la URL no es ese redirect. */
export function parseRedirect(url: string): Tokens | null {
  if (!/^https:\/\/(www\.)?playvalorant\.com\//.test(url)) return null;
  const hash = url.indexOf('#');
  if (hash < 0) return null;
  const params: Record<string, string> = {};
  for (const pair of url.slice(hash + 1).split('&')) {
    const eq = pair.indexOf('=');
    if (eq > 0) params[pair.slice(0, eq)] = decodeURIComponent(pair.slice(eq + 1));
  }
  const { access_token: accessToken, id_token: idToken } = params;
  return accessToken && idToken ? { accessToken, idToken } : null;
}

/** Riot muestra su formulario en este host cuando ya no hay una sesión guardada. */
export const needsLogin = (url: string) => url.startsWith('https://authenticate.riotgames.com/');

const SHARDS: Record<string, string> = {
  na: 'na', latam: 'na', br: 'na', eu: 'eu', ap: 'ap', kr: 'kr',
};

/** Lista cerrada: la región forma parte del host al que se envía el token. */
export function shardFor(region: string): string {
  const shard = Object.hasOwn(SHARDS, region) ? SHARDS[region] : undefined;
  if (!shard) throw new Error(`Unsupported region: ${region}`);
  return shard;
}

export async function createSession(tokens: Tokens): Promise<Session> {
  const auth = { Authorization: `Bearer ${tokens.accessToken}` };
  const [ent, user, geo, version] = await Promise.all([
    http('https://entitlements.auth.riotgames.com/api/token/v1', { method: 'POST', headers: auth, body: {} }),
    http('https://auth.riotgames.com/userinfo', { headers: auth }),
    http('https://riot-geo.pas.si.riotgames.com/pas/v1/product/valorant', {
      method: 'PUT', headers: auth, body: { id_token: tokens.idToken },
    }),
    http('https://valorant-api.com/v1/version'),
  ]);
  const region = String(geo?.affinities?.live);
  const session = {
    accessToken: tokens.accessToken,
    entitlement: ent?.entitlements_token,
    puuid: user?.sub,
    region,
    shard: shardFor(region),
    clientVersion: version?.data?.riotClientVersion,
  };
  if (!session.entitlement || !session.puuid || !session.clientVersion) {
    throw new Error('Riot returned an incomplete session');
  }
  return session;
}
