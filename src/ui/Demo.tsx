import { useEffect, useState } from 'react';
import { loadContent } from '../riot/content';
import { DEMO_CONTENT, DEMO_MATCH, DEMO_STATS, withRealIcons } from '../riot/demo';
import { Team } from './Team';

export function Demo() {
  const [content, setContent] = useState(DEMO_CONTENT);
  useEffect(() => {
    let alive = true;
    loadContent().then((real) => alive && setContent(withRealIcons(real))).catch(() => {});
    return () => { alive = false; };
  }, []);
  return <Team match={DEMO_MATCH} stats={DEMO_STATS} content={content} />;
}
