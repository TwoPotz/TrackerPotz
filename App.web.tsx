import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { useFonts } from 'expo-font';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Session } from './src/riot/auth';
import { desktopSession, sameAccount } from './src/riot/desktop';
import { isForeground, onForeground } from './src/ui/foreground';
import { Demo } from './src/ui/Demo';
import { Main } from './src/ui/Main';
import { Waiting } from './src/ui/Waiting';
import { C } from './src/ui/theme';

const CHECK_MS = 15_000;

/** Versión de PC: sigue a la cuenta que esté abierta en el Riot Client, sin login propio. */
export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string>();
  const [demo, setDemo] = useState(false);
  const [fontsLoaded, fontError] = useFonts({ BarlowCondensed_600SemiBold, BarlowCondensed_700Bold });
  const renew = useRef(false);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const check = async () => {
      // Con la ventana minimizada no se consulta nada.
      if (busy || !isForeground()) return;
      busy = true;
      try {
        const next = await desktopSession();
        if (!alive) return;
        setError(undefined);
        const force = renew.current;
        renew.current = false;
        setSession((prev) => (!force && sameAccount(prev, next) ? prev : next));
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      } finally {
        busy = false;
      }
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    const unsubscribe = onForeground((foreground) => { if (foreground) check(); });
    return () => { alive = false; clearInterval(timer); unsubscribe(); };
  }, []);

  // El Riot Client renueva el token por su cuenta; se recoge en la siguiente revisión.
  const onExpired = useCallback(() => { renew.current = true; }, []);

  if (!fontsLoaded && !fontError) return <View style={s.fill} />;
  return (
    <SafeAreaProvider style={s.fill}>
      <View style={s.page}>
        {demo ? <Demo onExit={() => setDemo(false)} />
          : session ? <Main key={session.puuid} session={session} onExpired={onExpired} />
          : <Waiting error={error} onDemo={() => setDemo(true)} />}
      </View>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' },
});
