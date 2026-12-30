import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Logo } from './Logo';
import { C, F } from './theme';

export function Waiting({ error, onDemo }: { error?: string; onDemo: () => void }) {
  return (
    <View style={s.page}>
      <Logo width={96} />
      <Text style={s.title}>Open Valorant</Text>
      <Text style={s.text}>TrackerPotz uses the account signed in to your Riot Client. Switch accounts there and it follows.</Text>
      {error ? <Text style={s.error}>{error}. Retrying…</Text> : null}
      <Pressable onPress={onDemo} accessibilityRole="button" style={({ pressed }) => [s.button, pressed && s.pressed]}>
        <Text style={s.buttonText}>View demo</Text>
      </Pressable>
      <Text style={s.warn}>
        Unofficial app. It uses an API Riot doesn’t support, and your account could be penalized.
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },
  title: { color: C.text, fontFamily: F.bold, fontSize: 38, marginTop: 12 },
  text: { color: C.dim, fontSize: 16, lineHeight: 23, textAlign: 'center', maxWidth: 340 },
  error: { color: C.text, backgroundColor: C.errorBg, padding: 10, borderRadius: 8, textAlign: 'center' },
  button: { minHeight: 46, paddingHorizontal: 28, justifyContent: 'center', borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, marginTop: 8 },
  pressed: { opacity: 0.7 },
  buttonText: { color: C.text, fontSize: 16, fontWeight: '600' },
  warn: { color: C.dim, fontSize: 12, lineHeight: 17, textAlign: 'center', maxWidth: 320, marginTop: 16 },
});
