import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { RiotApi } from '../riot/api';
import { fetchCareer, type Career as CareerData, type CareerMatch, type CareerQueue, type Rank } from '../riot/career';
import type { Content } from '../riot/content';
import { HttpError } from '../riot/http';
import type { StatsLoader } from '../riot/stats';
import { AcsChart } from './AcsChart';
import { ago, fmt, QUEUES, signed } from './format';
import { C } from './theme';

type Props = {
  api: RiotApi; loader: StatsLoader; me: string; content: Content; active: boolean; onExpired: () => void;
};

/** Se actualiza al abrir la pestaña o cambiar de modo; las partidas ya vistas salen de la caché. */
export function Career({ api, loader, me, content, active, onExpired }: Props) {
  const [queue, setQueue] = useState<CareerQueue>('competitive');
  const [byQueue, setByQueue] = useState<Partial<Record<CareerQueue, CareerData>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cada carga invalida a la anterior, para que un modo no pise los datos de otro.
  const run = useRef(0);
  const { preAscendantSeasons } = content;

  const load = useCallback(async () => {
    const id = ++run.current;
    const current = () => run.current === id;
    setLoading(true);
    setError(null);
    try {
      let latest: CareerData | null = null;
      await fetchCareer(api, loader, me, queue, preAscendantSeasons, (next) => {
        if (!current()) return false;
        latest = next;
        // Al refrescar, la lista visible no se encoge mientras se vuelve a llenar.
        setByQueue((all) => {
          const prev = all[queue];
          return prev && next.matches.length < prev.matches.length ? all : { ...all, [queue]: next };
        });
        return true;
      });
      if (current() && latest) setByQueue((all) => ({ ...all, [queue]: latest! }));
    } catch (e) {
      if (!current()) return;
      if (e instanceof HttpError && e.expired) return onExpired();
      setError(e instanceof HttpError ? e.message : 'Can’t reach Riot');
    } finally {
      if (current()) setLoading(false);
    }
  }, [api, loader, me, queue, preAscendantSeasons, onExpired]);

  useEffect(() => {
    if (active) load();
    return () => { run.current++; };
  }, [active, load]);

  return (
    <CareerView
      career={byQueue[queue] ?? null} content={content} queue={queue} onQueue={setQueue}
      loading={loading} error={error} onRefresh={load}
    />
  );
}

const FILTERS: [CareerQueue, string][] = [
  ['competitive', 'Competitive'], ['unrated', 'Unrated'], ['swiftplay', 'Swiftplay'], ['all', 'All'],
];

type ViewProps = {
  career: CareerData | null; content: Content; queue: CareerQueue; onQueue: (q: CareerQueue) => void;
  loading?: boolean; error?: string | null; onRefresh?: () => void;
};

export function CareerView({ career, content, queue, onQueue, loading = false, error, onRefresh }: ViewProps) {
  return (
    <ScrollView
      contentContainerStyle={s.page}
      refreshControl={onRefresh ? <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={C.dim} /> : undefined}
    >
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
      {career ? <Body career={career} content={content} loading={loading} /> : null}
      {loading ? <ActivityIndicator color={C.accent} style={s.spinner} /> : null}
    </ScrollView>
  );
}

function Body({ career, content, loading }: { career: CareerData; content: Content; loading: boolean }) {
  const { rank, totals: t, insights: i, matches } = career;
  const played = matches.filter((m) => m.result);
  const form = played.flatMap((m) =>
    m.acs === null ? [] : [{ label: content.maps[m.mapId] ?? 'Game', acs: m.acs }]).reverse();
  const tone = (n: number) => (n > 0 ? C.good : n < 0 ? C.bad : C.text);
  return (
    <>
      <RankCard rank={rank} content={content} />
      {played.length ? (
        <>
          <View style={s.tiles}>
            <Tile label="K/D" value={fmt(t.kd, 2)} color={tone((t.kd ?? 1) - 1)} sub={`${t.kills} K / ${t.deaths} D`} />
            <Tile label="WIN RATE" value={fmt(t.win, 0, '%')} color={tone((t.win ?? 50) - 50)} sub={`${t.wins} W / ${t.losses} L`} />
            <Tile label="HS%" value={fmt(t.hs, 1, '%')} sub={games(played.length)} />
          </View>
          <Heading>INSIGHTS</Heading>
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
              label="BEST MAP" value={i.bestMap ? content.maps[i.bestMap.mapId] ?? 'Unknown' : '—'}
              sub={i.bestMap ? `${i.bestMap.win.toFixed(0)}% · ${i.bestMap.games} games` : 'Not enough games'}
            />
            <Tile
              label="HS% TREND" value={i.hsTrend ? signed(i.hsTrend.delta, 1) : '—'} color={tone(i.hsTrend?.delta ?? 0)}
              sub={i.hsTrend ? `last ${i.hsTrend.games} vs previous ${i.hsTrend.games}` : 'Not enough games'}
            />
          </View>
          {form.length > 1 ? <AcsChart points={form} /> : null}
        </>
      ) : null}
      {matches.length ? <Heading>RECENT MATCHES</Heading> : null}
      {matches.map((m) => <Row key={m.id} m={m} content={content} />)}
      {!loading && !matches.length ? <Text style={s.note}>No recent matches in this mode</Text> : null}
      {matches.length > played.length ? <Text style={s.note}>Deathmatch isn’t counted in the stats above</Text> : null}
    </>
  );
}

