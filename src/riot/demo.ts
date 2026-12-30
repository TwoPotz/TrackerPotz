import { toCareerMatch, toInsights, toTotals, type Career, type CareerMatch, type CareerQueue } from './career';
import type { Content } from './content';
import type { LiveMatch, Pick } from './live';
import type { Parties } from './parties';
import { computeStats, type Stats } from './stats';

/** Two of them hide their level, one with their name and one without. */
const LEVELS: Record<string, number> = { me: 143, b: 87, c: 312, d: 205, f: 64, h: 178, i: 421, j: 96 };
const mate = (puuid: string, name: string | null, agentId: string, enemy = false) =>
  ({ puuid, name, agentId, enemy, level: LEVELS[puuid], isMe: puuid === 'me', hidden: name === null });

export const DEMO_MATCH: LiveMatch = {
  id: 'demo', phase: 'ingame', mapId: 'ascent', queue: 'competitive', server: 'Mexico City',
  players: [
    mate('me', 'You#LAN', 'jett'), mate('b', 'Bruma#1234', 'sova'), mate('c', 'QuiteALongName#LAS', 'killjoy'),
    mate('d', null, 'omen'), mate('e', 'Kiro#EUW', 'sage'),
    mate('f', 'Vela#777', 'reyna', true), mate('g', null, 'sova', true), mate('h', 'Rook#LAN', 'viper', true),
    mate('i', 'Nube#BR1', 'raze', true), mate('j', 'Tiza#0001', 'cypher', true),
  ],
};
const pick = (state: Pick, tier: number, p: ReturnType<typeof mate>) => ({ ...p, pick: state, tier });
/** Agent select, with allies only: three locked, one hovering an agent and one still choosing. */
export const DEMO_AGENT_SELECT: LiveMatch = {
  id: 'demo-select', phase: 'pregame', mapId: 'ascent', queue: 'competitive', server: 'Mexico City',
  players: [
    pick('hovering', 16, mate('me', 'You#LAN', 'jett')), pick('locked', 13, mate('b', 'Bruma#1234', 'sova')),
    pick('locked', 18, mate('c', 'QuiteALongName#LAS', 'killjoy')), pick('locked', 16, mate('d', null, 'omen')),
    pick('none', 0, mate('e', 'Kiro#EUW', '')),
  ],
};

export const DEMO_CONTENT: Content = {
  agents: Object.fromEntries(Object.entries({
    Duelist: ['Jett', 'Reyna', 'Raze'], Initiator: ['Sova', 'Skye'], Sentinel: ['Killjoy', 'Sage', 'Cypher'], Controller: ['Omen', 'Viper'],
  }).flatMap(([role, names]) => names.map((name) => [name.toLowerCase(), { name, icon: '', role: { name: role, icon: '' } }]))),
  maps: Object.fromEntries(['Ascent', 'Bind', 'Haven', 'Split'].map((n) => [n.toLowerCase(), { name: n, image: '' }])),
  tiers: Object.fromEntries([[0, 'Unranked'], [13, 'Gold 2'], [16, 'Platinum 2'], [18, 'Diamond 1']]
    .map(([t, name]) => [t, { name: String(name), icon: '', color: '#98989d' }])),
  preAscendantSeasons: [],
};
export const DEMO_STATS: Record<string, Stats> = {
  me: { tier: 16, rr: 54, matches: 5, kd: 1.12, hs: 24, win: 60 },
  b: { tier: 13, rr: 71, matches: 5, kd: 0.94, hs: 18, win: 40 },
  c: { tier: 18, rr: 12, matches: 5, kd: 1.31, hs: 29, win: 80, streak: 4 },
  d: { tier: 16, rr: 88, matches: 5, kd: 1.05, hs: 20, win: 60 },
  g: { tier: 18, rr: 33, matches: 5, kd: 1.26, hs: 27, win: 60 },
  f: { tier: 16, rr: 5, matches: 5, kd: 1.2, hs: 22, win: 60 },
  h: { tier: 13, rr: 46, matches: 5, kd: 0.88, hs: 15, win: 40, streak: -3 },
  i: { tier: 16, rr: 62, matches: 5, kd: 1.03, hs: 19, win: 40 },
  j: { tier: 13, rr: 90, matches: 5, kd: 0.97, hs: 21, win: 60 },
  e: { tier: 0, matches: 0, kd: null, hs: null, win: null },
};

