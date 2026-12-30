import { listen } from '@tauri-apps/api/event';

// WebView2 no cambia document.visibilityState al minimizar, así que lo avisa Rust.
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
