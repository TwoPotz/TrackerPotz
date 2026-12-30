import { useEffect, useMemo, useState } from 'react';
import { riotApi } from '../riot/api';
import type { Session } from '../riot/auth';
import { EMPTY_CONTENT, loadContent } from '../riot/content';
import { StatsLoader } from '../riot/stats';
import { Career } from './Career';
import { Live } from './Live';
import { Tabs } from './Tabs';

type Props = { session: Session; onExpired: () => void; onSignOut?: () => void };

export function Main({ session, onExpired, onSignOut }: Props) {
  const [content, setContent] = useState(EMPTY_CONTENT);
  const [inMatch, setInMatch] = useState(false);
  const [name, setName] = useState('');
  const { api, loader } = useMemo(() => {
    const client = riotApi(session);
    return { api: client, loader: new StatsLoader(client) };
  }, [session]);

  useEffect(() => {
    let alive = true;
    loadContent().then((c) => alive && setContent(c)).catch(() => {});
    api.names([session.puuid])
      .then((r) => { if (alive && r?.[0]?.GameName) setName(`${r[0].GameName}#${r[0].TagLine}`); })
      .catch(() => {});
    return () => { alive = false; };
  }, [api, session.puuid]);

  const shared = { api, loader, me: session.puuid, content, onExpired };
  return (
    <Tabs
      inMatch={inMatch}
      live={<Live {...shared} onMatch={setInMatch} />}
      career={(active) => <Career {...shared} active={active} name={name} exitLabel="Sign out" onExit={onSignOut} />}
    />
  );
}
