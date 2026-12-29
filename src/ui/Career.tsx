import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { RiotApi } from '../riot/api';
import { fetchCareer, type Career as CareerData, type CareerMatch } from '../riot/career';
import type { Content } from '../riot/content';
import { HttpError } from '../riot/http';
import type { StatsLoader } from '../riot/stats';
import { fmt, QUEUES } from './format';
import { C } from './theme';

type Props = {
  api: RiotApi; loader: StatsLoader; me: string; content: Content; active: boolean; onExpired: () => void;
};

/** Se actualiza cada vez que se abre la pestaña; las partidas ya vistas salen de la caché. */
export function Career({ api, loader, me, content, active, onExpired }: Props) {
  const [career, setCareer] = useState<CareerData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      await fetchCareer(api, loader, me, (next) => {
        if (!alive.current) return;
        // Al refrescar, no se encoge la lista visible mientras se vuelve a llenar.
        setCareer((prev) => (prev && next.matches.length < prev.matches.length ? prev : next));
      });
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof HttpError && e.expired) return onExpired();
      setError(e instanceof HttpError ? e.message : 'Can’t reach Riot');
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  }, [api, loader, me, onExpired]);

  useEffect(() => { if (active) load(); }, [active, load]);

  return <CareerView career={career} content={content} loading={loading} error={error} onRefresh={load} />;
}

type ViewProps = {
  career: CareerData | null; content: Content; loading?: boolean; error?: string | null; onRefresh?: () => void;
};

export function CareerView({ career, content, loading = false, error, onRefresh }: ViewProps) {
  const tier = career ? content.tiers[career.tier ?? 0] ?? 'Unranked' : '';
  return (
    <ScrollView
      contentContainerStyle={s.list}
      refreshControl={onRefresh ? <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={C.dim} /> : undefined}
    >
      {error ? <Text style={s.error}>{error}. Pull down to retry.</Text> : null}
      {career ? (
        <>
          <View style={s.rank}>
            <Text style={s.tier}>{tier}</Text>
            {career.tier && career.rr !== null ? <Text style={s.rr}>{career.rr} RR</Text> : null}
          </View>
          <View style={s.summary}>
            <Total label="K/D" value={fmt(career.summary.kd, 2)} />
            <Total label="HS" value={fmt(career.summary.hs, 0, '%')} />
            <Total label="Win" value={fmt(career.summary.win, 0, '%')} />
          </View>
          <Text style={s.heading}>Recent matches</Text>
          {career.matches.map((m) => <Row key={m.id} m={m} content={content} />)}
          {!loading && !career.matches.length ? <Text style={s.note}>No recent matches</Text> : null}
          {career.matches.some((m) => !m.result) ? <Text style={s.note}>Deathmatch isn’t counted in the averages</Text> : null}
        </>
      ) : null}
      {loading ? <ActivityIndicator color={C.accent} style={s.spinner} /> : null}
    </ScrollView>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.total} accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={s.totalValue}>{value}</Text>
      <Text style={s.dim}>{label}</Text>
    </View>
  );
}

const RESULTS = { win: 'Win', loss: 'Loss', draw: 'Draw' };

function Row({ m, content }: { m: CareerMatch; content: Content }) {
  const icon = content.agents[m.agentId]?.icon;
  const color = m.result === 'win' ? C.me : m.result === 'loss' ? C.accent : C.dim;
  const details = [QUEUES[m.queue] ?? m.queue, ago(m.startedAt)].filter(Boolean).join(' · ');
  return (
    <View style={s.row}>
      {icon ? <Image source={{ uri: icon }} style={s.icon} /> : <View style={s.icon} />}
      <View style={s.main}>
        <Text style={s.map} numberOfLines={1}>{content.maps[m.mapId] ?? 'Unknown map'}</Text>
        <Text style={s.dim} numberOfLines={1}>{details}</Text>
      </View>
      <View style={s.right}>
        <Text style={s.kda}>{m.kills}/{m.deaths}/{m.assists}</Text>
        <Text style={s.dim}>HS {fmt(m.hs, 0, '%')}</Text>
      </View>
      <View style={s.result}>
        <Text style={[s.score, { color }]}>{m.result ? `${RESULTS[m.result]} ${m.score}` : '—'}</Text>
        {m.rr !== null ? <Text style={s.dim}>{m.rr > 0 ? '+' : ''}{m.rr} RR</Text> : null}
      </View>
    </View>
  );
}

function ago(ms: number): string {
  if (!ms) return '';
  const min = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (min < 60) return `${min}m ago`;
  return min < 1440 ? `${Math.floor(min / 60)}h ago` : `${Math.floor(min / 1440)}d ago`;
}

const s = StyleSheet.create({
  list: { padding: 12, gap: 6 },
  rank: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  tier: { color: C.text, fontSize: 24, fontWeight: '700' },
  rr: { color: C.dim, fontSize: 16 },
  summary: { flexDirection: 'row', backgroundColor: C.card, borderRadius: 10, paddingVertical: 12, marginTop: 4 },
  total: { flex: 1, alignItems: 'center' },
  totalValue: { color: C.text, fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  heading: { color: C.text, fontSize: 16, fontWeight: '700', marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, backgroundColor: C.card, borderRadius: 8 },
  icon: { width: 36, height: 36, borderRadius: 6, backgroundColor: C.line },
  main: { flex: 1 },
  map: { color: C.text, fontSize: 15, fontWeight: '600' },
  dim: { color: C.dim, fontSize: 12 },
  right: { alignItems: 'flex-end' },
  kda: { color: C.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  result: { width: 88, alignItems: 'flex-end' },
  score: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { color: C.dim, fontSize: 12, textAlign: 'center', marginTop: 4 },
  error: { color: C.text, backgroundColor: '#5a2329', padding: 10, borderRadius: 8, textAlign: 'center' },
  spinner: { marginVertical: 16 },
});
