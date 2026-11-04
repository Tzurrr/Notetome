import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExternalChange } from './types';

// An in-memory disk standing in for @tauri-apps/plugin-fs. Watcher events are
// collected and delivered when a test calls `deliver()`, like a debounced watcher.
const disk = vi.hoisted(() => {
  const files = new Map<string, { text: string; mtime: number }>();
  const dirs = new Set<string>();
  const trashed: string[] = [];
  let pending: string[] = [];
  let watcher: ((event: { paths: string[] }) => void) | null = null;
  const parent = (p: string) => p.slice(0, p.lastIndexOf('/'));
  const touch = (...paths: string[]) => pending.push(...paths);
  const api = {
    exists: async (p: string) => files.has(p) || dirs.has(p),
    mkdir: async (p: string) => void dirs.add(p),
    readDir: async (dir: string) =>
      [...files.keys()]
        .filter(p => parent(p) === dir)
        .map(p => ({ name: p.slice(dir.length + 1), isFile: true, isDirectory: false, isSymlink: false })),
    readTextFile: async (p: string) => {
      const file = files.get(p);
      if (!file) throw new Error(`ENOENT ${p}`);
      return file.text;
    },
    writeTextFile: async (p: string, text: string) => {
      files.set(p, { text, mtime: Date.now() });
      touch(p);
    },
    rename: async (from: string, to: string) => {
      const file = files.get(from);
      if (!file) throw new Error(`ENOENT ${from}`);
      files.delete(from);
      files.set(to, file);
      touch(from, to);
    },
    remove: async (p: string) => {
      files.delete(p);
      touch(p);
    },
    stat: async (p: string) => ({ mtime: new Date(files.get(p)?.mtime ?? 0) }),
    watch: async (_dir: string, cb: (event: { paths: string[] }) => void) => {
      watcher = cb;
      return () => (watcher = null);
    },
  };
  return {
    api,
    files,
    dirs,
    trashed,
    deliver() {
      const paths = pending;
      pending = [];
      if (paths.length) watcher?.({ paths });
    },
    reset() {
      files.clear();
      dirs.clear();
      trashed.length = 0;
      pending = [];
      watcher = null;
    },
  };
});

vi.mock('@tauri-apps/plugin-fs', () => disk.api);
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: { path: string }) => {
    if (cmd !== 'move_to_trash') throw new Error(cmd);
    disk.trashed.push(args.path);
    await disk.api.remove(args.path);
  },
}));

const { DesktopStore } = await import('./desktop');

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
});

const DIR = '/home/me/Documents/Notetome';
const file = (name: string) => `${DIR}/${name}`;
const names = () => [...disk.files.keys()].filter(p => p.startsWith(DIR)).map(p => p.slice(DIR.length + 1)).sort();

async function setup() {
  const store = new DesktopStore(DIR);
  const changes: ExternalChange[] = [];
  const notes = await store.load();
  store.watch(change => changes.push(change));
  await store.settle();
  /** Lets the watcher report, then waits until the store has looked at everything. */
  const sync = async () => {
    disk.deliver();
    await store.settle();
  };
  return { store, notes, changes, sync };
}

