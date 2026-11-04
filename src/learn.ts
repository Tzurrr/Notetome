import type { Learned } from './editor/classify';
import type { LearnStore } from './editor/config';

const KEY = 'notetome:learned';
const LIMIT = 300;

/** How the user corrected list suggestions, by title; oldest entries fall off. */
export function createLearnStore(): LearnStore & { clear(): void; readonly size: number } {
  let entries: [string, Learned][] = [];
  try {
    entries = JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    entries = [];
  }
  const map = new Map(entries);
  const persist = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify([...map]));
    } catch {
      // Unavailable storage just means nothing is remembered.
    }
  };
  return {
    get: title => map.get(title),
    set(title, value) {
      map.delete(title);
      map.set(title, value);
      while (map.size > LIMIT) map.delete(map.keys().next().value!);
      persist();
    },
    clear() {
      map.clear();
      persist();
    },
    get size() {
      return map.size;
    },
  };
}
