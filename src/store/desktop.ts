// Desktop notes are plain Markdown files: one per note in the notes folder,
// plus files opened from anywhere else, which are edited in place.

import { invoke } from '@tauri-apps/api/core';
import {
  exists,
  mkdir,
  readDir,
  readTextFile,
  remove,
  rename,
  stat,
  type UnwatchFn,
  watch,
  writeTextFile,
} from '@tauri-apps/plugin-fs';
import {
  baseName,
  candidatePaths,
  dirName,
  extension,
  followsTitle,
  isNoteFileName,
  joinPath,
  nameForText,
  tempPathFor,
} from './files';
import type { ExternalChange, Note, NoteStore } from './types';

interface Entry {
  /** Null until a new note gets its first text. */
  path: string | null;
  /** Opened from outside the notes folder: written in place, never renamed. */
  external: boolean;
  /** The file name tracks the title (it did when the note was loaded). */
  follows: boolean;
  /** Recent texts written or read here; a watcher event carrying one is our own. */
  known: string[];
  renameTimer?: ReturnType<typeof setTimeout>;
}

const RENAME_DELAY = 1500;
const RECENTS_KEY = 'notetome:recent-files';
const MAX_RECENTS = 30;

function readRecents(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter(p => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

function writeRecents(paths: string[]) {
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(paths.slice(0, MAX_RECENTS)));
  } catch {
    // Forgetting recent files is harmless.
  }
}

const addRecent = (path: string) => writeRecents([path, ...readRecents().filter(p => p !== path)]);
const forgetRecent = (path: string) => writeRecents(readRecents().filter(p => p !== path));

function remember(entry: Entry, text: string) {
  entry.known = [text, ...entry.known.filter(t => t !== text)].slice(0, 4);
}

export class DesktopStore implements NoteStore {
  readonly kind = 'desktop';
  private entries = new Map<string, Entry>();
  private queue: Promise<unknown> = Promise.resolve();
  private unwatch: UnwatchFn | null = null;
  private onChange: ((change: ExternalChange) => void) | null = null;

  constructor(public folder: string) {}

  /** File operations run one at a time, so a watcher never reads a half-done save. */
  private run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private idOf(path: string): string | undefined {
    for (const [id, entry] of this.entries) if (entry.path === path) return id;
    return undefined;
  }

  /** Ids are paths, so the last note and cursors are remembered across launches. */
  private newId(path: string | null): string {
    if (path && !this.entries.has(path)) return path;
    return `${path ?? 'new'}#${crypto.randomUUID()}`;
  }

  pathOf(id: string): string | null {
    return this.entries.get(id)?.path ?? null;
  }

  setFolder(folder: string) {
    this.folder = folder;
  }

  private async add(path: string, external: boolean): Promise<Note> {
    const text = await readTextFile(path);
    const info = await stat(path).catch(() => null);
    const id = this.idOf(path) ?? this.newId(path);
    this.entries.set(id, { path, external, follows: !external && followsTitle(path, text), known: [text] });
    return { id, text, updatedAt: info?.mtime?.getTime() ?? Date.now(), path, external: external || undefined };
  }

  load(): Promise<Note[]> {
    return this.run(async () => {
      this.entries.clear();
      await mkdir(this.folder, { recursive: true });
      const notes: Note[] = [];
      for (const item of await readDir(this.folder)) {
        if (!item.isFile || !isNoteFileName(item.name)) continue;
        const note = await this.add(joinPath(this.folder, item.name), false).catch(() => null);
        if (note) notes.push(note);
      }
      for (const path of readRecents()) {
        if (this.idOf(path)) continue;
        const note = await this.add(path, dirName(path) !== this.folder).catch(() => null);
        if (note) notes.push(note);
        else forgetRecent(path);
      }
      await this.startWatching();
      return notes;
    });
  }

  async create(text: string): Promise<Note> {
    const id = this.newId(null);
    this.entries.set(id, { path: null, external: false, follows: true, known: [] });
    const note: Note = { id, text: '', updatedAt: Date.now() };
    return text.trim() ? this.save(note, text) : note;
  }

  save(note: Note, text: string): Promise<Note> {
    return this.run(async () => {
      let entry = this.entries.get(note.id);
      if (!entry) {
        // Its file vanished meanwhile; never drop the text, write it anew.
        entry = { path: null, external: false, follows: true, known: [] };
        this.entries.set(note.id, entry);
      }
      if (!entry.path) {
        // A new note gets its file with its first words.
        if (!text.trim()) return { ...note, text, updatedAt: Date.now() };
        entry.path = await this.freePath(nameForText(text), '.md', null);
      }
      remember(entry, text);
      await this.write(entry.path, text, entry.external);
      if (entry.follows && !entry.external) this.scheduleRename(note.id);
      return { ...note, text, path: entry.path, updatedAt: Date.now() };
    });
  }

