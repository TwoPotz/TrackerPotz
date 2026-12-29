import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChartIcon, CrosshairIcon } from './icons';
import { C } from './theme';

type Tab = 'live' | 'career';
type Props = { inMatch: boolean; live: ReactNode; career: (active: boolean) => ReactNode };

/** Ambas pestañas siguen montadas: la partida se consulta también mientras miras Career. */
export function Tabs({ inMatch, live, career }: Props) {
  const [tab, setTab] = useState<Tab>('live');
  const { bottom } = useSafeAreaInsets();
  const button = (id: Tab, label: string, Icon: typeof ChartIcon) => {
    const color = tab === id ? C.accent : C.dim;
    const badge = id === 'live' && inMatch;
    return (
      <Pressable
        onPress={() => setTab(id)} style={s.tab} accessibilityRole="tab"
        accessibilityState={{ selected: tab === id }} accessibilityLabel={badge ? `${label}, in a match` : label}
      >
        <View>
          <Icon color={color} />
          {badge ? <View style={s.badge} /> : null}
        </View>
        <Text maxFontSizeMultiplier={1.15} style={[s.label, { color }]}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={s.fill}>
      <View style={[s.fill, tab !== 'live' && s.hidden]}>{live}</View>
      <View style={[s.fill, tab !== 'career' && s.hidden]}>{career(tab === 'career')}</View>
      <View style={[s.bar, { paddingBottom: bottom }]} accessibilityRole="tablist">
        {button('live', 'Live game', CrosshairIcon)}
        {button('career', 'Career', ChartIcon)}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  bar: { flexDirection: 'row', backgroundColor: C.bar, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  tab: { flex: 1, height: 50, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 11, fontWeight: '600' },
  badge: {
    position: 'absolute', top: -2, right: -5, width: 10, height: 10, borderRadius: 5,
    backgroundColor: C.good, borderWidth: 2, borderColor: C.bar,
  },
});
