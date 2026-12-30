import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { RiotApi } from '../riot/api';
import {
  breakdown, CareerCache, fetchCareer, toSession, type Breakdown, type Career as CareerData, type CareerMatch, type CareerQueue,
  type MatchSource, type Rank,
} from '../riot/career';
import type { Content } from '../riot/content';
import { HttpError } from '../riot/http';
import { AcsChart, RrChart } from './AcsChart';
import { MatchSheet } from './MatchSheet';
import { ExitIcon } from './icons';
import { Skeleton } from './motion';
import { ago, fmt, QUEUES, signed } from './format';
import { C, F } from './theme';

type Props = {
  api: RiotApi; loader: MatchSource; me: string; content: Content; active: boolean; onExpired: () => void;
  /** When a live match ends, Career looks for it. */
  inMatch?: boolean;
  /** Keeps what is known of a player after this closes. */
  known?: CareerCache;
} & HeaderProps;
type HeaderProps = { name: string; exitLabel: string; /** Absent on Windows, where the Riot Client decides the account. */ onExit?: () => void;
  /** Someone else's career. */
  theirs?: boolean };

/** If the match that just ended hasn't reached the history yet, it's looked for once more. */
const RECHECK_MS = 60_000;

/** Loads when the tab opens or the mode changes, but only if something may have changed since. */
export function Career({ api, loader, me, content, active, onExpired, inMatch = false, known, ...header }: Props) {
  const [queue, setQueue] = useState<CareerQueue>('competitive');
  // Survives a new session of the same account.
  const cache = useMemo(() => known ?? new CareerCache(me), [known, me]);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Each load cancels the previous one.
  const run = useRef(0);
  const { preAscendantSeasons } = content;
  const seasons = useRef(preAscendantSeasons);
  seasons.current = preAscendantSeasons;

  const load = useCallback(async () => {
    const id = ++run.current;
    const current = () => run.current === id;
    setError(null);
    if (cache.isFresh(queue)) return setLoading(false);
    setLoading(true);
    let shown = cache.view(queue, seasons.current);
    try {
      await fetchCareer(api, loader, me, queue, seasons.current, (next) => {
        if (!current()) return false;
        if (next !== shown) redraw();
        shown = next;
        return true;
      }, cache);
    } catch (e) {
      if (!current()) return;
      if (e instanceof HttpError && e.expired) return onExpired();
      setError(e instanceof HttpError ? e.message : 'Can’t reach Riot');
    } finally {
      if (current()) setLoading(false);
    }
  }, [api, loader, me, queue, cache, onExpired]);

  const refresh = useCallback(() => {
    cache.invalidate(true);
    load();
  }, [cache, load]);

  useEffect(() => {
    if (active) load();
    return () => { run.current++; loader.drop?.('career'); };
  }, [active, load, loader]);

  // Always the latest, so changing tab or mode doesn't restart the wait below.
  const reload = useRef(() => {});
  reload.current = () => {
    cache.invalidate();
    if (active) load();
  };
  const wasInMatch = useRef(false);
  useEffect(() => {
    const ended = wasInMatch.current && !inMatch;
    wasInMatch.current = inMatch;
    if (!ended) return;
    const newest = cache.newest();
    reload.current();
    const timer = setTimeout(() => { if (cache.newest() === newest) reload.current(); }, RECHECK_MS);
    return () => clearTimeout(timer);
  }, [inMatch, cache]);

  return (
    <CareerView
      career={cache.view(queue, preAscendantSeasons)} content={content} queue={queue} onQueue={setQueue}
      loading={loading} error={error} onRefresh={refresh} {...header}
    />
  );
}

const FILTERS: [CareerQueue, string][] = [
  ['competitive', 'Competitive'], ['unrated', 'Unrated'], ['swiftplay', 'Swiftplay'], ['all', 'All'],
];

type ViewProps = {
  career: CareerData | null; content: Content; queue: CareerQueue; onQueue: (q: CareerQueue) => void;
  loading?: boolean; error?: string | null; onRefresh?: () => void;
} & HeaderProps;

