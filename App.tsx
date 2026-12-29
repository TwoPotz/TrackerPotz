import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { createSession, type Session, type Tokens } from './src/riot/auth';
import { DEMO_CONTENT, DEMO_MATCH, DEMO_STATS } from './src/riot/demo';
import { Live } from './src/ui/Live';
import { Login } from './src/ui/Login';
import { Team } from './src/ui/Team';
import { C } from './src/ui/theme';

type Screen =
  | { at: 'home'; error?: string }
  | { at: 'login'; logout: boolean }
  | { at: 'connecting' }
  | { at: 'live'; session: Session }
  | { at: 'demo' };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ at: 'home' });

  const connect = async (tokens: Tokens) => {
    setScreen({ at: 'connecting' });
    try {
      setScreen({ at: 'live', session: await createSession(tokens) });
    } catch (e) {
      setScreen({ at: 'home', error: e instanceof Error ? e.message : 'No se pudo conectar' });
    }
  };
  // Con la cookie de Riot aún válida, esta pantalla renueva el token sin pedir datos.
  const relogin = useCallback(() => setScreen({ at: 'login', logout: false }), []);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={s.fill}>
        {screen.at === 'home' && (
          <View style={s.center}>
            <Text style={s.title}>TrackerPotz</Text>
            <Text style={s.text}>Tu equipo de Valorant, en vivo.</Text>
            {screen.error ? <Text style={s.error}>{screen.error}</Text> : null}
            <Button primary label="Iniciar sesión con Riot" onPress={() => setScreen({ at: 'login', logout: false })} />
            <Button label="Ver demo" onPress={() => setScreen({ at: 'demo' })} />
            <Text style={s.warn}>
              App no oficial. Usa una API sin soporte de Riot y puede conllevar sanciones en tu cuenta.
            </Text>
          </View>
        )}
        {screen.at === 'login' && (
          <Login logout={screen.logout} onTokens={connect} onCancel={() => setScreen({ at: 'home' })} />
        )}
        {screen.at === 'connecting' && (
          <View style={s.center}>
            <ActivityIndicator color={C.accent} />
            <Text style={s.text}>Conectando con Riot…</Text>
          </View>
        )}
        {screen.at === 'live' && (
          <>
            <Top label="Cerrar sesión" onPress={() => setScreen({ at: 'login', logout: true })} />
            <Live session={screen.session} onExpired={relogin} />
          </>
        )}
        {screen.at === 'demo' && (
          <>
            <Top label="Salir de la demo" onPress={() => setScreen({ at: 'home' })} />
            <Team match={DEMO_MATCH} stats={DEMO_STATS} content={DEMO_CONTENT} />
          </>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Top({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={s.top} accessibilityRole="button">
      <Text style={s.link}>{label}</Text>
    </Pressable>
  );
}

function Button({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.button, primary && s.primary, pressed && s.pressed]}
    >
      <Text style={[s.buttonText, primary && s.primaryText]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'stretch', justifyContent: 'center', padding: 24, gap: 12 },
  title: { color: C.text, fontSize: 34, fontWeight: '800', textAlign: 'center' },
  text: { color: C.dim, fontSize: 16, textAlign: 'center', marginBottom: 16 },
  error: { color: C.accent, textAlign: 'center', marginBottom: 8 },
  warn: { color: C.dim, fontSize: 12, textAlign: 'center', marginTop: 16 },
  button: { borderRadius: 12, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  primary: { backgroundColor: C.accent, borderColor: C.accent },
  pressed: { opacity: 0.7 },
  buttonText: { color: C.text, fontSize: 16, fontWeight: '600' },
  primaryText: { color: '#14080a' },
  top: { alignSelf: 'flex-end', paddingHorizontal: 16, height: 44, justifyContent: 'center' },
  link: { color: C.dim, fontSize: 15 },
});
