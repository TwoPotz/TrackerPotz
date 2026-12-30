import { AppState } from 'react-native';

export const isForeground = () => AppState.currentState !== 'background';

/** Avisa al pasar a primer o segundo plano; devuelve cómo dejar de escuchar. */
export function onForeground(listener: (foreground: boolean) => void): () => void {
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'inactive') listener(state === 'active');
  });
  return () => sub.remove();
}