export const DEMO_PARTIES: Parties = { me: 1, b: 1, f: 2, h: 2, i: 2 };

/** The other players of the live match, in the order demoDetails gives them agents. */
const OTHERS = ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
const ENEMIES = ['reyna', 'sova', 'viper', 'raze', 'cypher'];
const TIERS = [16, 13, 18, 16, 0, 16, 18, 13, 16, 13];

type Plan = {
  id: string; mapId: string; agentId: string; queue: string; hoursAgo: number; rr?: number;
  /** Who won each round, W or L. Empty in Deathmatch. */
  rounds: string;
  /** How often I get the kill compared to the rest. */
  skill: number;
};

/** The same numbers every time, so the demo never changes. */
function random(seed: number) {
  let x = seed;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}

/**
 * Plays a made-up match and returns it as Riot would, so the demo goes through the same code as a
 * real one and its numbers add up: every kill is someone else's death.
 */
export function demoDetails({ id, mapId, agentId, queue, hoursAgo, rounds, skill }: Plan): any {
  const next = random(Number(id) * 104729 + 17);
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const deathmatch = queue === 'deathmatch';
  const allies = ['sova', 'killjoy', 'omen', 'sage', 'jett'].filter((a) => a !== agentId).slice(0, 4);
  const players = [agentId, ...allies, ...ENEMIES].map((characterId, i) => ({
    subject: i ? OTHERS[i - 1] : 'me', teamId: deathmatch ? `p${i}` : i < 5 ? 'Blue' : 'Red', characterId, competitiveTier: TIERS[i],
    partyId: i < 2 ? 'ours' : i > 4 && i < 8 ? 'theirs' : `solo${i}`,
    stats: { kills: 0, deaths: 0, assists: 0, score: 0, roundsPlayed: rounds.length },
  }));
  type P = (typeof players)[number];
  const weight = (p: P, i = players.indexOf(p)) => (i ? [1, 1.05, 0.95, 0.9, 0.7][i % 5] : skill);
  const choose = (from: P[]) => {
    let at = next() * from.reduce((n, p) => n + weight(p), 0);
    return from.find((p) => (at -= weight(p)) <= 0) ?? from[0];
  };

  const round = (winningTeam: string, roundNum: number) => {
    const stats = players.map((p) => ({ subject: p.subject, kills: [] as any[], damage: [] as any[] }));
    const of = (p: P) => stats[players.indexOf(p)];
    const hit = (from: P, to: P, damage: number, headshots: number, bodyshots: number, legshots = 0) => {
      of(from).damage.push({ receiver: to.subject, damage, headshots, bodyshots, legshots });
      from.stats.score += damage;
    };
    const won = players.filter((p) => p.teamId === winningTeam);
    const lost = players.filter((p) => p.teamId !== winningTeam);
    // My team attacks in the first half. The spike decides about a third of the rounds.
    const winnersAttack = (winningTeam === 'Blue') === (roundNum % 24 < 12);
    const roundResultCode = next() < 0.65 ? 'Elimination' : winnersAttack ? 'Detonate' : next() < 0.7 ? 'Defuse' : '';
    const planted = roundResultCode === 'Detonate' || roundResultCode === 'Defuse' || (roundResultCode && next() < 0.4);
    // Whoever loses an elimination round loses everyone; the winners always keep someone.
    const deaths = [
      ...Array(roundResultCode === 'Elimination' ? 5 : int(2, 4)).fill(lost), ...Array(int(0, 4)).fill(won),
    ].map((team) => ({ team, order: next() })).sort((a, b) => a.order - b.order).map((x) => x.team as P[]);
    const dead = new Set<P>();
    let roundTime = int(12, 30) * 1000;
    for (const team of deaths) {
      const killers = (team === won ? lost : won).filter((p) => !dead.has(p));
      const victims = team.filter((p) => !dead.has(p));
      if (!killers.length || !victims.length) continue;
      const killer = choose(killers), victim = victims[int(0, victims.length - 1)];
      const helpers = killers.filter((p) => p !== killer);
      const helper = helpers.length && next() < 0.55 ? helpers[int(0, helpers.length - 1)] : null;
      const chip = helper ? int(20, 70) : 0;
      if (helper) {
        hit(helper, victim, chip, 0, int(1, 2), int(0, 1));
        helper.stats.assists++;
      }
      const head = next() < 0.6 ? 1 : 0;
      hit(killer, victim, 150 - chip, head, head ? int(0, 1) : int(2, 4), int(0, 2) ? 0 : 1);
      killer.stats.score += 50 + 20 * victims.length + (of(killer).kills.length ? 50 : 0);
      killer.stats.kills++;
      victim.stats.deaths++;
      dead.add(victim);
      of(killer).kills.push({ roundTime, killer: killer.subject, victim: victim.subject, assistants: helper ? [helper.subject] : [] });
      roundTime += int(1, 11) * 1000;
    }
    const attackers = winnersAttack ? won : lost;
    return {
      roundNum, winningTeam, roundResultCode, playerStats: stats,
      plantSite: planted ? 'AB'[int(0, 1)] : '',
      bombPlanter: planted ? choose(attackers).subject : undefined,
      bombDefuser: roundResultCode === 'Defuse' ? choose(won.filter((p) => !dead.has(p))).subject : undefined,
      plantRoundTime: planted ? 40_000 : 0, defuseRoundTime: roundResultCode === 'Defuse' ? Math.max(roundTime, 60_000) : 0,
    };
  };
  const roundResults = [...rounds].map((r, i) => round(r === 'W' ? 'Blue' : 'Red', i));
  if (deathmatch) {
    players.forEach((p, i) => {
      const kills = i ? int(16, 34) : 31;
      Object.assign(p.stats, { kills, deaths: int(20, 30), assists: int(2, 6), score: kills * 150 });
    });
  }
  const team = (teamId: string, won: number, against: number) => ({ teamId, won: won > against, roundsWon: won, numPoints: won });
  const ours = [...rounds].filter((r) => r === 'W').length, theirs = rounds.length - ours;
  return {
    matchInfo: {
      mapId, queueID: queue, gameStartMillis: Date.now() - hoursAgo * 3_600_000,
      gameLengthMillis: deathmatch ? 540_000 : rounds.length * 97_000,
    },
    players, teams: deathmatch ? [] : [team('Blue', ours, theirs), team('Red', theirs, ours)], roundResults,
  };
}

