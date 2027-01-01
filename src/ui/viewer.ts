import { processFile } from '../image/client.ts';
import type { Processed, ProcessSettings } from '../image/pipeline.ts';
import { apply, chain, clampRect, invert, moveRect, rectFrom, scaling, type Matrix, type Point, type Rect } from '../lib/geometry.ts';
import { announce, cancelReading, currentPage, isBusy, readArea, setArea, setProcess, state, subscribe, type Page } from '../state/app.ts';
import { describeError } from '../state/messages.ts';
import { $, copyText, h, setText } from './dom.ts';

const stage = $('stage');
const canvas = $('canvas');
const image = $<HTMLImageElement>('image');
const box = $('selection');
const toggle = $<HTMLButtonElement>('select-area');
const preview = $<HTMLInputElement>('preview');
const message = $('stage-message');

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
/** Smallest useful selection, in source pixels. */
const MIN_AREA = 8;

/** CSS pixels per source pixel. */
let zoom = 1;
let fitted = true;
let shownPage: Page | undefined;
/** The page's size isn't known until it has been opened. */
let needsFit = false;
let sourceUrl = '';
let previewUrl = '';
let prepared: Processed | null = null;
let previewKey = '';
// With a mouse, dragging on the image selects straight away. By touch, dragging
// has to scroll, so selecting starts switched off there.
let selecting = matchMedia('(pointer: fine)').matches;

/** Source pixels → CSS pixels in the canvas, for whichever picture is showing. */
function viewMatrix(): Matrix {
  return prepared ? chain(prepared.matrix, scaling(zoom / prepared.scale)) : scaling(zoom);
}

function fitZoom(): number {
  const p = shownPage;
  if (!p?.width) return 1;
  const pad = 24;
  const wide = (stage.clientWidth - pad) / p.width;
  const tall = (stage.clientHeight - pad) / p.height;
  return Math.max(MIN_ZOOM, Math.min(wide, tall, 2));
}

function setZoom(next: number, about?: { x: number; y: number }): void {
  const r = stage.getBoundingClientRect();
  const at = about ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  const before = canvas.getBoundingClientRect();
  const old = zoom;
  zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next));
  layout();
  // Keep the point under the cursor where it was.
  const after = canvas.getBoundingClientRect();
  const k = zoom / old;
  stage.scrollBy(after.left + (at.x - before.left) * k - at.x, after.top + (at.y - before.top) * k - at.y);
}

function layout(): void {
  const p = shownPage;
  if (!p) return;
  const k = prepared ? zoom / prepared.scale : zoom;
  canvas.style.width = `${(prepared?.width ?? p.width) * k}px`;
  canvas.style.height = `${(prepared?.height ?? p.height) * k}px`;
  setText($('zoom-level'), `${Math.round(zoom * 100)}%`);
  drawSelection();
}

/** Only for a new page, a resized window or the Fit button: an image that
 *  rescales while someone is working on it is hard to select from. */
function refit(): void {
  zoom = fitZoom();
  layout();
}

function drawSelection(): void {
  const area = state.area;
  box.hidden = !area || !shownPage;
  if (!area) return;
  const m = viewMatrix();
  const s = Math.hypot(m[0], m[1]);
  const at = apply(m, area.rect);
  box.style.width = `${area.rect.width * s}px`;
  box.style.height = `${area.rect.height * s}px`;
  // The cleaned-up picture may be straightened, so the box turns with it.
  box.style.transform = `matrix(${m[0] / s}, ${m[1] / s}, ${m[2] / s}, ${m[3] / s}, ${at.x}, ${at.y})`;
}

function toSource(e: { clientX: number; clientY: number }): Point {
  const r = canvas.getBoundingClientRect();
  return apply(invert(viewMatrix()), { x: e.clientX - r.left, y: e.clientY - r.top });
}

const clamp = (r: Rect): Rect => clampRect(r, shownPage!.width, shownPage!.height);
const bigEnough = (r: Rect): boolean => r.width >= MIN_AREA && r.height >= MIN_AREA;

