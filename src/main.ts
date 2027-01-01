import './styles/index.css';
import { registerSW } from 'virtual:pwa-register';
import { dropOldFiles, prepareEngine } from './lib/assets.ts';
import { changed, hasUnsavedEdits, notify } from './state/app.ts';
import { initControls } from './ui/controls.ts';
import { initExport } from './ui/export.ts';
import { initPages } from './ui/pages.ts';
import { initText } from './ui/text.ts';
import { initViewer } from './ui/viewer.ts';

initControls();
initPages();
initViewer();
initText();
initExport();
changed();

let updating = false;
window.addEventListener('beforeunload', (e) => {
  if (hasUnsavedEdits() && !updating) e.preventDefault();
});

const update = registerSW({
  onNeedRefresh() {
    notify('info', 'A new version of TextLift is ready. Updating reloads the page, so export your text first.', {
      label: 'Update now',
      run: () => {
        if (hasUnsavedEdits() && !confirm('Reload now? Images and edited text will be cleared.')) return;
        updating = true;
        void update(true);
      },
    }, 0);
  },
});

// Once the page is settled, fetch the OCR engine so the app works offline from
// then on. Languages are left until they're used.
const settle = (): void => {
  const idle = window.requestIdleCallback ?? ((fn: () => void) => setTimeout(fn, 1500));
  idle(() => void dropOldFiles().then(() => prepareEngine()).catch(() => undefined)); // tried again when OCR starts
};
if (document.readyState === 'complete') settle();
else window.addEventListener('load', settle, { once: true });
