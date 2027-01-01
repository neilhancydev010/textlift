/**
 * Starts a module worker from a blob: URL that imports the real script.
 *
 * Why not new Worker(url) directly: a worker loaded from the network takes its
 * Content-Security-Policy from HTTP headers, which GitHub Pages can't set, so
 * it would have no policy at all. A blob: worker inherits the page's policy,
 * which means the "own origin only" rule covers the workers too.
 *
 * Messages that arrive while the script is still loading are held for it.
 * Otherwise a module with top-level await (HarfBuzz has one) would miss them.
 */
export function startWorker(scriptUrl: string): Worker {
  const absolute = new URL(scriptUrl, document.baseURI).href;
  const bootstrap = `
    const held = [];
    self.onmessage = (e) => held.push(e);
    import(${JSON.stringify(absolute)}).then(
      () => held.forEach((e) => self.onmessage(e)),
      (e) => setTimeout(() => { throw e; }),
    );`;
  const blobUrl = URL.createObjectURL(new Blob([bootstrap], { type: 'text/javascript' }));
  const worker = new Worker(blobUrl, { type: 'module' });
  // The worker has fetched the blob long before this; holding it longer leaks.
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
  return worker;
}

interface Reply<T> {
  id: number;
  result?: T;
  error?: { code: string; detail: string };
}

/** Request/response over a worker. Restarts after a crash. */
export class WorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private waiting = new Map<number, { resolve(v: unknown): void; reject(e: unknown): void }>();
  private readonly url: string;
  private readonly toError: (code: string, detail: string) => Error;

  constructor(url: string, toError: (code: string, detail: string) => Error) {
    this.url = url;
    this.toError = toError;
  }

  call<T>(message: object): Promise<T> {
    const worker = (this.worker ??= this.start());
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker.postMessage({ ...message, id });
    });
  }

  private start(): Worker {
    const worker = startWorker(this.url);
    worker.onmessage = ({ data }: MessageEvent<Reply<unknown>>) => {
      const job = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.error) job?.reject(this.toError(data.error.code, data.error.detail));
      else job?.resolve(data.result);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      worker.terminate();
      this.worker = null;
      const jobs = [...this.waiting.values()];
      this.waiting.clear();
      for (const j of jobs) j.reject(this.toError('memory', e.message));
    };
    return worker;
  }
}
