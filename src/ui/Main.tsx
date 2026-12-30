import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Session } from '../riot/auth';
import { EMPTY_CONTENT, loadContent } from '../riot/content';
import { SessionKeeper, type Renew } from '../riot/session';
import { StatsLoader } from '../riot/stats';
import { Career } from './Career';
import { Live } from './Live';
import { Tabs } from './Tabs';

type Props = {
  /** May change to a newer one for the same account. For another account, mount Main again with a new `key`. */
  session: Session;
  /** Gets a new token without asking anything. Without it, `onExpired` has to bring a new `session`. */
  renew?: Renew;
  onExpired?: () => void;
  /** The player has to sign in again; what's on screen stays. */
  onSignIn?: () => void;
  onSignOut?: () => void;
};
const nothing = () => {};

export function Main({ session, renew, onExpired = nothing, onSignIn, onSignOut }: Props) {
  const [content, setContent] = useState(EMPTY_CONTENT);
  const [inMatch, setInMatch] = useState(false);
  // One keeper, API and loader for the whole life of the screen: a new token must not lose loaded stats.
  const [{ keeper, api, loader }] = useState(() => {
    const created = new SessionKeeper(session, renew);
    return { keeper: created, api: created.api, loader: new StatsLoader(created.api) };
  });
  const status = useSyncExternalStore(keeper.subscribe, keeper.getStatus, keeper.getStatus);

  useEffect(() => keeper.adopt(session), [keeper, session]);
  useEffect(() => {
    let alive = true;
    loadContent((c) => { if (alive) setContent(c); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const shared = { api, loader, me: session.puuid, content, onExpired };
  return (
    <Tabs
      inMatch={inMatch}
      live={<Live {...shared} onMatch={setInMatch} connected={status === 'ok'} />}
      career={(active) => <NamedCareer {...shared} active={active} inMatch={inMatch} exitLabel="Sign out" onExit={onSignOut} />}
      action={status !== 'ok' && onSignIn
        ? { label: status === 'signin' ? 'Sign in again' : 'Reconnect', onPress: onSignIn } : undefined}
    />
  );
}

/** Asks for the player's own name only once Career is open, to keep startup requests to the match. */
function NamedCareer(props: Omit<Parameters<typeof Career>[0], 'name'>) {
  const { api, me } = props;
  const [name, setName] = useState('');
  useEffect(() => {
    let alive = true;
    api.names([me])
      .then((r) => { if (alive && r?.[0]?.GameName) setName(`${r[0].GameName}#${r[0].TagLine}`); })
      .catch(() => {});
    return () => { alive = false; };
  }, [api, me]);
  return <Career {...props} name={name} />;
}