const PLANS: Plan[] = [
  { id: '1', mapId: 'ascent', agentId: 'jett', queue: 'competitive', rr: 21, hoursAgo: 2, skill: 1.5, rounds: 'WWLWLLWWLWWLWWLLWLWLWW' },
  { id: '2', mapId: 'ascent', agentId: 'jett', queue: 'competitive', rr: 18, hoursAgo: 3, skill: 1.4, rounds: 'LLWWLWLLWLWWWLWLLWWLWLWW' },
  { id: '3', mapId: 'haven', agentId: 'sova', queue: 'deathmatch', hoursAgo: 5, skill: 1, rounds: '' },
  { id: '4', mapId: 'bind', agentId: 'jett', queue: 'competitive', rr: -16, hoursAgo: 26, skill: 1.1, rounds: 'WLLWWLLWLWWLLWLWWLLWLWLL' },
  { id: '5', mapId: 'split', agentId: 'sage', queue: 'swiftplay', hoursAgo: 27, skill: 1, rounds: 'WWLWLWW' },
  { id: '6', mapId: 'haven', agentId: 'omen', queue: 'unrated', hoursAgo: 28, skill: 1.1, rounds: 'WLLWWLWLLWWLWLWLLWWLLWWLWLWL' },
  { id: '7', mapId: 'ascent', agentId: 'jett', queue: 'competitive', rr: -19, hoursAgo: 50, skill: 1, rounds: 'LLWLLWLLWLWLLWLWLWLL' },
  { id: '8', mapId: 'haven', agentId: 'sova', queue: 'competitive', rr: 22, hoursAgo: 52, skill: 1.4, rounds: 'WWWLWWLWWLWLWWLLWWW' },
];

