// Path and file-name rules for notes kept as files (desktop), free of any
// Tauri API so they can be tested.

import { fileNameFor, titleOf } from './titles';

/** Files Notetome lists and opens as notes. */
export const NOTE_FILE = /\.(md|markdown|txt|text)$/i;

export function separatorOf(path: string): string {
  return path.includes('\\') && !path.includes('/') ? '\\' : '/';
}

export function joinPath(dir: string, name: string): string {
  const sep = separatorOf(dir);
  return dir.endsWith(sep) ? dir + name : dir + sep + name;
}

export function baseName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
}

export function dirName(path: string): string {
  return path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')));
}

/** ".md" for "a/Note.md"; "" when there is none. */
export function extension(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : '';
}

export function stem(path: string): string {
  const name = baseName(path);
  const ext = extension(path);
  return ext ? name.slice(0, -ext.length) : name;
}

/** Is this a file the notes folder should show (not hidden, not a temp file)? */
export function isNoteFileName(name: string): boolean {
  return !name.startsWith('.') && NOTE_FILE.test(name);
}

/** The file name (without extension) a note with this text should have. */
export function nameForText(text: string): string {
  return fileNameFor(titleOf(text) || 'Untitled');
}

/** Does `path` already carry the name its title asks for (allowing a " 2" suffix)? */
export function followsTitle(path: string, text: string): boolean {
  const want = nameForText(text);
  const base = stem(path);
  return base === want || (base.startsWith(`${want} `) && /^\d+$/.test(base.slice(want.length + 1)));
}

/** Candidate paths for a note named `name`: "Name.md", "Name 2.md", … */
export function* candidatePaths(dir: string, name: string, ext: string): Generator<string> {
  yield joinPath(dir, `${name}${ext}`);
  for (let n = 2; ; n++) yield joinPath(dir, `${name} ${n}${ext}`);
}

/** The temp file a note is written to before it replaces the real one. */
export function tempPathFor(path: string): string {
  return joinPath(dirName(path), `.${baseName(path)}.tmp`);
}
