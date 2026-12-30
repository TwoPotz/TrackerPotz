import { invoke } from '@tauri-apps/api/core';
import { shardFor, type Session } from './auth';
import { http } from './http';

type LocalSession = { accessToken: string; entitlement: string; puuid: string; region: string };

/** Session open in the Riot Client, or null if Valorant is closed. */
export async function desktopSession(): Promise<Session | null> {
  const local = await invoke<LocalSession | null>('local_session');
  if (!local) return null;
  const version = await http('https://valorant-api.com/v1/version');
  const clientVersion = version?.data?.riotClientVersion;
  if (!clientVersion) throw new Error('Couldn’t get the Valorant version');
  return { ...local, shard: shardFor(local.region), clientVersion };
}

/** The view only needs a restart if the account or region changed; the token rotates silently. */
export const sameAccount = (a: Session | null, b: Session | null) =>
  a?.puuid === b?.puuid && a?.region === b?.region;
