import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, type TextProps } from 'react-native';
import type { CareerMatch } from '../riot/career';
import type { Content } from '../riot/content';
import type { ScoreRow, Scoreboard } from '../riot/scoreboard';
import { PartyBadge } from './PartyBadge';
import { ago, fmt, QUEUES, signed } from './format';
import { C, F } from './theme';

type Props = { match: CareerMatch | null; content: Content; onClose: () => void };

export function MatchSheet({ match, content, onClose }: Props) {
  return (
    <Modal visible={match !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {match ? <Sheet m={match} content={content} onClose={onClose} /> : null}
    </Modal>
  );
}

const RESULTS = { win: 'VICTORY', loss: 'DEFEAT', draw: 'DRAW' };
const SIDES = { us: 'YOUR TEAM', them: 'ENEMY TEAM', all: 'PLAYERS' };
const SIDE_COLORS = { us: C.good, them: C.bad, all: C.text };

function Sheet({ m, content, onClose }: { m: CareerMatch; content: Content; onClose: () => void }) {
  const map = content.maps[m.mapId];
  const color = m.result === 'win' ? C.good : m.result === 'loss' ? C.bad : C.text;
  const { groups, rounds, minutes } = m.scoreboard;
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
      {rounds.length > 1 ? <Rounds rounds={rounds} /> : null}
      {groups.map(({ side, rows }) => (
        <View key={side} style={s.group}>
          <View style={s.groupHead}>
            <T style={[s.side, { color: SIDE_COLORS[side] }]}>{SIDES[side]}</T>
            <T style={[s.label, s.kda]}>K/D/A</T>
            {['ACS', 'ADR', 'HS'].map((l) => <T key={l} style={[s.label, s.col]}>{l}</T>)}
          </View>
          {rows.map((r) => <Player key={r.key} r={r} color={SIDE_COLORS[side]} content={content} />)}
        </View>
      ))}
      {groups.some((g) => g.rows.some((r) => r.party)) ? <T style={s.note}>Same number: queued together</T> : null}
      <T style={s.note}>Player names aren’t shown in match history</T>
    </ScrollView>
  );
}

/** A full match without overtime fits on one line, even on the narrowest iPhone (375 pt). */
const PER_LINE = 24;
/** Fixed, so rounds look the same whatever their number or the window width. */
const ROUND_WIDTH = 13;

/** Rounds won on top and lost below, so it doesn't rely on color alone. */
function Rounds({ rounds }: { rounds: Scoreboard['rounds'] }) {
  const won = rounds.filter((r) => r === 'us').length;
  const lines = Array.from({ length: Math.ceil(rounds.length / PER_LINE) }, (_, i) => i * PER_LINE);
  return (
    <View style={s.rounds} accessible accessibilityLabel={`Rounds: ${won} won, ${rounds.length - won} lost`}>
      <T style={s.label}>ROUNDS</T>
      {lines.map((from) => (
        <View key={from} style={s.line}>
          <View style={s.sides}>
            <Text style={[s.sideLabel, { color: C.good }]} allowFontScaling={false}>Won</Text>
            <Text style={[s.sideLabel, { color: C.bad }]} allowFontScaling={false}>Lost</Text>
          </View>
          <View style={s.strip}>
            {rounds.slice(from, from + PER_LINE).map((r, i) => (
              <View key={i} style={s.round}>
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
}

function Pip({ letter, color, on }: { letter: string; color: string; on: boolean }) {
  return (
    <View style={[s.pip, on && { backgroundColor: color }]}>
      {on ? <Text style={s.letter} allowFontScaling={false}>{letter}</Text> : null}
    </View>
  );
}

function Player({ r, color, content }: { r: ScoreRow; color: string; content: Content }) {
  const agent = content.agents[r.agentId];
  const tier = r.tier ? content.tiers[r.tier] : undefined;
  return (
    <View style={[s.row, r.isMe && s.mine]}>
      <View style={[s.edge, { backgroundColor: color }]} />
      {agent?.icon ? <Image source={{ uri: agent.icon }} style={s.icon} /> : <View style={s.icon} />}
      <View style={s.who}>
        <View style={s.nameLine}>
          <T style={s.name} numberOfLines={1}>{r.isMe ? 'You' : agent?.name ?? 'Unknown'}</T>
          <PartyBadge party={r.party} />
        </View>
        <T style={s.sub} numberOfLines={1}>{[r.isMe ? agent?.name : null, tier?.name ?? 'Unranked'].filter(Boolean).join(' · ')}</T>
      </View>
      <T style={[s.value, s.kda]}>{r.kills}/{r.deaths}/{r.assists}</T>
      <T style={[s.value, s.col]} accessibilityLabel={`ACS ${fmt(r.acs, 0)}`}>{fmt(r.acs, 0)}</T>
      <T style={[s.value, s.col]} accessibilityLabel={`ADR ${fmt(r.adr, 0)}`}>{fmt(r.adr, 0)}</T>
      <T style={[s.value, s.col]} accessibilityLabel={`Headshots ${fmt(r.hs, 0, '%')}`}>{fmt(r.hs, 0, '%')}</T>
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
    flexDirection: 'row', alignItems: 'center', height: 50, paddingLeft: 11, paddingRight: 7,
    backgroundColor: C.card, borderRadius: 9, borderWidth: 1, borderColor: C.card, overflow: 'hidden',
  },
  mine: { backgroundColor: C.goodCard, borderColor: C.good },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  icon: { width: 34, height: 34, borderRadius: 7, backgroundColor: C.line, marginRight: 8 },
  who: { flex: 1 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: C.text, fontSize: 15, fontWeight: '600' },
  sub: { color: C.dim, fontSize: 12 },
  value: { color: C.text, fontFamily: F.semi, fontSize: 18 },
  note: { color: C.dim, fontSize: 12, textAlign: 'center' },
});
