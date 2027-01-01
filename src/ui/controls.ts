import { LANGUAGES, languageNames } from '../ocr/languages.ts';
import { cancelReading, currentPage, dismiss, isBusy, onAnnounce, pagesToRead, readPages, setLanguages, state, subscribe, type Batch } from '../state/app.ts';
import { $, h, icon, setText } from './dom.ts';

function stageText(b: Batch): string {
  const many = b.ids.length > 1;
  const which = many ? ` image ${Math.min(b.done + 1, b.ids.length)} of ${b.ids.length}` : ' the image';
  switch (b.stage) {
    case 'preparing': return `Preparing${which}`;
    case 'language': return `Downloading ${languageNames(state.languages)}`;
    case 'starting': return 'Starting text recognition';
    case 'reading': return `Reading${which}`;
  }
}

function initLanguages(): void {
  const menu = $<HTMLDetailsElement>('language-menu');
  const panel = $('languages');
  const boxes = LANGUAGES.map((l) => {
    const input = h('input', { type: 'checkbox', value: l.code });
    input.checked = state.languages.includes(l.code);
    input.addEventListener('change', () => {
      // The order picked is kept: Tesseract gives the first language priority.
      const next = input.checked ? [...state.languages, l.code] : state.languages.filter((c) => c !== l.code);
      if (next.length) setLanguages(next);
      else input.checked = true; // at least one is needed
    });
    const label = h('span', {}, l.name, l.nativeName === l.name ? '' : h('span', { class: 'native', lang: '', text: l.nativeName }));
    return h('label', { class: 'check' }, input, label, h('small', { text: `${l.megabytes} MB` }));
  });
  panel.append(h('div', { class: 'language-list' }, ...boxes));
  document.addEventListener('pointerdown', (e) => {
    if (menu.open && !menu.contains(e.target as Node)) menu.open = false;
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary')!.focus();
  });
  menu.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !menu.contains(e.relatedTarget as Node)) menu.open = false;
  });
}

function initTheme(): void {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const now = (): 'dark' | 'light' => (root.dataset.theme as 'dark' | 'light' | undefined) ?? (dark.matches ? 'dark' : 'light');
  const draw = (): void => {
    const other = now() === 'dark' ? 'light' : 'dark';
    setText($('theme-label'), other === 'dark' ? 'Dark' : 'Light');
    $('theme').setAttribute('aria-label', `${other === 'dark' ? 'Dark' : 'Light'} theme`);
  };
  $('theme').addEventListener('click', () => {
    const next = now() === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try {
      localStorage.setItem('textlift-theme', next);
    } catch {
      // Applies to this visit only.
    }
    draw();
  });
  dark.addEventListener('change', draw);
  draw();
}

const noticeNodes = new Map<number, HTMLElement>();
function renderNotices(): void {
  const host = $('notices');
  const live = new Set(state.notices.map((n) => n.id));
  for (const [id, el] of noticeNodes) {
    if (!live.has(id)) {
      el.remove();
      noticeNodes.delete(id);
    }
  }
  for (const n of state.notices) {
    if (noticeNodes.has(n.id)) continue;
    const el = h('div', { class: `notice ${n.kind}`, role: n.kind === 'error' ? 'alert' : 'status' }, h('p', { text: n.text }));
    if (n.action) {
      const { label, run } = n.action;
      el.append(h('button', { type: 'button', click: () => {
        run();
        dismiss(n.id);
      } }, label));
    }
    el.append(h('button', { type: 'button', class: 'quiet square', 'aria-label': 'Dismiss', click: () => dismiss(n.id) }, icon('x')));
    noticeNodes.set(n.id, el);
    host.append(el);
  }
}

function render(): void {
  const { batch } = state;
  const p = currentPage();
  const one = $<HTMLButtonElement>('read-one');
  const all = $<HTMLButtonElement>('read-all');
  one.hidden = all.hidden = batch !== null;
  one.disabled = !p || p.status === 'opening' || isBusy();
  all.disabled = !state.pages.some((x) => x.status !== 'opening') || isBusy();
  const todo = pagesToRead().length;
  setText(all, state.pages.length > 1 && todo < state.pages.length ? `OCR remaining ${todo}` : 'OCR all images');
  setText($('language-summary'), languageNames(state.languages));
  $('language-menu').toggleAttribute('data-busy', isBusy());
  for (const i of document.querySelectorAll<HTMLInputElement>('#languages input')) i.disabled = isBusy();

  $('progress').hidden = $('cancel').hidden = batch === null;
  if (batch) {
    const share = batch.stage === 'reading' ? batch.fraction : 0;
    const total = (batch.done + share) / batch.ids.length;
    // A download is measured by itself; it isn't part of any one page.
    const value = batch.stage === 'language' ? batch.fraction : total;
    $<HTMLProgressElement>('progress-bar').value = value;
    setText($('progress-label'), stageText(batch));
    setText($('progress-percent'), `${Math.round(value * 100)}%`);
  }
  renderNotices();
}

export function initControls(): void {
  initLanguages();
  initTheme();
  const live = $('live');
  onAnnounce((m) => {
    live.textContent = '';
    setTimeout(() => (live.textContent = m), 60);
  });
  subscribe(render);
  $('read-one').addEventListener('click', () => {
    const p = currentPage();
    if (p) void readPages([p.id]);
    requestAnimationFrame(() => requestAnimationFrame(() => $('cancel').focus()));
  });
  $('read-all').addEventListener('click', () => {
    void readPages(pagesToRead().map((p) => p.id));
    requestAnimationFrame(() => requestAnimationFrame(() => $('cancel').focus()));
  });
  $('cancel').addEventListener('click', () => {
    cancelReading();
    requestAnimationFrame(() => requestAnimationFrame(() => $('read-all').focus()));
  });
}
