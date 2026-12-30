import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { useFonts } from 'expo-font';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { desktopSession, type DesktopSession } from './src/riot/desktop';
import { isForeground, onForeground } from './src/ui/foreground';
import { Demo } from './src/ui/Demo';
import { Main } from './src/ui/Main';
import { Pin } from './src/ui/Pin';
import { Waiting } from './src/ui/Waiting';
import { C } from './src/ui/theme';

/** Quicker while waiting, to notice Valorant opening. Each check is at most one request to this computer. */
const CHECK_MS = { waiting: 5_000, open: 15_000 };

/** Windows version: follows the account signed in to the Riot Client, with no sign-in of its own. */
export default function App() {
  const [session, setSession] = useState<DesktopSession | null>(null);
  const [error, setError] = useState<string>();
  const [demo, setDemo] = useState(false);
  const [fontsLoaded, fontError] = useFonts({ BarlowCondensed_600SemiBold, BarlowCondensed_700Bold });
  const expired = useRef(() => {});

  useEffect(() => {
    let alive = true;
    let busy = false;
    let renew = false;
    let current: DesktopSession | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      // Nothing is requested while the window is minimized.
      if (busy || !alive || !isForeground()) return;
      busy = true;
      clearTimeout(timer);
      try {
        const next = await desktopSession(current, renew);
        if (!alive) return;
        if (next !== current) renew = false;
        current = next;
        setError(undefined);
        setSession(next);
      } catch (e) {
        // A slow answer isn't a closed game: the current match stays on screen.
        if (alive) setError(e instanceof Error ? e.message : String(e));
      } finally {
        busy = false;
        if (alive && isForeground()) timer = setTimeout(check, current ? CHECK_MS.open : CHECK_MS.waiting);
      }
    };
    // Riot rejected the token: ask for the new one now, and keep asking on each check until it changes.
    expired.current = () => {
      if (renew) return;
      renew = true;
      check();
    };
    check();
    const unsubscribe = onForeground((foreground) => {
      if (foreground) check();
      else clearTimeout(timer);
    });
    return () => { alive = false; clearTimeout(timer); unsubscribe(); };
  }, []);

  const onExpired = useCallback(() => expired.current(), []);

  if (!fontsLoaded && !fontError) return <View style={s.fill} />;
  return (
    <SafeAreaProvider style={s.fill}>
      <View style={s.page}>
        {demo ? <Demo onExit={() => setDemo(false)} />
          : session ? <Main key={`${session.puuid} ${session.region}`} session={session} onExpired={onExpired} />
          : <Waiting error={error} onDemo={() => setDemo(true)} />}
        <Pin />
      </View>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' },
});
