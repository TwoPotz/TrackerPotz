import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { authRequest, carriesToken, needsLogin, parseRedirect, type Tokens } from '../riot/auth';

const TIMEOUT_MS = 12_000;

/** `signin`: Riot wants the player to sign in. `riot`: its servers failed. `offline`: no answer. */
export type SilentFailure = 'signin' | 'riot' | 'offline';
type Props = { onTokens: (t: Tokens) => void; onFail: (reason: SilentFailure) => void };

/**
 * Checks whether the Riot cookie kept by the WebView is still alive. If so, Riot redirects with a
 * new token without asking for anything; if not, it gives up and says why. It answers exactly once.
 */
export function AutoLogin({ onTokens, onFail }: Props) {
  const [request] = useState(authRequest);
  const done = useRef(false);
  const finish = (action: () => void) => {
    if (done.current) return;
    done.current = true;
    action();
  };
  const fail = useRef(onFail);
  fail.current = onFail;
  useEffect(() => {
    const timer = setTimeout(() => finish(() => fail.current('offline')), TIMEOUT_MS);
    return () => { done.current = true; clearTimeout(timer); };
  }, []);

  /** True if the page must not load. */
  const capture = (url: string) => {
    const tokens = parseRedirect(url, request.nonce);
    if (tokens) finish(() => onTokens(tokens));
    else if (carriesToken(url) || needsLogin(url)) finish(() => onFail('signin'));
    return tokens !== null || carriesToken(url) || needsLogin(url);
  };
  return (
    <View style={s.hidden} pointerEvents="none" accessibilityElementsHidden>
      <WebView
        source={{ uri: request.url }}
        originWhitelist={['https://*']}
        onShouldStartLoadWithRequest={(r) => !capture(r.url)}
        onNavigationStateChange={(n) => { capture(n.url); }}
        onHttpError={({ nativeEvent: { statusCode } }) =>
          finish(() => onFail(statusCode >= 500 || statusCode === 429 ? 'riot' : 'signin'))}
        onError={() => finish(() => onFail('offline'))}
      />
    </View>
  );
}

const s = StyleSheet.create({ hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 } });
