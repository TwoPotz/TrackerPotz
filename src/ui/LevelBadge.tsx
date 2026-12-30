import { StyleSheet, Text } from 'react-native';
import { C } from './theme';

/** Account level over the bottom of the agent's portrait. Nothing if the player hides it. */
export function LevelBadge({ level }: { level?: number }) {
  return level ? <Text allowFontScaling={false} numberOfLines={1} style={s.badge}>Lv {level}</Text> : null;
}

const s = StyleSheet.create({
  badge: {
    position: 'absolute', left: 0, right: 0, bottom: 0, color: C.text, backgroundColor: 'rgba(12,12,12,0.78)',
    fontSize: 9, lineHeight: 12, fontWeight: '700', textAlign: 'center',
  },
});
