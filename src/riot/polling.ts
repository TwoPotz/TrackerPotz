import { reuse, type LiveMatch, type Probe } from './live';

/**
 * Decides what to ask Riot and when, with no timers or requests of its own.
 * - `closing`: everyone locked or time is nearly up, so the match can start at any moment.
 * - `starting`: agent select is gone and the match hasn't appeared yet.
 */
export type Phase = 'idle' | 'pregame' | 'closing' | 'starting' | 'ingame';

export type Track = {
  phase: Phase;
  /** Last known match; it's kept while `starting`. */
  match: LiveMatch | null;
  /** When the phase began. */
  since: number;
  /** Successful polls since the phase began. */
  polls: number;
  /** Failed polls in a row. */
  errors: number;
  /** The last agent select ended without a match. */
  cancelled: boolean;
};

export const newTrack = (now: number): Track =>
  ({ phase: 'idle', match: null, since: now, polls: 0, errors: 0, cancelled: false });

const CLOSING_MS = 5_000;
const START_GRACE_MS = 30_000;
const LONG_IDLE_MS = 5 * 60_000;
const CANCELLED_NOTICE_MS = 60_000;

const WAIT_MS: Record<Phase, number> = { idle: 7_500, pregame: 3_000, closing: 2_500, starting: 2_500, ingame: 30_000 };
const LONG_IDLE_WAIT_MS = 10_000;
const ERROR_WAIT_MS = 5_000;
const RATE_LIMIT_WAIT_MS = 15_000;
const MAX_WAIT_MS = 60_000;

function closing(m: LiveMatch, now: number): boolean {
  return !!m.finished
    || (m.players.length > 0 && m.players.every((p) => p.pick === 'locked'))
    || (m.clock !== undefined && now >= m.clock.endsAt - CLOSING_MS);
}

const stale = (m: LiveMatch, now: number) => m.clock !== undefined && now > m.clock.endsAt + START_GRACE_MS;

/** Agent select is gone: is the match loading, or did someone dodge? */
function mayStart(t: Track, now: number): boolean {
  if (t.phase === 'starting') return now - t.since < START_GRACE_MS;
  const m = t.match;
  if (m?.phase !== 'pregame') return false;
  if (stale(m, now)) return false;
  return !m.clock || closing(m, now);
}

/** The cheapest question that can reveal a change, with a full check every few polls in case it misses one. */
export function nextProbe({ phase, polls }: Track): Probe {
  switch (phase) {
    case 'idle': return polls % 3 === 2 ? 'full' : 'idle';
    case 'pregame': return polls % 5 === 4 ? 'full' : 'pregame';
    case 'closing': return polls % 5 === 4 ? 'full' : polls % 2 ? 'pregame' : 'core';
    case 'starting': return polls % 4 === 3 ? 'full' : 'core';
    case 'ingame': return polls % 2 ? 'core' : 'coreMatch';
  }
}

/** Applies a successful poll. */
export function advance(t: Track, live: LiveMatch | null, now: number): Track {
  let phase: Phase = 'idle';
  let match: LiveMatch | null = null;
  if (live) {
    match = reuse(t.match, live);
    phase = match.phase === 'ingame' ? 'ingame' : closing(match, now) ? 'closing' : 'pregame';
    // A `core` probe while starting returns the old agent select: that isn't news.
    if (t.phase === 'starting' && live === t.match) {
      phase = mayStart(t, now) ? 'starting' : 'idle';
      if (phase === 'idle') match = null;
    }
  } else if (mayStart(t, now)) {
    phase = 'starting';
    match = t.match;
  }
  const same = phase === t.phase;
  const since = same ? t.since : now;
  // Long after agent select, back from the background, there's no telling what happened to the match.
  const ended = t.phase === 'starting' || (t.match?.phase === 'pregame' && !stale(t.match, now));
  const cancelled = phase === 'idle' && (ended || (t.cancelled && now - since < CANCELLED_NOTICE_MS));
  return { phase, match, since, polls: same ? t.polls + 1 : 0, errors: 0, cancelled };
}

export const failed = (t: Track): Track => ({ ...t, errors: t.errors + 1 });

/** How long to wait before the next poll. */
export function waitFor(t: Track, now: number, rateLimited = false): number {
  const usual = t.phase === 'idle' && now - t.since >= LONG_IDLE_MS ? LONG_IDLE_WAIT_MS : WAIT_MS[t.phase];
  if (!t.errors) return usual;
  return Math.min(MAX_WAIT_MS, (rateLimited ? RATE_LIMIT_WAIT_MS : ERROR_WAIT_MS) * 2 ** (t.errors - 1));
}
