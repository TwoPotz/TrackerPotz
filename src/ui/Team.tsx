import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Content } from '../riot/content';
import type { LiveMatch, Teammate } from '../riot/live';
import { RECENT_MATCHES, type Stats } from '../riot/stats';
import { C } from './theme';

export type StatsState = Record<string, Stats | 'error' | undefined>;

const QUEUES: Record<string, string> = {
  competitive: 'Competitivo', unrated: 'No competitivo', swiftplay: 'Partida rápida',
  spikerush: 'Fiebre de la Spike', deathmatch: 'Deathmatch', hurm: 'Team Deathmatch', ggteam: 'Escalada',
};
const fmt = (n: number | null, digits: number, suffix = '') => (n === null ? '—' : n.toFixed(digits) + suffix);

export function Team({ match, stats, content }: { match: LiveMatch; stats: StatsState; content: Content }) {
  const where = [content.maps[match.mapId], QUEUES[match.queue] ?? match.queue].filter(Boolean).join(' · ');
  return (
    <ScrollView contentContainerStyle={s.list}>
      <Text style={s.phase}>{match.phase === 'pregame' ? 'Selección de agente' : 'En partida'}</Text>
      <Text style={s.where}>{where}</Text>
      {match.team.map((p) => <Row key={p.puuid} p={p} stats={stats[p.puuid]} content={content} />)}
      <Text style={s.note}>Stats de las últimas {RECENT_MATCHES} competitivas.</Text>
    </ScrollView>
  );
}

function Row({ p, stats, content }: { p: Teammate; stats: StatsState[string]; content: Content }) {
  const agent = content.agents[p.agentId];
  const [name, tag] = (p.name ?? '').split('#');
  const loaded = stats && stats !== 'error' ? stats : null;
  const tier = loaded ? content.tiers[loaded.tier ?? 0] ?? 'Sin rango' : '';
  return (
    <View style={[s.card, p.isMe && s.mine]}>
      <View style={s.head}>
        {agent?.icon ? <Image source={{ uri: agent.icon }} style={s.icon} /> : <View style={s.icon} />}
        <View style={s.who}>
          <Text style={[s.name, p.hidden && s.dim]} numberOfLines={1}>
            {p.hidden ? 'Oculto' : name || 'Sin nombre'}
            {tag ? <Text style={s.tag}> #{tag}</Text> : null}
          </Text>
          <Text style={s.agent}>{agent?.name ?? 'Eligiendo agente'}</Text>
        </View>
        <Text style={s.tier}>{tier}</Text>
      </View>
      {p.hidden ? null : loaded ? (
        <View style={s.stats}>
          <Stat label="K/D" value={fmt(loaded.kd, 2)} />
          <Stat label="HS" value={fmt(loaded.hs, 0, '%')} />
          <Stat label="Victorias" value={fmt(loaded.win, 0, '%')} />
        </View>
      ) : (
        <Text style={s.pending}>{stats === 'error' ? 'No se pudieron cargar. Reintentando…' : 'Cargando stats…'}</Text>
      )}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.stat} accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={s.value}>{value}</Text>
      <Text style={s.label}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  list: { padding: 16, gap: 10 },
  phase: { color: C.text, fontSize: 26, fontWeight: '700' },
  where: { color: C.dim, fontSize: 15, marginBottom: 6 },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 12, gap: 10, borderWidth: 1, borderColor: C.card },
  mine: { borderColor: C.me },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 40, height: 40, borderRadius: 8, backgroundColor: C.line },
  who: { flex: 1 },
  name: { color: C.text, fontSize: 16, fontWeight: '600' },
  tag: { color: C.dim, fontWeight: '400', fontSize: 14 },
  dim: { color: C.dim },
  agent: { color: C.dim, fontSize: 13, marginTop: 2 },
  tier: { color: C.text, fontSize: 14, fontWeight: '600' },
  stats: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 },
  stat: { flex: 1, alignItems: 'center' },
  value: { color: C.text, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  label: { color: C.dim, fontSize: 12, marginTop: 1 },
  pending: { color: C.dim, fontSize: 13 },
  note: { color: C.dim, fontSize: 12, textAlign: 'center', marginTop: 4 },
});
