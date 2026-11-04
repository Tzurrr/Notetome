import type { Note, NoteStore } from './store/types';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

/** The label of the main modifier key on this platform. */
export function modKey(): string {
  return isMac ? '⌘' : 'Ctrl';
}

export interface ExportItem {
  title: string;
  text: string;
}

/** What differs between the website and the desktop app. */
export interface Platform {
  readonly kind: 'web' | 'desktop';
  readonly store: NoteStore;
  /** Label for the "new note" shortcut (browsers reserve Ctrl+N). */
  readonly newNoteKey: string;
  /** Ctrl+O: on the web files are imported as notes; on desktop they are opened in place. */
  openFiles(): Promise<Note[]>;
  /** Save the note somewhere the user picks (download on the web). */
  exportNote(note: ExportItem): Promise<void>;
  exportAll?(notes: ExportItem[]): Promise<void>;
  openLink(url: string): void;
  /** Desktop: notes folder management. */
  notesFolder?(): string | null;
  changeNotesFolder?(): Promise<boolean>;
  revealNote?(note: Note): void;
  revealFolder?(): void;
  /** Desktop: files handed to the app by the OS ("Open with", second launch). */
  onOpenRequest?(open: (notes: Note[]) => void): void;
  /** Called before the window closes, to flush unsaved text. */
  onBeforeClose?(flush: () => Promise<void>): void;
}
