import { useEffect, useState } from 'react';
import { loadContent } from '../riot/content';
import { DEMO_CONTENT, DEMO_MATCH, DEMO_PARTIES, DEMO_STATS, demoCareer, withRealIcons } from '../riot/demo';
import type { CareerQueue } from '../riot/career';
import { CareerView } from './Career';
import { Tabs } from './Tabs';
import { Team } from './Team';

export function Demo({ onExit }: { onExit: () => void }) {
  const [content, setContent] = useState(DEMO_CONTENT);
  const [queue, setQueue] = useState<CareerQueue>('competitive');
  useEffect(() => {
    let alive = true;
    loadContent().then((real) => alive && setContent(withRealIcons(real))).catch(() => {});
    return () => { alive = false; };
  }, []);
  return (
    <Tabs
      inMatch
      live={<Team match={DEMO_MATCH} stats={DEMO_STATS} parties={DEMO_PARTIES} content={content} />}
      career={() => <CareerView career={demoCareer(queue)} content={content} queue={queue} onQueue={setQueue} name="You#LAN" exitLabel="Exit demo" onExit={onExit} />}
    />
  );
}
