import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChartIcon, CrosshairIcon, ExitIcon } from './icons';
import { C } from './theme';

type Tab = 'live' | 'career';
type Props = {
  inMatch: boolean; live: ReactNode; career: (active: boolean) => ReactNode;
  /** Extra button that needs attention. It sits in the bar so the match keeps all its space. */
  action?: { label: string; onPress: () => void };
};

/**
 * Both tabs stay mounted: the match keeps updating while you look at Career. Career is only
 * created the first time it opens, so it doesn't slow down the first view of the match.
 */
export function Tabs({ inMatch, live, career, action }: Props) {
  const [tab, setTab] = useState<Tab>('live');
  const [careerOpened, setCareerOpened] = useState(false);
  const { bottom } = useSafeAreaInsets();
  const button = (id: Tab, label: string, Icon: typeof ChartIcon) => {
    const color = tab === id ? C.accent : C.dim;
    const badge = id === 'live' && inMatch;
    return (
      <Pressable
        onPress={() => { setTab(id); if (id === 'career') setCareerOpened(true); }} style={s.tab} accessibilityRole="tab"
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
      <View style={[s.fill, tab !== 'career' && s.hidden]}>{careerOpened ? career(tab === 'career') : null}</View>
      <View style={[s.bar, { paddingBottom: bottom }]} accessibilityRole="tablist">
        {button('live', 'Live game', CrosshairIcon)}
        {button('career', 'Career', ChartIcon)}
        {action ? (
          <Pressable
            onPress={action.onPress} accessibilityRole="button" accessibilityLiveRegion="polite"
            style={({ pressed }) => [s.tab, s.action, pressed && s.pressed]}
          >
            <ExitIcon color={C.onAccent} size={20} />
            <Text maxFontSizeMultiplier={1.15} style={[s.label, { color: C.onAccent }]} numberOfLines={1}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  bar: { flexDirection: 'row', backgroundColor: C.bar, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  tab: { flex: 1, height: 50, alignItems: 'center', justifyContent: 'center', gap: 2 },
  action: { backgroundColor: C.accent },
  pressed: { opacity: 0.7 },
  label: { fontSize: 11, fontWeight: '600' },
  badge: {
    position: 'absolute', top: -2, right: -5, width: 10, height: 10, borderRadius: 5,
    backgroundColor: C.good, borderWidth: 2, borderColor: C.bar,
  },
});
