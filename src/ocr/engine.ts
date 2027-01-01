/** One Tesseract worker, created when needed and thrown away to cancel. */
import { createWorker, PSM, type Worker as TesseractWorker } from 'tesseract.js';
import type { Word } from '../layout/types.ts';
import { toWords } from './words.ts';
import { corePath, langPath, prepareEngine, prepareLanguages, workerPath } from '../lib/assets.ts';

export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'Cancelled';
  }
}
export class OcrError extends Error {
  readonly outOfMemory: boolean;
  constructor(detail: string) {
    super(detail);
    this.name = 'OcrError';
    this.outOfMemory = /memory|OOM|abort|out of bounds|allocation/i.test(detail);
  }
}

export type OcrStage = 'language' | 'starting' | 'reading';
export type OnProgress = (stage: OcrStage, fraction: number) => void;

let worker: TesseractWorker | null = null;
let workerLanguages = '';
let onRecognise: ((fraction: number) => void) | null = null;
let fail: ((e: Error) => void) | null = null;

function discard(): void {
  void worker?.terminate();
  worker = null;
  workerLanguages = '';
}

async function ready(languages: readonly string[], onProgress: OnProgress, signal: AbortSignal): Promise<TesseractWorker> {
  const key = languages.join('+');
  if (worker && workerLanguages === key) return worker;
  discard();
  onProgress('language', 0);
  await Promise.all([prepareLanguages(languages, (f) => onProgress('language', f), signal), prepareEngine(signal)]);
  signal.throwIfAborted();
  onProgress('starting', 0);
  // createWorker never settles if setup fails, so failures arrive by errorHandler.
  const failed = new Promise<never>((_, reject) => (fail = reject));
  const starting = createWorker([...languages], 1, {
    workerPath,
    corePath: await corePath(),
    langPath,
    workerBlobURL: true, // so the worker inherits the page's CSP; see lib/worker.ts
    cacheMethod: 'none', // files are already kept by lib/assets.ts
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onRecognise?.(m.progress);
    },
    errorHandler: (e: unknown) => fail?.(new OcrError(String(e))),
  });
  // If setup is cancelled or fails, the worker still has to be stopped when it arrives.
  let wanted = true;
  starting.then(
    (w) => {
      if (!wanted) void w.terminate();
    },
    () => undefined,
  );
  try {
    const w = await Promise.race([starting, failed, aborted(signal)]);
    worker = w;
    workerLanguages = key;
    return w;
  } catch (e) {
    wanted = false;
    throw e;
  }
}

const aborted = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    if (signal.aborted) reject(new Cancelled());
    signal.addEventListener('abort', () => reject(new Cancelled()), { once: true });
  });

/**
 * Reads one prepared image. Tesseract can't stop part-way, so aborting
 * terminates the worker; the next call starts a new one.
 */
export async function recognise(
  image: Blob,
  languages: readonly string[],
  singleBlock: boolean,
  onProgress: OnProgress,
  signal: AbortSignal,
): Promise<Word[]> {
  const stop = aborted(signal);
  stop.catch(() => undefined);
  try {
    const w = await Promise.race([ready(languages, onProgress, signal), stop]);
    onRecognise = (f) => onProgress('reading', f);
    onProgress('reading', 0);
    const failed = new Promise<never>((_, reject) => (fail = reject));
    const job = (async () => {
      await w.setParameters({ tessedit_pageseg_mode: singleBlock ? PSM.SINGLE_BLOCK : PSM.AUTO });
      return w.recognize(image, {}, { blocks: true, text: false });
    })();
    const { data } = await Promise.race([job, failed, stop]);
    return toWords(data.blocks);
  } catch (e) {
    discard();
    if (signal.aborted) throw new Cancelled();
    throw e instanceof Error ? e : new OcrError(String(e));
  } finally {
    onRecognise = null;
    fail = null;
  }
}

/** Gives the memory back once a batch is over. */
export const releaseEngine = discard;
