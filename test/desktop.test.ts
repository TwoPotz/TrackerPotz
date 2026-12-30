import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/=+$/, '')}.s`;
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;
const open = (over = {}) =>
  ({ state: 'open', gameId: 'g1', accessToken: jwt(inAnHour()), entitlement: 'E', puuid: 'me', region: 'latam', ...over });

describe('Windows session', () => {
  let desktop: typeof import('../src/riot/desktop');
  let version: ReturnType<typeof vi.fn>;
  beforeEach(async () => {
    vi.resetModules();
    invoke.mockReset();
    version = vi.fn(async () => new Response(JSON.stringify({ data: { riotClientVersion: 'v1' } })));
    vi.stubGlobal('fetch', version);
    desktop = await import('../src/riot/desktop');
  });
  const start = async (over = {}) => {
    invoke.mockResolvedValueOnce(open(over));
    return (await desktop.desktopSession())!;
  };

  it('reads the session once and then only asks whether the same game is open', async () => {
    const first = await start();
    expect(first).toMatchObject({ gameId: 'g1', shard: 'na', clientVersion: 'v1' });
    expect(first).not.toHaveProperty('state');
    invoke.mockResolvedValue({ state: 'same' });
    for (let i = 0; i < 5; i++) expect(await desktop.desktopSession(first)).toBe(first);
    expect(invoke).toHaveBeenLastCalledWith('local_session', { known: 'g1' });
    expect(version).toHaveBeenCalledTimes(1);
  });
  it('asks for a new token when it is about to end or was rejected', async () => {
    const old = await start({ accessToken: jwt(Math.floor(Date.now() / 1000) + 60) });
    const token = jwt(inAnHour());
    invoke.mockResolvedValueOnce(open({ accessToken: token }));
    const next = await desktop.desktopSession(old);
    expect(invoke).toHaveBeenLastCalledWith('local_session', { known: null });
    expect(next?.accessToken).toBe(token);
    invoke.mockResolvedValueOnce(open({ accessToken: token }));
    expect(await desktop.desktopSession(next, true)).toBe(next); // not rotated yet
    expect(invoke).toHaveBeenLastCalledWith('local_session', { known: null });
    expect(version).toHaveBeenCalledTimes(2);
  });
  it('follows a closed game and another account, and keeps the last version if the catalog fails', async () => {
    const first = await start();
    version.mockRejectedValue(new Error('offline'));
    invoke.mockResolvedValueOnce(open({ gameId: 'g2', puuid: 'other' }));
    expect(await desktop.desktopSession(first)).toMatchObject({ puuid: 'other', clientVersion: 'v1' });
    invoke.mockResolvedValueOnce({ state: 'closed' });
    expect(await desktop.desktopSession(first)).toBeNull();
  });
  it('reads when a token ends, also in base64url', () => {
    expect(desktop.expiresAt(jwt(1_800_000_000))).toBe(1_800_000_000_000);
    expect(desktop.expiresAt(`h.${btoa('{"a":"~~~???","exp":5}').replace(/\+/g, '-').replace(/\//g, '_')}.s`)).toBe(5000);
    expect(desktop.expiresAt('fake')).toBeUndefined();
  });
});
