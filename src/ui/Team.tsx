import { Image, ScrollView, StyleSheet, Text, View, type TextProps } from 'react-native';
import type { Content } from '../riot/content';
import type { LiveMatch, Player } from '../riot/live';
import type { Parties } from '../riot/parties';
import { RECENT_MATCHES, type Stats } from '../riot/stats';
import { fmt, QUEUES } from './format';
import { Skeleton } from './motion';
import { PartyBadge } from './PartyBadge';
import { C, F } from './theme';

export type StatsState = Record<string, Stats | 'error' | undefined>;

/** Ten rows fit without scrolling; only Deathmatch, with more players, needs it. */
const MAX_FIT = 10;

type Props = { match: LiveMatch; stats: StatsState; parties: Parties; content: Content };

export function Team({ match, stats, parties, content }: Props) {
  const side = (enemy: boolean) => {
    const players = match.players.filter((p) => p.enemy === enemy);
    if (!players.length) return null;
    return (
      <>
        <View style={s.sideHead}>
          <T style={[s.side, enemy && s.enemy]}>{enemy ? 'ENEMY TEAM' : 'YOUR TEAM'}</T>
          {['K/D', 'HS', 'WIN'].map((l) => <T key={l} style={s.label}>{l}</T>)}
        </View>
        {players.map((p) => <Row key={p.puuid} p={p} stats={stats[p.puuid]} party={parties[p.puuid]} content={content} />)}
      </>
    );
  };
  const body = (
    <>
      <MatchHeader match={match} stats={stats} content={content} />
      {side(false)}
      {side(true)}
      <T style={s.note} numberOfLines={1}>
        Last {RECENT_MATCHES} competitive matches
        {Object.keys(parties).length ? ' · Same number: likely queued together' : null}
      </T>
    </>
  );
  return match.players.length <= MAX_FIT
    ? <View style={[s.list, s.fit]}>{body}</View>
    : <ScrollView contentContainerStyle={s.list}>{body}</ScrollView>;
}

