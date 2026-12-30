import { invoke } from '@tauri-apps/api/core';
import type { Transport } from './transport';

/** On Windows, requests go through Rust, which limits the hosts that can be called. */
export const transport: Transport = (url, { method, headers, body }) =>
  invoke('http_request', { url, method, headers, body: body ?? null });
