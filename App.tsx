import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  createSession, explain, fetchClientVersion, OFFLINE, renewSession, RIOT_DOWN, type Session, type Tokens,
} from './src/riot/auth';
import { loadContent } from './src/riot/content';
import { AutoLogin, type SilentFailure } from './src/ui/AutoLogin';
import { Demo } from './src/ui/Demo';
import { onForeground } from './src/ui/foreground';
import { Home } from './src/ui/Home';
import { Login } from './src/ui/Login';
import { Main } from './src/ui/Main';
import { C } from './src/ui/theme';

type Screen =
  /** `retry`: the saved sign-in may still work, so check it again when the app comes back. */
  | { at: 'home'; error?: string; retry?: boolean }
  | { at: 'connecting' }
  | { at: 'live'; session: Session }
  | { at: 'demo' };

/** Public data that doesn't need a session, requested while the silent sign-in is running. */
function warmUp() {
  loadContent().catch(() => {});
  const version = fetchClientVersion();
  version.catch(() => {});
  return version;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>({ at: 'home' });
  // When the app opens: if the Riot session is still alive, go straight to the match.
  const [checking, setChecking] = useState(true);
  // Riot's page goes on top, so a match on screen survives signing in again.
  const [login, setLogin] = useState<'in' | 'out' | null>(null);
  const [renewal, setRenewal] = useState<{ done: (r: Tokens | SilentFailure) => void } | null>(null);
  const [early] = useState(warmUp);
  // Only the first sign-in uses it: hours later a patch may have changed the version.
  const version = useRef<Promise<string> | undefined>(early);
  // A newer sign-in or a sign-out cancels the one in progress.
  const attempt = useRef(0);
  const [fontsLoaded, fontError] = useFonts({ BarlowCondensed_600SemiBold, BarlowCondensed_700Bold });
  const fontsReady = fontsLoaded || fontError !== null;

  const connect = async (tokens: Tokens) => {
    const id = ++attempt.current;
    setChecking(false);
    setLogin(null);
    // Signing in again from a match: it stays on screen while the new session loads.
    setScreen((prev) => (prev.at === 'live' ? prev : { at: 'connecting' }));
    try {
      const job = createSession(tokens, version.current);
      version.current = undefined;
      const session = await job;
      if (id === attempt.current) setScreen({ at: 'live', session });
    } catch (e) {
      if (id === attempt.current) setScreen((prev) => (prev.at === 'live' ? prev : { at: 'home', error: explain(e), retry: true }));
    }
  };

  /** Repeats the silent sign-in in a hidden WebView while the match stays on screen. */
  const renew = useCallback(async (old: Session) => {
    const result = await new Promise<Tokens | SilentFailure>((done) => setRenewal({ done }));
    setRenewal(null);
    if (typeof result === 'string') return result === 'signin' ? result : 'offline';
    return (await renewSession(old, result)) ?? 'signin';
  }, []);

  const canRetry = screen.at === 'home' && screen.retry === true && !login;
  useEffect(() => {
    if (!canRetry) return;
    return onForeground((foreground) => {
      if (!foreground) return;
      setScreen({ at: 'home' });
      setChecking(true);
    });
  }, [canRetry]);

  const signIn = () => { setChecking(false); setLogin('in'); };
  const signOut = () => { attempt.current++; setRenewal(null); setScreen({ at: 'home' }); setLogin('out'); };

  // Home doesn't need the fonts; the other screens wait for them, normally less than for the session.
  const at = fontsReady ? screen.at : screen.at === 'home' ? 'home' : 'connecting';
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics} style={s.fill}>
      <StatusBar style="light" />
      <SafeAreaView style={s.fill} edges={['top', 'left', 'right']}>
        <View style={s.fill} accessibilityElementsHidden={login !== null}>
          {(at === 'home' || at === 'connecting') && (
            <Home
              checking={checking} connecting={at === 'connecting'} fontsReady={fontsReady}
              error={screen.at === 'home' ? screen.error : undefined}
              onSignIn={signIn}
              onDemo={() => { setChecking(false); setScreen({ at: 'demo' }); }}
            />
          )}
          {at === 'live' && screen.at === 'live' && (
            <Main
              key={`${screen.session.puuid} ${screen.session.region}`} session={screen.session}
              renew={renew} onSignIn={signIn} onSignOut={signOut}
            />
          )}
          {at === 'demo' && <Demo onExit={() => setScreen({ at: 'home' })} />}
        </View>
        {checking && (
          <AutoLogin
            onTokens={connect}
            onFail={(reason) => {
              setChecking(false);
              if (reason !== 'signin') setScreen({ at: 'home', error: reason === 'riot' ? RIOT_DOWN : OFFLINE, retry: true });
            }}
          />
        )}
        {renewal && <AutoLogin onTokens={renewal.done} onFail={renewal.done} />}
        {login && (
          <View style={StyleSheet.absoluteFill}>
            <Login
              logout={login === 'out'} onTokens={connect} onCancel={() => setLogin(null)}
              onError={(error) => {
                setLogin(null);
                setScreen((prev) => (prev.at === 'home' ? { at: 'home', error, retry: true } : prev));
              }}
            />
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({ fill: { flex: 1, backgroundColor: C.bg } });
