import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { C } from './theme';

type Point = { label: string; acs: number };
const H = 120;
const PAD = 8;

/** Una sola serie, de la partida más antigua a la más reciente. Tocar o arrastrar muestra cada valor. */
export function AcsChart({ points }: { points: Point[] }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const values = points.map((p) => p.acs);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const step = (width - PAD * 2) / (points.length - 1);
  const x = (i: number) => PAD + i * step;
  const y = (v: number) => PAD + (1 - (v - min) / span) * (H - PAD * 2);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
  const active = picked !== null && picked < points.length ? picked : null;
  const dot = active ?? points.length - 1;
  const pick = (px: number) =>
    setPicked(Math.max(0, Math.min(points.length - 1, Math.round((px - PAD) / step))));

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title}>FORM · ACS PER GAME</Text>
        <Text style={s.value}>
          {active === null ? `Avg ${avg.toFixed(0)}` : `${points[active].label} · ${points[active].acs.toFixed(0)}`}
        </Text>
      </View>
      <View
        style={s.plot}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
        onResponderRelease={() => setPicked(null)}
        onResponderTerminate={() => setPicked(null)}
        accessible
        accessibilityLabel={`Average combat score per game, average ${avg.toFixed(0)}, latest ${values.at(-1)!.toFixed(0)}`}
      >
        {width > 0 ? (
          <Svg width={width} height={H} pointerEvents="none">
            <Defs>
              <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={C.accent} stopOpacity={0.35} />
                <Stop offset="1" stopColor={C.accent} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path d={`${line}L${x(points.length - 1)},${H}L${x(0)},${H}Z`} fill="url(#fill)" />
            <Line x1={PAD} x2={width - PAD} y1={y(avg)} y2={y(avg)} stroke={C.dim} strokeOpacity={0.5} />
            {active !== null ? <Line x1={x(active)} x2={x(active)} y1={0} y2={H} stroke={C.dim} /> : null}
            <Path d={line} stroke={C.accent} strokeWidth={2} strokeLinejoin="round" fill="none" />
            <Circle cx={x(dot)} cy={y(values[dot])} r={5} fill={C.text} stroke={C.card} strokeWidth={2} />
          </Svg>
        ) : null}
      </View>
      <View style={s.head}>
        <Text style={s.axis}>Oldest</Text>
        <Text style={s.axis}>Latest</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 14, gap: 8 },
  head: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { color: C.text, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  value: { color: C.dim, fontSize: 13, fontVariant: ['tabular-nums'] },
  plot: { height: H },
  axis: { color: C.dim, fontSize: 11 },
});
