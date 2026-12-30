import { Image, StyleSheet, Text, View, type TextProps } from 'react-native';
import type { Content } from '../riot/content';
import type { AllyScout, Tally, TeamScout } from '../riot/scouting';
import { fmt } from './format';
import { C, F } from './theme';

type Props = {
  /** From scoutTeam(). */
  scout: TeamScout;
  content: Content;
  mapId: string;
};

/** Team roles, the user's options and each ally's recent games on their pick. About 150 px tall, no scrolling. */
export function TeamInsights({ scout, content, mapId }: Props) {
  return (
    <View style={s.card}>
      <Roles scout={scout} />
      <Mine scout={scout} content={content} mapId={mapId} />
      <View style={s.allies}>
        {scout.allies.slice(0, 5).map((a) => <Ally key={a.puuid} a={a} content={content} />)}
      </View>
    </View>
  );
}

function Roles({ scout: { composition } }: { scout: TeamScout }) {
  if (!composition) return <View style={s.roles}><T style={s.dim}>Your team’s recent games</T></View>;
  const { roles, missing, undecided } = composition;
  const summary = undecided ? `${undecided} still picking`
    : missing.length > 2 ? `${missing.length} roles missing`
      : missing.length ? `No ${missing.join(' or ')}` : 'Every role covered';
  // While someone is still choosing, an empty role is normal: no red yet.
  const isGap = (count: number) => !count && !undecided;
  return (
    <View
      style={s.roles} accessible
      accessibilityLabel={`Team roles: ${roles.map((r) => `${r.count} ${r.name}`).join(', ')}. ${summary}`}
    >
      {roles.map((r) => (
        <View key={r.name} style={[s.chip, !r.count && s.empty, isGap(r.count) && s.gap]}>
          {r.icon ? <Image source={{ uri: r.icon }} style={s.roleIcon} /> : <T style={s.dim}>{r.name.slice(0, 3)}</T>}
          <T style={[s.count, !r.count && s.zero, isGap(r.count) && s.none]}>{r.count}</T>
        </View>
      ))}
      <T style={s.summary} numberOfLines={1}>{summary}</T>
    </View>
  );
}

/** Wins and losses, which also show how small the sample is. */
const record = (t: Tally) => {
  const draws = t.games - t.wins - t.losses;
  return `${t.wins}W ${t.losses}L${draws ? ` ${draws}D` : ''}`;
};
const spoken = (t: Tally) => `${t.wins} won and ${t.losses} lost in ${t.games} recent ${t.games === 1 ? 'match' : 'matches'}`;

function Mine({ scout: { fills, map, allies }, content, mapId }: Props) {
  const mapName = content.maps[mapId]?.name;
  const loading = allies.find((a) => a.isMe)?.loading;
  return (
    <View style={s.mine}>
      {fills.length ? <T style={s.dim}>You could fill:</T> : null}
      {fills.map((f) => {
        const agent = content.agents[f.agentId];
        return (
          <View key={f.agentId} style={s.fill} accessible accessibilityLabel={`${agent?.name} would cover ${f.role}: you ${spoken(f.record)}`}>
            {agent?.icon ? <Image source={{ uri: agent.icon }} style={s.fillIcon} /> : <T style={s.strong}>{agent?.name}</T>}
            <T style={s.strong}>{record(f.record)}</T>
          </View>
        );
      })}
      {mapName && (map || !loading) ? (
        <T style={s.map} numberOfLines={1} accessibilityLabel={map ? `${mapName}: you ${spoken(map)}` : undefined}>
          {map ? <>You on {mapName} <Text style={s.strong}>{record(map)}</Text></> : `No recent games on ${mapName}`}
        </T>
      ) : null}
    </View>
  );
}

/** Keeps the line's height, so the card doesn't move as data arrives. */
const EMPTY = '\u00a0';

