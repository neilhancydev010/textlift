import { addFiles, changed, LOW_CONFIDENCE, movePage, removePage, select, sortPages, state, subscribe, type Page } from '../state/app.ts';
import { $, h, icon, setText } from './dom.ts';

const list = $<HTMLOListElement>('page-list');
const input = $<HTMLInputElement>('file-input');

interface Item {
  root: HTMLLIElement;
  pick: HTMLButtonElement;
  img: HTMLImageElement;
  name: HTMLElement;
  status: HTMLElement;
  grip: HTMLButtonElement;
  remove: HTMLButtonElement;
  /** What's on screen, to skip items that haven't changed. */
  shown: string;
}
const items = new Map<string, Item>();
let dragging: string | null = null;

function statusText(p: Page): string {
  switch (p.status) {
    case 'opening': return 'Opening…';
    case 'ready': return p.text ? 'Typed by you' : 'Not read yet';
    case 'queued': return 'Waiting';
    case 'reading': return p.progress ? `Reading ${Math.round(p.progress * 100)}%` : 'Reading…';
    case 'empty': return 'No text found';
    case 'error': return 'Could not be read';
    case 'done':
      if (p.offer) return 'New version waiting';
      if (p.edited) return 'Edited';
      return p.confidence < LOW_CONFIDENCE ? 'Done, check closely' : 'Done';
  }
}

function makeItem(p: Page): Item {
  const img = h('img', { alt: '' });
  const name = h('span', { class: 'page-name', text: p.file.name });
  const status = h('span', { class: 'page-status' });
  const pick = h('button', { type: 'button', class: 'page-pick', click: () => select(p.id) }, h('span', { class: 'thumb' }, img), h('span', { class: 'page-info' }, name, status));
  const grip = h('button', { type: 'button', class: 'quiet square grip', 'aria-label': `Move ${p.file.name}`, 'aria-describedby': 'reorder-help', title: 'Drag, or use arrow keys' }, icon('grip'));
  const remove = h('button', { type: 'button', class: 'quiet square', 'aria-label': `Remove ${p.file.name}`, title: 'Remove', click: () => {
    const at = state.pages.findIndex((x) => x.id === p.id);
    removePage(p.id);
    // Keep the keyboard's place in the list.
    const next = state.pages[at] ?? state.pages[at - 1];
    requestAnimationFrame(() => (next ? items.get(next.id)?.pick : $('choose'))?.focus());
  } }, icon('x'));
  const root = h('li', {}, pick, h('span', { class: 'page-tools' }, grip, remove));
  root.dataset.id = p.id;

  grip.addEventListener('keydown', (e) => {
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    const at = state.pages.findIndex((x) => x.id === p.id);
    const to = step ? at + step : e.key === 'Home' ? 0 : e.key === 'End' ? state.pages.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    movePage(p.id, to);
    requestAnimationFrame(() => {
      grip.focus();
      root.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  });
  enableDrag(p.id, root, grip);
  return { root, pick, img, name, status, grip, remove, shown: '' };
}

/** Pointer events, not HTML drag-and-drop, so dragging also works by touch. */
function enableDrag(id: string, root: HTMLElement, grip: HTMLElement): void {
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    grip.focus();
    const move = (m: PointerEvent): void => {
      const vertical = getComputedStyle(list).flexDirection === 'column';
      const box = list.getBoundingClientRect();
      const [at, lo, hi] = vertical ? [m.clientY, box.top, box.bottom] : [m.clientX, box.left, box.right];
      const nudge = at < lo + 30 ? -12 : at > hi - 30 ? 12 : 0;
      if (nudge) list.scrollBy(vertical ? { top: nudge } : { left: nudge });
      // Past the middle of a neighbour: take its place.
      const from = state.pages.findIndex((p) => p.id === id);
      let to = from;
      state.pages.forEach((p, i) => {
        const r = items.get(p.id)!.root.getBoundingClientRect();
        const mid = vertical ? r.top + r.height / 2 : r.left + r.width / 2;
        if (i < from && at < mid) to = Math.min(to, i);
        if (i > from && at > mid) to = i;
      });
      if (to !== from) {
        movePage(id, to);
        render();
      }
    };
    const end = (): void => {
      dragging = null;
      root.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    dragging = id;
    root.classList.add('dragging');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
}

function render(): void {
  const { pages } = state;
  document.body.toggleAttribute('data-empty', pages.length === 0);
  setText($('page-count'), pages.length ? String(pages.length) : '');
  $<HTMLButtonElement>('sort').disabled = pages.length < 2;
  const live = new Set(pages.map((p) => p.id));
  for (const [id, item] of items) {
    if (live.has(id)) continue;
    item.root.remove();
    items.delete(id);
  }
  pages.forEach((p, i) => {
    let item = items.get(p.id);
    if (!item) items.set(p.id, (item = makeItem(p)));
    if (list.children[i] !== item.root) {
      const focused = item.root.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
      list.insertBefore(item.root, list.children[i] ?? null);
      focused?.focus(); // moving an element drops its focus
    }
    const current = p.id === state.currentId;
    const text = statusText(p);
    const shown = [current, text, p.thumbUrl, p.id === dragging].join('|');
    if (shown === item.shown) return;
    const becameCurrent = current && !item.shown.startsWith('true');
    item.shown = shown;
    if (p.thumbUrl && item.img.getAttribute('src') !== p.thumbUrl) item.img.src = p.thumbUrl;
    setText(item.status, text);
    item.root.dataset.status = p.status;
    if (current) item.pick.setAttribute('aria-current', 'true');
    else item.pick.removeAttribute('aria-current');
    if (becameCurrent && !dragging) item.root.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

export function initPages(): void {
  subscribe(render);
  for (const id of ['choose', 'add-more']) $(id).addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    void addFiles(input.files ?? []);
    input.value = ''; // so the same file can be chosen again
  });
  $('sort').addEventListener('click', sortPages);

  let depth = 0;
  const veil = (on: boolean): void => void document.body.toggleAttribute('data-dropping', on);
  const hasFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;
  window.addEventListener('dragenter', (e) => hasFiles(e) && veil(++depth > 0));
  window.addEventListener('dragleave', (e) => hasFiles(e) && veil((depth = Math.max(0, depth - 1)) > 0));
  window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    veil((depth = 0) > 0);
    void addFiles(e.dataTransfer!.files);
  });
  window.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    void addFiles(files);
  });
  changed();
}
