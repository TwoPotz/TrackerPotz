import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { riotApi } from '../riot/api';
import type { Session } from '../riot/auth';
import { EMPTY_CONTENT, loadContent } from '../riot/content';
import { HttpError } from '../riot/http';
import { fetchLive, type LiveMatch } from '../riot/live';
import { StatsLoader } from '../riot/stats';
import { Team, type StatsState } from './Team';
import { C } from './theme';

const POLL_MS = { idle: 10_000, pregame: 5_000, ingame: 30_000 };

export function Live({ session, onExpired }: { session: Session; onExpired: () => void }) {
  useKeepAwake();
  const [match, setMatch] = useState<LiveMatch | null>(null);
  const [stats, setStats] = useState<StatsState>({});
  const [content, setContent] = useState(EMPTY_CONTENT);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  const { api, loader, names } = useMemo(() => {
    const client = riotApi(session);
    return { api: client, loader: new StatsLoader(client), names: new Map<string, string>() };
  }, [session]);

  useEffect(() => {
    let alive = true;
    loadContent().then((c) => alive && setContent(c)).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = (e: unknown) => e instanceof HttpError && e.expired;

    const poll = async () => {
      if (busy || !alive) return;
      busy = true;
      clearTimeout(timer);
      let wait = POLL_MS.idle;
      try {
        const live = await fetchLive(api, session.puuid, names);
        if (!alive) return;
        setMatch(live);
        setError(null);
        setChecked(true);
        if (live) wait = POLL_MS[live.phase];
        for (const p of live?.players ?? []) {
          if (p.hidden) continue;
          loader.load(p.puuid).then(
            (r) => alive && setStats((prev) => ({ ...prev, [p.puuid]: r })),
            (e) => {
              if (!alive) return;
              if (expired(e)) onExpired();
              else setStats((prev) => ({ ...prev, [p.puuid]: 'error' }));
            },
          );
        }
      } catch (e) {
        if (!alive) return;
        if (expired(e)) return onExpired();
        setError(e instanceof HttpError ? e.message : 'Can’t reach Riot');
      } finally {
        busy = false;
        // En segundo plano no se consulta; al volver, el listener reanuda.
        if (alive && AppState.currentState !== 'background') timer = setTimeout(poll, wait);
      }
    };

    poll();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') poll();
      else if (state === 'background') clearTimeout(timer);
    });
    return () => { alive = false; clearTimeout(timer); sub.remove(); };
  }, [api, loader, names, session.puuid, onExpired]);

  return (
    <View style={s.fill}>
      {error ? <Text style={s.error}>{error}. Retrying…</Text> : null}
      {match ? (
        <Team match={match} stats={stats} content={content} />
      ) : (
        <View style={s.center}>
          <ActivityIndicator color={C.accent} />
          <Text style={s.title}>{checked ? 'Not in a match' : 'Looking for a match…'}</Text>
          <Text style={s.text}>Your team shows up in agent select, and the enemy team once the match starts.</Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  title: { color: C.text, fontSize: 20, fontWeight: '700' },
  text: { color: C.dim, fontSize: 15, textAlign: 'center' },
  error: { color: C.text, backgroundColor: '#5a2329', padding: 10, textAlign: 'center' },
});
