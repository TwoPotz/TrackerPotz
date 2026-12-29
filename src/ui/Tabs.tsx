import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from './theme';

type Props = {
  exitLabel: string; onExit: () => void; live: ReactNode; career: (active: boolean) => ReactNode;
};

/** Ambas pestañas siguen montadas: la partida se consulta también mientras miras Career. */
export function Tabs({ exitLabel, onExit, live, career }: Props) {
  const [tab, setTab] = useState<'live' | 'career'>('live');
  const button = (id: typeof tab, label: string) => (
    <Pressable
      onPress={() => setTab(id)} style={[s.tab, tab === id && s.active]}
      accessibilityRole="tab" accessibilityState={{ selected: tab === id }}
    >
      <Text maxFontSizeMultiplier={1.15} style={[s.label, tab === id && s.activeLabel]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={s.fill}>
      <View style={s.bar}>
        {button('live', 'Live game')}
        {button('career', 'Career')}
        <Pressable onPress={onExit} hitSlop={8} style={s.exit} accessibilityRole="button">
          <Text maxFontSizeMultiplier={1.15} style={s.label}>{exitLabel}</Text>
        </Pressable>
      </View>
      <View style={[s.fill, tab !== 'live' && s.hidden]}>{live}</View>
      <View style={[s.fill, tab !== 'career' && s.hidden]}>{career(tab === 'career')}</View>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  bar: { flexDirection: 'row', height: 44, paddingHorizontal: 12, gap: 18 },
  tab: { justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  active: { borderBottomColor: C.accent },
  label: { color: C.dim, fontSize: 15 },
  activeLabel: { color: C.text, fontWeight: '600' },
  exit: { marginLeft: 'auto', justifyContent: 'center' },
});