const games = (n: number, kind = '') => `${n} ${kind}${n === 1 ? 'game' : 'games'}`;
const plural = ({ result, count }: { result: 'win' | 'loss'; count: number }) =>
  result === 'win' ? (count === 1 ? 'win' : 'wins') : count === 1 ? 'loss' : 'losses';

function RankCard({ rank, content }: { rank: Rank; content: Content }) {
  const tier = content.tiers[rank.tier ?? 0];
  const peak = rank.peak ? content.tiers[rank.peak]?.name : null;
  const rr = rank.tier ? rank.rr : null;
  return (
    <View style={s.rank}>
      {tier?.icon ? <Image source={{ uri: tier.icon }} style={s.rankIcon} resizeMode="contain" /> : <View style={s.rankIcon} />}
      <View style={s.fill}>
        <Text style={s.label}>CURRENT RATING</Text>
        <Text style={s.tier}>{(tier?.name ?? 'Unranked').toUpperCase()}</Text>
        <View style={s.rrLine}>
          {rr !== null ? <Text style={s.rr}>{rr} RR</Text> : null}
          {peak ? <Text style={s.sub}>Peak {peak}</Text> : null}
        </View>
        {rr !== null ? (
          <View style={s.track}><View style={[s.bar, { width: `${Math.max(0, Math.min(100, rr))}%` }]} /></View>
        ) : null}
      </View>
    </View>
  );
}

function Tile({ label, value, sub, color = C.text }: { label: string; value: string; sub: string; color?: string }) {
  return (
    <View style={s.tile} accessible accessibilityLabel={`${label}: ${value}, ${sub}`}>
      <Text style={s.label} numberOfLines={1}>{label}</Text>
      <Text style={[s.value, { color }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={s.sub} numberOfLines={1} adjustsFontSizeToFit>{sub}</Text>
    </View>
  );
}

function Heading({ children }: { children: string }) {
  return <View style={s.heading}><View style={s.tick} /><Text style={s.headingText}>{children}</Text></View>;
}

const RESULTS = { win: 'Win', loss: 'Loss', draw: 'Draw' };

function Row({ m, content }: { m: CareerMatch; content: Content }) {
  const icon = content.agents[m.agentId]?.icon;
  const color = m.result === 'win' ? C.good : m.result === 'loss' ? C.bad : C.dim;
  return (
    <View style={s.row}>
      {icon ? <Image source={{ uri: icon }} style={s.icon} /> : <View style={s.icon} />}
      <View style={s.fill}>
        <Text style={s.map} numberOfLines={1}>{content.maps[m.mapId] ?? 'Unknown map'}</Text>
        <Text style={s.sub} numberOfLines={1}>{[QUEUES[m.queue] ?? m.queue, ago(m.startedAt)].filter(Boolean).join(' · ')}</Text>
      </View>
      <View style={s.right}>
        <Text style={s.kda}>{m.kills}/{m.deaths}/{m.assists}</Text>
        <Text style={s.sub}>{fmt(m.acs, 0)} ACS</Text>
      </View>
      <View style={s.result}>
        <Text style={[s.score, { color }]}>{m.result ? `${RESULTS[m.result]} ${m.score}` : '—'}</Text>
        {m.rr !== null ? <Text style={s.sub}>{signed(m.rr, 0)} RR</Text> : null}
      </View>
    </View>
  );
}

const card = { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line };
const s = StyleSheet.create({
  page: { padding: 14, gap: 12 },
  fill: { flex: 1 },
  chips: { gap: 8 },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { color: C.dim, fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: C.onAccent },
  rank: { ...card, backgroundColor: C.goodCard, borderColor: C.good, flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18 },
  rankIcon: { width: 72, height: 72 },
  tier: { color: C.text, fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  rrLine: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 6 },
  rr: { color: C.good, fontSize: 17, fontWeight: '700' },
  track: { height: 6, borderRadius: 3, backgroundColor: C.line, marginTop: 8, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3, backgroundColor: C.good },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { ...card, flex: 1, padding: 13, gap: 4 },
  label: { color: C.text, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  value: { fontSize: 21, fontWeight: '700', fontVariant: ['tabular-nums'] },
  sub: { color: C.dim, fontSize: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  tick: { width: 4, height: 16, borderRadius: 2, backgroundColor: C.accent },
  headingText: { color: C.text, fontSize: 14, fontWeight: '700', letterSpacing: 1.5 },
  row: { ...card, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 },
  icon: { width: 36, height: 36, borderRadius: 8, backgroundColor: C.line },
  map: { color: C.text, fontSize: 15, fontWeight: '600' },
  right: { alignItems: 'flex-end' },
  kda: { color: C.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  result: { width: 86, alignItems: 'flex-end' },
  score: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { color: C.dim, fontSize: 12, textAlign: 'center' },
  error: { color: C.text, backgroundColor: C.errorBg, padding: 10, borderRadius: 8, textAlign: 'center' },
  spinner: { marginVertical: 16 },
});
