import { HttpError } from './http';

/**
 * Three hide most of the latency and already fill a mobile connection: in simulation, six are only
 * 3% faster there. It also leaves connections free for the match polling.
 */
const MAX_ACTIVE = 3;

/** Who wants a request and how soon; lower ranks go first. */
export type Claim = { owner: string; rank: number };

type Task = {
  key: string; claims: Map<string, number>; send: () => Promise<any>;
  promise: Promise<any>; resolve: (v: any) => void; reject: (e: unknown) => void;
};

/** The request was no longer needed and never went out. */
export class DroppedError extends Error {}

export class RequestQueue {
  private waiting: Task[] = [];
  private active = new Set<Task>();

  /** The same key while waiting or on its way is a single request, as urgent as its most urgent claim. */
  add<T>(key: string, send: () => Promise<T>, { owner, rank }: Claim): Promise<T> {
    let task = [...this.active, ...this.waiting].find((t) => t.key === key);
    if (!task) {
      let resolve!: Task['resolve'], reject!: Task['reject'];
      const promise = new Promise<any>((res, rej) => { resolve = res; reject = rej; });
      this.waiting.push((task = { key, claims: new Map(), send, promise, resolve, reject }));
      // Deferred so that everything added together is sorted before the first one leaves.
      Promise.resolve().then(() => this.next());
    }
    task.claims.set(owner, Math.min(rank, task.claims.get(owner) ?? Infinity));
    return task.promise;
  }

  /** Removes what only this owner was waiting for. */
  drop(owner: string) {
    this.reject((t) => t.claims.delete(owner) && t.claims.size === 0, new DroppedError());
  }

  private reject(which: (t: Task) => boolean, error: unknown) {
    const out = this.waiting.filter(which);
    this.waiting = this.waiting.filter((t) => !out.includes(t));
    for (const t of out) t.reject(error);
  }

  private next() {
    while (this.active.size < MAX_ACTIVE && this.waiting.length) {
      const rank = (t: Task) => Math.min(...t.claims.values());
      const task = this.waiting.reduce((best, t) => (rank(t) < rank(best) ? t : best));
      this.waiting.splice(this.waiting.indexOf(task), 1);
      this.active.add(task);
      this.run(task);
    }
  }

  private async run(task: Task) {
    try {
      task.resolve(await task.send());
    } catch (e) {
      // With an expired token the rest would fail too, one by one.
      if (e instanceof HttpError && e.expired) this.reject(() => true, e);
      task.reject(e);
    }
    this.active.delete(task);
    this.next();
  }
}
