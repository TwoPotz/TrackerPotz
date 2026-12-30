import { memo, useEffect, useState, type ReactNode } from 'react';
import { Image, StyleSheet, Text, View, type TextProps } from 'react-native';
import type { Content } from '../riot/content';
import type { LiveMatch, Player } from '../riot/live';
import type { Parties } from '../riot/parties';
import { isForeground, onForeground } from './foreground';
import { fmt, matchLine, rowsNote } from './format';
import { LevelBadge } from './LevelBadge';
import { Skeleton } from './motion';
import { PartyBadge } from './PartyBadge';
import { PlayerRow } from './PlayerSheet';
import { shownRr, type StatsState } from './teamStats';
import { C, F } from './theme';

type Props = {
  match: LiveMatch;
  /** Agent select is over and the match is loading. */
  starting?: boolean;
  stats: StatsState;
  parties: Parties;
  content: Content;
  /** Goes below the team. Up to 150 px fit on the smallest screen without scrolling. */
  insights?: ReactNode;
  onOpen?: (p: Player) => void;
};

/** Readable in a couple of seconds: who still has to pick, how good each ally is, and how long is left. */
export function AgentSelect({ match, starting = false, stats, parties, content, insights, onOpen }: Props) {
  const map = content.maps[match.mapId];
  const locked = match.players.filter((p) => p.pick === 'locked').length;
  const pending = !starting && match.players.some((p) => p.isMe && p.pick !== 'locked');
  return (
    <View style={s.page}>
      <View style={s.header}>
        {map?.image ? <Image source={{ uri: map.image }} style={s.mapImage} resizeMode="cover" /> : null}
        <View style={s.shade} />
        <View style={s.fill}>
          <T style={s.map} numberOfLines={1}>{map?.name ?? 'Valorant'}</T>
          <T style={s.sub} numberOfLines={1}>
            {matchLine(match, 'Agent select')}
          </T>
        </View>
        <View style={s.status}>
          {starting ? <T style={s.starting}>Match starting…</T> : (
            <>
              {match.clock ? <Countdown endsAt={match.clock.endsAt} urgent={pending} /> : null}
              <T style={s.sub}>{locked}/{match.players.length} locked</T>
            </>
          )}
        </View>
      </View>

      <View style={s.head}>
        <T style={s.team}>YOUR TEAM</T>
        <T style={[s.label, s.rank]}>RANK</T>
        <T style={s.label}>K/D</T>
        <T style={s.label}>WIN</T>
      </View>
      {match.players.map((p) => (
        <Row key={p.puuid} p={p} stats={stats[p.puuid]} party={parties[p.puuid]} content={content} onOpen={onOpen} />
      ))}
      <T style={s.note} numberOfLines={1}>
        {rowsNote(Object.keys(parties).length > 0)}
      </T>
      {insights ? <View style={s.insights}>{insights}</View> : null}
    </View>
  );
}

/** Runs on the phone's own clock between polls, and re-renders only itself. */
function Countdown({ endsAt, urgent }: { endsAt: number; urgent: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      clearTimeout(timer);
      const t = Date.now();
      setNow(t);
      // Wakes up right when the shown second changes.
      if (endsAt > t && isForeground()) timer = setTimeout(tick, (endsAt - t) % 1000 || 1000);
    };
    tick();
    const unsubscribe = onForeground((foreground) => { if (foreground) tick(); else clearTimeout(timer); });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [endsAt]);
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return (
    <T style={[s.clock, urgent && seconds <= 10 && s.urgent]} accessibilityLabel={`${seconds} seconds left`}>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </T>
  );
}

/** Caps system text scaling so the screen still fits. */
function T(props: TextProps) {
  return <Text maxFontSizeMultiplier={1.15} {...props} />;
}

const kdColor = (kd: number | null) =>
  kd === null ? C.dim : kd >= 1.1 ? C.good : kd < 0.9 ? C.bad : C.text;

type RowProps = { p: Player; stats: StatsState[string]; party?: number; content: Content; onOpen?: (p: Player) => void };

