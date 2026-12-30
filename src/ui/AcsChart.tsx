import { memo, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import type { Content } from '../riot/content';
import type { RrPoint } from '../riot/career';
import { signed } from './format';
import { C, F } from './theme';

const PAD = 8;

/** Average combat score per game, oldest first. */
export const AcsChart = memo(function AcsChart({ points }: { points: { label: string; acs: number }[] }) {
  const avg = points.reduce((n, p) => n + p.acs, 0) / points.length;
  return (
    <LineChart
      id="acs" title="FORM · ACS PER GAME" height={120} summary={`Avg ${avg.toFixed(0)}`} from="Oldest" to="Latest"
      points={points.map((p) => ({ value: p.acs, text: `${p.label} · ${p.acs.toFixed(0)}` }))} average={avg}
      label={`Average combat score per game, average ${avg.toFixed(0)}, latest ${points[points.length - 1].acs.toFixed(0)}`}
    />
  );
});

/** Rank after each ranked game. Horizontal lines mark where a new rank starts. */
export const RrChart = memo(function RrChart({ points, tiers }: { points: RrPoint[]; tiers: Content['tiers'] }) {
  const name = (p: RrPoint) => `${tiers[p.tier]?.name ?? 'Rank'} · ${p.rr} RR`;
  const first = points[0], last = points[points.length - 1];
  const games = points.length - 1;
  const change = `${signed(last.value - first.value, 0)} RR in ${games} ${games === 1 ? 'game' : 'games'}`;
  const values = points.map((p) => p.value);
  const low = Math.min(...values), high = Math.max(...values);
  const limits: { value: number; label: string }[] = [];
  // After placements the climb can cross many ranks: then only the first of each group is marked.
  const every = high - low > 400 ? 3 : 1;
  for (let tier = Math.ceil(low / 100); tier * 100 <= high; tier++) {
    if (tier % every === 0 && tiers[tier]) limits.push({ value: tier * 100, label: tiers[tier].name });
  }
  return (
    <LineChart
      id="rr" title="RANK PROGRESS" height={84} summary={change} from={name(first)} to={name(last)} limits={limits}
      points={points.map((p) => ({ value: p.value, text: name(p) }))}
      label={`Rank progress: from ${name(first)} to ${name(last)}, ${change}`}
    />
  );
});

type Props = {
  id: string; title: string; summary: string; from: string; to: string; label: string; height: number;
  points: { value: number; text: string }[]; average?: number; limits?: { value: number; label: string }[];
};

/** A single series. Tap, drag or hover to see each value. */
function LineChart({ id, title, summary, from, to, label, height: H, points, average, limits = [] }: Props) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const { x, y, step, line } = useMemo(() => {
    const values = points.map((p) => p.value);
    const min = Math.min(...values);
    const span = Math.max(...values) - min || 1;
    const step = (width - PAD * 2) / Math.max(1, points.length - 1);
    const x = (i: number) => PAD + i * step;
    const y = (v: number) => PAD + (1 - (v - min) / span) * (H - PAD * 2);
    return { x, y, step, line: values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('') };
  }, [points, width, H]);
  const active = picked !== null && picked < points.length ? picked : null;
  const dot = active ?? points.length - 1;
  const pick = (px: number) => setPicked(Math.max(0, Math.min(points.length - 1, Math.round((px - PAD) / step))));

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.value}>{active === null ? summary : points[active].text}</Text>
      </View>
      <View
        style={{ height: H }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
        onResponderRelease={() => setPicked(null)}
        onResponderTerminate={() => setPicked(null)}
        {...(Platform.OS === 'web' ? {
          onPointerMove: (e: { nativeEvent: { offsetX: number } }) => pick(e.nativeEvent.offsetX),
          onPointerLeave: () => setPicked(null),
        } : null)}
        accessible
        accessibilityLabel={label}
      >
        {width > 0 ? (
          <Svg width={width} height={H} pointerEvents="none">
            <Defs>
              <LinearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={C.accent} stopOpacity={0.35} />
                <Stop offset="1" stopColor={C.accent} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path d={`${line}L${x(points.length - 1)},${H}L${x(0)},${H}Z`} fill={`url(#fill-${id})`} />
            {limits.map((l) => (
              <G key={l.value}>
                <Line x1={0} x2={width} y1={y(l.value)} y2={y(l.value)} stroke={C.line} />
                {/* Under the line when there's no room above it. */}
                <SvgText x={0} y={y(l.value) < 16 ? y(l.value) + 12 : y(l.value) - 4} fill={C.dim} fontSize={12} fontFamily={F.semi}>{l.label}</SvgText>
              </G>
            ))}
            {average !== undefined ? (
              <Line x1={PAD} x2={width - PAD} y1={y(average)} y2={y(average)} stroke={C.dim} strokeOpacity={0.5} />
            ) : null}
            {active !== null ? <Line x1={x(active)} x2={x(active)} y1={0} y2={H} stroke={C.dim} /> : null}
            <Path d={line} stroke={C.accent} strokeWidth={2} strokeLinejoin="round" fill="none" />
            <Circle cx={x(dot)} cy={y(points[dot].value)} r={5} fill={C.text} stroke={C.card} strokeWidth={2} />
          </Svg>
        ) : null}
      </View>
      <View style={s.head}>
        <Text style={s.axis}>{from}</Text>
        <Text style={s.axis}>{to}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 14, gap: 8 },
  head: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { color: C.text, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  value: { color: C.dim, fontSize: 13, fontVariant: ['tabular-nums'] },
  axis: { color: C.dim, fontSize: 11 },
});
