import { memo, useCallback, useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent, type TextProps } from 'react-native';
import type { CareerMatch } from '../riot/career';
import type { Content } from '../riot/content';
import type { Impact, RoundEnd, ScoreRow, Scoreboard } from '../riot/scoreboard';
import { PartyBadge } from './PartyBadge';
import { ago, fmt, QUEUES, signed } from './format';
import { C, F } from './theme';

type Props = {
  match: CareerMatch | null; content: Content; onClose: () => void;
  /** Whose match it is, unless it's mine. */
  owner?: string;
};

/** Memoized: the career behind it keeps updating while its matches load. */
export const MatchSheet = memo(function MatchSheet({ match, content, onClose, owner }: Props) {
  // The sheet keeps its content while it slides away.
  const [last, setLast] = useState(match);
  if (match && match !== last) setLast(match);
  return (
    <Modal visible={match !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {last ? <Sheet key={last.id} m={last} content={content} onClose={onClose} owner={owner} /> : null}
    </Modal>
  );
});

const RESULTS = { win: 'VICTORY', loss: 'DEFEAT', draw: 'DRAW' };
type Column = { key: 'acs' | 'adr' | 'hs'; label: string; spoken: string; suffix: string };
const COLUMNS: Column[] = [
  { key: 'acs', label: 'ACS', spoken: 'ACS', suffix: '' },
  { key: 'adr', label: 'ADR', spoken: 'ADR', suffix: '' },
  { key: 'hs', label: 'HS', spoken: 'Headshots', suffix: '%' },
];
const ENDS: Record<RoundEnd, string> = {
  elimination: 'Elimination', detonation: 'Spike detonated', defuse: 'Spike defused', time: 'Time ran out', surrender: 'Surrender',
};
const SIDES = { us: 'YOUR TEAM', them: 'ENEMY TEAM', all: 'PLAYERS' };
const THEIR_SIDES = { us: 'THEIR TEAM', them: 'OPPONENTS', all: 'PLAYERS' };
const SIDE_COLORS = { us: C.good, them: C.bad, all: C.text };

function Sheet({ m, content, onClose, owner }: { m: CareerMatch; content: Content; onClose: () => void; owner?: string }) {
  const map = content.maps[m.mapId];
  const color = m.result === 'win' ? C.good : m.result === 'loss' ? C.bad : C.text;
  // Worked out once, when the sheet opens.
  const { groups, rounds, ends, minutes, all, columns } = useMemo(() => {
    const board = m.scoreboard;
    const all = board.groups.flatMap((g) => g.rows.map((r) => ({ id: g.side + r.key, r })));
    return { ...board, all, columns: COLUMNS.filter((c) => all.some(({ r }) => r[c.key] !== null)) };
  }, [m]);
  const [open, setOpen] = useState(() => all.find(({ r }) => r.isMe)?.id);
  const toggle = useCallback((id: string) => setOpen((now) => (now === id ? undefined : id)), []);
  const details = [QUEUES[m.queue] ?? m.queue, minutes ? `${minutes} min` : '', ago(m.startedAt)];
  return (
    <ScrollView style={s.page} contentContainerStyle={s.content}>
      <View style={s.header}>
        {map?.image ? <Image source={{ uri: map.image }} style={s.mapImage} resizeMode="cover" /> : null}
        <View style={s.shade} />
        <View style={s.top}>
          <T style={s.map}>{map?.name ?? 'Unknown map'}</T>
          <Pressable onPress={onClose} hitSlop={12} style={s.close} accessibilityRole="button">
            <T style={s.closeText}>Done</T>
          </Pressable>
        </View>
        <T style={s.details}>{details.filter(Boolean).join(' · ')}</T>
        <View style={s.outcome}>
          <T style={[s.result, { color }]}>{m.result ? `${RESULTS[m.result]} ${m.score}` : 'DEATHMATCH'}</T>
          {m.rr !== null ? <T style={s.rr}>{signed(m.rr, 0)} RR</T> : null}
        </View>
      </View>
      {rounds.length > 1 ? <Rounds rounds={rounds} ends={ends} /> : null}
      {groups.map(({ side, rows }) => (
        <View key={side} style={s.group}>
          <View style={s.groupHead}>
            <T style={[s.side, { color: SIDE_COLORS[side] }]}>{(owner ? THEIR_SIDES : SIDES)[side]}</T>
            <T style={[s.label, s.kda]}>K/D/A</T>
            {columns.map((c) => <T key={c.key} style={[s.label, s.col]}>{c.label}</T>)}
          </View>
          {rows.map((r) => (
            <Player
              key={r.key} id={side + r.key} r={r} owner={owner} color={SIDE_COLORS[side]} content={content} columns={columns}
              open={open === side + r.key} onToggle={toggle}
            />
          ))}
        </View>
      ))}
      {all.some(({ r }) => r.impact) ? <T style={s.note}>Tap a player for more. KAST: rounds with a kill, assist, survival or trade</T> : null}
      {!owner && all.some(({ r }) => r.party) ? <T style={s.note}>Same number: queued together</T> : null}
      <T style={s.note}>Player names aren’t shown in match history</T>
    </ScrollView>
  );
}

/** A full match without overtime fits on one line, even on the narrowest iPhone (375 pt). */
const PER_LINE = 24;
/** Fixed, so rounds look the same whatever their number or the window width. */
const ROUND_WIDTH = 13;

/**
 * Rounds won on top and lost below, so it doesn't rely on color alone. Touching or sliding over
 * them says how each one ended, next to the title.
 */
const Rounds = memo(function Rounds({ rounds, ends }: Pick<Scoreboard, 'rounds' | 'ends'>) {
  const [picked, setPicked] = useState<number | null>(null);
  const won = rounds.filter((r) => r === 'us').length;
  const lost = rounds.filter((r) => r === 'them').length;
  // One handler per line instead of one per round: rounds are too narrow to be buttons.
  const pick = (from: number) => (e: GestureResponderEvent) => {
    const i = from + Math.floor(e.nativeEvent.locationX / ROUND_WIDTH);
    if (i >= from && i < Math.min(from + PER_LINE, rounds.length)) setPicked(i);
  };
  const lines = Array.from({ length: Math.ceil(rounds.length / PER_LINE) }, (_, i) => i * PER_LINE);
  return (
    <View style={s.rounds} accessible accessibilityLabel={`Rounds: ${won} won, ${lost} lost`}>
      <View style={s.roundsHead}>
        <T style={s.label}>ROUNDS</T>
        {picked !== null ? <T style={s.end} numberOfLines={1}>{describeRound(picked, rounds, ends)}</T> : null}
      </View>
      {lines.map((from) => (
        <View key={from} style={s.line}>
          <View style={s.sides}>
            <Text style={[s.sideLabel, { color: C.good }]} allowFontScaling={false}>Won</Text>
            <Text style={[s.sideLabel, { color: C.bad }]} allowFontScaling={false}>Lost</Text>
          </View>
          <View
            style={s.strip} onStartShouldSetResponder={() => true} onResponderGrant={pick(from)} onResponderMove={pick(from)}
          >
            {rounds.slice(from, from + PER_LINE).map((r, i) => (
              <View key={i} style={s.round} pointerEvents="none">
                <Pip letter="W" color={C.good} on={r === 'us'} />
                <Pip letter="L" color={C.bad} on={r === 'them'} />
                <Text style={s.roundNumber} allowFontScaling={false}>{from + i + 1}</Text>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
});

function describeRound(i: number, rounds: Scoreboard['rounds'], ends: Scoreboard['ends']) {
  const result = rounds[i] === 'us' ? 'Won' : rounds[i] === 'them' ? 'Lost' : 'No winner';
  const { how, site } = ends[i] ?? {};
  return [`Round ${i + 1}`, result, how ? ENDS[how] : '', site ? `Planted on ${site}` : ''].filter(Boolean).join(' · ');
}

function Pip({ letter, color, on }: { letter: string; color: string; on: boolean }) {
  return (
    <View style={[s.pip, on && { backgroundColor: color }]}>
      {on ? <Text style={s.letter} allowFontScaling={false}>{letter}</Text> : null}
    </View>
  );
}

type PlayerProps = {
  id: string; r: ScoreRow; owner?: string; color: string; content: Content; columns: Column[]; open: boolean; onToggle: (id: string) => void;
};

/** Only the rows that open or close render again. */
const Player = memo(function Player({ id, r, owner, color, content, columns, open, onToggle }: PlayerProps) {
  const agent = content.agents[r.agentId];
  const tier = r.tier ? content.tiers[r.tier] : undefined;
  return (
    <Pressable
      onPress={() => onToggle(id)} disabled={!r.impact} style={[s.row, r.isMe && s.mine]}
      accessibilityRole={r.impact ? 'button' : undefined} accessibilityState={r.impact ? { expanded: open } : undefined}
    >
      <View style={[s.edge, { backgroundColor: color }]} />
      <View style={s.main}>
        {agent?.icon ? <Image source={{ uri: agent.icon }} style={s.icon} /> : <View style={s.icon} />}
        <View style={s.who}>
          <View style={s.nameLine}>
            <T style={s.name} numberOfLines={1}>{r.isMe ? owner ?? 'You' : agent?.name ?? 'Unknown'}</T>
            {/* Who a named player queues with could point to someone who hides their name. */}
            {owner ? null : <PartyBadge party={r.party} />}
          </View>
          <T style={s.sub} numberOfLines={1}>{[r.isMe ? agent?.name : null, tier?.name ?? 'Unranked'].filter(Boolean).join(' · ')}</T>
        </View>
        <T style={[s.value, s.kda]}>{r.kills}/{r.deaths}/{r.assists}</T>
        {columns.map((c) => (
          <T key={c.key} style={[s.value, s.col]} accessibilityLabel={`${c.spoken} ${fmt(r[c.key], 0, c.suffix)}`}>
            {fmt(r[c.key], 0, c.suffix)}
          </T>
        ))}
      </View>
      {open && r.impact ? <More x={r.impact} /> : null}
    </Pressable>
  );
});

function More({ x }: { x: Impact }) {
  const items: [string, string, string][] = [
    ['KAST', fmt(x.kast, 0, '%'), 'KAST'],
    ['FIRST K/D', `${x.firstKills}/${x.firstDeaths}`, 'First kills and first deaths'],
    ['CLUTCHES', String(x.clutches), 'Clutches'],
    ['3K+', String(x.multikills), 'Rounds with three or more kills'],
    ['PLANT/DEF', `${x.plants}/${x.defuses}`, 'Plants and defuses'],
  ];
  return (
    <View style={s.more}>
      {items.map(([label, value, spoken]) => (
        <View key={label} style={s.moreItem} accessible accessibilityLabel={`${spoken}: ${value}`}>
          <T style={s.value}>{value}</T>
          <T style={s.moreLabel} numberOfLines={1}>{label}</T>
        </View>
      ))}
    </View>
  );
}

/** The columns are fixed, so system text scaling is capped. */
function T(props: TextProps) {
  return <Text maxFontSizeMultiplier={1.15} {...props} />;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  content: { paddingBottom: 40, gap: 16 },
  header: { padding: 16, minHeight: 150, overflow: 'hidden', backgroundColor: C.card },
  mapImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(12,12,12,0.64)' },
  top: { flexDirection: 'row', alignItems: 'center' },
  map: { flex: 1, color: C.text, fontFamily: F.bold, fontSize: 32 },
  close: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 18, backgroundColor: C.card },
  closeText: { color: C.text, fontSize: 15, fontWeight: '600' },
  details: { color: C.text, fontSize: 13, opacity: 0.85 },
  outcome: { flexDirection: 'row', alignItems: 'baseline', gap: 12, marginTop: 'auto' },
  result: { fontFamily: F.bold, fontSize: 34 },
  rr: { color: C.text, fontFamily: F.semi, fontSize: 20 },
  rounds: { paddingHorizontal: 12, gap: 8 },
  roundsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  end: { flexShrink: 1, color: C.text, fontSize: 11, fontWeight: '600' },
  line: { flexDirection: 'row', gap: 6 },
  sides: { gap: 3 },
  sideLabel: { height: 14, fontSize: 11, lineHeight: 14, fontWeight: '600' },
  strip: { flexDirection: 'row' },
  round: { width: ROUND_WIDTH, flexShrink: 0, gap: 3 },
  pip: { height: 14, marginHorizontal: 1, borderRadius: 3, backgroundColor: C.card },
  letter: { color: C.bg, fontFamily: F.bold, fontSize: 12, lineHeight: 14, textAlign: 'center' },
  roundNumber: { color: C.dim, fontSize: 9, textAlign: 'center' },
  group: { paddingHorizontal: 12, gap: 5 },
  groupHead: { flexDirection: 'row', alignItems: 'flex-end', paddingRight: 8 },
  side: { flex: 1, fontFamily: F.bold, fontSize: 17 },
  label: { color: C.dim, fontSize: 11, fontWeight: '600' },
  kda: { width: 72, textAlign: 'center' },
  col: { width: 38, textAlign: 'center' },
  row: {
    paddingLeft: 11, paddingRight: 7,
    backgroundColor: C.card, borderRadius: 9, borderWidth: 1, borderColor: C.card, overflow: 'hidden',
  },
  main: { flexDirection: 'row', alignItems: 'center', height: 48 },
  mine: { backgroundColor: C.goodCard, borderColor: C.good },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  icon: { width: 34, height: 34, borderRadius: 7, backgroundColor: C.line, marginRight: 8 },
  who: { flex: 1 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: C.text, fontSize: 15, fontWeight: '600' },
  sub: { color: C.dim, fontSize: 12 },
  value: { color: C.text, fontFamily: F.semi, fontSize: 18 },
  more: { flexDirection: 'row', paddingTop: 4, paddingBottom: 7, borderTopWidth: 1, borderTopColor: C.line },
  moreItem: { flex: 1, alignItems: 'center' },
  moreLabel: { color: C.dim, fontSize: 10, fontWeight: '600' },
  note: { color: C.dim, fontSize: 12, textAlign: 'center' },
});
