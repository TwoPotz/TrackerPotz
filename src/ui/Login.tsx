import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { authRequest, carriesToken, LOGOUT_URL, OFFLINE, parseRedirect, type Tokens } from '../riot/auth';
import { C } from './theme';

type Props = { logout: boolean; onTokens: (t: Tokens) => void; onCancel: () => void; onError: (message: string) => void };

/** Riot's real page. The app only watches the final URL; it injects no JS and never reads the form. */
export function Login({ logout, onTokens, onCancel, onError }: Props) {
  const [request] = useState(authRequest);
  const [url, setUrl] = useState(logout ? LOGOUT_URL : request.url);
  const [host, setHost] = useState('auth.riotgames.com');
  const done = useRef(false);

  const finish = (action: () => void) => {
    if (done.current) return;
    done.current = true;
    action();
  };
  /** True if the page must not load. */
  const capture = (next: string) => {
    const tokens = parseRedirect(next, request.nonce);
    if (tokens) finish(() => onTokens(tokens));
    else if (carriesToken(next)) finish(() => onError('That sign-in answer didn’t match this attempt. Try again.'));
    return tokens !== null || carriesToken(next);
  };

  return (
    <View style={s.fill}>
      <View style={s.bar}>
        <Pressable onPress={onCancel} hitSlop={12} accessibilityRole="button">
          <Text style={s.cancel}>Cancel</Text>
        </Pressable>
        <Text style={s.host} numberOfLines={1}>{host}</Text>
      </View>
      <WebView
        source={{ uri: url }}
        originWhitelist={['https://*']}
        // Returning false keeps the token from ever loading in the destination site.
        onShouldStartLoadWithRequest={(r) => !capture(r.url)}
        onNavigationStateChange={(n) => {
          capture(n.url);
          setHost(n.url.split('/')[2] ?? '');
        }}
        // Only if it really loaded: otherwise the old Riot session would still be open.
        onLoad={() => { if (url === LOGOUT_URL) setUrl(request.url); }}
        onError={() => finish(() => onError(OFFLINE))}
        startInLoadingState
        renderLoading={() => <ActivityIndicator style={StyleSheet.absoluteFill} color={C.accent} />}
        style={s.fill}
      />
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, height: 44 },
  cancel: { color: C.accent, fontSize: 16 },
  host: { color: C.dim, fontSize: 13, flex: 1, textAlign: 'right' },
});
