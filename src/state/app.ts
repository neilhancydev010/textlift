/** App state and everything that changes it. The UI only reads state and calls these functions. */
import { inspectFile, processFile } from '../image/client.ts';
import { DEFAULT_PROCESS, type ProcessSettings } from '../image/pipeline.ts';
import { reconstruct } from '../layout/reconstruct.ts';
import { DEFAULT_LAYOUT, type LayoutOptions, type Word } from '../layout/types.ts';
import type { Rect } from '../lib/geometry.ts';
import { compareNatural } from '../lib/naturalSort.ts';
import { Cancelled, recognise, releaseEngine, type OcrStage } from '../ocr/engine.ts';
import { languageByCode, languageNames } from '../ocr/languages.ts';
import { describeError, isEngineFailure } from './messages.ts';

export type PageStatus = 'opening' | 'ready' | 'queued' | 'reading' | 'done' | 'empty' | 'error';

export interface Page {
  readonly id: string;
  readonly file: File;
  status: PageStatus;
  error: string;
  /** Advice shown with the image after reading it. */
  hint: string;
  width: number;
  height: number;
  thumbUrl: string;
  /** Things done to the image the user should know about. */
  notes: string[];
  /** Kept so layout settings can be re-applied without OCR. */
  words: Word[] | null;
  confidence: number;
  /** What the app last built from the words. */
  generated: string;
  /** What the user sees and exports. */
  text: string;
  edited: boolean;
  /** A newer `generated` is waiting because `text` holds the user's edits. */
  offer: boolean;
  /** The text that was replaced, for going back. */
  previous: string | null;
  /** Settings the words were read with. */
  readWith: string;
  progress: number;
}

export interface Batch {
  ids: string[];
  done: number;
  stage: OcrStage | 'preparing';
  fraction: number;
}

export interface Area {
  rect: Rect;
  text: string;
  status: 'idle' | 'reading' | 'done' | 'empty' | 'error';
  message: string;
}

export interface Notice {
  id: number;
  kind: 'info' | 'error';
  text: string;
  action?: { label: string; run(): void };
}

export interface State {
  pages: Page[];
  currentId: string | null;
  languages: string[];
  process: ProcessSettings;
  layout: LayoutOptions;
  batch: Batch | null;
  area: Area | null;
  notices: Notice[];
}

/* ---------- Store ---------- */

const SETTINGS_KEY = 'textlift-settings';

function savedSettings(): Pick<State, 'languages' | 'process' | 'layout'> {
  const defaults = { languages: ['eng'], process: { ...DEFAULT_PROCESS }, layout: { ...DEFAULT_LAYOUT } };
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<State>;
    const languages = (Array.isArray(s.languages) ? s.languages : []).filter((c) => languageByCode(c));
    return {
      languages: languages.length ? languages : defaults.languages,
      process: { ...defaults.process, ...s.process },
      layout: { ...defaults.layout, ...s.layout },
    };
  } catch {
    return defaults;
  }
}

export const state: State = { pages: [], currentId: null, batch: null, area: null, notices: [], ...savedSettings() };

const listeners = new Set<() => void>();
let scheduled = false;
export function subscribe(fn: () => void): void {
  listeners.add(fn);
}
/** Redraws once per frame at most, however many changes there were. */
export function changed(): void {
  if (scheduled) return;
  scheduled = true;
  const run = (): void => {
    scheduled = false;
    for (const fn of listeners) fn();
  };
  // Background tabs get no animation frames, but the batch carries on there.
  if (document.hidden) setTimeout(run, 50);
  else requestAnimationFrame(run);
}

function saveSettings(): void {
  try {
    const { languages, process, layout } = state;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ languages, process, layout }));
  } catch {
    // Private windows may refuse storage; the settings still apply to this visit.
  }
}

/** Spoken by screen readers. Set by the UI. */
let speak: (message: string) => void = () => undefined;
export const onAnnounce = (fn: (message: string) => void): void => void (speak = fn);
export const announce = (message: string): void => speak(message);

let noticeId = 0;
export function notify(kind: Notice['kind'], text: string, action?: Notice['action'], ms = kind === 'info' ? 8000 : 0): void {
  const id = ++noticeId;
  state.notices = [...state.notices.filter((n) => n.text !== text), { id, kind, text, action }].slice(-4);
  if (ms) setTimeout(() => dismiss(id), ms);
  changed();
}
export function dismiss(id: number): void {
  state.notices = state.notices.filter((n) => n.id !== id);
  changed();
}

/* ---------- Pages ---------- */

export const pageById = (id: string | null): Page | undefined => state.pages.find((p) => p.id === id);
export const currentPage = (): Page | undefined => pageById(state.currentId);
export const hasText = (p: Page): boolean => p.text.trim() !== '';

