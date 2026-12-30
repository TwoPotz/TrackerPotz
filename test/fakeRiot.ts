/**
 * A simulated Riot API at the `fetch` level, for tests. It keeps no real data and makes no requests.
 *
 *   const riot = new FakeRiot();
 *   vi.stubGlobal('fetch', riot.fetch);
 *   const api = riotApi(riot.session());
 *
 * Field shapes follow github.com/techchrism/valorant-api-docs. What those docs don't confirm is marked "Assumed".
 * It is deterministic: IDs come from labels, and time is `Date.now()`, so it works with fake timers.
 */

type Json = Record<string, any>;
export type Endpoint =
  | 'corePlayer' | 'coreMatch' | 'pregamePlayer' | 'pregameMatch' | 'names' | 'mmr' | 'updates' | 'history' | 'details'
  | 'entitlement' | 'userinfo' | 'geo' | 'version' | 'unknown' | 'partyPlayer' | 'party';
export type LogEntry = {
  at: number; endpoint: Endpoint; method: string; url: string;
  /** Player or match in the path; '' if there is none. */
  id: string;
  body: any;
  /** 0 while pending, -1 if it was aborted or the network failed. */
  status: number;
};
export type Account = {
  id: string; gameName: string; tagLine: string; incognito: boolean;
  /** Current rank; null if they never played competitive. */
  tier: number | null; rr: number;
};
export type Seat = { id: string; team: string; agent: string; locked: boolean; over?: Json };
export type PastPlayer = {
  id: string; team: string; party?: string; agent?: string;
  kills?: number; deaths?: number; assists?: number; score?: number; tier?: number;
  /** [head, body, leg] hits in every round. */
  hits?: [number, number, number];
  observer?: boolean;
};
export type PastMatch = {
  id?: string; queue?: string; map?: string; mode?: string; startedAt: number; lengthMs?: number | null;
  players: PastPlayer[];
  /** Winner of each round. */
  rounds?: string[];
  /** Overrides `won`; by default whoever took more rounds. 'draw' if nobody won. */
  winner?: string | 'draw';
  /** RR earned per player label; only in competitive. */
  rr?: Record<string, number>;
  /** Replaces fields of the final body, for example `{ teams: null }`. */
  over?: Json;
};
type Fault = {
  /** Which requests it affects; all by default. */
  on?: Endpoint | Endpoint[]; id?: string;
  /** How many requests; unlimited by default. */
  times?: number;
  status?: number; code?: string; retryAfter?: number;
  /** Raw body, for malformed answers. */
  text?: string;
  /** Rejects as a lost connection does. */
  network?: boolean;
};

