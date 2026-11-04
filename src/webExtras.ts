// Website-only touches: persistent storage, drag-and-drop import, opening
// files with the installed app (PWA file handlers) and app updates.

import { registerSW } from 'virtual:pwa-register';
import type { Platform } from './platform';
import type { App } from './ui/app';
import { toast } from './ui/toast';
import { readFiles } from './web';
import { requestPersistence } from './store/web';

const TEXT_FILE = /\.(md|markdown|txt|text)$/i;

interface LaunchParams {
  files: { getFile(): Promise<File> }[];
}

const HOUR = 60 * 60 * 1000;

/** A new version never reloads the page by itself; it waits for the user to say so. */
function setupUpdates(app: App) {
  const update = registerSW({
    onNeedRefresh() {
      toast('A new version of Notetome is ready', {
        timeout: 0,
        action: { label: 'Reload', run: () => void app.flush().finally(() => update(true)) },
      });
    },
    onOfflineReady() {
      toast('Notetome now works offline');
    },
    onRegisteredSW(_url, registration) {
      // Notes tabs stay open for days; look for updates now and then.
      if (registration) setInterval(() => void registration.update().catch(() => {}), HOUR);
    },
  });
}

export function setupWebExtras(app: App, platform: Platform) {
  void requestPersistence();
  setupUpdates(app);

  const importFiles = async (files: File[]) => {
    const texts = await readFiles(files.filter(f => TEXT_FILE.test(f.name) || f.type.startsWith('text/')));
    if (!texts.length) {
      toast('Only text and Markdown files can be opened');
      return;
    }
    const notes = await Promise.all(texts.map(t => platform.store.create(t.text)));
    app.addAndOpen(notes);
  };

  window.addEventListener('dragover', e => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  window.addEventListener('drop', e => {
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    void importFiles(files);
  });

  const launchQueue = (window as unknown as { launchQueue?: { setConsumer(fn: (p: LaunchParams) => void): void } }).launchQueue;
  launchQueue?.setConsumer(async params => {
    if (!params.files?.length) return;
    void importFiles(await Promise.all(params.files.map(f => f.getFile())));
  });
}