let pageCounter = 0;
export async function addFiles(files: Iterable<File>): Promise<void> {
  const added = [...files].map(
    (file): Page => ({
      id: `p${++pageCounter}`,
      file,
      status: 'opening',
      error: '',
      hint: '',
      width: 0,
      height: 0,
      thumbUrl: '',
      notes: [],
      words: null,
      confidence: 0,
      generated: '',
      text: '',
      edited: false,
      offer: false,
      previous: null,
      readWith: '',
      progress: 0,
    }),
  );
  if (!added.length) return;
  state.pages.push(...added);
  state.currentId ??= added[0]!.id;
  changed();
  const failures: string[] = [];
  await Promise.all(
    added.map(async (p) => {
      try {
        const info = await inspectFile(p.file);
        if (!state.pages.includes(p)) return; // removed while opening
        p.width = info.width;
        p.height = info.height;
        p.thumbUrl = URL.createObjectURL(info.thumbnail);
        if (info.reducedTo) {
          p.notes.push(
            `This image is very large (${info.width} × ${info.height}). It will be read at ${info.reducedTo.width} × ${info.reducedTo.height} to stay within memory limits. For small print, crop it into parts first.`,
          );
        }
        if (p.status === 'opening') p.status = 'ready';
      } catch (e) {
        failures.push(describeError(e, p.file.name));
        drop(p);
      }
      changed();
    }),
  );
  failures.forEach((f) => notify('error', f));
  const ok = added.length - failures.length;
  if (ok) announce(`${ok} ${ok === 1 ? 'image' : 'images'} added. ${state.pages.length} in total.`);
}

function drop(p: Page): number {
  const at = state.pages.indexOf(p);
  if (at < 0) return at;
  state.pages.splice(at, 1);
  if (state.currentId === p.id) select((state.pages[at] ?? state.pages[at - 1])?.id ?? null);
  return at;
}

export function removePage(id: string): void {
  const p = pageById(id);
  if (!p) return;
  const at = drop(p);
  const release = setTimeout(() => URL.revokeObjectURL(p.thumbUrl), 15_000);
  notify(
    'info',
    `Removed ${p.file.name}.`,
    {
      label: 'Undo',
      run: () => {
        clearTimeout(release);
        if (p.status === 'queued' || p.status === 'reading') p.status = p.words ? 'done' : 'ready';
        state.pages.splice(Math.min(at, state.pages.length), 0, p);
        select(p.id);
      },
    },
    12_000,
  );
}

export function movePage(id: string, to: number): void {
  const from = state.pages.findIndex((p) => p.id === id);
  const target = Math.max(0, Math.min(state.pages.length - 1, to));
  if (from < 0 || from === target) return;
  const [p] = state.pages.splice(from, 1);
  state.pages.splice(target, 0, p!);
  announce(`${p!.file.name} moved to position ${target + 1} of ${state.pages.length}.`);
  changed();
}

export function sortPages(): void {
  state.pages.sort((a, b) => compareNatural(a.file.name, b.file.name));
  announce('Images sorted by filename.');
  changed();
}

export function select(id: string | null): void {
  if (state.currentId !== id) state.area = null;
  state.currentId = id;
  changed();
}

/* ---------- Settings ---------- */

export function setLanguages(codes: string[]): void {
  state.languages = codes;
  saveSettings();
  changed();
}
export function setProcess(patch: Partial<ProcessSettings>): void {
  state.process = { ...state.process, ...patch };
  saveSettings();
  changed();
}
/** Rebuilds every page that's been read. Pages with edits get an offer instead. */
export function setLayout(patch: Partial<LayoutOptions>): void {
  state.layout = { ...state.layout, ...patch };
  saveSettings();
  for (const p of state.pages) if (p.words) offerText(p);
  changed();
}

/* ---------- Text ---------- */

function offerText(p: Page): void {
  const next = reconstruct(p.words ?? [], state.layout).text;
  const unchanged = next === p.generated;
  p.generated = next;
  if (!p.edited) {
    p.text = next;
  } else if (next === p.text) {
    p.edited = p.offer = false;
  } else if (!unchanged) {
    p.offer = true;
  }
}

export function editText(id: string, text: string): void {
  const p = pageById(id);
  if (!p) return;
  p.text = text;
  p.edited = text !== p.generated;
  if (!p.edited) p.offer = false;
  changed();
}

/** Replaces the user's text with the newly built one, keeping theirs to go back to. */
export function acceptOffer(id: string): void {
  const p = pageById(id);
  if (!p) return;
  p.previous = p.text;
  p.text = p.generated;
  p.edited = p.offer = false;
  announce('Text replaced. You can restore your edits.');
  changed();
}
export function declineOffer(id: string): void {
  const p = pageById(id);
  if (p) p.offer = false;
  changed();
}
export function restorePrevious(id: string): void {
  const p = pageById(id);
  if (!p || p.previous === null) return;
  const now = p.text;
  p.text = p.previous;
  p.previous = now;
  p.edited = p.text !== p.generated;
  p.offer = false;
  announce('The other version is back.');
  changed();
}

