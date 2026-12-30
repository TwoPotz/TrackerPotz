import { useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import type { Player } from '../riot/live';
import { canOpen } from './teamStats';
import { C } from './theme';

type Props = { player: Player | null; onClose: () => void; children: (p: Player) => ReactNode };

/** Another player's career, over the live match, which keeps updating below. */
export function PlayerSheet({ player, onClose, children }: Props) {
  // The sheet keeps its content while it slides away.
  const [last, setLast] = useState(player);
  if (player && player !== last) setLast(player);
  return (
    <Modal visible={player !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {last ? <View key={last.puuid} style={s.page}>{children(last)}</View> : null}
    </Modal>
  );
}

type RowProps = {
  p: Player; onOpen?: (p: Player) => void; style: StyleProp<ViewStyle>; children: ReactNode;
} & Pick<PressableProps, 'accessibilityLabel'>;

/** A player's row; a button only if their career can be opened. */
export function PlayerRow({ p, onOpen, style, children, accessibilityLabel }: RowProps) {
  if (!onOpen || !canOpen(p)) {
    return <View style={style} accessible={accessibilityLabel !== undefined} accessibilityLabel={accessibilityLabel}>{children}</View>;
  }
  return (
    <Pressable
      onPress={() => onOpen(p)} style={({ pressed }) => [style, pressed && s.pressed]}
      accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint="Opens their career"
    >
      {children}
    </Pressable>
  );
}

const s = StyleSheet.create({ page: { flex: 1, backgroundColor: C.bg, paddingTop: 10 }, pressed: { opacity: 0.7 } });
