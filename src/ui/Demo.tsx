import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CareerQueue } from '../riot/career';
import { loadContent } from '../riot/content';
import {
  DEMO_AGENT_SELECT, DEMO_CONTENT, DEMO_MATCH, DEMO_PARTIES, DEMO_STATS, demoCareer, demoLoaded, withRealIcons,
} from '../riot/demo';
import type { Player } from '../riot/live';
import { scoutTeam } from '../riot/scouting';
import { AgentSelect } from './AgentSelect';
import { CareerView } from './Career';
import { PlayerSheet } from './PlayerSheet';
import { Tabs } from './Tabs';
import { Team } from './Team';
import { TeamInsights } from './TeamInsights';

/** Agent select comes first and becomes the match when its countdown ends, as in a real game. */
const SELECT_MS = 15_000;

export function Demo({ onExit }: { onExit: () => void }) {
  const [content, setContent] = useState(DEMO_CONTENT);
  const [queue, setQueue] = useState<CareerQueue>('competitive');
  const [opened, setOpened] = useState<Player | null>(null);
  const close = useCallback(() => setOpened(null), []);
  const [endsAt] = useState(() => Date.now() + SELECT_MS);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    let alive = true;
    loadContent((real) => { if (alive) setContent(withRealIcons(real)); }).catch(() => {});
    const timer = setTimeout(() => setStarted(true), SELECT_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  const select = useMemo(() => ({ ...DEMO_AGENT_SELECT, clock: { endsAt, remaining: SELECT_MS, state: '' } }), [endsAt]);
  const scout = useMemo(() => scoutTeam({ match: select, stats: DEMO_STATS, loaded: demoLoaded(), content }), [select, content]);
  return (
    <>
    <Tabs
      inMatch
      live={started ? <Team match={DEMO_MATCH} stats={DEMO_STATS} parties={DEMO_PARTIES} content={content} onOpen={setOpened} /> : (
        <AgentSelect
          match={select} stats={DEMO_STATS} parties={DEMO_PARTIES} content={content}
          insights={<TeamInsights scout={scout} content={content} mapId={select.mapId} />}
          onOpen={setOpened}
        />
      )}
      career={() => <CareerView career={demoCareer(queue)} content={content} queue={queue} onQueue={setQueue} name="You#LAN" exitLabel="Exit demo" onExit={onExit} />}
    />
    <PlayerSheet player={opened} onClose={close}>
      {(p) => (
        <CareerView
          career={demoCareer(queue, p.puuid)} content={content} queue={queue} onQueue={setQueue} name={p.name ?? ''}
          theirs={!p.isMe} exitLabel="Done" onExit={close}
        />
      )}
    </PlayerSheet>
    </>
  );
}
