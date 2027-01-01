import { jpegOf } from '../image/client.ts';
import type { PdfOptions } from '../pdf/document.ts';
import { makePdf, makeScanPdf, missingCharacters } from '../pdf/client.ts';
import type { ScanOptions } from '../pdf/scans.ts';
import { hasText, isBusy, notify, readPages, state, subscribe, type Page } from '../state/app.ts';
import { describeError } from '../state/messages.ts';
import { $, copyText, h, saveFile, setText } from './dom.ts';

const dialog = $<HTMLDialogElement>('pdf');
const scans = $<HTMLDialogElement>('scans');
const many = (n: number): string => (n === 1 ? '1 image has' : `${n} images have`);
const withoutText = (): Page[] => state.pages.filter((p) => !hasText(p));

function choose<T extends string>(title: string, text: string, actions: [T, string][]): Promise<T | null> {
  const box = $<HTMLDialogElement>('choice');
  setText($('choice-title'), title);
  setText($('choice-text'), text);
  $('choice-actions').replaceChildren(
    h('button', { value: '' }, 'Cancel'),
    ...actions.map(([value, label], i) => h('button', { value, class: i === actions.length - 1 ? 'primary' : '' }, label)),
  );
  box.returnValue = '';
  box.showModal();
  return new Promise((resolve) => box.addEventListener('close', () => resolve((box.returnValue as T) || null), { once: true }));
}

const read = (pages: Page[]): Promise<void> => readPages(pages.filter((p) => p.status !== 'opening').map((p) => p.id));

/** The text of every image in order, after asking about any without text. */
async function allText(): Promise<string | null> {
  const missing = withoutText();
  if (missing.length === state.pages.length) {
    const go = await choose('There is no text yet', 'OCR the images first, then export.', [['read', 'OCR all images']]);
    if (go) void read(missing);
    return null;
  }
  if (missing.length) {
    const go = await choose(`${many(missing.length)} no text yet`, missing.slice(0, 5).map((p) => p.file.name).join(', ') + (missing.length > 5 ? '…' : ''), [
      ['read', 'OCR them first'],
      ['skip', 'Leave them out'],
    ]);
    if (go === 'read') void read(missing);
    if (go !== 'skip') return null;
  }
  return state.pages.filter(hasText).map((p) => p.text.trimEnd()).join('\n\n') + '\n';
}

const baseName = (): string => {
  const first = state.pages[0]!.file.name.replace(/\.[^.]+$/, '');
  return state.pages.length > 1 ? `${first} and ${state.pages.length - 1} more` : first;
};

function options(): PdfOptions {
  const size = $<HTMLSelectElement>('pdf-font').value;
  return {
    pageSize: $<HTMLSelectElement>('pdf-size').value as PdfOptions['pageSize'],
    fontSize: size === 'auto' ? 'auto' : Number(size),
    margin: Number($<HTMLSelectElement>('pdf-margin').value),
    pageNumbers: $<HTMLInputElement>('pdf-numbers').checked,
  };
}

const show = (id: string, text: string): void => {
  setText($(id), text);
  $(id).hidden = !text;
};

async function openPdf(): Promise<void> {
  const missing = withoutText();
  const box = $('pdf-missing');
  box.hidden = !missing.length;
  setText($('pdf-missing-title'), `${many(missing.length)} no text yet`);
  $<HTMLButtonElement>('pdf-read-first').disabled = isBusy();
  const go = $<HTMLButtonElement>('pdf-go');
  const nothing = missing.length === state.pages.length;
  go.disabled = nothing;
  show('pdf-glyphs', '');
  show('pdf-error', nothing ? 'OCR at least one image before making a PDF.' : '');
  dialog.showModal();
  if (nothing) return;
  try {
    const chars = await missingCharacters(state.pages.map((p) => p.text));
    if (!chars.length) return;
    const named = chars.slice(0, 8).map((c) => `${c} (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`).join(', ');
    show('pdf-glyphs', `The PDF fonts have no glyph for ${named}${chars.length > 8 ? ` and ${chars.length - 8} more` : ''}. ${chars.length === 1 ? 'It' : 'They'} will show as an empty box. Edit the text, or use Download .txt, which keeps every character.`);
  } catch (e) {
    show('pdf-error', e instanceof Error ? e.message : String(e));
  }
}