function Ally({ a, content }: { a: AllyScout; content: Content }) {
  const agent = content.agents[a.agentId];
  const name = a.isMe ? 'You' : a.hidden ? 'Hidden' : a.name?.split('#')[0] || 'Unknown';
  const usage = a.pick ? `${a.pick.games} of last ${a.sample}` : a.loading ? '…' : !a.sample ? 'No games' : a.agentId ? '' : a.hidden ? 'Picking' : `Last ${a.sample}`;
  const streak = a.streak ? `${a.streak.result === 'win' ? 'Won' : 'Lost'} last ${a.streak.count}` : '';
  const label = [
    name,
    a.pick ? `${agent?.name ?? 'this agent'} in ${usage} competitive matches` : a.loading ? 'loading' : a.sample ? 'picking agent' : 'no recent competitive matches',
    a.pick?.games ? `${a.pick.wins} won, ${a.pick.losses} lost, K/D ${fmt(a.pick.kd, 2)}` : '',
    a.agentId ? '' : a.recentAgents.map((r) => `${content.agents[r.agentId]?.name ?? 'unknown agent'} ${r.games}`).join(', '),
    streak,
  ].filter(Boolean).join(', ');
  return (
    <View style={s.ally} accessible accessibilityLabel={label}>
      <T style={[s.name, a.hidden && s.nameDim]} numberOfLines={1}>{name}</T>
      <View style={s.icons}>
        {a.agentId || !a.recentAgents.length
          ? agent?.icon ? <Image source={{ uri: agent.icon }} style={s.icon} /> : <View style={[s.icon, s.blank]} />
          : a.recentAgents.map((r) => (
            <Image key={r.agentId} source={{ uri: content.agents[r.agentId]?.icon || undefined }} style={s.recent} />
          ))}
      </View>
      <T style={s.small} numberOfLines={1}>{usage || EMPTY}</T>
      <T style={[s.small, s.form]} numberOfLines={1}>{a.pick?.games ? record(a.pick) : EMPTY}</T>
      {/* Only wins get a color: a teammate's losses are a fact, not a warning. */}
      <T style={[s.small, a.streak?.result === 'win' && s.won]} numberOfLines={1}>{streak || EMPTY}</T>
    </View>
  );
}

/** Caps system text scaling so the card keeps its height. */
function T(props: TextProps) {
  return <Text maxFontSizeMultiplier={1.15} {...props} />;
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 7, gap: 5 },
  roles: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 22 },
  chip: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 22, minWidth: 38,
    paddingHorizontal: 5, borderRadius: 7, borderWidth: 1, borderColor: C.line, backgroundColor: C.line,
  },
  empty: { backgroundColor: 'transparent' },
  gap: { borderColor: C.accent },
  roleIcon: { width: 13, height: 13 },
  count: { color: C.text, fontFamily: F.bold, fontSize: 15, lineHeight: 18 },
  zero: { color: C.dim },
  none: { color: C.accent },
  summary: { flex: 1, color: C.text, fontSize: 12, fontWeight: '600', textAlign: 'right' },
  mine: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 18 },
  fill: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  fillIcon: { width: 18, height: 18, borderRadius: 4, backgroundColor: C.line },
  map: { flex: 1, color: C.dim, fontSize: 11, textAlign: 'right' },
  dim: { color: C.dim, fontSize: 11 },
  strong: { color: C.text, fontSize: 11, fontWeight: '600' },
  allies: { flexDirection: 'row', gap: 4 },
  ally: { flex: 1, alignItems: 'center' },
  name: { color: C.text, fontSize: 11, lineHeight: 14, fontWeight: '600' },
  nameDim: { color: C.dim },
  icons: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 26 },
  icon: { width: 24, height: 24, borderRadius: 5, backgroundColor: C.line },
  blank: { opacity: 0.6 },
  recent: { width: 18, height: 18, borderRadius: 4, backgroundColor: C.line },
  small: { color: C.dim, fontSize: 10, lineHeight: 12 },
  form: { color: C.text, fontWeight: '600' },
  won: { color: C.good },
});
