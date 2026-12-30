import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { AUTHORIZE_URL, needsLogin, parseRedirect, type Tokens } from '../riot/auth';

const TIMEOUT_MS = 12_000;
type Props = { onTokens: (t: Tokens) => void; onFail: () => void };

/**
 * Checks whether the Riot cookie kept by the WebView is still alive. If so, Riot redirects with a
 * new token without asking for anything; if not, it gives up and leaves the normal sign-in.
 */
export function AutoLogin({ onTokens, onFail }: Props) {
  const done = useRef(false);
  const finish = (action: () => void) => {
    if (done.current) return;
    done.current = true;
    action();
  };
  const fail = useRef(onFail);
  fail.current = onFail;
  useEffect(() => {
    const timer = setTimeout(() => finish(() => fail.current()), TIMEOUT_MS);
    return () => { done.current = true; clearTimeout(timer); };
  }, []);

  const capture = (url: string) => {
    const tokens = parseRedirect(url);
    if (tokens) finish(() => onTokens(tokens));
    return tokens !== null;
  };
  return (
    <View style={s.hidden} pointerEvents="none" accessibilityElementsHidden>
      <WebView
        source={{ uri: AUTHORIZE_URL }}
        originWhitelist={['https://*']}
        onShouldStartLoadWithRequest={(r) => !capture(r.url)}
        onNavigationStateChange={(n) => {
          if (!capture(n.url) && needsLogin(n.url)) finish(onFail);
        }}
        onError={() => finish(onFail)}
      />
    </View>
  );
}

const s = StyleSheet.create({ hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 } });
