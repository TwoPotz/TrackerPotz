import { memo } from 'react';
import { Image, ScrollView, StyleSheet, Text, View, type TextProps } from 'react-native';
import type { Content } from '../riot/content';
import type { LiveMatch, Player } from '../riot/live';
import type { Parties } from '../riot/parties';
import { fmt, matchLine, rowsNote } from './format';
import { LevelBadge } from './LevelBadge';
import { Skeleton } from './motion';
import { PartyBadge } from './PartyBadge';
import { PlayerRow } from './PlayerSheet';
import { rowLabel, samePlayer, shownRr, shownStreak, teamAverage, type StatsState } from './teamStats';
import { C, F } from './theme';

export type { StatsState } from './teamStats';

/** Ten rows fit without scrolling; only Deathmatch, with more players, needs it. */
const MAX_FIT = 10;

type Props = { match: LiveMatch; stats: StatsState; parties: Parties; content: Content; onOpen?: (p: Player) => void };

/** Stats arrive one player at a time: only that player's row, and the header if an average moved, render again. */
export const Team = memo(function Team({ match, stats, parties, content, onOpen }: Props) {
  const side = (enemy: boolean) => {
    const players = match.players.filter((p) => p.enemy === enemy);
    if (!players.length) return null;
    return (
      <>
        <SideHead enemy={enemy} />
        {players.map((p) => <Row key={p.puuid} p={p} stats={stats[p.puuid]} party={parties[p.puuid]} content={content} onOpen={onOpen} />)}
      </>
    );
  };
  const ours = teamAverage(match.players, stats, false);
  const theirs = teamAverage(match.players, stats, true);
  const body = (
    <>
      <MatchHeader
        mapId={match.mapId} queue={match.queue} server={match.server} content={content}
        ourKd={ours.kd === null ? null : fmt(ours.kd, 2)} ourTier={ours.tier}
        theirKd={theirs.kd === null ? null : fmt(theirs.kd, 2)} theirTier={theirs.tier}
      />
      {side(false)}
      {side(true)}
      <T style={s.note} numberOfLines={1}>
        {rowsNote(Object.keys(parties).length > 0)}
      </T>
    </>
  );
  return match.players.length <= MAX_FIT
    ? <View style={[s.list, s.fit]}>{body}</View>
    : <ScrollView contentContainerStyle={s.list}>{body}</ScrollView>;
});

const SideHead = memo(function SideHead({ enemy }: { enemy: boolean }) {
  return (
    <View style={s.sideHead}>
      <T style={[s.side, enemy && s.enemy]} accessibilityRole="header">{enemy ? 'ENEMY TEAM' : 'YOUR TEAM'}</T>
      {['K/D', 'HS', 'WIN'].map((l) => (
        // Each row already says what its figures are.
        <T key={l} style={s.label} accessibilityElementsHidden>{l}</T>
      ))}
    </View>
  );
});

type HeaderProps = Pick<LiveMatch, 'mapId' | 'queue' | 'server'> & {
  content: Content; ourKd: string | null; theirKd: string | null; ourTier: number | null; theirTier: number | null;
};