/** A stable, valid-looking UUID for a label, so failures are easy to reproduce. */
export function uid(label: string): string {
  let hex = '';
  for (let i = 0; hex.length < 32; i++) {
    let h = 0x811c9dc5 ^ i;
    for (const c of label) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
    hex += h.toString(16).padStart(8, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export const MAPS = {
  ascent: '/Game/Maps/Ascent/Ascent', haven: '/Game/Maps/Triad/Triad', bind: '/Game/Maps/Duality/Duality',
  range: '/Game/Maps/PovegliaV2/RangeV2', district: '/Game/Maps/HURM/HURM_Alley/HURM_Alley',
};
export const AGENTS = { jett: 'add6443a-41bd-e414-f6ad-e58d267f4e95', sage: '569fdd95-4d10-43ab-ca70-79becc718b46' };
export const MODES = {
  standard: '/Game/GameModes/Bomb/BombGameMode.BombGameMode_C',
  deathmatch: '/Game/GameModes/Deathmatch/DeathmatchGameMode.DeathmatchGameMode_C',
  hurm: '/Game/GameModes/HURM/HURMGameMode.HURMGameMode_C',
  range: '/Game/GameModes/ShootingRange/ShootingRangeGameMode.ShootingRangeGameMode_C',
};
const SEASON = uid('season-now');
const NIL = '00000000-0000-0000-0000-000000000000';
/** Riot never returns more than one page of 20. Assumed: community knowledge, not in the docs. */
const PAGE = 20;

export class FakeRiot {
  readonly log: LogEntry[] = [];
  /** Requests that a read-only app should never make. */
  readonly forbidden: string[] = [];
  readonly accounts = new Map<string, Account>();
  latencyMs = 0;
  private readonly details = new Map<string, Json>();
  private readonly updates = new Map<string, Json[]>();
  private faults: Fault[] = [];
  private token = 1;
  private live: {
    stage: 'pregame' | 'gap' | 'ingame' | 'closed'; id: string; queue: string; map: string; mode: string; custom: boolean;
    seats: Seat[]; startedAt: number; over: Json;
  } | null = null;

  constructor(readonly me = 'me', readonly region = 'eu', readonly shard = 'eu') {
    this.player(me);
  }

  // ---------- People ----------

  /** Adds or changes an account. Labels become UUIDs with `uid`. */
  player(label: string, over: Partial<Omit<Account, 'id'>> = {}): string {
    const id = uid(label);
    const prev = this.accounts.get(id) ?? { id, gameName: label, tagLine: 'FAKE', incognito: false, tier: 12, rr: 40 };
    this.accounts.set(id, { ...prev, ...over });
    return id;
  }

  // ---------- The current match ----------

  /** Agent select. `enemies` exist on the server, but Riot only sends them if `leakEnemies` is set. */
  agentSelect({ id, allies, enemies = [], queue = 'competitive', map = MAPS.ascent, mode = MODES.standard, custom = false, over = {} }: {
    id: string; allies: string[]; enemies?: string[]; queue?: string; map?: string; mode?: string; custom?: boolean; over?: Json;
  }): string {
    const seat = (team: string) => (label: string): Seat => {
      if (!this.accounts.has(uid(label))) this.player(label);
      return { id: uid(label), team, agent: '', locked: false };
    };
    this.live = {
      stage: 'pregame', id: uid(id), queue, map, mode, custom, startedAt: Date.now(), over,
      seats: [...allies.map(seat('Blue')), ...enemies.map(seat('Red'))],
    };
    return this.live.id;
  }

  hover(label: string, agent: string) { Object.assign(this.seat(label), { agent, locked: false }); }
  lock(label: string, agent: string) { Object.assign(this.seat(label), { agent, locked: true }); }
  /** Someone dodged or everyone went back to the menu. */
  idle() { this.live = null; }
  /** Agent select is over, but the match server isn't ready: neither endpoint knows about the match. */
  gap() { if (this.live) this.live.stage = 'gap'; }

  /** The match starts. Without a previous agentSelect (Deathmatch, the range), pass the seats. */
  inGame(direct?: { id: string; seats: { label: string; team: string; over?: Json }[]; queue?: string; map?: string; mode?: string; custom?: boolean; over?: Json }): string {
    if (direct) {
      const { id, seats, queue = 'competitive', map = MAPS.ascent, mode = MODES.standard, custom = false, over = {} } = direct;
      this.live = {
        stage: 'ingame', id: uid(id), queue, map, mode, custom, startedAt: Date.now(), over,
        seats: seats.map((s) => {
          if (!this.accounts.has(uid(s.label))) this.player(s.label);
          return { id: uid(s.label), team: s.team, agent: AGENTS.jett, locked: true, over: s.over };
        }),
      };
    }
    if (!this.live) throw new Error('No match: call agentSelect first or pass the seats');
    this.live.stage = 'ingame';
    for (const s of this.live.seats) s.agent ||= AGENTS.sage;
    return this.live.id;
  }

  leave(label: string) { this.live!.seats = this.live!.seats.filter((s) => s.id !== uid(label)); }

  /** The match ends: it goes into everyone's history. For a while the live endpoint still answers with CLOSED (assumed). */
  endMatch(rounds: string[], rr: Record<string, number> = {}) {
    const live = this.live!;
    live.stage = 'closed';
    const label = (id: string) => [...this.accounts.values()].find((a) => a.id === id)!;
    return this.past({
      id: live.id, queue: live.queue, map: live.map, mode: live.mode, startedAt: live.startedAt, rounds, rr,
      players: live.seats.map((s) => ({ id: label(s.id).id, team: s.team, agent: s.agent })),
    });
  }

  private seat(label: string): Seat {
    const s = this.live?.seats.find((x) => x.id === uid(label));
    if (!s) throw new Error(`${label} isn't in the match`);
    return s;
  }

  // ---------- History ----------

  /** Adds a finished match. Player and match IDs can be labels or UUIDs. */
  past(m: PastMatch): string {
    const toId = (x: string) => (this.accounts.has(x) || x.length === 36 ? x : uid(x));
    const { queue = 'competitive', map = MAPS.ascent, mode = queue === 'deathmatch' ? MODES.deathmatch : MODES.standard } = m;
    const id = toId(m.id ?? `past-${this.details.size}`);
    const rounds = m.rounds ?? [...Array(13).fill('Blue'), ...Array(7).fill('Red')];
    const teamIds = [...new Set(m.players.filter((p) => !p.observer).map((p) => p.team))];
    const count = (t: string) => rounds.filter((r) => r === t).length;
    const top = [...teamIds].sort((a, b) => count(b) - count(a));
    const winner = m.winner ?? (top.length > 1 && count(top[0]) === count(top[1]) ? 'draw' : top[0]);
    for (const p of m.players) if (!this.accounts.has(toId(p.id))) this.player(p.id);

    this.details.set(id, {
      matchInfo: {
        matchId: id, mapId: map, gamePodId: 'fake', gameLoopZone: 'fake', gameServerAddress: '', gameVersion: 'fake',
        gameLengthMillis: m.lengthMs === undefined ? 1_800_000 : m.lengthMs, gameStartMillis: m.startedAt,
        provisioningFlowID: queue ? 'Matchmaking' : 'CustomGame', isCompleted: true, customGameName: '',
        forcePostProcessing: false, queueID: queue, gameMode: mode, isRanked: queue === 'competitive', isMatchSampled: false,
        seasonId: SEASON, completionState: 'Completed', platformType: 'PC', premierMatchInfo: {}, shouldMatchDisablePenalties: false,
      },
      players: m.players.map((p) => {
        const a = this.accounts.get(toId(p.id))!;
        return {
          // Riot does send names here, hidden players included: the app must not keep them.
          subject: a.id, gameName: a.gameName, tagLine: a.tagLine,
          platformInfo: { platformType: 'PC', platformOS: 'Windows', platformOSVersion: '10', platformChipset: 'Unknown' },
          teamId: p.team, partyId: uid(`party-${p.party ?? `${id}-${a.id}`}`), characterId: p.agent || AGENTS.jett,
          stats: p.observer ? null : {
            score: p.score ?? 200 * rounds.length, roundsPlayed: rounds.length,
            kills: p.kills ?? 15, deaths: p.deaths ?? 15, assists: p.assists ?? 5, playtimeMillis: 1_800_000, abilityCasts: null,
          },
          roundDamage: null, competitiveTier: p.tier ?? a.tier ?? 0, isObserver: p.observer ?? false,
          playerCard: NIL, playerTitle: NIL, accountLevel: 50,
        };
      }),
      bots: [], coaches: [],
      teams: teamIds.map((t) => ({ teamId: t, won: t === winner, roundsPlayed: rounds.length, roundsWon: count(t), numPoints: count(t) })),
      roundResults: rounds.map((winningTeam, roundNum) => ({
        roundNum, roundResult: 'Eliminated', roundCeremony: 'CeremonyDefault', winningTeam,
        plantPlayerLocations: null, plantLocation: { x: 0, y: 0 }, plantSite: '',
        defusePlayerLocations: null, defuseLocation: { x: 0, y: 0 },
        playerStats: m.players.filter((p) => !p.observer).map((p) => {
          const [headshots, bodyshots, legshots] = p.hits ?? [1, 3, 0];
          return {
            subject: toId(p.id), kills: [],
            damage: [{ receiver: NIL, damage: 150, legshots, bodyshots, headshots }], score: 200,
            economy: { loadoutValue: 0, weapon: '', armor: '', remaining: 0, spent: 0 },
            ability: { grenadeEffects: null, ability1Effects: null, ability2Effects: null, ultimateEffects: null },
            wasAfk: false, wasPenalized: false, stayedInSpawn: false,
          };
        }),
        roundResultCode: 'Elimination', playerEconomies: null, playerScores: null,
      })),
      kills: null,
      ...m.over,
    });
    if (queue === 'competitive') {
      for (const p of m.players) {
        const a = this.accounts.get(toId(p.id))!;
        const label = Object.keys(m.rr ?? {}).find((x) => toId(x) === a.id);
        const earned = label ? m.rr![label] : 0;
        const list = this.updates.get(a.id) ?? [];
        const before = a.rr;
        a.rr += earned;
        list.push({
          MatchID: id, MapID: map, SeasonID: SEASON, MatchStartTime: m.startedAt,
          TierAfterUpdate: a.tier ?? 0, TierBeforeUpdate: a.tier ?? 0, RankedRatingAfterUpdate: a.rr, RankedRatingBeforeUpdate: before,
          RankedRatingEarned: earned, RankedRatingPerformanceBonus: 0, CompetitiveMovement: 'MOVEMENT_UNKNOWN', AFKPenalty: 0,
        });
        this.updates.set(a.id, list);
      }
    }
    return id;
  }

  /** The match stays in the history, but its details answer 404. */
  forget(match: string) { this.details.set(uid(match), { ...this.details.get(uid(match))!, gone: true }); }

  // ---------- Failures ----------

  fail(f: Fault) { this.faults.push(f); }
  /** The API works again. */
  recover() { this.faults = []; }
  /** From now on, sessions made before this call get 400 BAD_CLAIMS. */
  expireToken() { this.token++; }

  session() {
    return {
      accessToken: `token-${this.token}`, entitlement: 'entitlement', puuid: uid(this.me),
      region: this.region, shard: this.shard, clientVersion: 'release-fake',
    };
  }

  // ---------- What the app asked for ----------

  requests(...endpoints: Endpoint[]): LogEntry[] {
    return this.log.filter((e) => !endpoints.length || endpoints.includes(e.endpoint));
  }
  /** Every player whose name was requested, as UUIDs. */
  namesRequested(): string[] { return this.requests('names').flatMap((e) => e.body as string[]); }
  /** Whether any request mentions this player, in the path or in the body. */
  touched(label: string): boolean {
    return this.log.some((e) => e.id === uid(label) || JSON.stringify(e.body ?? '').includes(uid(label)));
  }

  // ---------- fetch ----------

  /** Labels of the players in my party, besides me. */
  partyMates: string[] = [];

  readonly fetch = async (input: any, init: any = {}): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
    const method = (init.method ?? 'GET').toUpperCase();
    const { endpoint, id } = this.route(url, method);
    const entry: LogEntry = {
      at: Date.now(), endpoint, method, url: url.href, id, status: 0, body: init.body ? JSON.parse(init.body) : undefined,
    };
    this.log.push(entry);
    try {
      await this.wait(init.signal);
      const fault = this.faults.find((f) =>
        (f.times ?? 1) > 0 && (!f.on || [f.on].flat().includes(endpoint)) && (!f.id || uid(f.id) === id || f.id === id));
      if (fault?.times) fault.times--;
      if (fault?.network) throw new TypeError('Network request failed');
      const res = fault ? this.broken(fault) : this.answer(endpoint, id, url, entry, new Headers(init.headers));
      entry.status = res.status;
      return res;
    } catch (e) {
      entry.status = -1;
      throw e;
    }
  };

  private wait(signal?: AbortSignal): Promise<void> {
    const aborted = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });
    if (signal?.aborted) return Promise.reject(aborted());
    if (!this.latencyMs) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const stop = () => { clearTimeout(timer); reject(aborted()); };
      const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, this.latencyMs);
      signal?.addEventListener('abort', stop, { once: true });
    });
  }

  private route(url: URL, method: string): { endpoint: Endpoint; id: string } {
    const glz = `glz-${this.region}-1.${this.shard}.a.pvp.net`, pd = `pd.${this.shard}.a.pvp.net`;
    const table: [string, string, RegExp, Endpoint][] = [
      [glz, 'GET', /^\/core-game\/v1\/players\/([^/]+)$/, 'corePlayer'],
      [glz, 'GET', /^\/core-game\/v1\/matches\/([^/]+)$/, 'coreMatch'],
      [glz, 'GET', /^\/pregame\/v1\/players\/([^/]+)$/, 'pregamePlayer'],
      [glz, 'GET', /^\/pregame\/v1\/matches\/([^/]+)$/, 'pregameMatch'],
      [glz, 'GET', /^\/parties\/v1\/players\/([^/]+)$/, 'partyPlayer'],
      [glz, 'GET', /^\/parties\/v1\/parties\/([^/]+)$/, 'party'],
      [pd, 'PUT', /^\/name-service\/v2\/players()$/, 'names'],
      [pd, 'GET', /^\/mmr\/v1\/players\/([^/]+)$/, 'mmr'],
      [pd, 'GET', /^\/mmr\/v1\/players\/([^/]+)\/competitiveupdates$/, 'updates'],
      [pd, 'GET', /^\/match-history\/v1\/history\/([^/]+)$/, 'history'],
      [pd, 'GET', /^\/match-details\/v1\/matches\/([^/]+)$/, 'details'],
      ['entitlements.auth.riotgames.com', 'POST', /^\/api\/token\/v1()$/, 'entitlement'],
      ['auth.riotgames.com', 'GET', /^\/userinfo()$/, 'userinfo'],
      ['riot-geo.pas.si.riotgames.com', 'PUT', /^\/pas\/v1\/product\/valorant()$/, 'geo'],
      ['valorant-api.com', 'GET', /^\/v1\/version()$/, 'version'],
    ];
    for (const [host, verb, path, endpoint] of table) {
      const found = url.host === host && verb === method && path.exec(url.pathname);
      if (found) return { endpoint, id: found[1] };
    }
    this.forbidden.push(`${method} ${url.host}${url.pathname}`);
    return { endpoint: 'unknown', id: '' };
  }

  private json(body: unknown, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  }
  private error(status: number, errorCode: string) {
    return this.json({ httpStatus: status, errorCode, message: 'fake' }, status);
  }

  private broken({ status = 500, code = '', retryAfter, text }: Fault) {
    const headers: Record<string, string> = retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) };
    return text === undefined
      ? this.json({ httpStatus: status, errorCode: code || (status === 429 ? 'RATE_LIMITED' : 'INTERNAL'), message: 'fake' }, status, headers)
      : new Response(text, { status, headers });
  }

  private answer(endpoint: Endpoint, id: string, url: URL, entry: LogEntry, headers: Headers): Response {
    if (endpoint === 'version') return this.json({ status: 200, data: { riotClientVersion: 'release-fake' } });
    if (headers.get('Authorization') !== `Bearer token-${this.token}`) return this.error(400, 'BAD_CLAIMS');
    if (endpoint === 'entitlement') return this.json({ entitlements_token: 'entitlement' });
    if (endpoint === 'userinfo') return this.json({ sub: uid(this.me) });
    if (endpoint === 'geo') return this.json({ token: 'fake', affinities: { pbe: 'pbe', live: this.region } });
    if (!headers.get('X-Riot-Entitlements-JWT')) return this.error(400, 'BAD_CLAIMS');

    const none = () => this.error(404, 'RESOURCE_NOT_FOUND');
    const m = this.live;
    const account = this.accounts.get(id);
    // Nobody can look up the match of another player.
    const mine = m && id === uid(this.me) && { Subject: id, MatchID: m.id, Version: 1 };
    const core = m?.stage === 'ingame' || m?.stage === 'closed';
    switch (endpoint) {
      case 'corePlayer': return mine && core ? this.json(mine) : none();
      case 'pregamePlayer': return mine && m.stage === 'pregame' ? this.json(mine) : none();
      case 'coreMatch': return m?.id === id && core ? this.json(this.coreBody()) : none();
      case 'pregameMatch': return m?.id === id && m.stage === 'pregame' ? this.json(this.pregameBody()) : none();
      // Nobody can look up the party of another player either.
      case 'partyPlayer': return id === uid(this.me)
        ? this.json({ Subject: id, Version: 1, CurrentPartyID: uid('my-party'), Invites: null, Requests: [] }) : none();
      case 'party': return id === uid('my-party') ? this.json({
        ID: id, Version: 1, Members: [this.me, ...this.partyMates].map((x) => ({ Subject: uid(x), CompetitiveTier: 0 })),
      }) : none();
      case 'names': return this.json((entry.body as string[]).flatMap((x) => {
        const a = this.accounts.get(x);
        return a ? [{ DisplayName: '', Subject: a.id, GameName: a.gameName, TagLine: a.tagLine }] : [];
      }));
      case 'mmr': return account ? this.json(this.mmrBody(account)) : none();
      case 'updates': {
        const [from, to] = this.range(url);
        const all = [...(this.updates.get(id) ?? [])].sort((a, b) => b.MatchStartTime - a.MatchStartTime);
        return this.json({ Version: 1, Subject: id, Matches: all.slice(from, to) });
      }
      case 'history': {
        const [from, to] = this.range(url);
        const queue = url.searchParams.get('queue');
        const all = [...this.details.values()]
          .filter((d) => d.players.some((p: any) => p.subject === id) && (!queue || d.matchInfo.queueID === queue))
          .sort((a, b) => b.matchInfo.gameStartMillis - a.matchInfo.gameStartMillis);
        return this.json({
          Subject: id, BeginIndex: from, EndIndex: Math.min(to, all.length), Total: all.length,
          History: all.slice(from, to).map((d) => ({
            MatchID: d.matchInfo.matchId, GameStartTime: d.matchInfo.gameStartMillis, QueueID: d.matchInfo.queueID,
          })),
        });
      }
      case 'details': {
        const d = this.details.get(id);
        return d && !d.gone ? this.json(d) : none();
      }
      default: return this.error(405, 'METHOD_NOT_ALLOWED');
    }
  }

  private range(url: URL): [number, number] {
    const from = Number(url.searchParams.get('startIndex') ?? 0);
    return [from, Math.min(Number(url.searchParams.get('endIndex') ?? from + PAGE), from + PAGE)];
  }

  private identity(id: string) {
    return {
      Subject: id, PlayerCardID: NIL, PlayerTitleID: NIL, AccountLevel: 50, PreferredLevelBorderID: '',
      Incognito: this.accounts.get(id)!.incognito, HideAccountLevel: false,
    };
  }
  private badge(id: string) {
    return { SeasonID: '', NumberOfWins: 0, WinsByTier: null, Rank: this.accounts.get(id)!.tier ?? 0, LeaderboardRank: 0 };
  }

  private pregameBody(): Json {
    const m = this.live!;
    const team = (TeamID: string) => ({
      TeamID,
      Players: m.seats.filter((s) => s.team === TeamID).map((s) => ({
        Subject: s.id, CharacterID: s.agent, CharacterSelectionState: s.locked ? 'locked' : s.agent ? 'selected' : '',
        PregamePlayerState: 'joined', CompetitiveTier: this.accounts.get(s.id)!.tier ?? 0,
        PlayerIdentity: this.identity(s.id), SeasonalBadgeInfo: this.badge(s.id), IsCaptain: false, ...s.over,
      })),
    });
    const { leakEnemies, ...over } = m.over;
    const ally = team('Blue');
    const enemy = leakEnemies ? team('Red') : null;
    return {
      ID: m.id, Version: 1, Teams: enemy ? [ally, enemy] : [ally], AllyTeam: ally, EnemyTeam: enemy,
      ObserverSubjects: [], MatchCoaches: [], EnemyTeamSize: 5, EnemyTeamLockCount: 0,
      PregameState: m.seats.every((s) => s.team !== 'Blue' || s.locked) ? 'provisioned' : 'character_select_active',
      LastUpdated: new Date(m.startedAt).toISOString(), MapID: m.map, MapSelectPool: [], BannedMapIDs: [], CastedVotes: {},
      MapSelectSteps: [], MapSelectStep: 0, Team1: 'Blue', GamePodID: 'fake', Mode: m.mode, VoiceSessionID: '', MUCName: '',
      TeamMatchToken: '', QueueID: m.custom ? '' : m.queue, ProvisioningFlowID: m.custom ? 'CustomGame' : 'Matchmaking',
      IsRanked: m.queue === 'competitive', PhaseTimeRemainingNS: 60e9, StepTimeRemainingNS: 0, altModesFlagADA: false,
      TournamentMetadata: null, RosterMetadata: null, ...over,
    };
  }

  private coreBody(): Json {
    const m = this.live!;
    const { leakEnemies: _, ...over } = m.over;
    return {
      MatchID: m.id, Version: 1, State: m.stage === 'closed' ? 'CLOSED' : 'IN_PROGRESS', MapID: m.map, ModeID: m.mode,
      ProvisioningFlow: m.custom ? 'CustomGame' : 'Matchmaking', GamePodID: 'fake', AllMUCName: '', TeamMUCName: '',
      TeamVoiceID: '', TeamMatchToken: '', IsReconnectable: true,
      ConnectionDetails: {
        GameServerHosts: [], GameServerHost: '', GameServerPort: 0, GameServerObfuscatedIP: 0, GameClientHash: 0, PlayerKey: '',
      },
      PostGameDetails: null,
      Players: m.seats.map((s) => ({
        Subject: s.id, TeamID: s.team, CharacterID: s.agent, PlayerIdentity: this.identity(s.id),
        SeasonalBadgeInfo: this.badge(s.id), IsCoach: false, IsAssociated: true, ...s.over,
      })),
      // Always null in the docs. Assumed: an object with QueueID in matchmaking, which the app already relies on.
      MatchmakingData: m.custom ? null : { QueueID: m.queue, IsRanked: m.queue === 'competitive' },
      ...over,
    };
  }

  private mmrBody(a: Account): Json {
    const last = [...(this.updates.get(a.id) ?? [])].sort((x, y) => y.MatchStartTime - x.MatchStartTime)[0];
    const season = {
      SeasonID: SEASON, NumberOfWins: 1, NumberOfWinsWithPlacements: 1, NumberOfGames: 2, Rank: a.tier ?? 0, CapstoneWins: 0,
      LeaderboardRank: 0, CompetitiveTier: a.tier ?? 0, RankedRating: a.rr, WinsByTier: a.tier ? { [a.tier]: 1 } : null,
      GamesNeededForRating: 0, TotalWinsNeededForRank: 0,
    };
    return {
      Version: 1, Subject: a.id, NewPlayerExperienceFinished: true,
      QueueSkills: a.tier === null ? {} : {
        competitive: {
          TotalGamesNeededForRating: 0, TotalGamesNeededForLeaderboard: 0, CurrentSeasonGamesNeededForRating: 0,
          SeasonalInfoBySeasonID: { [SEASON]: season },
        },
      },
      // Assumed for players without a rank: the docs only show the filled object.
      LatestCompetitiveUpdate: a.tier === null ? null : {
        MatchID: last?.MatchID ?? NIL, MapID: last?.MapID ?? '', SeasonID: SEASON, MatchStartTime: last?.MatchStartTime ?? 0,
        TierAfterUpdate: a.tier, TierBeforeUpdate: a.tier, RankedRatingAfterUpdate: a.rr, RankedRatingBeforeUpdate: a.rr,
        RankedRatingEarned: last?.RankedRatingEarned ?? 0, RankedRatingPerformanceBonus: 0,
        CompetitiveMovement: 'MOVEMENT_UNKNOWN', AFKPenalty: 0,
      },
      IsLeaderboardAnonymized: false, IsActRankBadgeHidden: false,
    };
  }
}
