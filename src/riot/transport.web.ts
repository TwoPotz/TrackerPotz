import { invoke } from '@tauri-apps/api/core';
import type { Transport } from './transport';

/** En PC las peticiones salen desde Rust, que limita a qué hosts se puede llamar. */
export const transport: Transport = (url, { method, headers, body }) =>
  invoke('http_request', { url, method, headers, body: body ?? null });