const Row = memo(function Row({ p, stats, party, content, onOpen }: RowProps) {
  const agent = content.agents[p.agentId];
  const loaded = stats && stats !== 'error' ? stats : null;
  // Until the rank arrives, agent select's own does; a missing one doesn't mean unranked yet.
  const ranked = loaded?.tier ?? p.tier ?? (loaded && !loaded.loading ? 0 : null);
  const tier = ranked === null ? null : content.tiers[ranked];
  const rr = shownRr(p, stats);
  const locked = p.pick === 'locked';
  const hovering = p.pick === 'hovering';
  return (
    <PlayerRow p={p} onOpen={onOpen} style={[s.row, p.isMe && s.mine]}>
      <View style={[s.portrait, locked && s.portraitLocked, hovering && s.portraitHovering]}>
        {agent?.icon && (locked || hovering)
          ? <Image source={{ uri: agent.icon }} style={[s.icon, hovering && s.faded]} />
          : <T style={s.unknown}>?</T>}
        <LevelBadge level={p.level} />
      </View>
      <View style={s.fill}>
        <View style={s.nameLine}>
          <T style={[s.name, p.hidden && s.dim]} numberOfLines={1}>
            {p.hidden ? 'Hidden' : p.name?.split('#')[0] || 'Unknown'}
          </T>
          <PartyBadge party={party} />
        </View>
        <T style={[s.pick, locked && s.locked]} numberOfLines={1}>
          {locked ? `Locked ${agent?.name ?? ''}` : hovering ? `Hovering ${agent?.name ?? ''}` : 'Not picked yet'}
        </T>
      </View>
      <View style={s.rank}>
        <View style={s.tierLine}>
          {tier?.icon ? <Image source={{ uri: tier.icon }} style={s.tier} resizeMode="contain" /> : null}
          {rr !== null ? <T style={s.rr}>{rr} RR</T> : null}
        </View>
        <T style={s.tierName} numberOfLines={1}>{tier?.name ?? (ranked === 0 ? 'Unranked' : '')}</T>
      </View>
      {loaded && !(loaded.loading && loaded.kd === null) ? (
        <>
          <T style={[s.value, { color: kdColor(loaded.kd) }]} accessibilityLabel={`K/D ${fmt(loaded.kd, 2)}`}>{fmt(loaded.kd, 2)}</T>
          <T style={s.value} accessibilityLabel={`Win ${fmt(loaded.win, 0, '%')}`}>{fmt(loaded.win, 0, '%')}</T>
        </>
      ) : stats === 'error' ? (
        <T style={s.retry}>Retrying…</T>
      ) : (
        <View style={s.bones} accessible accessibilityLabel="Loading stats">
          <View style={s.cell}><Skeleton style={s.bone} /></View>
          <View style={s.cell}><Skeleton style={s.bone} /></View>
        </View>
      )}
    </PlayerRow>
  );
});

const COL = 42;
const s = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 12, paddingVertical: 4, gap: 5 },
  fill: { flex: 1 },
  header: {
    height: 66, borderRadius: 12, overflow: 'hidden', backgroundColor: C.card,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10,
  },
  mapImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(12,12,12,0.62)' },
  map: { color: C.text, fontFamily: F.bold, fontSize: 27, lineHeight: 30 },
  sub: { color: C.text, fontSize: 13, opacity: 0.9 },
  status: { alignItems: 'flex-end' },
  clock: { color: C.text, fontFamily: F.bold, fontSize: 34, lineHeight: 36, fontVariant: ['tabular-nums'] },
  urgent: { color: C.accent },
  starting: { color: C.text, fontFamily: F.bold, fontSize: 22 },
  head: { flexDirection: 'row', alignItems: 'flex-end', paddingRight: 8 },
  team: { flex: 1, color: C.good, fontFamily: F.bold, fontSize: 15 },
  label: { color: C.dim, fontSize: 11, fontWeight: '600', width: COL, textAlign: 'center' },
  row: {
    flexGrow: 1, flexShrink: 1, flexBasis: 54, minHeight: 46, maxHeight: 72, flexDirection: 'row', alignItems: 'center',
    paddingLeft: 8, paddingRight: 7, backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.card,
  },
  mine: { backgroundColor: C.goodCard, borderColor: C.good },
  portrait: {
    width: 42, height: 42, marginRight: 9, borderRadius: 9, borderWidth: 2, borderColor: C.line, backgroundColor: C.line,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  portraitLocked: { borderColor: C.good },
  portraitHovering: { borderColor: C.dim, borderStyle: 'dashed' },
  icon: { width: 38, height: 38 },
  faded: { opacity: 0.45 },
  unknown: { color: C.dim, fontFamily: F.bold, fontSize: 22 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: C.text, fontSize: 16, fontWeight: '600' },
  dim: { color: C.dim },
  pick: { color: C.dim, fontSize: 12.5 },
  locked: { color: C.good, fontWeight: '600' },
  rank: { width: 66, alignItems: 'center', textAlign: 'center' },
  tier: { width: 24, height: 24 },
  tierLine: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  rr: { color: C.text, fontSize: 11, fontWeight: '600' },
  tierName: { color: C.dim, fontSize: 11 },
  value: { color: C.text, fontFamily: F.semi, fontSize: 20, width: COL, textAlign: 'center' },
  bones: { flexDirection: 'row' },
  cell: { width: COL, alignItems: 'center' },
  bone: { width: 28, height: 12 },
  retry: { color: C.dim, fontSize: 12, width: COL * 2, textAlign: 'center' },
  note: { color: C.dim, fontSize: 11, textAlign: 'center' },
  insights: { flexShrink: 0 },
});