/* ---------- Reading ---------- */

export const LOW_CONFIDENCE = 65;

let abort: AbortController | null = null;
export const isBusy = (): boolean => abort !== null;
export const cancelReading = (): void => abort?.abort();

const readKey = (): string => JSON.stringify([state.languages, state.process]);

/** Pages "Read all" would work on: all not yet read with these settings, or everything if none are left. */
export function pagesToRead(): Page[] {
  const usable = state.pages.filter((p) => p.status !== 'opening');
  const pending = usable.filter((p) => !p.words || p.readWith !== readKey() || p.status === 'error');
  return pending.length ? pending : usable;
}

export async function readPages(ids: string[]): Promise<void> {
  if (abort || !ids.length) return;
  const control = (abort = new AbortController());
  const { signal } = control;
  const languages = [...state.languages];
  const settings = { ...state.process };
  const key = readKey();
  const batch: Batch = (state.batch = { ids, done: 0, stage: 'preparing', fraction: 0 });
  for (const id of ids) {
    const p = pageById(id);
    if (p) Object.assign(p, { status: 'queued', error: '', progress: 0 } satisfies Partial<Page>);
  }
  changed();
  let failed = 0;
  let engineFailure = '';

  for (const [index, id] of ids.entries()) {
    const p = pageById(id);
    if (signal.aborted) break;
    if (p) {
      p.status = 'reading';
      batch.stage = 'preparing';
      batch.fraction = 0;
      changed();
      try {
        const prepared = await processFile(p.file, settings);
        signal.throwIfAborted();
        const words = await recognise(prepared.image, languages, false, (stage, fraction) => {
          batch.stage = stage;
          batch.fraction = fraction;
          if (stage === 'reading') p.progress = fraction;
          changed();
        }, signal);
        p.words = words;
        p.readWith = key;
        p.confidence = words.length ? words.reduce((s, w) => s + w.confidence, 0) / words.length : 0;
        offerText(p);
        p.status = words.length ? 'done' : 'empty';
        p.hint = words.length && p.confidence < LOW_CONFIDENCE ? `Much of this image was hard to read. Is it in ${languageNames(languages)}? Choose the right language, or try a sharper photo.` : '';
        if (ids.length > 1) announce(`Read ${index + 1} of ${ids.length}.`);
      } catch (e) {
        if (signal.aborted || e instanceof Cancelled) break;
        failed++;
        p.status = 'error';
        p.error = describeError(e, p.file.name);
        if (isEngineFailure(e)) {
          // The next page would fail the same way, so stop and say so once.
          engineFailure = p.error;
          break;
        }
      }
    }
    batch.done = index + 1;
    changed();
  }

  for (const id of ids) {
    const p = pageById(id);
    if (p && (p.status === 'queued' || p.status === 'reading')) p.status = p.words ? (p.words.length ? 'done' : 'empty') : 'ready';
    if (p) p.progress = 0;
  }
  const { done } = batch;
  state.batch = null;
  abort = null;
  if (ids.length > 1) releaseEngine();
  if (engineFailure) notify('error', engineFailure);
  else if (signal.aborted) notify('info', done ? `Stopped. ${done} finished ${done === 1 ? 'page is' : 'pages are'} kept.` : 'Stopped.');
  else if (ids.length > 1 && failed) notify('error', `${failed} of ${ids.length} images could not be read. Select one to see why.`);
  announce(signal.aborted ? 'Reading stopped.' : failed ? `Finished. ${failed} could not be read.` : 'Finished reading.');
  changed();
}

export function setArea(rect: Rect | null): void {
  if (!rect) state.area = null;
  else if (state.area) state.area.rect = rect;
  else state.area = { rect, text: '', status: 'idle', message: '' };
  changed();
}

export async function readArea(): Promise<void> {
  const p = currentPage();
  const area = state.area;
  if (!p || !area || abort) return;
  const control = (abort = new AbortController());
  area.status = 'reading';
  area.message = `Reading the selected area in ${languageNames(state.languages)}…`;
  changed();
  try {
    const prepared = await processFile(p.file, state.process, area.rect);
    control.signal.throwIfAborted();
    const words = await recognise(prepared.image, [...state.languages], true, () => undefined, control.signal);
    area.text = reconstruct(words, state.layout).text;
    area.status = area.text ? 'done' : 'empty';
    area.message = area.text ? '' : 'No text found here. Make the area a little larger than the text, or check the language.';
    announce(area.text ? 'The selected area has been read.' : area.message);
  } catch (e) {
    const stopped = control.signal.aborted;
    area.status = stopped ? (area.text ? 'done' : 'idle') : 'error';
    area.message = stopped ? '' : describeError(e, p.file.name);
  }
  abort = null;
  changed();
}

/** True if closing the page would lose typed edits. */
export const hasUnsavedEdits = (): boolean => state.pages.some((p) => p.edited || p.previous !== null);
