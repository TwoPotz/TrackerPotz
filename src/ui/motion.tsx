import { useEffect } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { CrosshairIcon } from './icons';
import { C } from './theme';

type Loop = { value: Animated.Value; use: () => void };

/**
 * A looping 0→1 value shared by every view that uses it: one animation, however many skeletons are
 * on screen, running on the native driver. It stays still if the user turned on Reduce Motion, and
 * always on Windows: animating in JS would use CPU while you play.
 */
function createLoop(duration: number, still: number): Loop {
  const value = new Animated.Value(still);
  let users = 0;
  let stop = () => {};

  const start = () => {
    let alive = true;
    let loop: Animated.CompositeAnimation | undefined;
    const setReduced = (reduced: boolean) => {
      if (!alive) return;
      loop?.stop();
      loop = undefined;
      value.setValue(reduced ? still : 0);
      if (reduced) return;
      loop = Animated.loop(Animated.timing(value, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }));
      loop.start();
    };
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { alive = false; loop?.stop(); sub.remove(); };
  };

  const use = () => useEffect(() => {
    if (Platform.OS === 'web') return;
    if (++users === 1) stop = start();
    return () => { if (--users === 0) stop(); };
  }, []);
  return { value, use };
}

const pulse = createLoop(1400, 0);
const pulseOpacity = pulse.value.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.9, 0.4, 0.9] });
const sweep = createLoop(2400, 0.5);

type SkeletonProps = { style: StyleProp<ViewStyle> };

function PulsingSkeleton({ style }: SkeletonProps) {
  pulse.use();
  return <Animated.View style={[s.skeleton, style, { opacity: pulseOpacity }]} />;
}

const StillSkeleton = ({ style }: SkeletonProps) => <View style={[s.skeleton, style, s.still]} />;

export const Skeleton = Platform.OS === 'web' ? StillSkeleton : PulsingSkeleton;

export function Radar() {
  sweep.use();
  const t = sweep.value;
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
  still: { opacity: 0.9 },
  radar: { width: 180, height: 180, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 2, borderColor: C.accent },
  inner: { width: 84, height: 84, borderColor: C.line },
});
