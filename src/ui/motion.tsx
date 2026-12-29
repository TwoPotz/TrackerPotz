import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { CrosshairIcon } from './icons';
import { C } from './theme';

/**
 * Valor 0→1 en bucle; se queda quieto si el usuario activó Reducir movimiento.
 * En PC siempre está quieto: animar en JS gastaría CPU mientras juegas.
 */
function useLoop(duration: number, still: number) {
  const value = useRef(new Animated.Value(still)).current;
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => alive && setReduced(r)).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { alive = false; sub.remove(); };
  }, []);
  useEffect(() => {
    if (reduced) { value.setValue(still); return; }
    value.setValue(0);
    const loop = Animated.loop(
      Animated.timing(value, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, duration, still, value]);
  return value;
}

export function Skeleton({ style }: { style: StyleProp<ViewStyle> }) {
  const t = useLoop(1400, 0);
  const opacity = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.9, 0.4, 0.9] });
  return <Animated.View style={[s.skeleton, style, { opacity }]} />;
}

export function Radar() {
  const t = useLoop(2400, 0.5);
  return (
    <View style={s.radar}>
      <Animated.View
        style={[s.ring, {
          opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
          transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }],
        }]}
      />
      <View style={[s.ring, s.inner]} />
      <CrosshairIcon color={C.accent} size={40} />
    </View>
  );
}

const s = StyleSheet.create({
  skeleton: { backgroundColor: C.line, borderRadius: 5 },
  radar: { width: 180, height: 180, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 2, borderColor: C.accent },
  inner: { width: 84, height: 84, borderColor: C.line },
});
