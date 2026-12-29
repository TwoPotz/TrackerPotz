import { useEffect, useState } from 'react';
import { loadContent } from '../riot/content';
import { DEMO_CAREER, DEMO_CONTENT, DEMO_MATCH, DEMO_STATS, withRealIcons } from '../riot/demo';
import { CareerView } from './Career';
import { Tabs } from './Tabs';
import { Team } from './Team';

export function Demo({ onExit }: { onExit: () => void }) {
  const [content, setContent] = useState(DEMO_CONTENT);
  useEffect(() => {
    let alive = true;
    loadContent().then((real) => alive && setContent(withRealIcons(real))).catch(() => {});
    return () => { alive = false; };
  }, []);
  return (
    <Tabs
      exitLabel="Exit demo" onExit={onExit}
      live={<Team match={DEMO_MATCH} stats={DEMO_STATS} content={content} />}
      career={() => <CareerView career={DEMO_CAREER} content={content} />}
    />
  );
}
