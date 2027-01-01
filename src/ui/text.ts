import { DEFAULT_LAYOUT, type LayoutOptions } from '../layout/types.ts';
import { acceptOffer, currentPage, declineOffer, editText, notify, restorePrevious, setLayout, state, subscribe, type Page } from '../state/app.ts';
import { $, copyText, h, setText } from './dom.ts';

const area = $<HTMLTextAreaElement>('page-text');
let shownId: string | null = null;

function status(p: Page): string {
  if (p.status === 'reading') return 'Reading…';
  if (p.status === 'empty' && !p.text) return 'No text found';
  if (p.edited) return 'Edited';
  return '';
}

function placeholder(p: Page | undefined): string {
  if (!p) return '';
  switch (p.status) {
    case 'reading':
    case 'queued':
      return 'The text will appear here.';
    case 'empty':
      return 'No text was found in this image.\n\nCheck that the right language is chosen and the\npage is the right way up. Under "Image cleanup"\nyou can see what text recognition sees.';
    case 'error':
      return 'This image could not be read.\nThe reason is shown with the image.';
    default:
      return 'Press "OCR current image" to get the text,\nor type here yourself.';
  }
}

interface Slider {
  key: 'lineTolerance' | 'paragraphGap' | 'spacing' | 'minConfidence';
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  show(v: number): string;
}
const SLIDERS: Slider[] = [
  { key: 'paragraphGap', label: 'Paragraph gap', hint: 'Lower adds more blank lines', min: 1.1, max: 3, step: 0.1, show: (v) => `${v.toFixed(1)} × line spacing` },
  { key: 'lineTolerance', label: 'Line tolerance', hint: 'Raise if one line comes out as two', min: 0.2, max: 1.2, step: 0.05, show: (v) => `${v.toFixed(2)} × word height` },
  { key: 'spacing', label: 'Indents and gaps', hint: 'Makes every indent wider or narrower', min: 0.5, max: 2, step: 0.1, show: (v) => `${v.toFixed(1)} ×` },
  { key: 'minConfidence', label: 'Leave out doubtful words', hint: 'Drops words below this confidence', min: 0, max: 90, step: 5, show: (v) => (v ? `below ${v}%` : 'keep all') },
];

function buildOptions(): void {
  const panel = $('layout-options');
  const syncs: (() => void)[] = [];
  for (const s of SLIDERS) {
    const out = h('output', {});
    const input = h('input', { type: 'range', id: `opt-${s.key}`, min: String(s.min), max: String(s.max), step: String(s.step) });
    const sync = (): void => {
      input.value = String(state.layout[s.key]);
      out.textContent = s.show(state.layout[s.key]);
      input.setAttribute('aria-valuetext', out.textContent);
    };
    input.addEventListener('input', () => {
      setLayout({ [s.key]: Number(input.value) });
      sync();
    });
    syncs.push(sync);
    panel.append(h('div', { class: 'slider' }, h('label', { for: input.id, text: s.label }), out, input, h('small', { text: s.hint })));
  }
  const check = (label: string, hint: string, get: () => boolean, patch: (on: boolean) => Partial<LayoutOptions>): void => {
    const input = h('input', { type: 'checkbox', change: () => setLayout(patch(input.checked)) });
    syncs.push(() => (input.checked = get()));
    panel.append(h('label', { class: 'check' }, input, h('span', {}, label, h('small', { text: hint }))));
  };
  check('Tidy bullets', 'Turns misread bullets such as e, « and * into •', () => state.layout.normaliseBullets, (on) => ({ normaliseBullets: on }));
  check('Detect columns', 'Reads the left column, then the right', () => state.layout.columns === 'auto', (on) => ({ columns: on ? 'auto' : 'single' }));
  panel.append(
    h('p', { class: 'hint', text: 'These rebuild the text at once, without reading the images again.' }),
    h('button', { type: 'button', class: 'quiet', click: () => {
      setLayout({ ...DEFAULT_LAYOUT });
      syncs.forEach((f) => f());
    } }, 'Reset to defaults'),
  );
  syncs.forEach((f) => f());
}

function render(): void {
  const p = currentPage();
  const switched = (p?.id ?? null) !== shownId;
  shownId = p?.id ?? null;
  // Assigning value moves the caret, so only do it when the text really differs.
  if (area.value !== (p?.text ?? '')) area.value = p?.text ?? '';
  if (switched) area.scrollTop = area.scrollLeft = 0;
  area.disabled = !p;
  area.placeholder = placeholder(p);
  setText($('text-status'), p ? status(p) : '');
  $('offer').hidden = !p?.offer;
  const back = $('restore');
  back.hidden = p?.previous == null;
  if (p) setText($('restore-label'), p.edited ? 'Go back to new version' : 'Restore my edits');
  $<HTMLButtonElement>('copy-page').disabled = !p?.text;
}

export function initText(): void {
  buildOptions();
  subscribe(render);
  area.addEventListener('input', () => shownId && editText(shownId, area.value));
  $('offer-accept').addEventListener('click', () => {
    if (shownId) acceptOffer(shownId);
    area.focus();
  });
  $('offer-decline').addEventListener('click', () => {
    if (shownId) declineOffer(shownId);
    area.focus();
  });
  $('restore').addEventListener('click', () => shownId && restorePrevious(shownId));
  $('copy-page').addEventListener('click', async () => {
    const ok = await copyText(area.value);
    notify(ok ? 'info' : 'error', ok ? "Copied this image's text." : 'Copying was blocked by the browser. Select the text and press Ctrl+C.', undefined, 4000);
  });
}
