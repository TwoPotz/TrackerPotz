import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { AUTHORIZE_URL, LOGOUT_URL, parseRedirect, type Tokens } from '../riot/auth';
import { C } from './theme';

type Props = { logout: boolean; onTokens: (t: Tokens) => void; onCancel: () => void };

/** Riot's real page. The app only watches the final URL; it injects no JS and never reads the form. */
export function Login({ logout, onTokens, onCancel }: Props) {
  const [url, setUrl] = useState(logout ? LOGOUT_URL : AUTHORIZE_URL);
  const [host, setHost] = useState('auth.riotgames.com');
  const done = useRef(false);

  const capture = (next: string) => {
    const tokens = parseRedirect(next);
    if (tokens && !done.current) {
      done.current = true;
      onTokens(tokens);
    }
    return tokens !== null;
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
        onLoadEnd={() => { if (url === LOGOUT_URL) setUrl(AUTHORIZE_URL); }}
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
