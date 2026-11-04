// Notes for the website live in this browser's IndexedDB.

import type { Note, NoteStore } from './types';

interface Row {
  id: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

const DB_NAME = 'notetome';
const STORE = 'notes';
const TRASH_DAYS = 30;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const toNote = (row: Row): Note => ({ id: row.id, text: row.text, updatedAt: row.updatedAt });

export class WebStore implements NoteStore {
  readonly kind = 'web' as const;
  private db = openDb();

  private async tx(mode: IDBTransactionMode) {
    return (await this.db).transaction(STORE, mode).objectStore(STORE);
  }

  private async get(id: string): Promise<Row | undefined> {
    return request((await this.tx('readonly')).get(id) as IDBRequest<Row | undefined>);
  }

  private async put(row: Row) {
    await request((await this.tx('readwrite')).put(row));
  }

  async load(): Promise<Note[]> {
    const rows = await request((await this.tx('readonly')).getAll() as IDBRequest<Row[]>);
    const cutoff = Date.now() - TRASH_DAYS * 86_400_000;
    const expired = rows.filter(r => r.deletedAt && r.deletedAt < cutoff);
    if (expired.length) {
      const store = await this.tx('readwrite');
      for (const r of expired) store.delete(r.id);
    }
    return rows.filter(r => !r.deletedAt).map(toNote);
  }

  async create(text: string): Promise<Note> {
    const now = Date.now();
    const row: Row = { id: crypto.randomUUID(), text, createdAt: now, updatedAt: now };
    await this.put(row);
    return toNote(row);
  }

  async save(note: Note, text: string): Promise<Note> {
    const now = Date.now();
    const row = (await this.get(note.id)) ?? { id: note.id, text, createdAt: now, updatedAt: now };
    row.text = text;
    row.updatedAt = now;
    delete row.deletedAt;
    await this.put(row);
    return toNote(row);
  }

  async remove(note: Note): Promise<void> {
    const row = await this.get(note.id);
    if (!row) return;
    row.deletedAt = Date.now();
    await this.put(row);
  }

  async restore(note: Note): Promise<Note> {
    const row = await this.get(note.id);
    if (!row) return this.create(note.text);
    delete row.deletedAt;
    await this.put(row);
    return toNote(row);
  }
}

/** Asks the browser not to evict notes under storage pressure. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Best effort only.
  }
}
