// The project has no @types/node, and one test file isn't worth the dependency.
// @ts-ignore
import { readdirSync, readFileSync } from 'node:fs';
// @ts-ignore
import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { riotApi, type RiotApi } from '../src/riot/api';
import type { Session } from '../src/riot/auth';
import { fetchLive } from '../src/riot/live';
import { likelyParties } from '../src/riot/parties';
import { toScoreboard } from '../src/riot/scoreboard';
import { StatsLoader } from '../src/riot/stats';
import { transport } from '../src/riot/transport';

// `it.fails` marks a known problem: once it is fixed, that test turns red and becomes a plain `it`.

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const player = (Subject: string, TeamID: string, Incognito?: boolean) =>
  ({ Subject, TeamID, CharacterID: 'AG', PlayerIdentity: { Incognito } });
const session: Session = {
  accessToken: 'ACCESS', entitlement: 'ENTITLEMENT', puuid: 'me', region: 'latam', shard: 'na', clientVersion: 'v',
};

afterEach(() => vi.unstubAllGlobals());

describe('tokens', () => {
  it('go only to pvp.net over HTTPS, in headers, and only names uses a method other than GET', async () => {
    const f = vi.fn(async (_url: string, _init: any) => new Response('{}'));
    vi.stubGlobal('fetch', f);
    const api = riotApi(session);
    const args: Record<string, unknown[]> = { names: [['a']], competitiveUpdates: ['a', 5], history: ['a', 5, 'competitive'] };
    for (const [name, call] of Object.entries(api)) await (call as any)(...(args[name] ?? ['a']));
    expect(f).toHaveBeenCalledTimes(Object.keys(api).length);
    for (const [url, init] of f.mock.calls) {
      expect(url).toMatch(/^https:\/\/(glz-latam-1|pd)\.na\.a\.pvp\.net\//);
      expect(url + (init.body ?? '')).not.toMatch(/ACCESS|ENTITLEMENT/);
      if (init.method !== 'GET') expect([init.method, new URL(url).pathname]).toEqual(['PUT', '/name-service/v2/players']);
    }
  });

  it('are never logged or stored by the app code', () => {
    const all: string[] = readdirSync(new URL('../src', import.meta.url), { recursive: true }).map(String);
    const files = all.filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(20);
    for (const f of [...files.map((x) => `src/${x}`), 'App.tsx', 'App.web.tsx']) {
      expect(read(f), f).not.toMatch(/console\.|AsyncStorage|SecureStore|localStorage|sessionStorage|indexedDB/);
    }
  });

  it('do not follow a redirect to another origin on iPhone', async () => {
    const listen = (server: any) =>
      new Promise<string>((done) => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`)));
    let leaked: unknown;
    const other = createServer((req: any, res: any) => { leaked = req.headers['x-riot-entitlements-jwt']; res.end('{}'); });
    const elsewhere = await listen(other);
    const riot = createServer((_req: any, res: any) => { res.writeHead(302, { location: elsewhere }).end(); });
    try {
      await transport(await listen(riot), { method: 'GET', headers: { 'X-Riot-Entitlements-JWT': 'ENTITLEMENT' } }).catch(() => {});
    } finally {
      other.close(); riot.close();
    }
    expect(leaked).toBeUndefined();
  });
});

describe('hidden players', () => {
  it('lose their name if they hide after it was cached', async () => {
    let hidden = false;
    const names = vi.fn(async (ids: string[]) => ids.map((i) => ({ Subject: i, GameName: `name-${i}`, TagLine: 'T' })));
    const api = {
      names, corePlayer: async () => ({ MatchID: 'm' }),
      coreMatch: async () => ({ MatchID: 'm', State: 'IN_PROGRESS', Players: [player('me', 'Blue', false), player('x', 'Red', hidden)] }),
    } as unknown as RiotApi;
    const cache = new Map<string, string>();
    expect(JSON.stringify(await fetchLive(api, 'me', cache))).toContain('name-x');
    hidden = true;
    expect(JSON.stringify(await fetchLive(api, 'me', cache))).not.toContain('name-x');
    expect(names).toHaveBeenCalledTimes(1);
  });

  describe('and my own party', () => {
    const party = (members: string[], over: object = {}) => {
      const api = {
        names: vi.fn(async (ids: string[]) => ids.map((i) => ({ Subject: i, GameName: `name-${i}`, TagLine: 'T' }))),
        partyPlayer: vi.fn(async () => ({ CurrentPartyID: 'P' })),
        party: vi.fn(async () => ({ ID: 'P', Members: members.map((Subject) => ({ Subject })) })),
        corePlayer: async () => ({ MatchID: 'm' }),
        coreMatch: async () => ({ MatchID: 'm', State: 'IN_PROGRESS', Players: [
          player('me', 'Blue', false), player('friend', 'Blue', true), player('stranger', 'Blue', true), player('rival', 'Red', true),
        ] }),
        ...over,
      };
      const mine = { matchId: '', members: new Set<string>() };
      const cache = new Map<string, string>();
      return { api, poll: async () => (await fetchLive(api as unknown as RiotApi, 'me', cache, 'full', null, mine))!.players
        .filter((p) => p.name).map((p) => p.puuid) };
    };

    it('show only its members, and ask for it once per match', async () => {
      const { api, poll } = party(['me', 'friend', 'rival']);
      expect(await poll()).toEqual(['me', 'friend']);
      expect(await poll()).toEqual(['me', 'friend']);
      expect(api.names.mock.calls).toEqual([[['me', 'friend']]]);
      expect(api.partyPlayer).toHaveBeenCalledTimes(1);
      expect(api.party).toHaveBeenCalledTimes(1);
    });
    it('stay hidden if the party is not mine or Riot has none', async () => {
      expect(await party(['friend', 'stranger']).poll()).toEqual(['me']);
      expect(await party([], { party: async () => null }).poll()).toEqual(['me']);
    });
    it('stay hidden while the party fails to load, and it is asked for again', async () => {
      let down = true;
      const { poll } = party([], { party: async () => {
        if (down) throw new Error('down');
        return { Members: [{ Subject: 'me' }, { Subject: 'friend' }] };
      } });
      expect(await poll()).toEqual(['me']);
      down = false;
      expect(await poll()).toEqual(['me', 'friend']);
    });
    it('is not asked for if no teammate is hidden', async () => {
      const { api, poll } = party(['me'], { coreMatch: async () => ({ MatchID: 'm', State: 'IN_PROGRESS',
        Players: [player('me', 'Blue', false), player('ally', 'Blue', false), player('rival', 'Red', true)] }) });
      expect(await poll()).toEqual(['me', 'ally']);
      expect(api.partyPlayer).not.toHaveBeenCalled();
    });
  });

  it('do not reveal a name through the match details kept in memory', async () => {
    const loader = new StatsLoader({
      matchDetails: async () => ({ players: [{ subject: 'x', gameName: 'secret', tagLine: 'TAG', stats: {} }] }),
    } as unknown as RiotApi);
    await loader.match('m');
    expect(JSON.stringify(loader.loaded)).not.toMatch(/secret|TAG/);
  });

  it('do not act as a bridge between two named players in a live match', () => {
    const p = (puuid: string, hidden = false) => ({ puuid, hidden, enemy: false, isMe: false, agentId: '', name: null });
    const past = (...ids: string[]) => ({ players: ids.map((subject) => ({ subject, partyId: 'P' })) });
    const match = { id: 'm', phase: 'ingame' as const, mapId: '', queue: 'competitive', players: [p('a'), p('h', true), p('b')] };
    expect(likelyParties(match, [past('a', 'h'), past('h', 'b')])).toEqual({});
  });

  // Match history doesn't tell who was hidden, but agents are unique per team, so whoever saw the live
  // match can name each row. A shared party number then links the hidden one to a named friend.
  // Fix: src/riot/scoreboard.ts numbers only my own party, whose members I already know.
  it.fails('are not linked to a named player by the party numbers of a past match', () => {
    const p = (subject: string, teamId: string, partyId: string) => ({ subject, teamId, partyId, stats: { score: 1 } });
    const board = toScoreboard({
      matchInfo: { queueID: 'competitive' },
      players: [p('me', 'Blue', 'mine'), p('named', 'Red', 'theirs'), p('hidden', 'Red', 'theirs')],
    }, 'me');
    expect(board.groups[1].rows.map((r) => r.party)).toEqual([null, null]);
  });
});

describe('agent select', () => {
  it('drops enemies even if Riot sends them, and requests nothing about them', async () => {
    const names = vi.fn(async (_ids: string[]) => []);
    const api = {
      names, corePlayer: async () => null, pregamePlayer: async () => ({ MatchID: 'p' }),
      pregameMatch: async () => ({
        ID: 'p', AllyTeam: { TeamID: 'Blue', Players: [player('me', 'Blue', false), player('ally', 'Blue', false)] },
        EnemyTeam: { TeamID: 'Red', Players: [player('rival', 'Red', false)] },
        Teams: [{ TeamID: 'Red', Players: [player('rival', 'Red', false)] }],
      }),
    } as unknown as RiotApi;
    const live = (await fetchLive(api, 'me', new Map()))!;
    expect(JSON.stringify([live, names.mock.calls])).not.toContain('rival');
    // Allies who met that enemy before give no hint either.
    const past = { players: ['ally', 'rival'].map((subject) => ({ subject, partyId: 'P' })) };
    expect(likelyParties(live, [past])).toEqual({});
  });
});

describe('Windows shell', () => {
  const { csp } = JSON.parse(read('desktop/src-tauri/tauri.conf.json')).app.security;

  it('runs only its own scripts and connects only to Rust', () => {
    expect(csp).toContain("script-src 'self';");
    expect(csp).toMatch(/connect-src ipc: http:\/\/ipc\.localhost(;|$)/);
  });

  it('blocks form posts and <base> changes', () => {
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain("base-uri 'none'");
  });

  it('grants only the permission the interface uses', () => {
    expect(JSON.parse(read('desktop/src-tauri/capabilities/default.json')).permissions).toEqual(['core:event:allow-listen', 'core:event:allow-unlisten']);
  });
});

describe('workflows', () => {
  const workflows = ['desktop', 'publish'].map((n) => read(`.github/workflows/${n}.yml`));

  it('do not run for pull requests and are read-only by default', () => {
    for (const w of workflows) {
      expect(w).not.toMatch(/pull_request/);
      expect(w).toMatch(/^permissions:\n  contents: read$/m);
    }
  });

  it('pin every action to a commit', () => {
    const uses = workflows.flatMap((w) => [...w.matchAll(/uses: (\S+)/g)].map((m) => m[1]));
    expect(uses.filter((u) => !/@[0-9a-f]{40}$/.test(u))).toEqual([]);
  });
});
