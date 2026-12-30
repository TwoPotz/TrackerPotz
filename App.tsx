import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { createSession, type Session, type Tokens } from './src/riot/auth';
import { AutoLogin } from './src/ui/AutoLogin';
import { Demo } from './src/ui/Demo';
import { Home } from './src/ui/Home';
import { Login } from './src/ui/Login';
import { Main } from './src/ui/Main';
import { C } from './src/ui/theme';

type Screen =
  | { at: 'home'; error?: string }
  | { at: 'login'; logout: boolean }
  | { at: 'connecting' }
  | { at: 'live'; session: Session }
  | { at: 'demo' };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ at: 'home' });
  // Solo al abrir la app: si la sesión de Riot sigue viva, entra directo a la partida.
  const [checking, setChecking] = useState(true);
  const [fontsLoaded, fontError] = useFonts({ BarlowCondensed_600SemiBold, BarlowCondensed_700Bold });

  const connect = async (tokens: Tokens) => {
    setChecking(false);
    setScreen({ at: 'connecting' });
    try {
      setScreen({ at: 'live', session: await createSession(tokens) });
    } catch (e) {
      setScreen({ at: 'home', error: e instanceof Error ? e.message : 'Couldn’t connect' });
    }
  };
  // Con la cookie de Riot aún válida, esta pantalla renueva el token sin pedir datos.
  const relogin = useCallback(() => setScreen({ at: 'login', logout: false }), []);

  if (!fontsLoaded && !fontError) return <View style={s.fill} />;
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={s.fill} edges={['top', 'left', 'right']}>
        {(screen.at === 'home' || screen.at === 'connecting') && (
          <Home
            checking={checking}
            error={screen.at === 'home' ? screen.error : undefined} connecting={screen.at === 'connecting'}
            onSignIn={() => { setChecking(false); setScreen({ at: 'login', logout: false }); }}
            onDemo={() => { setChecking(false); setScreen({ at: 'demo' }); }}
          />
        )}
        {checking && screen.at === 'home' && <AutoLogin onTokens={connect} onFail={() => setChecking(false)} />}
        {screen.at === 'login' && (
          <Login logout={screen.logout} onTokens={connect} onCancel={() => setScreen({ at: 'home' })} />
        )}
        {screen.at === 'live' && (
          <Main
            session={screen.session} onExpired={relogin}
            onSignOut={() => setScreen({ at: 'login', logout: true })}
          />
        )}
        {screen.at === 'demo' && <Demo onExit={() => setScreen({ at: 'home' })} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({ fill: { flex: 1, backgroundColor: C.bg } });