beforeEach(() => {
  disk.reset();
  memory.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('desktop notes folder', () => {
  it('creates the folder and lists note files only', async () => {
    disk.files.set(file('Shopping.md'), { text: 'Shopping:\n- [ ] milk', mtime: 1 });
    disk.files.set(file('.Shopping.md.tmp'), { text: 'half', mtime: 1 });
    disk.files.set(file('photo.png'), { text: '', mtime: 1 });
    disk.files.set(file('todo.txt'), { text: 'call mom', mtime: 1 });
    const { notes } = await setup();
    expect(disk.dirs.has(DIR)).toBe(true);
    expect(notes.map(n => n.id).sort()).toEqual([file('Shopping.md'), file('todo.txt')]);
  });

  it('names a new file after its title, once it has text', async () => {
    const { store } = await setup();
    const note = await store.create('');
    expect(names()).toEqual([]);
    const saved = await store.save(note, 'Trip to Rome\n- passport');
    expect(saved.path).toBe(file('Trip to Rome.md'));
    const other = await store.save(await store.create(''), 'Trip to Rome\nagain');
    expect(other.path).toBe(file('Trip to Rome 2.md'));
  });

  it('renames the file when the title changes, after a pause', async () => {
    const { store, changes, sync } = await setup();
    const note = await store.save(await store.create(''), 'Groceries');
    await store.save(note, 'Groceries for Friday');
    expect(names()).toEqual(['Groceries.md']);
    await vi.advanceTimersByTimeAsync(1600);
    await sync();
    expect(names()).toEqual(['Groceries for Friday.md']);
    expect(store.pathOf(note.id)).toBe(file('Groceries for Friday.md'));
    expect(changes).toEqual([]);
  });

  it('never renames a file the user named', async () => {
    disk.files.set(file('2026 journal.md'), { text: 'January\nCold.', mtime: 1 });
    const { store, notes } = await setup();
    await store.save(notes[0], 'February\nWarmer.');
    await vi.advanceTimersByTimeAsync(1600);
    await store.settle();
    expect(names()).toEqual(['2026 journal.md']);
  });

  it('writes through a hidden temp file and reports no change for its own writes', async () => {
    const { store, changes, sync } = await setup();
    const note = await store.save(await store.create(''), 'Ideas\n- one');
    await store.save(note, 'Ideas\n- one\n- two');
    await sync();
    expect(names()).toEqual(['Ideas.md']);
    expect(disk.files.get(file('Ideas.md'))?.text).toBe('Ideas\n- one\n- two');
    expect(changes).toEqual([]);
  });

  it('reports edits, new files and deletions made by other programs', async () => {
    disk.files.set(file('A.md'), { text: 'A', mtime: 1 });
    disk.files.set(file('B.md'), { text: 'B', mtime: 1 });
    const { changes, sync } = await setup();
    await disk.api.writeTextFile(file('A.md'), 'A, edited elsewhere');
    await disk.api.writeTextFile(file('C.md'), 'C');
    await disk.api.remove(file('B.md'));
    await sync();
    expect(changes).toEqual([
      { kind: 'modified', id: file('A.md'), note: expect.objectContaining({ text: 'A, edited elsewhere' }) },
      { kind: 'added', note: expect.objectContaining({ id: file('C.md'), text: 'C' }) },
      { kind: 'removed', id: file('B.md') },
    ]);
  });

  it('moves deleted notes to the trash, but empty ones just go', async () => {
    disk.files.set(file('Keep.md'), { text: 'Keep me', mtime: 1 });
    disk.files.set(file('Empty.md'), { text: '', mtime: 1 });
    const { store, notes } = await setup();
    for (const note of notes) await store.remove(note);
    expect(disk.trashed).toEqual([file('Keep.md')]);
    expect(names()).toEqual([]);
  });

  it('brings a deleted note back', async () => {
    const { store } = await setup();
    const note = await store.save(await store.create(''), 'Plans\n- beach');
    await store.remove(note);
    const back = await store.restore!({ ...note, text: 'Plans\n- beach' });
    expect(back.path).toBe(file('Plans.md'));
    expect(disk.files.get(file('Plans.md'))?.text).toBe('Plans\n- beach');
  });

  it('edits files opened from elsewhere in place, and closing never deletes them', async () => {
    disk.files.set('/home/me/Desktop/todo.md', { text: 'Todo', mtime: 1 });
    const { store } = await setup();
    const note = await store.openPath('/home/me/Desktop/todo.md');
    expect(note.external).toBe(true);
    await store.save(note, 'Totally different title');
    await vi.advanceTimersByTimeAsync(1600);
    await store.settle();
    expect(disk.files.get('/home/me/Desktop/todo.md')?.text).toBe('Totally different title');
    expect([...disk.files.keys()].some(p => p.includes('.tmp'))).toBe(false);
    await store.remove(note);
    expect(disk.files.has('/home/me/Desktop/todo.md')).toBe(true);
  });

  it('remembers opened files for the next launch', async () => {
    disk.files.set('/home/me/Desktop/todo.md', { text: 'Todo', mtime: 1 });
    const first = await setup();
    await first.store.openPath('/home/me/Desktop/todo.md');
    const { notes } = await setup();
    expect(notes.map(n => n.path)).toEqual(['/home/me/Desktop/todo.md']);
  });

  it('finishes pending renames before the window closes', async () => {
    const { store } = await setup();
    const note = await store.save(await store.create(''), 'Draft');
    await store.save(note, 'Final title');
    await store.settle();
    expect(names()).toEqual(['Final title.md']);
  });
});