function MatchHeader({ match, stats, content }: { match: LiveMatch; stats: StatsState; content: Content }) {
  const map = content.maps[match.mapId];
  const average = (enemy: boolean) => {
    const kds = match.players.flatMap((p) => {
      const r = stats[p.puuid];
      return p.enemy === enemy && r && r !== 'error' && r.kd !== null ? [r.kd] : [];
    });
    return kds.length ? kds.reduce((a, b) => a + b, 0) / kds.length : null;
  };
  const ours = average(false);
  const theirs = average(true);
  return (
    <View style={s.header}>
      {map?.image ? <Image source={{ uri: map.image }} style={s.mapImage} resizeMode="cover" /> : null}
      <View style={s.shade} />
      <View style={s.who}>
        <T style={s.map} numberOfLines={1}>{map?.name ?? 'Valorant'}</T>
        <T style={s.phase} numberOfLines={1}>
          {[match.phase === 'pregame' ? 'Agent select' : 'In game', QUEUES[match.queue] ?? match.queue].filter(Boolean).join(' · ')}
        </T>
      </View>
      {ours !== null ? (
        <View accessible accessibilityLabel={`Average K/D: your team ${fmt(ours, 2)}, enemy team ${fmt(theirs, 2)}`}>
          <T style={s.avgLabel}>AVG K/D</T>
          <View style={s.versus}>
            <T style={[s.avg, { color: C.good }]}>{fmt(ours, 2)}</T>
            {theirs !== null ? (
              <><T style={s.vs}>vs</T><T style={[s.avg, { color: C.bad }]}>{fmt(theirs, 2)}</T></>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Caps system text scaling so the ten rows still fit. */
function T(props: TextProps) {
  return <Text maxFontSizeMultiplier={1.15} {...props} />;
}

const kdColor = (kd: number | null) =>
  kd === null ? C.dim : kd >= 1.1 ? C.good : kd < 0.9 ? C.bad : C.text;

type RowProps = { p: Player; stats: StatsState[string]; party?: number; content: Content };

function Row({ p, stats, party, content }: RowProps) {
  const agent = content.agents[p.agentId];
  const [name, tag] = (p.name ?? '').split('#');
  const loaded = stats && stats !== 'error' ? stats : null;
  const tier = loaded ? content.tiers[loaded.tier ?? 0] : null;
  return (
    <View style={[s.row, p.isMe && s.mine]}>
      <View style={[s.edge, { backgroundColor: p.enemy ? C.bad : C.good }]} />
      {agent?.icon ? <Image source={{ uri: agent.icon }} style={s.icon} /> : <View style={s.icon} />}
      <View style={s.who}>
        <View style={s.nameLine}>
          <T style={[s.name, p.hidden && s.dim]} numberOfLines={1}>
            {p.hidden ? 'Hidden' : name || 'Unknown'}
            {tag ? <Text style={s.tag}> #{tag}</Text> : null}
          </T>
          <PartyBadge party={party} />
        </View>
        <T style={s.agent} numberOfLines={1}>
          {[agent?.name ?? 'Picking agent', loaded ? tier?.name ?? 'Unranked' : null].filter(Boolean).join(' · ')}
        </T>
      </View>
      {tier?.icon ? <Image source={{ uri: tier.icon }} style={s.tier} resizeMode="contain" /> : <View style={s.tier} />}
      {loaded ? (
        <View style={s.stats}>
          <Stat label="K/D" value={fmt(loaded.kd, 2)} color={kdColor(loaded.kd)} />
          <Stat label="HS" value={fmt(loaded.hs, 0, '%')} />
          <Stat label="Win" value={fmt(loaded.win, 0, '%')} />
        </View>
      ) : stats === 'error' ? (
        <T style={s.retry}>Retrying…</T>
      ) : (
        <View style={s.stats} accessible accessibilityLabel="Loading stats">
          {[0, 1, 2].map((i) => <View key={i} style={s.cell}><Skeleton style={s.bone} /></View>)}
        </View>
      )}
    </View>
  );
}

function Stat({ label, value, color = C.text }: { label: string; value: string; color?: string }) {
  return <T style={[s.value, { color }]} accessibilityLabel={`${label} ${value}`}>{value}</T>;
}

const COL = 42;
const s = StyleSheet.create({
  list: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 4, gap: 4 },
  fit: { flex: 1 },
  header: {
    height: 58, borderRadius: 12, overflow: 'hidden', backgroundColor: C.card,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14,
  },
  mapImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(12,12,12,0.62)' },
  map: { color: C.text, fontFamily: F.bold, fontSize: 25, lineHeight: 28 },
  phase: { color: C.text, fontSize: 12, opacity: 0.85 },
  avgLabel: { color: C.text, fontSize: 10, fontWeight: '700', textAlign: 'right', opacity: 0.85 },
  versus: { flexDirection: 'row', alignItems: 'baseline', gap: 6, justifyContent: 'flex-end' },
  avg: { fontFamily: F.bold, fontSize: 22, lineHeight: 26 },
  vs: { color: C.text, fontSize: 12, opacity: 0.85 },
  sideHead: { flexDirection: 'row', alignItems: 'flex-end', paddingRight: 8, marginTop: 2 },
  side: { color: C.good, fontFamily: F.bold, fontSize: 15, flex: 1 },
  enemy: { color: C.bad },
  label: { color: C.dim, fontSize: 11, fontWeight: '600', width: COL, textAlign: 'center' },
  row: {
    flexGrow: 1, flexShrink: 1, flexBasis: 40, minHeight: 38, maxHeight: 60, flexDirection: 'row', alignItems: 'center',
    gap: 8, paddingLeft: 11, paddingRight: 7, backgroundColor: C.card, borderRadius: 9, borderWidth: 1,
    borderColor: C.card, overflow: 'hidden',
  },
  mine: { backgroundColor: C.goodCard, borderColor: C.good },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  icon: { width: 34, height: 34, borderRadius: 7, backgroundColor: C.line },
  who: { flex: 1 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: C.text, fontSize: 15, fontWeight: '600' },
  tag: { color: C.dim, fontWeight: '400', fontSize: 12 },
  dim: { color: C.dim },
  agent: { color: C.dim, fontSize: 12 },
  tier: { width: 24, height: 24 },
  stats: { flexDirection: 'row' },
  cell: { width: COL, alignItems: 'center' },
  bone: { width: 28, height: 12 },
  value: { fontFamily: F.semi, fontSize: 19, width: COL, textAlign: 'center' },
  retry: { color: C.dim, fontSize: 12, width: COL * 3, textAlign: 'center' },
  note: { color: C.dim, fontSize: 11, textAlign: 'center' },
});
