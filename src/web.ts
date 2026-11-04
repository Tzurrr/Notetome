// The website flavor of the platform: IndexedDB notes, file import, downloads.

import { strToU8, zipSync } from 'fflate';
import type { ExportItem, Platform } from './platform';
import { fileNameFor } from './store/titles';
import type { Note } from './store/types';
import { WebStore } from './store/web';
import { download } from './ui/dom';

const ACCEPT = '.md,.markdown,.txt,text/plain,text/markdown';

export function readFiles(files: Iterable<File>): Promise<{ name: string; text: string }[]> {
  return Promise.all([...files].map(async file => ({ name: file.name, text: await file.text() })));
}

function pickFiles(): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = ACCEPT;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

function uniqueNames(items: ExportItem[]): string[] {
  const used = new Map<string, number>();
  return items.map(item => {
    const base = fileNameFor(item.title);
    const n = (used.get(base.toLowerCase()) ?? 0) + 1;
    used.set(base.toLowerCase(), n);
    return n === 1 ? `${base}.md` : `${base} ${n}.md`;
  });
}

export function webPlatform(): Platform {
  const store = new WebStore();
  return {
    kind: 'web',
    store,
    newNoteKey: 'Alt+N',
    async openFiles(): Promise<Note[]> {
      const files = await readFiles(await pickFiles());
      return Promise.all(files.map(f => store.create(f.text)));
    },
    async exportNote(item) {
      download(uniqueNames([item])[0], item.text, 'text/markdown;charset=utf-8');
    },
    async exportAll(items) {
      const names = uniqueNames(items);
      const zip = zipSync(Object.fromEntries(items.map((item, i) => [names[i], strToU8(item.text)])));
      const date = new Date().toISOString().slice(0, 10);
      download(`notetome-${date}.zip`, zip as BlobPart, 'application/zip');
    },
    openLink(url) {
      window.open(url, '_blank', 'noopener');
    },
  };
}
