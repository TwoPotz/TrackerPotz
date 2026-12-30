import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RiotApi } from '../riot/api';
import type { Content } from '../riot/content';
import { HttpError } from '../riot/http';
import { fetchLive, type LiveMatch } from '../riot/live';
import { likelyParties } from '../riot/parties';
import type { StatsLoader } from '../riot/stats';
import { Team, type StatsState } from './Team';
import { isForeground, onForeground } from './foreground';
import { useKeepAwake } from './keepAwake';
import { Radar } from './motion';
import { C, F } from './theme';

const POLL_MS = { idle: 10_000, pregame: 5_000, ingame: 30_000 };

type Props = { api: RiotApi; loader: StatsLoader; me: string; content: Content; onExpired: () => void;
  onMatch: (inMatch: boolean) => void;
};

export function Live({ api, loader, me, content, onExpired, onMatch }: Props) {
  useKeepAwake();
  const [match, setMatch] = useState<LiveMatch | null>(null);
  const [stats, setStats] = useState<StatsState>({});
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  const names = useMemo(() => new Map<string, string>(), []);

  // `stats` changes whenever another player's recent matches finish loading.
  const parties = useMemo(() => (match ? likelyParties(match, loader.loaded) : {}), [match, stats, loader]);

  const matchId = match?.id;
  useEffect(() => {
    onMatch(matchId !== undefined);
    if (matchId) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [matchId, onMatch]);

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
        const live = await fetchLive(api, me, names);
        if (!alive) return;
        setMatch(live);
        setError(null);
        setChecked(true);
        if (live) wait = POLL_MS[live.phase];
        for (const p of live?.players ?? []) {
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
        // No polling in the background; the listener resumes on return.
        if (alive && isForeground()) timer = setTimeout(poll, wait);
      }
    };

    poll();
    const unsubscribe = onForeground((foreground) => {
      if (foreground) poll();
      else clearTimeout(timer);
    });
    return () => { alive = false; clearTimeout(timer); unsubscribe(); };
  }, [api, loader, names, me, onExpired]);

  return (
    <View style={s.fill}>
      {error ? <Text style={s.error}>{error}. Retrying…</Text> : null}
      {match ? (
        <Team match={match} stats={stats} parties={parties} content={content} />
      ) : (
        <View style={s.center}>
          <Radar />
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
  title: { color: C.text, fontFamily: F.bold, fontSize: 30 },
  text: { color: C.dim, fontSize: 15, textAlign: 'center' },
  error: { color: C.text, backgroundColor: C.errorBg, padding: 10, textAlign: 'center' },
});
