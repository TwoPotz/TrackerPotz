import { listen } from '@tauri-apps/api/event';

// WebView2 doesn't change document.visibilityState when minimized, so Rust reports it.
let foreground = true;
const listeners = new Set<(foreground: boolean) => void>();
listen<boolean>('minimized', ({ payload }) => {
  if (foreground === !payload) return;
  foreground = !payload;
  listeners.forEach((l) => l(foreground));
}).catch(() => {});

export const isForeground = () => foreground;

export function onForeground(listener: (foreground: boolean) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
