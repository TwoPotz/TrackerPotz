import { http, HttpError } from './http';

export const LOGOUT_URL = 'https://auth.riotgames.com/logout';

export type Tokens = { accessToken: string; idToken: string; /** Local time in ms. */ expiresAt?: number };
/** Lives in memory only: never written to disk or logs. */
export type Session = {
  accessToken: string;
  entitlement: string;
  puuid: string;
  region: string;
  shard: string;
  clientVersion: string;
  /** Local time in ms; absent when it isn't known (Windows). */
  expiresAt?: number;
};

/** One sign-in attempt. The nonce ties the token Riot returns to this attempt. */
export type AuthRequest = { url: string; nonce: string };
export function authRequest(): AuthRequest {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, i) => { bytes[i] = Math.random() * 256; });
  const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return {
    nonce,
    url: 'https://auth.riotgames.com/authorize?redirect_uri=https%3A%2F%2Fplayvalorant.com%2Fopt_in' +
      `&client_id=play-valorant-web-prod&response_type=token%20id_token&nonce=${nonce}&scope=account%20openid`,
  };
}

/** Riot's final redirect. */
const isRedirect = (url: string) => /^https:\/\/(www\.)?playvalorant\.com\//.test(url);

/** True if the page must not load, because its URL would hand the token to the destination site. */
export const carriesToken = (url: string) => isRedirect(url) && /[#?&](access|id)_token=/.test(url);

/** Tokens from Riot's final redirect, or null if the URL isn't that redirect or answers another attempt. */
export function parseRedirect(url: string, nonce?: string): Tokens | null {
  if (!isRedirect(url)) return null;
  const hash = url.indexOf('#');
  if (hash < 0) return null;
  const params: Record<string, string> = {};
  for (const pair of url.slice(hash + 1).split('&')) {
    const eq = pair.indexOf('=');
    if (eq > 0) params[pair.slice(0, eq)] = decodeURIComponent(pair.slice(eq + 1));
  }
  const { access_token: accessToken, id_token: idToken } = params;
  if (!accessToken || !idToken) return null;
  const returned = claims(idToken).nonce;
  if (nonce !== undefined && returned !== undefined && returned !== nonce) return null;
  const seconds = Number(params.expires_in);
  return { accessToken, idToken, ...(seconds > 0 && { expiresAt: Date.now() + seconds * 1000 }) };
}

/** Contents of a JWT that came straight from Riot, or {} if it can't be read. The signature isn't checked. */
function claims(jwt: string): { sub?: unknown; nonce?: unknown } {
  try {
    return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) ?? {};
  } catch {
    return {};
  }
}

/** Riot shows its form on this host when there is no saved session. */
export const needsLogin = (url: string) => url.startsWith('https://authenticate.riotgames.com/');

const SHARDS: Record<string, string> = {
  na: 'na', latam: 'na', br: 'na', eu: 'eu', ap: 'ap', kr: 'kr',
};

/** Closed list: the region is part of the host the token is sent to. */
export function shardFor(region: string): string {
  const shard = Object.hasOwn(SHARDS, region) ? SHARDS[region] : undefined;
  if (!shard) throw new Error(`Unsupported region: ${region}`);
  return shard;
}

/** Public data: no token needed, so it can be requested before signing in. */
export async function fetchClientVersion(): Promise<string> {
  const version = (await http('https://valorant-api.com/v1/version'))?.data?.riotClientVersion;
  if (!version) throw new Error('Couldn’t get the Valorant version');
  return version;
}

const bearer = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });

async function fetchEntitlement(tokens: Tokens): Promise<string> {
  const res = await http('https://entitlements.auth.riotgames.com/api/token/v1', {
    method: 'POST', headers: bearer(tokens), body: {},
  });
  if (!res?.entitlements_token) throw new Error('Riot returned an incomplete session');
  return res.entitlements_token;
}

/** OpenID guarantees that the ID token's `sub` is the one userinfo returns, which saves a request. */
async function fetchPuuid(tokens: Tokens): Promise<string> {
  const { sub } = claims(tokens.idToken);
  if (typeof sub === 'string' && sub) return sub;
  const user = await http('https://auth.riotgames.com/userinfo', { headers: bearer(tokens) });
  if (!user?.sub) throw new Error('Riot returned an incomplete session');
  return user.sub;
}

async function fetchRegion(tokens: Tokens): Promise<string> {
  const geo = await http('https://riot-geo.pas.si.riotgames.com/pas/v1/product/valorant', {
    method: 'PUT', headers: bearer(tokens), body: { id_token: tokens.idToken },
  });
  const region = geo?.affinities?.live;
  if (!region) throw new Error('This Riot account has no Valorant region yet. Play a match first, or use another account.');
  return String(region);
}

/** Repeats a request once if the network or Riot failed: mid agent select there's no time to start over. */
async function twice<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (e) {
    if (!isOutage(e)) throw e;
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    return request();
  }
}
const RETRY_MS = 800;

/** `version` may already be on its way since the app opened. */
export async function createSession(tokens: Tokens, version?: Promise<string>): Promise<Session> {
  const [entitlement, puuid, region, clientVersion] = await Promise.all([
    twice(() => fetchEntitlement(tokens)),
    twice(() => fetchPuuid(tokens)),
    twice(() => fetchRegion(tokens)),
    version ? version.catch(fetchClientVersion) : twice(fetchClientVersion),
  ]);
  return {
    accessToken: tokens.accessToken, entitlement, puuid, region, shard: shardFor(region), clientVersion,
    expiresAt: tokens.expiresAt,
  };
}

const VERSION_WAIT_MS = 2_000;

/** Same session with a new token, or null if the token belongs to another account. */
export async function renewSession(old: Session, tokens: Tokens): Promise<Session | null> {
  // A game patch changes the version, but a slow catalog must not hold up the match.
  const late = new Promise<string>((resolve) => setTimeout(() => resolve(old.clientVersion), VERSION_WAIT_MS));
  const [entitlement, puuid, clientVersion] = await Promise.all([
    fetchEntitlement(tokens),
    fetchPuuid(tokens),
    Promise.race([fetchClientVersion().catch(() => old.clientVersion), late]),
  ]);
  if (puuid !== old.puuid) return null;
  return { ...old, accessToken: tokens.accessToken, entitlement, clientVersion, expiresAt: tokens.expiresAt };
}

/** The network failed, or Riot is down or asking to slow down; waiting can fix it. */
const isOutage = (e: unknown) =>
  e instanceof HttpError ? e.status >= 500 : e instanceof TypeError || (e as Error)?.name === 'AbortError';

export const OFFLINE = 'Can’t reach Riot. Check your internet connection.';
export const RIOT_DOWN = 'Riot’s servers aren’t responding. They may be down or in maintenance, so try again in a few minutes.';

/** What to tell the player when signing in fails. */
export function explain(e: unknown): string {
  if (e instanceof HttpError) {
    if (e.status >= 500) return RIOT_DOWN;
    if (e.status === 429) return 'Riot is limiting requests. Wait a minute and try again.';
    if (e.expired) return 'Your Riot session expired. Sign in again.';
    return `Riot rejected the sign-in: ${e.message}`;
  }
  if (isOutage(e)) return OFFLINE;
  return e instanceof Error ? e.message : 'Couldn’t connect';
}
