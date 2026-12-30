import { riotApi, type RiotApi } from './api';
import type { Session } from './auth';
import { HttpError } from './http';

/** `signin`: Riot wants the player to sign in. `offline`: worth trying again later. */
export type RenewFailure = 'signin' | 'offline';
export type Renew = (old: Session) => Promise<Session | RenewFailure>;
/** `ok` also covers a renewal in progress and a failed one while the current token still works. */
export type SessionStatus = 'ok' | RenewFailure;

/** Tokens last an hour. Renewing early means that a match never waits for it. */
const EARLY_MS = 5 * 60_000;
/** A token rejected sooner than this was never good, so renewing over and over wouldn't help. */
const YOUNG_MS = 60_000;
const WAITS_MS = [10_000, 20_000, 40_000, 60_000];

const isExpired = (e: unknown): e is HttpError => e instanceof HttpError && e.expired;

/**
 * Keeps one account's session alive behind a stable API object, so the screens and the data already
 * loaded survive a new token. Requests that hit an expired token wait for the renewal and repeat once.
 *
 * It can't loop: one renewal at a time, growing waits after a failure, and it stops for good when
 * Riot asks to sign in or rejects two new tokens in a row. `adopt` starts it again.
 */
export class SessionKeeper {
  readonly api: RiotApi;
  private status: SessionStatus = 'ok';
  private listeners = new Set<() => void>();
  private since = Date.now();
  private renewing: Promise<Session | null> | null = null;
  private release: () => void = () => {};
  private failures = 0;
  private rejections = 0;
  private retryAt = 0;
  /** Riot's answer to the current token once it's known to be useless; saves asking again. */
  private rejected: HttpError | null = null;

  constructor(private session: Session, private attempt?: Renew) {
    let from = session;
    let client = riotApi(session);
    const bound = (s: Session) => {
      if (s !== from) { from = s; client = riotApi(s); }
      return client;
    };
    this.api = Object.fromEntries((Object.keys(client) as (keyof RiotApi)[]).map((name) =>
      [name, (...args: any[]) => this.call((s) => (bound(s)[name] as any)(...args))])) as RiotApi;
  }

  getStatus = () => this.status;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Takes a session for the same account obtained elsewhere, such as a normal sign-in. */
  adopt(session: Session) {
    if (session === this.session) return;
    this.replace(session);
    this.rejections = 0;
    this.release();
  }

  private replace(session: Session) {
    this.session = session;
    this.since = Date.now();
    this.failures = 0;
    this.retryAt = 0;
    this.rejected = null;
    this.setStatus('ok');
  }

  private async call<T>(request: (s: Session) => Promise<T>): Promise<T> {
    const expiresAt = this.session.expiresAt ?? Infinity;
    if (this.rejected || Date.now() >= expiresAt) await this.renew(this.session);
    else if (Date.now() >= expiresAt - EARLY_MS) this.renew(this.session);
    if (this.rejected) throw this.rejected;

    const used = this.session;
    try {
      return await request(used);
    } catch (e) {
      this.note(e, used);
      if (!isExpired(e)) throw e;
      const next = await this.renew(used);
      if (!next) throw e;
      return request(next).catch((again) => { this.note(again, next); throw again; });
    }
  }

  private note(e: unknown, used: Session) {
    if (!isExpired(e) || used !== this.session || this.rejected) return;
    this.rejected = e;
    this.rejections = Date.now() - this.since < YOUNG_MS ? this.rejections + 1 : 0;
  }

  /** A session newer than `stale`, or null if there is none for now. Never rejects. */
  private renew(stale: Session): Promise<Session | null> {
    if (this.session !== stale) return Promise.resolve(this.session);
    if (this.renewing) return this.renewing;
    if (!this.attempt || this.status === 'signin' || Date.now() < this.retryAt) {
      // The token may have run out since the last failure.
      if (this.failures && this.status === 'ok') this.fail('offline', false);
      return Promise.resolve(null);
    }
    if (this.rejections > 1) {
      this.fail('signin');
      return Promise.resolve(null);
    }
    const job = new Promise<Session | null>((resolve) => {
      const settle = (result: Session | RenewFailure) => {
        // `adopt` may have got there first.
        if (this.renewing !== job) return;
        this.renewing = null;
        if (typeof result !== 'string') this.replace(result);
        else if (this.session === stale) this.fail(result);
        resolve(this.session === stale ? null : this.session);
      };
      this.release = () => { if (this.renewing === job) { this.renewing = null; resolve(this.session); } };
      Promise.resolve().then(() => this.attempt!(stale)).catch(() => 'offline' as const).then(settle);
    });
    this.renewing = job;
    return job;
  }

  private fail(reason: RenewFailure, count = true) {
    if (count) {
      this.retryAt = Date.now() + WAITS_MS[Math.min(this.failures, WAITS_MS.length - 1)];
      this.failures++;
    }
    const usable = !this.rejected && Date.now() < (this.session.expiresAt ?? Infinity);
    this.setStatus(reason === 'offline' && usable ? 'ok' : reason);
  }

  private setStatus(status: SessionStatus) {
    if (status === this.status) return;
    this.status = status;
    this.listeners.forEach((notify) => notify());
  }
}
