import { loadContent, type Content } from './content';

let loading: Promise<Content> | null = null;

/** The public catalog, requested once per run and shared; a failure isn't kept, so it can be retried. */
export function getCatalog(): Promise<Content> {
  loading ??= loadContent().catch((e) => { loading = null; throw e; });
  return loading;
}

const WAITS_MS = [2_000, 5_000, 15_000, 30_000];

/** Delivers the catalog when it arrives, retrying a few times. Returns how to stop. */
export function watchCatalog(onLoad: (content: Content) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let alive = true;
  const load = (failures: number) => {
    getCatalog().then(
      (content) => { if (alive) onLoad(content); },
      () => { if (alive && failures < WAITS_MS.length) timer = setTimeout(load, WAITS_MS[failures], failures + 1); },
    );
  };
  load(0);
  return () => { alive = false; clearTimeout(timer); };
}
