export interface Note {
  /** Stable for the session; on desktop it is not the path (files can be renamed). */
  id: string;
  text: string;
  updatedAt: number;
  /** Desktop: absolute file path. */
  path?: string;
  /** Desktop: a file opened from outside the notes folder (never renamed or listed there). */
  external?: boolean;
}

export interface ExternalChange {
  /** The note whose file changed on disk, if it is known. */
  id?: string;
  kind: 'modified' | 'removed' | 'added';
  note?: Note;
}

export interface NoteStore {
  readonly kind: 'web' | 'desktop';
  /** Every note, with text (search needs it). */
  load(): Promise<Note[]>;
  create(text: string): Promise<Note>;
  /** Persists text; the returned note may carry a new path (desktop renames). */
  save(note: Note, text: string): Promise<Note>;
  /** Moves the note to trash; `restore` brings it back when supported. */
  remove(note: Note): Promise<void>;
  restore?(note: Note): Promise<Note>;
  /** Desktop: files changed by other programs. */
  watch?(onChange: (change: ExternalChange) => void): void;
}