function onPointerDown(e: PointerEvent): void {
  const p = shownPage;
  if (!p?.width || e.button !== 0) return;
  const target = e.target as HTMLElement;
  const edge = target.dataset.edge;
  const inside = box.contains(target);
  if (!selecting && !inside) return startPan(e);
  e.preventDefault();
  if (state.area?.status === 'reading') return;
  const start = toSource(e);
  const first = state.area?.rect;
  let changedArea = false;
  const move = (m: PointerEvent): void => {
    const now = toSource(m);
    let next: Rect;
    if (edge && first) {
      let { x, y } = first;
      let right = x + first.width;
      let bottom = y + first.height;
      if (edge.includes('w')) x = now.x;
      if (edge.includes('e')) right = now.x;
      if (edge.includes('n')) y = now.y;
      if (edge.includes('s')) bottom = now.y;
      next = clamp(rectFrom({ x, y }, { x: right, y: bottom }));
    } else if (inside && first) {
      next = moveRect(first, now.x - start.x, now.y - start.y, p.width, p.height);
    } else {
      next = clamp(rectFrom(start, now));
    }
    if (!bigEnough(next)) return;
    if (!edge && !inside && !changedArea) setArea(null); // a new selection drops the old result
    changedArea = true;
    setArea(next);
    drawSelection();
  };
  const end = (): void => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    if (changedArea) requestAnimationFrame(() => box.focus({ preventScroll: true }));
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

function startPan(e: PointerEvent): void {
  if (e.pointerType === 'touch') return; // the browser scrolls
  e.preventDefault();
  stage.focus({ preventScroll: true });
  let { clientX: x, clientY: y } = e;
  const move = (m: PointerEvent): void => {
    stage.scrollBy(x - m.clientX, y - m.clientY);
    x = m.clientX;
    y = m.clientY;
  };
  const end = (): void => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

const percent = (n: number, of: number): string => `${Math.round((n / of) * 100)}%`;
let speakLater: ReturnType<typeof setTimeout> | undefined;
function onSelectionKey(e: KeyboardEvent): void {
  const p = shownPage;
  const area = state.area;
  if (!p || !area || area.status === 'reading') return;
  if (e.key === 'Escape') {
    setArea(null);
    toggle.focus();
    announce('Selection cleared.');
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    void readArea();
    return;
  }
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!dir) return;
  e.preventDefault();
  const step = Math.max(p.width, p.height) * (e.altKey ? 0.002 : 0.01);
  const [dx, dy] = [dir[0]! * step, dir[1]! * step];
  const r = area.rect;
  const next = e.shiftKey ? clamp({ ...r, width: Math.max(MIN_AREA, r.width + dx), height: Math.max(MIN_AREA, r.height + dy) }) : moveRect(r, dx, dy, p.width, p.height);
  setArea(next);
  drawSelection();
  box.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  clearTimeout(speakLater);
  speakLater = setTimeout(() => announce(`Area starts ${percent(next.x, p.width)} across, ${percent(next.y, p.height)} down. ${percent(next.width, p.width)} wide, ${percent(next.height, p.height)} high.`), 500);
}

/* ---------- Showing a page ---------- */

function dropPreview(): void {
  prepared = null;
  previewKey = '';
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
}

function showMessage(text: string): void {
  setText(message, text);
  message.hidden = !text;
}

/** One full-size image is open at a time; the last one's memory is released here. */
function openPage(p: Page | undefined): void {
  shownPage = p;
  dropPreview();
  if (sourceUrl) URL.revokeObjectURL(sourceUrl);
  sourceUrl = p ? URL.createObjectURL(p.file) : '';
  if (p) {
    image.src = sourceUrl;
    image.alt = p.file.name;
  } else {
    image.removeAttribute('src');
  }
  fitted = true;
  showMessage('');
}

async function updatePreview(): Promise<void> {
  const p = shownPage;
  if (!p?.width) return;
  if (!preview.checked) {
    if (prepared || previewKey) {
      dropPreview();
      image.src = sourceUrl;
      showMessage('');
      layout();
    }
    return;
  }
  const key = `${p.id}${JSON.stringify(state.process)}`;
  if (key === previewKey) return;
  previewKey = key;
  showMessage('Cleaning up the image…');
  try {
    const result = await processFile(p.file, state.process);
    if (previewKey !== key) return; // the page or settings moved on
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(result.image);
    image.src = previewUrl;
    prepared = result;
    const done = [
      result.angle ? `straightened by ${Math.abs(result.angle)}°` : '',
      result.scale > 1.01 ? `enlarged ${result.scale.toFixed(1)} times` : '',
      result.scale < 0.99 ? `reduced to ${Math.round(result.scale * 100)}%` : '',
    ].filter(Boolean);
    setText($('preview-note'), done.length ? `This image was ${done.join(' and ')}.` : 'This image needed no straightening or resizing.');
    showMessage('');
    layout();
  } catch (e) {
    if (previewKey === key) showMessage(describeError(e, p.file.name));
  }
}

function render(): void {
  const p = currentPage();
  const sized = p !== shownPage;
  if (sized) openPage(p);
  if (sized || needsFit) refit();
  needsFit = Boolean(p && !p.width);
  if (p?.status === 'opening') showMessage('Opening…');
  else if (message.textContent === 'Opening…') showMessage('');
  layout();
  void updatePreview();

  setText($('viewer-title'), p ? p.file.name : 'Image');
  canvas.classList.toggle('selecting', selecting);
  toggle.setAttribute('aria-pressed', String(selecting));

  const { area } = state;
  const reading = area?.status === 'reading';
  const read = $<HTMLButtonElement>('area-read');
  setText(read, reading ? 'Stop' : 'OCR selected area');
  read.disabled = !area || (isBusy() && !reading);
  $('area-clear').hidden = !area;
  setText($('area-message'), area ? (!reading && isBusy() ? 'Wait for the other images to finish first.' : area.message) : selecting ? 'Drag over the image to read just one part of it.' : 'Turn on "Select area" to read just one part.');
  $('area-result').hidden = !area || (!area.text && area.status !== 'done');
  const text = $<HTMLTextAreaElement>('area-text');
  if (area && text.value !== area.text) text.value = area.text;

  const notes = $('page-notes');
  const wanted = [...(p?.notes ?? []), ...(p?.error ? [p.error] : []), ...(p?.hint ? [p.hint] : [])];
  if (notes.textContent !== wanted.join('')) notes.replaceChildren(...wanted.map((t) => h('p', { class: 'warning', text: t })));
}

const PROCESS: [keyof ProcessSettings, string, string][] = [
  ['deskew', 'Straighten', 'Corrects tilts of up to 8 degrees'],
  ['contrast', 'Even out light', 'Removes shadows and lifts faint print'],
  ['grayscale', 'Grayscale', 'Ignores coloured ink and paper'],
  ['upscale', 'Enlarge small images', 'Helps when letters are tiny'],
  ['threshold', 'Pure black and white', 'For faded copies; can harm photos'],
];

export function initViewer(): void {
  const options = $('process-options');
  for (const [key, label, hint] of PROCESS) {
    const input = h('input', { type: 'checkbox', change: () => setProcess({ [key]: input.checked }) });
    input.checked = state.process[key];
    options.append(h('label', { class: 'check' }, input, h('span', {}, label, h('small', { text: hint }))));
  }
  options.append(h('p', { class: 'hint', id: 'preview-note' }), h('p', { class: 'hint', text: 'Changes apply the next time an image is read.' }));

  subscribe(render);
  preview.addEventListener('change', () => void updatePreview());
  canvas.addEventListener('pointerdown', onPointerDown);
  box.addEventListener('keydown', onSelectionKey);
  image.addEventListener('error', () => image.hasAttribute('src') && showMessage('The browser could not show this image.'));

  toggle.addEventListener('click', (e) => {
    const p = shownPage;
    // Keyboard and screen reader clicks have no pointer, so draw a starting box.
    if (e.detail === 0 && p?.width) {
      selecting = true;
      if (!state.area) setArea({ x: p.width * 0.1, y: p.height * 0.1, width: p.width * 0.8, height: p.height * 0.25 });
      render();
      box.focus();
    } else {
      selecting = !selecting;
      render();
    }
  });
  const step = (k: number): void => {
    fitted = false;
    setZoom(zoom * k);
  };
  $('zoom-in').addEventListener('click', () => step(1.25));
  $('zoom-out').addEventListener('click', () => step(0.8));
  $('zoom-fit').addEventListener('click', () => {
    fitted = true;
    refit();
  });
  stage.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return; // plain wheel scrolls; pinch arrives as ctrl+wheel
    e.preventDefault();
    fitted = false;
    setZoom(zoom * Math.exp(-e.deltaY * 0.004), { x: e.clientX, y: e.clientY });
  }, { passive: false });
  stage.addEventListener('keydown', (e) => {
    if (e.target !== stage || e.ctrlKey || e.metaKey) return;
    if (e.key === '+' || e.key === '=') step(1.25);
    else if (e.key === '-') step(0.8);
    else if (e.key === '0') $('zoom-fit').click();
    else return;
    e.preventDefault();
  });
  let width = 0;
  new ResizeObserver(() => {
    if (fitted && stage.clientWidth !== width) refit();
    width = stage.clientWidth;
  }).observe(stage);
  window.addEventListener('resize', () => fitted && refit());

  $('area-read').addEventListener('click', () => (state.area?.status === 'reading' ? cancelReading() : void readArea()));
  $('area-clear').addEventListener('click', () => {
    if (state.area?.status === 'reading') cancelReading();
    setArea(null);
    toggle.focus();
  });
  const text = $<HTMLTextAreaElement>('area-text');
  text.addEventListener('input', () => state.area && (state.area.text = text.value));
  $('area-copy').addEventListener('click', async () => {
    const ok = await copyText(text.value);
    if (state.area) state.area.message = ok ? 'Copied.' : 'Copying was blocked. Select the text and press Ctrl+C.';
    render();
  });
}
