// The desktop flavor of the platform (Tauri): notes are Markdown files in a
// folder, and files from anywhere can be opened and edited in place.

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { documentDir, join } from '@tauri-apps/api/path';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
import { modKey, type Platform } from './platform';
import { settings } from './settings';
import { DesktopStore } from './store/desktop';
import { fileNameFor } from './store/titles';

const TEXT_FILES = [{ name: 'Notes', extensions: ['md', 'markdown', 'txt'] }];

export async function desktopPlatform(): Promise<Platform> {
  const folder = settings.get('notesFolder') ?? (await join(await documentDir(), 'Notetome'));
  const store = new DesktopStore(folder);

  return {
    kind: 'desktop',
    store,
    newNoteKey: `${modKey()}+N`,

    async openFiles() {
      const picked = await openDialog({ multiple: true, filters: TEXT_FILES });
      return Promise.all((picked ?? []).map(path => store.openPath(path)));
    },

    async exportNote(item) {
      const path = await saveDialog({ defaultPath: `${fileNameFor(item.title)}.md`, filters: TEXT_FILES });
      if (path) await writeTextFile(path, item.text);
    },

    openLink(url) {
      void openUrl(url);
    },

    notesFolder: () => store.folder,

    async changeNotesFolder() {
      const picked = await openDialog({ directory: true, recursive: true, defaultPath: store.folder });
      if (typeof picked !== 'string' || picked === store.folder) return false;
      store.setFolder(picked);
      settings.set({ notesFolder: picked });
      return true;
    },

    revealNote(note) {
      const path = store.pathOf(note.id);
      if (path) void revealItemInDir(path);
    },

    revealFolder() {
      void revealItemInDir(store.folder);
    },

    onOpenRequest(open) {
      // Rust queues files from "Open with", a second launch or a drop, then
      // pings; the queue also covers files that arrived before we listened.
      const drain = async () => {
        const paths = await invoke<string[]>('take_pending_files');
        if (paths.length) open(await Promise.all(paths.map(path => store.openPath(path))));
      };
      void listen('open-files', () => void drain()).then(drain);
    },

    onBeforeClose(flush) {
      void getCurrentWindow().onCloseRequested(async () => {
        await flush();
        await store.settle();
      });
    },
  };
}
