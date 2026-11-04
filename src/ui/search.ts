import { searchKey, snippetOf, titleOf } from '../store/titles';
import type { Note } from '../store/types';

export interface NoteView {
  note: Note;
  title: string;
  snippet: string;
}

const cache = new WeakMap<Note, { text: string; view: NoteView; key: string; titleKey: string }>();

function derived(note: Note) {
  let entry = cache.get(note);
  if (!entry || entry.text !== note.text) {
    const title = titleOf(note.text);
    entry = {
      text: note.text,
      view: { note, title, snippet: snippetOf(note.text) },
      key: searchKey(note.text),
      titleKey: searchKey(title),
    };
    cache.set(note, entry);
  }
  return entry;
}

export function viewOf(note: Note): NoteView {
  return derived(note).view;
}

function isSubsequence(needle: string, hay: string): boolean {
  let i = 0;
  for (const ch of hay) if (ch === needle[i] && ++i === needle.length) return true;
  return needle.length === 0;
}

function score(note: Note, q: string): number {
  const { key, titleKey } = derived(note);
  if (titleKey === q) return 100;
  if (titleKey.startsWith(q)) return 80;
  if (titleKey.includes(` ${q}`)) return 65;
  if (titleKey.includes(q)) return 55;
  if (key.includes(q)) return 30;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every(w => key.includes(w))) return 25;
  if (q.length > 2 && isSubsequence(q, titleKey)) return 10;
  return 0;
}

/** Notes matching `query`, best first; all notes by recency for an empty query. */
export function searchNotes(notes: Note[], query: string): NoteView[] {
  const q = searchKey(query.trim());
  const byRecency = (a: Note, b: Note) => b.updatedAt - a.updatedAt;
  if (!q) return [...notes].sort(byRecency).map(viewOf);
  return notes
    .map(note => ({ note, s: score(note, q) }))
    .filter(r => r.s > 0)
    .sort((a, b) => b.s - a.s || byRecency(a.note, b.note))
    .map(r => viewOf(r.note));
}
