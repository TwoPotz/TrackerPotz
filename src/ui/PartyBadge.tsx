import { StyleSheet, Text, View } from 'react-native';
import { GroupIcon } from './icons';
import { C, F, PARTY } from './theme';

/** Players in the same party share the number; the color only makes it quicker to spot. */
export function PartyBadge({ party }: { party?: number | null }) {
  if (!party) return null;
  return (
    <View style={[s.badge, { backgroundColor: PARTY[(party - 1) % PARTY.length] }]} accessible accessibilityLabel={`Party ${party}`}>
      <GroupIcon color={C.bg} size={13} />
      <Text style={s.number} allowFontScaling={false}>{party}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 2, height: 16, paddingHorizontal: 4, borderRadius: 5,
    flexShrink: 0,
  },
  number: { color: C.bg, fontFamily: F.bold, fontSize: 14, lineHeight: 16 },
});
