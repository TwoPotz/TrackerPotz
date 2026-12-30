import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RiotApi } from '../riot/api';
import { CareerCache } from '../riot/career';
import type { Content } from '../riot/content';
import { HttpError } from '../riot/http';
import { fetchLive, type LiveMatch, type MyParty, type Player } from '../riot/live';
import { PartyTracker } from '../riot/parties';
import { advance, failed, newTrack, nextProbe, waitFor, type Phase, type Track } from '../riot/polling';
import { scoutTeam } from '../riot/scouting';
import type { StatsLoader } from '../riot/stats';
import { AgentSelect } from './AgentSelect';
import { Career } from './Career';
import { PlayerSheet } from './PlayerSheet';
import { Team } from './Team';
import { TeamInsights } from './TeamInsights';
import { isForeground, onForeground } from './foreground';
import { useKeepAwake } from './keepAwake';
import { Radar } from './motion';
import { canOpen } from './teamStats';
import { C, F } from './theme';
import { useSharedMatches } from './useSharedMatches';
import { useStats } from './useStats';

type Props = { api: RiotApi; loader: StatsLoader; me: string; content: Content; onExpired: () => void;
  onMatch: (inMatch: boolean) => void;
  /** False while the token is no good; when it's back, the match is checked at once. */
  connected?: boolean;
};

export function Live({ api, loader, me, content, onExpired, onMatch, connected = true }: Props) {
  useKeepAwake();
  const track = useRef<Track>(undefined);
  track.current ??= newTrack(Date.now());
  // Each value keeps its identity when a poll brings nothing new, so React has nothing to do.
  const [match, setMatch] = useState<LiveMatch | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [cancelled, setCancelled] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const names = useMemo(() => new Map<string, string>(), []);
  const mine = useMemo<MyParty>(() => ({ matchId: '', members: new Set() }), []);
  const { stats, retry } = useStats(loader, match?.players, onExpired);
  // Changes with the players, and that mustn't restart the polling.
  const retryStats = useRef(retry);
  retryStats.current = retry;

  // `stats` and `shared` change whenever another match finishes loading.
  const shared = useSharedMatches(api, loader, match, onExpired);
  const [tracker] = useState(() => new PartyTracker());
  const parties = useMemo(() => (match ? tracker.update(match, loader.loaded) : {}), [match, stats, shared, loader, tracker]);
  const scout = useMemo(() => (match?.phase !== 'pregame' ? null : scoutTeam({
    match, stats, loaded: loader.loaded, content, meLocked: match.players.some((p) => p.isMe && p.pick === 'locked'),
  })), [match, stats, loader, content]);

  const [opened, setOpened] = useState<Player | null>(null);
  const close = useCallback(() => setOpened(null), []);
  const [careers] = useState(() => new Map<string, CareerCache>());
  // The match may end while reading, but a player who hides meanwhile is closed.
  const now = opened && (match?.players.find((p) => p.puuid === opened.puuid) ?? opened);
  const shown = now && canOpen(now) ? opened : null;
  useEffect(() => { if (opened && !shown) setOpened(null); }, [opened, shown]);

  // Agent select and its match can share an ID, and both deserve the buzz.
  const moment = match ? `${match.phase} ${match.id}` : null;
  useEffect(() => {
    onMatch(moment !== null);
    if (moment) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [moment, onMatch]);

  useEffect(() => {
    let alive = true;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async (full: boolean) => {
      if (busy || !alive || !isForeground()) return;
      busy = true;
      clearTimeout(timer);
      let rateLimited = false;
      try {
        const before = track.current!;
        const live = await fetchLive(api, me, names, full ? 'full' : nextProbe(before), before.match, mine);
        if (!alive) return;
        const now = advance(before, live, Date.now());
        track.current = now;
        setMatch(now.match);
        setPhase(now.phase);
        setCancelled(now.cancelled);
        setChecked(true);
        setError(null);
        retryStats.current();
      } catch (e) {
        if (!alive) return;
        track.current = failed(track.current!);
        if (e instanceof HttpError && e.expired) return onExpired();
        rateLimited = e instanceof HttpError && e.status === 429;
        setError(e instanceof HttpError ? e.message : 'Can’t reach Riot');
      } finally {
        busy = false;
        // No polling in the background; the listener resumes on return.
        if (alive && isForeground()) {
          timer = setTimeout(() => poll(false), waitFor(track.current!, Date.now(), rateLimited));
        }
      }
    };

    poll(true);
    const unsubscribe = onForeground((foreground) => {
      if (foreground) poll(true);
      else clearTimeout(timer);
    });
    return () => { alive = false; clearTimeout(timer); unsubscribe(); };
  }, [api, names, mine, me, onExpired, connected]);

  return (
    <View style={s.fill}>
      {error ? <Text style={s.error}>{error}. Retrying…</Text> : null}
      {match?.phase === 'pregame' ? (
        <AgentSelect
          match={match} starting={phase === 'starting'} stats={stats} parties={parties} content={content}
          insights={scout ? <TeamInsights scout={scout} content={content} mapId={match.mapId} /> : null}
          onOpen={setOpened}
        />
      ) : match ? (
        <Team match={match} stats={stats} parties={parties} content={content} onOpen={setOpened} />
      ) : (
        <View style={s.center}>
          <Radar />
          <Text style={s.title}>{cancelled ? 'Agent select ended' : checked ? 'Not in a match' : 'Looking for a match…'}</Text>
          <Text style={s.text}>
            {cancelled ? 'The match didn’t start. Your next one will show up here.'
              : 'Your team shows up in agent select, and the enemy team once the match starts.'}
          </Text>
        </View>
      )}
      <PlayerSheet player={shown} onClose={close}>
        {(p) => (
          <Career
            api={api} loader={loader} me={p.puuid} known={careerOf(careers, p.puuid)} content={content} active={shown !== null}
            onExpired={onExpired} name={p.name ?? ''} theirs={!p.isMe} exitLabel="Done" onExit={close}
          />
        )}
      </PlayerSheet>
    </View>
  );
}

/** A full match; each career keeps its twenty matches in memory. */
const MAX_CAREERS = 10;

/** So that opening the same player again shows at once what was loaded. */
function careerOf(careers: Map<string, CareerCache>, puuid: string): CareerCache {
  const known = careers.get(puuid);
  if (known) return known;
  const created = new CareerCache(puuid);
  careers.set(puuid, created);
  if (careers.size > MAX_CAREERS) careers.delete(careers.keys().next().value!);
  return created;
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  title: { color: C.text, fontFamily: F.bold, fontSize: 30 },
  text: { color: C.dim, fontSize: 15, textAlign: 'center' },
  error: { color: C.text, backgroundColor: C.errorBg, padding: 10, textAlign: 'center' },
});
