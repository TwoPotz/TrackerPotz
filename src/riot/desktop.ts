import { invoke } from '@tauri-apps/api/core';
import { shardFor, type Session } from './auth';
import { http } from './http';

type Reply =
  | { state: 'closed' } | { state: 'same' }
  | { state: 'open'; gameId: string; accessToken: string; entitlement: string; puuid: string; region: string };

/** `gameId` changes every time Valorant is opened. */
export type DesktopSession = Session & { gameId: string };

/** Start asking for the next token this long before the current one ends. */
const RENEW_BEFORE_MS = 120_000;

/** When a Riot token ends, or undefined if it can't be read. */
export function expiresAt(token: string): number | undefined {
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof exp === 'number' ? exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

let lastVersion: string | undefined;
async function gameVersion(): Promise<string> {
  try {
    lastVersion = (await http('https://valorant-api.com/v1/version'))?.data?.riotClientVersion ?? lastVersion;
  } catch (e) {
    if (!lastVersion) throw e;
  }
  if (!lastVersion) throw new Error('Couldn’t get the Valorant version');
  return lastVersion;
}

/**
 * Session open in the Riot Client, or null if Valorant is closed. Returns `current` itself while it
 * is still good: that check is one local request and nothing goes out to the internet.
 */
export async function desktopSession(current: DesktopSession | null = null, renew = false): Promise<DesktopSession | null> {
  const ends = current ? expiresAt(current.accessToken) : undefined;
  const known = current && !renew && !(ends && ends - Date.now() < RENEW_BEFORE_MS) ? current.gameId : null;
  const reply = await invoke<Reply>('local_session', { known });
  if (reply.state === 'closed') return null;
  // The Riot Client may take a while to rotate the token; until then there is nothing new to use.
  if (reply.state === 'same' || (reply.gameId === current?.gameId && reply.accessToken === current.accessToken)) return current;
  const { state, ...local } = reply;
  return { ...local, shard: shardFor(local.region), clientVersion: await gameVersion() };
}

type Account = Partial<Session> | null;
export const sameAccount = (a: Account, b: Account) => a?.puuid === b?.puuid && a?.region === b?.region;
