import { AppState } from 'react-native';

export const isForeground = () => AppState.currentState !== 'background';

/** Reports moves to the foreground or background; returns how to stop listening. */
export function onForeground(listener: (foreground: boolean) => void): () => void {
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'inactive') listener(state === 'active');
  });
  return () => sub.remove();
}
