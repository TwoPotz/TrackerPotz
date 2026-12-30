import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Logo } from './Logo';
import { C, F } from './theme';

type Props = { error?: string; checking?: boolean; connecting?: boolean; fontsReady?: boolean; onSignIn: () => void; onDemo: () => void };

export function Home({ error, checking, connecting, fontsReady = true, onSignIn, onDemo }: Props) {
  return (
    <View style={s.page}>
      <View style={s.hero}>
        <View style={s.mark}>
          <Svg width={220} height={220} style={s.rings} pointerEvents="none">
            <Circle cx={110} cy={110} r={78} stroke={C.line} fill="none" />
            <Circle cx={110} cy={110} r={108} stroke={C.line} strokeOpacity={0.5} fill="none" />
          </Svg>
          <Logo width={84} />
        </View>
        {/* A new key, because text drawn before its font loads isn't redrawn. */}
        <Text key={String(fontsReady)} style={[s.title, !fontsReady && s.invisible]}>TrackerPotz</Text>
        <Text style={s.text}>Ranks and stats for everyone in your Valorant match.</Text>
      </View>
      <View style={s.actions}>
        {error ? <Text style={s.error}>{error}</Text> : null}
        {checking ? (
          <View style={s.checking}>
            <ActivityIndicator color={C.dim} />
            <Text style={s.checkingText}>Checking your Riot session…</Text>
          </View>
        ) : null}
        {connecting ? (
          <View style={s.connecting}>
            <ActivityIndicator color={C.accent} />
            <Text style={s.buttonText}>Connecting to Riot…</Text>
          </View>
        ) : (
          <>
            <Button primary label="Sign in with Riot" onPress={onSignIn} />
            <Button label="View demo" onPress={onDemo} />
          </>
        )}
        <Text style={s.warn}>
          Unofficial app. It uses an API Riot doesn’t support, and your account could be penalized.
        </Text>
      </View>
    </View>
  );
}

function Button({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [s.button, primary && s.primary, pressed && s.pressed]}
    >
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, padding: 24, paddingBottom: 36 },
  mark: { width: 220, height: 220, alignItems: 'center', justifyContent: 'center' },
  rings: { position: 'absolute' },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  title: { color: C.text, fontFamily: F.bold, fontSize: 48, marginTop: 10 },
  invisible: { opacity: 0 },
  text: { color: C.dim, fontSize: 17, lineHeight: 24, textAlign: 'center', maxWidth: 300 },
  actions: { gap: 12 },
  connecting: { height: 112, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  checking: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  checkingText: { color: C.dim, fontSize: 14 },
  error: { color: C.text, backgroundColor: C.errorBg, padding: 12, borderRadius: 10, textAlign: 'center' },
  warn: { color: C.dim, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 4 },
  button: {
    borderRadius: 14, minHeight: 52, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
  },
  primary: { backgroundColor: C.accent, borderColor: C.accent },
  pressed: { opacity: 0.7 },
  buttonText: { color: C.text, fontSize: 17, fontWeight: '600' },
});
