import { useEffect, useMemo, useState } from 'react';
import { riotApi } from '../riot/api';
import type { Session } from '../riot/auth';
import { EMPTY_CONTENT, loadContent } from '../riot/content';
import { StatsLoader } from '../riot/stats';
import { Career } from './Career';
import { Live } from './Live';
import { Tabs } from './Tabs';

type Props = { session: Session; onExpired: () => void; onSignOut: () => void };

export function Main({ session, onExpired, onSignOut }: Props) {
  const [content, setContent] = useState(EMPTY_CONTENT);
  const { api, loader } = useMemo(() => {
    const client = riotApi(session);
    return { api: client, loader: new StatsLoader(client) };
  }, [session]);

  useEffect(() => {
    let alive = true;
    loadContent().then((c) => alive && setContent(c)).catch(() => {});
    return () => { alive = false; };
  }, []);

  const shared = { api, loader, me: session.puuid, content, onExpired };
  return (
    <Tabs
      exitLabel="Sign out" onExit={onSignOut}
      live={<Live {...shared} />}
      career={(active) => <Career {...shared} active={active} />}
    />
  );
}