  private async write(path: string, text: string, external: boolean) {
    if (external) {
      // Only the file itself is in scope, so no temp file next to it.
      await writeTextFile(path, text);
      return;
    }
    const temp = tempPathFor(path);
    await writeTextFile(temp, text);
    await rename(temp, path);
  }

  private async freePath(name: string, ext: string, current: string | null): Promise<string> {
    for (const path of candidatePaths(this.folder, name, ext)) {
      // Same file with different letter case (case-insensitive disks).
      if (current && path.toLowerCase() === current.toLowerCase()) return path;
      if (!this.idOf(path) && !(await exists(path))) return path;
    }
    throw new Error('unreachable');
  }

  /** File names follow titles, but only once typing pauses. */
  private scheduleRename(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    clearTimeout(entry.renameTimer);
    entry.renameTimer = setTimeout(() => {
      entry.renameTimer = undefined;
      void this.run(() => this.renameToTitle(id)).catch(err => console.warn('Rename failed', err));
    }, RENAME_DELAY);
  }

  private async renameToTitle(id: string) {
    const entry = this.entries.get(id);
    const text = entry?.known[0];
    if (!entry?.path || entry.external || !entry.follows || text === undefined) return;
    if (followsTitle(entry.path, text)) return;
    const from = entry.path;
    const to = await this.freePath(nameForText(text), extension(from) || '.md', from);
    entry.path = to;
    try {
      await rename(from, to);
    } catch (err) {
      entry.path = from;
      throw err;
    }
  }

  remove(note: Note): Promise<void> {
    return this.run(async () => {
      const entry = this.entries.get(note.id);
      if (!entry) return;
      this.entries.delete(note.id);
      clearTimeout(entry.renameTimer);
      if (!entry.path) return;
      if (entry.external) {
        // Closing a file opened from elsewhere never deletes it.
        forgetRecent(entry.path);
        return;
      }
      if (!(entry.known[0] ?? '').trim()) await remove(entry.path).catch(() => undefined);
      else await invoke('move_to_trash', { path: entry.path });
    });
  }

  restore(note: Note): Promise<Note> {
    return this.run(async () => {
      if (note.external && note.path) {
        addRecent(note.path);
        return this.add(note.path, true);
      }
      const id = this.newId(null);
      const path = await this.freePath(nameForText(note.text), '.md', null);
      this.entries.set(id, { path, external: false, follows: true, known: [note.text] });
      await this.write(path, note.text, false);
      return { id, text: note.text, updatedAt: Date.now(), path };
    });
  }

  /** A file the user opened: the note it already is, or a new one edited in place. */
  openPath(path: string): Promise<Note> {
    return this.run(async () => {
      const id = this.idOf(path);
      if (id) return { id, text: await readTextFile(path), updatedAt: Date.now(), path };
      const external = dirName(path) !== this.folder;
      if (external) addRecent(path);
      return this.add(path, external);
    });
  }

  /** Runs pending renames now and waits for every write (before the window closes). */
  async settle(): Promise<void> {
    for (const [id, entry] of this.entries) {
      if (entry.renameTimer === undefined) continue;
      clearTimeout(entry.renameTimer);
      entry.renameTimer = undefined;
      void this.run(() => this.renameToTitle(id)).catch(() => undefined);
    }
    await this.queue;
  }

  watch(onChange: (change: ExternalChange) => void) {
    this.onChange = onChange;
    void this.run(() => this.startWatching());
  }

  private async startWatching() {
    if (!this.onChange) return;
    this.unwatch?.();
    this.unwatch = null;
    try {
      this.unwatch = await watch(
        this.folder,
        event => {
          for (const path of event.paths) void this.run(() => this.reconcile(path)).catch(() => undefined);
        },
        { recursive: false, delayMs: 300 },
      );
    } catch (err) {
      console.warn('Not watching the notes folder', err);
    }
  }

  /** Something happened to `path`; compare it with what we know and report real changes. */
  private async reconcile(path: string) {
    if (!isNoteFileName(baseName(path)) || dirName(path) !== this.folder) return;
    const id = this.idOf(path);
    if (!(await exists(path))) {
      if (!id) return;
      this.entries.delete(id);
      this.onChange?.({ kind: 'removed', id });
      return;
    }
    const text = await readTextFile(path);
    if (id) {
      const entry = this.entries.get(id)!;
      if (entry.known.includes(text)) return;
      remember(entry, text);
      this.onChange?.({ kind: 'modified', id, note: { id, text, updatedAt: Date.now(), path } });
      return;
    }
    const note = await this.add(path, false);
    this.onChange?.({ kind: 'added', note });
  }
}
