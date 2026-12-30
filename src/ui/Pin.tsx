import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { C } from './theme';

/** Windows only: keeps the window above the others. Sits in the free corner of the tab bar. */
export function Pin() {
  const [on, setOn] = useState(false);
  const ask = (value: boolean | null) => { invoke<boolean>('on_top', { value }).then(setOn).catch(() => {}); };
  useEffect(() => ask(null), []);
  const color = on ? C.accent : C.dim;
  return (
    <Pressable
      onPress={() => ask(!on)} style={({ pressed }) => [s.button, pressed && s.pressed]}
      accessibilityRole="switch" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel="Keep window on top"
    >
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path
          d="M9 3h6l-1 7 4 4H6l4-4zM12 14v7" stroke={color} fill={on ? color : 'none'}
          strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: { position: 'absolute', right: 0, bottom: 0, width: 44, height: 50, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