async function makeIt(): Promise<void> {
  const go = $<HTMLButtonElement>('pdf-go');
  const blank = document.querySelector<HTMLInputElement>('input[name=missing]:checked')!.value === 'blank';
  const pages = state.pages.filter((p) => blank || hasText(p));
  go.disabled = true;
  setText(go, 'Making PDF…');
  show('pdf-error', '');
  try {
    saveFile(await makePdf(pages.map((p) => p.text), options()), 'application/pdf', `${baseName()}.pdf`);
    dialog.close();
    notify('info', 'PDF saved to your downloads.');
  } catch (e) {
    show('pdf-error', e instanceof Error ? e.message : String(e));
  }
  go.disabled = false;
  setText(go, 'Make PDF');
}

/** Closing the dialog stops the work, so a later run must not be mistaken for it. */
let scanRun = 0;

async function makeScans(): Promise<void> {
  const run = ++scanRun;
  const stopped = (): boolean => run !== scanRun;
  const pages = [...state.pages];
  const name = `${baseName()} (scanned).pdf`;
  const options: ScanOptions = {
    pageSize: $<HTMLSelectElement>('scans-size').value as ScanOptions['pageSize'],
    margin: Number($<HTMLSelectElement>('scans-margin').value),
  };
  $<HTMLButtonElement>('scans-go').disabled = true;
  show('scans-error', '');
  let current = '';
  try {
    const jpegs: Blob[] = [];
    for (const p of pages) {
      current = p.file.name;
      show('scans-progress', `Adding image ${jpegs.length + 1} of ${pages.length}…`);
      jpegs.push(await jpegOf(p.file));
      if (stopped()) return;
    }
    current = '';
    show('scans-progress', 'Saving the PDF…');
    const pdf = await makeScanPdf(jpegs, options);
    if (stopped()) return;
    saveFile(pdf, 'application/pdf', name);
    scans.close();
    notify('info', 'Scanned pages PDF saved to your downloads.');
  } catch (e) {
    if (stopped()) return;
    show('scans-progress', '');
    show('scans-error', current ? describeError(e, current) : e instanceof Error ? e.message : String(e));
    $<HTMLButtonElement>('scans-go').disabled = false;
  }
}

export function initExport(): void {
  subscribe(() => {
    for (const id of ['copy-all', 'save-txt', 'make-scans', 'make-pdf']) $<HTMLButtonElement>(id).disabled = !state.pages.length;
  });
  $('copy-all').addEventListener('click', async () => {
    const text = await allText();
    if (text === null) return;
    const ok = await copyText(text);
    notify(ok ? 'info' : 'error', ok ? 'Copied the text of every image.' : 'Copying was blocked by the browser. Use Download .txt instead.');
  });
  $('save-txt').addEventListener('click', async () => {
    const text = await allText();
    if (text === null) return;
    saveFile(text, 'text/plain;charset=utf-8', `${baseName()}.txt`);
    notify('info', 'Text file saved to your downloads.');
  });
  $('make-scans').addEventListener('click', () => {
    show('scans-progress', '');
    show('scans-error', '');
    $<HTMLButtonElement>('scans-go').disabled = false;
    scans.showModal();
  });
  $('scans-go').addEventListener('click', () => void makeScans());
  $('scans-cancel').addEventListener('click', () => scans.close());
  scans.addEventListener('close', () => scanRun++);
  $('make-pdf').addEventListener('click', () => void openPdf());
  $('pdf-go').addEventListener('click', () => void makeIt());
  $('pdf-cancel').addEventListener('click', () => dialog.close());
  $('pdf-read-first').addEventListener('click', () => {
    dialog.close();
    void read(withoutText());
  });
}
