import { Image, ScrollView, StyleSheet, Text, View, type TextProps } from 'react-native';
import type { Content } from '../riot/content';
import type { LiveMatch, Player } from '../riot/live';
import { RECENT_MATCHES, type Stats } from '../riot/stats';
import { C } from './theme';

export type StatsState = Record<string, Stats | 'error' | undefined>;

const QUEUES: Record<string, string> = {
  competitive: 'Competitive', unrated: 'Unrated', swiftplay: 'Swiftplay',
  spikerush: 'Spike Rush', deathmatch: 'Deathmatch', hurm: 'Team Deathmatch', ggteam: 'Escalation',
};
const fmt = (n: number | null, digits: number, suffix = '') => (n === null ? '—' : n.toFixed(digits) + suffix);

/** Diez filas caben sin scroll; solo Deathmatch, con más jugadores, lo necesita. */
const MAX_FIT = 10;

export function Team({ match, stats, content }: { match: LiveMatch; stats: StatsState; content: Content }) {
  const where = [content.maps[match.mapId], QUEUES[match.queue] ?? match.queue].filter(Boolean).join(' · ');
  const fits = match.players.length <= MAX_FIT;
  const side = (enemy: boolean) => {
    const players = match.players.filter((p) => p.enemy === enemy);
    if (!players.length) return null;
    return (
      <>
        <View style={s.sideHead}>
          <T style={[s.side, enemy && s.enemy]}>{enemy ? 'Enemy team' : 'Your team'}</T>
          {['K/D', 'HS', 'Win'].map((l) => <T key={l} style={s.label}>{l}</T>)}
        </View>
        {players.map((p) => <Row key={p.puuid} p={p} stats={stats[p.puuid]} content={content} />)}
      </>
    );
  };
  const body = (
    <>
      <View style={s.title}>
        <T style={s.phase}>{match.phase === 'pregame' ? 'Agent select' : 'In game'}</T>
        <T style={s.where} numberOfLines={1}>{where}</T>
      </View>
      {side(false)}
      {side(true)}
      <T style={s.note}>Stats from the last {RECENT_MATCHES} competitive matches</T>
    </>
  );
  return fits
    ? <View style={[s.list, s.fit]}>{body}</View>
    : <ScrollView contentContainerStyle={s.list}>{body}</ScrollView>;
}

/** Limita el tamaño de texto del sistema para que las diez filas sigan cabiendo. */
function T(props: TextProps) {
  return <Text maxFontSizeMultiplier={1.15} {...props} />;
}

function Row({ p, stats, content }: { p: Player; stats: StatsState[string]; content: Content }) {
  const agent = content.agents[p.agentId];
  const [name, tag] = (p.name ?? '').split('#');
  const loaded = stats && stats !== 'error' ? stats : null;
  const tier = loaded ? content.tiers[loaded.tier ?? 0] ?? 'Unranked' : null;
  return (
    <View style={[s.row, p.isMe && s.mine]}>
      {agent?.icon ? <Image source={{ uri: agent.icon }} style={s.icon} /> : <View style={s.icon} />}
      <View style={s.who}>
        <T style={[s.name, p.hidden && s.dim]} numberOfLines={1}>
          {p.hidden ? 'Hidden' : name || 'Unknown'}
          {tag ? <Text style={s.tag}> #{tag}</Text> : null}
        </T>
        <T style={s.agent} numberOfLines={1}>
          {[agent?.name ?? 'Picking agent', tier].filter(Boolean).join(' · ')}
        </T>
      </View>
      {loaded ? (
        <>
          <Stat label="K/D" value={fmt(loaded.kd, 2)} />
          <Stat label="HS" value={fmt(loaded.hs, 0, '%')} />
          <Stat label="Win" value={fmt(loaded.win, 0, '%')} />
        </>
      ) : (
        <T style={s.pending}>{stats === 'error' ? 'Retrying…' : 'Loading…'}</T>
      )}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <T style={s.value} accessibilityLabel={`${label} ${value}`}>{value}</T>;
}

const COL = 46;
const s = StyleSheet.create({
  list: { paddingHorizontal: 12, paddingBottom: 4, gap: 4 },
  fit: { flex: 1 },
  title: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  phase: { color: C.text, fontSize: 20, fontWeight: '700' },
  where: { color: C.dim, fontSize: 14, flex: 1 },
  sideHead: { flexDirection: 'row', alignItems: 'flex-end', paddingRight: 8, marginTop: 4 },
  side: { color: C.me, fontSize: 14, fontWeight: '700', flex: 1 },
  enemy: { color: C.accent },
  label: { color: C.dim, fontSize: 12, width: COL, textAlign: 'center' },
  row: {
    flexGrow: 1, flexShrink: 1, flexBasis: 44, minHeight: 40, maxHeight: 64, flexDirection: 'row', alignItems: 'center',
    gap: 8, paddingHorizontal: 7, backgroundColor: C.card, borderRadius: 8, borderWidth: 1, borderColor: C.card,
  },
  mine: { borderColor: C.me },
  icon: { width: 36, height: 36, borderRadius: 6, backgroundColor: C.line },
  who: { flex: 1 },
  name: { color: C.text, fontSize: 15, fontWeight: '600' },
  tag: { color: C.dim, fontWeight: '400', fontSize: 12 },
  dim: { color: C.dim },
  agent: { color: C.dim, fontSize: 12 },
  value: {
    color: C.text, fontSize: 15, fontWeight: '700', width: COL, textAlign: 'center',
    fontVariant: ['tabular-nums'], marginLeft: -8,
  },
  pending: { color: C.dim, fontSize: 12, width: COL * 3, textAlign: 'center' },
  note: { color: C.dim, fontSize: 11, textAlign: 'center' },
});