let played: { match: CareerMatch; details: any }[] | null = null;
const careers = new Map<string, Career>();

/** Built when the demo opens, not when the app does, and only once. */
function demoMatches() {
  return (played ??= PLANS.map((plan) => {
    const details = demoDetails(plan);
    return { details, match: toCareerMatch(plan.id, details, 'me', plan.rr ?? null)! };
  }));
}

/** What StatsLoader would have loaded. */
export const demoLoaded = (): any[] => demoMatches().map((x) => x.details);

/** Someone else's side of the same matches. */
function theirCareer(queue: CareerQueue, who: string): Career {
  const { tier, rr = 0 } = DEMO_STATS[who];
  const matches = demoMatches().map(({ details, match }, i) => {
    const theirs = toCareerMatch(PLANS[i].id, details, who, null)!;
    const change = match.rr === null ? null : Math.abs(match.rr) * (theirs.result === 'win' ? 1 : -1);
    return tier ? toCareerMatch(PLANS[i].id, details, who, change)! : theirs;
  }).filter((m) => tier || m.queue !== 'competitive');
  const changes = matches.flatMap((m) => (m.rr === null ? [] : [m.rr]));
  let value = (tier ?? 0) * 100 + rr;
  const history = [value, ...changes.slice(0, -1).map((change) => (value -= change))].reverse()
    .map((v) => ({ value: v, tier: Math.floor(v / 100), rr: v % 100 }));
  const shown = matches.filter((m) => queue === 'all' || m.queue === queue);
  return {
    rank: {
      tier, rr: tier ? rr : null, peak: tier || null, week: { rr: changes.reduce((a, b) => a + b, 0), games: changes.length },
      history: tier ? history : [],
    },
    totals: toTotals(shown), insights: toInsights(shown), matches: shown,
  };
}

export function demoCareer(queue: CareerQueue, who = 'me'): Career {
  const key = `${queue} ${who}`;
  const known = careers.get(key);
  if (known) return known;
  if (who !== 'me') {
    const theirs = theirCareer(queue, who);
    careers.set(key, theirs);
    return theirs;
  }
  const shown = demoMatches().filter(({ match }) => queue === 'all' || match.queue === queue);
  const counted = shown.filter(({ match }) => match.result);
  const matches = shown.map((x) => x.match);
  const sum = (f: (m: CareerMatch) => number) => counted.reduce((n, { match }) => n + f(match), 0);
  const { kd, hs, win } = computeStats(counted.map((x) => x.details), 'me');
  const career: Career = {
    rank: { tier: 16, rr: 54, peak: 18, week: { rr: 26, games: 5 },
      history: [1628, 1650, 1631, 1615, 1636, 1654].map((value) => ({ value, tier: Math.floor(value / 100), rr: value % 100 })) },
    totals: {
      kd, hs, win, kills: sum((m) => m.kills), deaths: sum((m) => m.deaths),
      wins: sum((m) => Number(m.result === 'win')), losses: sum((m) => Number(m.result === 'loss')),
    },
    insights: toInsights(matches),
    matches,
  };
  careers.set(key, career);
  return career;
}

/** The demo data is made up, but the icons are the game's own. */
export function withRealIcons(real: Content): Content {
  const agents = new Map(Object.values(real.agents).map((a) => [a.name, a]));
  const images = new Map(Object.values(real.maps).map((m) => [m.name, m.image]));
  return {
    ...DEMO_CONTENT,
    maps: Object.fromEntries(
      Object.entries(DEMO_CONTENT.maps).map(([id, m]) => [id, { ...m, image: images.get(m.name) ?? '' }]),
    ),
    tiers: real.tiers,
    agents: Object.fromEntries(
      Object.entries(DEMO_CONTENT.agents).map(([id, a]) => [id, { ...a, icon: agents.get(a.name)?.icon ?? '', role: agents.get(a.name)?.role ?? a.role }]),
    ),
  };
}