/** The averages come already rounded, so a change too small to see doesn't render it again. */
const MatchHeader = memo(function MatchHeader({ mapId, queue, server, content, ourKd, theirKd, ourTier, theirTier }: HeaderProps) {
  const map = content.maps[mapId];
  const spoken = (team: string, kd: string | null, tier: number | null) => {
    const facts = [kd && `K/D ${kd}`, tier && content.tiers[tier]?.name].filter(Boolean);
    return facts.length ? `${team} ${facts.join(', ')}` : null;
  };
  const averages = [spoken('your team', ourKd, ourTier), spoken('enemy team', theirKd, theirTier)].filter(Boolean);
  return (
    <View style={s.header}>
      {map?.image ? <Image source={{ uri: map.image }} style={s.mapImage} resizeMode="cover" /> : null}
      <View style={s.shade} />
      <View style={s.who} accessible>
        <T style={s.map} numberOfLines={1}>{map?.name ?? 'Valorant'}</T>
        <T style={s.phase} numberOfLines={1}>
          {matchLine({ queue, server }, 'In game')}
        </T>
      </View>
      {averages.length ? (
        <View accessible accessibilityLabel={`Averages: ${averages.join('; ')}`}>
          <T style={s.avgLabel}>AVG RANK · K/D</T>
          <View style={s.versus}>
            <TierIcon tier={ourTier} content={content} />
            <T style={[s.avg, { color: C.good }]}>{ourKd ?? '—'}</T>
            {theirKd !== null || theirTier !== null ? (
              <>
                <T style={s.vs}>vs</T>
                <T style={[s.avg, { color: C.bad }]}>{theirKd ?? '—'}</T>
                <TierIcon tier={theirTier} content={content} />
              </>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
});

function TierIcon({ tier, content }: { tier: number | null; content: Content }) {
  const icon = tier ? content.tiers[tier]?.icon : null;
  return icon ? <Image source={{ uri: icon }} style={s.avgTier} resizeMode="contain" /> : null;
}

/** Caps system text scaling so the ten rows still fit. */
function T(props: TextProps) {
  return <Text maxFontSizeMultiplier={1.15} {...props} />;
}

const kdColor = (kd: number | null) =>
  kd === null ? C.dim : kd >= 1.1 ? C.good : kd < 0.9 ? C.bad : C.text;

type RowProps = { p: Player; stats: StatsState[string]; party?: number; content: Content; onOpen?: (p: Player) => void };

const Row = memo(function Row({ p, stats, party, content, onOpen }: RowProps) {
  const agent = content.agents[p.agentId];
  const [name, tag] = (p.name ?? '').split('#');
  const loaded = stats && stats !== 'error' ? stats : null;
  const loading = !loaded || loaded.loading === true;
  // Until the rank arrives, a missing one doesn't mean unranked.
  const tier = loaded && !(loading && loaded.tier === null) ? content.tiers[loaded.tier ?? 0] : null;
  const rank = loaded && !(loading && loaded.tier === null) ? tier?.name ?? 'Unranked' : null;
  const streak = shownStreak(p, loaded?.streak);
  const rr = shownRr(p, stats);
  return (
    <PlayerRow p={p} onOpen={onOpen} style={[s.row, p.isMe && s.mine]} accessibilityLabel={rowLabel(p, stats, agent?.name ?? 'Picking agent', rank, party)}>
      <View style={[s.edge, { backgroundColor: p.enemy ? C.bad : C.good }]} />
      <View style={s.icon}>
        {agent?.icon ? <Image source={{ uri: agent.icon }} style={s.portrait} /> : null}
        <LevelBadge level={p.level} />
      </View>
      <View style={s.who}>
        <View style={s.nameLine}>
          <T style={[s.name, p.hidden && s.dim]} numberOfLines={1}>
            {p.hidden ? 'Hidden' : name || 'Unknown'}
            {tag ? <Text style={s.tag}> #{tag}</Text> : null}
          </T>
          <PartyBadge party={party} />
        </View>
        <View style={s.nameLine}>
          <T style={s.agent} numberOfLines={1}>{[agent?.name ?? 'Picking', rank].filter(Boolean).join(' · ')}</T>
          {streak ? (
            <T style={[s.streak, { color: streak.won ? C.good : C.bad }]}>{streak.count}{streak.won ? 'W' : 'L'}</T>
          ) : null}
        </View>
      </View>
      <View style={s.rank}>
        {tier?.icon ? <Image source={{ uri: tier.icon }} style={s.tier} resizeMode="contain" /> : null}
        {rr !== null ? <Text allowFontScaling={false} numberOfLines={1} style={s.rr}>{rr} RR</Text> : null}
      </View>
      {stats === 'error' ? (
        <T style={s.retry}>Retrying…</T>
      ) : (
        <View style={s.stats}>
          <Stat value={loaded?.kd} digits={2} loading={loading} color={kdColor(loaded?.kd ?? null)} />
          <Stat value={loaded?.hs} suffix="%" loading={loading} />
          <Stat value={loaded?.win} suffix="%" loading={loading} />
        </View>
      )}
    </PlayerRow>
  );
}, (a, b) => a.onOpen === b.onOpen && a.stats === b.stats && a.party === b.party && a.content === b.content && samePlayer(a.p, b.p));

type StatProps = { value?: number | null; digits?: number; suffix?: string; loading: boolean; color?: string };

function Stat({ value = null, digits = 0, suffix, loading, color = C.text }: StatProps) {
  if (value === null && loading) return <View style={s.cell}><Skeleton style={s.bone} /></View>;
  return <T style={[s.value, { color: value === null ? C.dim : color }]}>{fmt(value, digits, suffix)}</T>;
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
  // Dark enough for the red average to keep a 3:1 contrast on the brightest map.
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(12,12,12,0.75)' },
  map: { color: C.text, fontFamily: F.bold, fontSize: 25, lineHeight: 28 },
  phase: { color: C.text, fontSize: 12, opacity: 0.85 },
  avgLabel: { color: C.text, fontSize: 10, fontWeight: '700', textAlign: 'right', opacity: 0.85 },
  versus: { flexDirection: 'row', alignItems: 'baseline', gap: 6, justifyContent: 'flex-end' },
  avg: { fontFamily: F.bold, fontSize: 22, lineHeight: 26 },
  avgTier: { width: 22, height: 22, alignSelf: 'center' },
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
  icon: { width: 34, height: 34, borderRadius: 7, backgroundColor: C.line, overflow: 'hidden' },
  portrait: { width: '100%', height: '100%' },
  who: { flex: 1 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: C.text, fontSize: 15, fontWeight: '600' },
  tag: { color: C.dim, fontWeight: '400', fontSize: 12 },
  dim: { color: C.dim },
  agent: { flexShrink: 1, color: C.dim, fontSize: 12 },
  streak: { flexShrink: 0, fontFamily: F.bold, fontSize: 13, lineHeight: 15 },
  rank: { width: 38, alignItems: 'center', justifyContent: 'center' },
  tier: { width: 22, height: 22 },
  rr: { color: C.text, fontSize: 10, lineHeight: 12, fontWeight: '600' },
  stats: { flexDirection: 'row' },
  cell: { width: COL, alignItems: 'center', justifyContent: 'center' },
  bone: { width: 28, height: 12 },
  value: { fontFamily: F.semi, fontSize: 19, width: COL, textAlign: 'center' },
  retry: { color: C.dim, fontSize: 12, width: COL * 3, textAlign: 'center' },
  note: { color: C.dim, fontSize: 11, textAlign: 'center' },
});