export function CareerView({
  career, content, queue, onQueue, loading = false, error, onRefresh, name, exitLabel, onExit, theirs = false,
}: ViewProps) {
  const [player, tag] = name.split('#');
  return (
    <ScrollView
      contentContainerStyle={s.page}
      refreshControl={onRefresh ? <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={C.dim} /> : undefined}
    >
      <View style={s.header}>
        <Text style={s.player} numberOfLines={1}>
          {player || 'Career'}{tag ? <Text style={s.tag}> #{tag}</Text> : null}
        </Text>
        {onExit ? (
          <Pressable onPress={onExit} hitSlop={8} style={s.exit} accessibilityRole="button">
            <Text style={theirs ? s.done : s.sub}>{exitLabel}</Text>
            {theirs ? null : <ExitIcon color={C.dim} size={16} />}
          </Pressable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        {FILTERS.map(([id, label]) => (
          <Pressable
            key={id} onPress={() => onQueue(id)} style={[s.chip, queue === id && s.chipOn]}
            accessibilityRole="button" accessibilityState={{ selected: queue === id }}
          >
            <Text style={[s.chipText, queue === id && s.chipTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {error ? <Text style={s.error}>{error}. Pull down to retry.</Text> : null}
      {career ? <Body career={career} content={content} complete={!loading && !error} owner={theirs ? player : undefined} /> : null}
      {loading && career?.matches.length ? <ActivityIndicator color={C.accent} style={s.spinner} /> : null}
      {loading && !career?.matches.length ? <Placeholder card={!career} /> : null}
    </ScrollView>
  );
}

function Placeholder({ card }: { card: boolean }) {
  return (
    <View style={s.placeholder} accessible accessibilityLabel="Loading career">
      {card ? <Skeleton style={s.boneCard} /> : null}
      <View style={s.tiles}>{[0, 1, 2].map((i) => <Skeleton key={i} style={s.boneTile} />)}</View>
      <View style={s.tiles}>{[0, 1].map((i) => <Skeleton key={i} style={s.boneTile} />)}</View>
    </View>
  );
}

const tone = (n: number) => (n > 0 ? C.good : n < 0 ? C.bad : C.text);

const Body = memo(function Body({ career, content, complete, owner }: {
  career: CareerData; content: Content; complete: boolean; /** Whose career it is, unless it's mine. */ owner?: string;
}) {
  const { rank, totals: t, insights: i, matches } = career;
  const [open, setOpen] = useState<CareerMatch | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const { played, session, agents, maps } = useMemo(() => ({
    played: matches.filter((m) => m.result), session: toSession(matches),
    agents: breakdown(matches, 'agentId'), maps: breakdown(matches, 'mapId'),
  }), [matches]);
  const form = useMemo(() => played.flatMap((m) =>
    m.acs === null ? [] : [{ label: content.maps[m.mapId]?.name ?? 'Game', acs: m.acs }]).reverse(), [played, content.maps]);
  return (
    <>
      <RankCard rank={rank} content={content} />
      {rank.history && rank.history.length > 1 ? <RrChart points={rank.history} tiers={content.tiers} /> : null}
      {played.length ? (
        <>
          <View style={s.tiles}>
            <Tile label="K/D" value={fmt(t.kd, 2)} color={tone((t.kd ?? 1) - 1)} sub={`${t.kills} K / ${t.deaths} D`} />
            <Tile label="WIN RATE" value={fmt(t.win, 0, '%')} color={tone((t.win ?? 50) - 50)} sub={`${t.wins} W / ${t.losses} L`} />
            <Tile label="HS%" value={fmt(t.hs, 1, '%')} sub={games(played.length)} />
          </View>
          <Heading>INSIGHTS</Heading>
          {session ? (
            <View style={s.tiles}>
              <Tile
                label="LAST SESSION" value={`${session.wins} W – ${session.losses} L`} color={tone(session.wins - session.losses)}
                sub={[games(session.games), session.rr === null ? '' : `${signed(session.rr, 0)} RR`, `${fmt(session.kd, 2)} K/D`]
                  .filter(Boolean).join(' · ')}
              />
            </View>
          ) : null}
          <View style={s.tiles}>
            <Tile
              label="STREAK" sub={i.streak ? 'in a row' : 'Last game was a draw'}
              value={i.streak ? `${i.streak.count} ${plural(i.streak)}` : '—'}
              color={i.streak ? (i.streak.result === 'win' ? C.good : C.bad) : C.text}
            />
            <Tile
              label="RR · 7 DAYS" value={rank.week.games ? signed(rank.week.rr, 0) : '—'} color={tone(rank.week.rr)}
              sub={games(rank.week.games, 'ranked ')}
            />
          </View>
          <View style={s.tiles}>
            <Tile
              label="BEST MAP" value={i.bestMap ? content.maps[i.bestMap.mapId]?.name ?? 'Unknown' : '—'}
              image={i.bestMap ? content.maps[i.bestMap.mapId]?.image : undefined}
              sub={i.bestMap ? `${i.bestMap.win.toFixed(0)}% · ${i.bestMap.games} games` : 'Not enough games'}
            />
            <Tile
              label="HS% TREND" value={i.hsTrend ? signed(i.hsTrend.delta, 1) : '—'} color={tone(i.hsTrend?.delta ?? 0)}
              sub={i.hsTrend ? `last ${i.hsTrend.games} vs previous ${i.hsTrend.games}` : 'Not enough games'}
            />
          </View>
          {form.length > 1 ? <AcsChart points={form} /> : null}
          <Heading>TOP AGENTS</Heading>
          <Ranking items={agents} of="agents" content={content} />
          <Heading>TOP MAPS</Heading>
          <Ranking items={maps} of="maps" content={content} />
        </>
      ) : null}
      {matches.length ? <Heading>RECENT MATCHES</Heading> : null}
      {matches.map((m) => <Row key={m.id} m={m} when={ago(m.startedAt)} content={content} onOpen={setOpen} />)}
      {complete && !matches.length ? <Text style={s.note}>No recent matches in this mode</Text> : null}
      {matches.length > played.length ? <Text style={s.note}>Deathmatch isn’t counted in the stats above</Text> : null}
      <MatchSheet match={open} content={content} onClose={close} owner={owner} />
    </>
  );
});

const games = (n: number, kind = '') => `${n} ${kind}${n === 1 ? 'game' : 'games'}`;
const plural = ({ result, count }: { result: 'win' | 'loss'; count: number }) =>
  result === 'win' ? (count === 1 ? 'win' : 'wins') : count === 1 ? 'loss' : 'losses';

const RankCard = memo(function RankCard({ rank, content }: { rank: Rank; content: Content }) {
  const tier = content.tiers[rank.tier ?? 0];
  const peak = rank.peak ? content.tiers[rank.peak]?.name : null;
  const rr = rank.tier ? rank.rr : null;
  // The card takes the rank's official color.
  const color = rank.tier ? tier?.color ?? C.dim : C.dim;
  return (
    <View style={[s.rank, { borderColor: color }]}>
      <View style={[s.tint, { backgroundColor: color }]} />
      {tier?.icon ? <Image source={{ uri: tier.icon }} style={s.rankIcon} resizeMode="contain" /> : <View style={s.rankIcon} />}
      <View style={s.fill}>
        <Text style={s.label}>CURRENT RATING</Text>
        <Text style={s.tier}>{(tier?.name ?? 'Unranked').toUpperCase()}</Text>
        <View style={s.rrLine}>
          {rr !== null ? <Text style={[s.rr, { color }]}>{rr} RR</Text> : null}
          {peak ? <Text style={s.sub}>Peak {peak}</Text> : null}
        </View>
        {rr !== null ? (
          <View style={s.track}><View style={[s.bar, { width: `${Math.max(0, Math.min(100, rr))}%`, backgroundColor: color }]} /></View>
        ) : null}
      </View>
    </View>
  );
});

type TileProps = { label: string; value: string; sub: string; color?: string; image?: string };

const Tile = memo(function Tile({ label, value, sub, color = C.text, image }: TileProps) {
  return (
    <View style={s.tile} accessible accessibilityLabel={`${label}: ${value}, ${sub}`}>
      {image ? <><Image source={{ uri: image }} style={s.tileImage} resizeMode="cover" /><View style={s.shade} /></> : null}
      <Text style={s.label} numberOfLines={1}>{label}</Text>
      <Text style={[s.value, { color }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={s.sub} numberOfLines={1} adjustsFontSizeToFit>{sub}</Text>
    </View>
  );
});

function Heading({ children }: { children: string }) {
  return <View style={s.heading}><View style={s.tick} /><Text style={s.headingText}>{children}</Text></View>;
}

const Ranking = memo(function Ranking({ items, of, content }: { items: Breakdown[]; of: 'agents' | 'maps'; content: Content }) {
  return (
    <View style={s.ranking}>
      {items.map((x) => {
        const name = content[of][x.id]?.name ?? 'Unknown';
        const image = of === 'agents' ? content.agents[x.id]?.icon : content.maps[x.id]?.image;
        return (
          <View
            key={x.id} style={s.rankingRow} accessible
            accessibilityLabel={`${name}: ${games(x.games)}, K/D ${fmt(x.kd, 2)}, win rate ${fmt(x.win, 0, '%')}`}
          >
            {image ? <Image source={{ uri: image }} style={s.icon} /> : <View style={s.icon} />}
            <View style={s.fill}>
              <View style={s.rankingText}>
                <Text style={[s.map, s.fill]} numberOfLines={1}>{name}</Text>
                <Text style={s.sub}>{games(x.games)} · {fmt(x.kd, 2)} K/D</Text>
                <Text style={s.percent}>{fmt(x.win, 0, '%')}</Text>
              </View>
              <View style={s.track}><View style={[s.bar, { width: `${x.win}%`, backgroundColor: x.win >= 50 ? C.good : C.bad }]} /></View>
            </View>
          </View>
        );
      })}
      <Text style={s.sub}>Bars show win rate</Text>
    </View>
  );
});

const RESULTS = { win: 'Win', loss: 'Loss', draw: 'Draw' };

const Row = memo(function Row({ m, when, content, onOpen }: { m: CareerMatch; when: string; content: Content; onOpen: (m: CareerMatch) => void }) {
  const icon = content.agents[m.agentId]?.icon;
  const color = m.result === 'win' ? C.good : m.result === 'loss' ? C.bad : C.dim;
  return (
    <Pressable
      onPress={() => onOpen(m)} style={({ pressed }) => [s.row, pressed && s.pressed]}
      accessibilityRole="button" accessibilityHint="Shows the scoreboard"
    >
      <View style={[s.edge, { backgroundColor: color }]} />
      {icon ? <Image source={{ uri: icon }} style={s.icon} /> : <View style={s.icon} />}
      <View style={s.fill}>
        <Text style={s.map} numberOfLines={1}>{content.maps[m.mapId]?.name ?? 'Unknown map'}</Text>
        <Text style={s.sub} numberOfLines={1}>{[QUEUES[m.queue] ?? m.queue, when].filter(Boolean).join(' · ')}</Text>
      </View>
      <View style={s.right}>
        <Text style={s.kda}>{m.kills}/{m.deaths}/{m.assists}</Text>
        <Text style={s.sub}>{fmt(m.acs, 0)} ACS</Text>
      </View>
      <View style={s.result}>
        <Text style={[s.score, { color }]}>{m.result ? `${RESULTS[m.result]} ${m.score}` : '—'}</Text>
        {m.rr !== null ? <Text style={s.sub}>{signed(m.rr, 0)} RR</Text> : null}
      </View>
      <Text style={s.chevron}>›</Text>
    </Pressable>
  );
});

const card = { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line };
const s = StyleSheet.create({
  page: { padding: 14, paddingTop: 6, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  player: { flex: 1, color: C.text, fontFamily: F.bold, fontSize: 30 },
  tag: { color: C.dim, fontFamily: F.semi, fontSize: 20 },
  exit: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  done: { color: C.text, fontSize: 15, fontWeight: '600' },
  placeholder: { gap: 12 },
  boneCard: { height: 116, borderRadius: 18 },
  boneTile: { flex: 1, height: 88, borderRadius: 18 },
  fill: { flex: 1 },
  chips: { gap: 8 },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { color: C.dim, fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: C.onAccent },
  rank: { ...card, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18 },
  tint: { ...StyleSheet.absoluteFill, opacity: 0.13 },
  rankIcon: { width: 72, height: 72 },
  tier: { color: C.text, fontFamily: F.bold, fontSize: 32, lineHeight: 36 },
  rrLine: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  rr: { fontFamily: F.bold, fontSize: 21 },
  track: { height: 6, borderRadius: 3, backgroundColor: C.line, marginTop: 8, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { ...card, flex: 1, padding: 13, gap: 2, overflow: 'hidden' },
  tileImage: { ...StyleSheet.absoluteFill, width: '150%', height: '150%' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(12,12,12,0.66)' },
  label: { color: C.text, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  value: { fontFamily: F.bold, fontSize: 28, lineHeight: 32 },
  sub: { color: C.dim, fontSize: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  tick: { width: 4, height: 16, borderRadius: 2, backgroundColor: C.accent },
  headingText: { color: C.text, fontFamily: F.bold, fontSize: 19 },
  ranking: { ...card, padding: 14, gap: 14 },
  rankingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rankingText: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  percent: { color: C.text, fontFamily: F.bold, fontSize: 19, width: 44, textAlign: 'right' },
  row: { ...card, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, paddingLeft: 14, overflow: 'hidden' },
  pressed: { opacity: 0.7 },
  chevron: { color: C.dim, fontSize: 20 },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  icon: { width: 36, height: 36, borderRadius: 8, backgroundColor: C.line },
  map: { color: C.text, fontSize: 15, fontWeight: '600' },
  right: { alignItems: 'flex-end' },
  kda: { color: C.text, fontFamily: F.semi, fontSize: 19 },
  result: { width: 80, alignItems: 'flex-end' },
  score: { fontFamily: F.bold, fontSize: 18 },
  note: { color: C.dim, fontSize: 12, textAlign: 'center' },
  error: { color: C.text, backgroundColor: C.errorBg, padding: 10, borderRadius: 8, textAlign: 'center' },
  spinner: { marginVertical: 16 },
});
