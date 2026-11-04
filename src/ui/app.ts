import { Compartment, EditorSelection, EditorState, type Extension } from '@codemirror/state';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import { type SmartConfig, noteExtensions } from '../editor';
import { createLearnStore } from '../learn';
import { type Platform, isMac } from '../platform';
import { applyAppearance, settings } from '../settings';
import { titleOf } from '../store/titles';
import type { Note } from '../store/types';
import { welcomeNote } from '../welcome';
import { openHelp, openMenu, openSettings } from './dialogs';
import { h } from './dom';
import { icon } from './icons';
import { searchNotes } from './search';
import { Sidebar } from './sidebar';
import { openSwitcher } from './switcher';
import { toast } from './toast';

const LAST_KEY = 'notetome:last';
const CURSORS_KEY = 'notetome:cursors';
const RESCUE_KEY = 'notetome:rescue';
const SAVE_DELAY = 350;
const NARROW = '(max-width: 760px)';

interface Rescue {
  id: string;
  text: string;
  at: number;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: losing a cursor position is harmless.
  }
}

function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)?.length ?? 0;
}

const spellAttrs = () =>
  EditorView.contentAttributes.of({
    spellcheck: String(settings.get('spellcheck')),
    autocorrect: 'off',
    autocapitalize: 'sentences',
  });

export class App {
  private notes: Note[] = [];
  private current: Note | null = null;
  private states = new Map<string, EditorState>();
  private dirty = new Set<string>();
  private createdThisSession = new Set<string>();
  private saveTimer = 0;
  private refreshTimer = 0;
  private saving: Promise<void> = Promise.resolve();
  private learn = createLearnStore();
  private spell = new Compartment();
  private extensions: Extension[];
  private view: EditorView;
  private sidebar: Sidebar;
  private root: HTMLElement;
  private titleEl: HTMLElement;
  private wordsEl: HTMLElement;
  private saveEl: HTMLElement;
  private moreBtn: HTMLButtonElement;

  constructor(private platform: Platform, mount: HTMLElement) {
    const learn = this.learn;
    const config: SmartConfig = {
      get colonMode() {
        return settings.get('colonMode');
      },
      get typography() {
        return settings.get('typography');
      },
      learn,
      openLink: url => platform.openLink(url),
    };
    this.extensions = noteExtensions({
      config,
      placeholder: 'Start typing…',
      extra: [
        this.spell.of(spellAttrs()),
        EditorView.updateListener.of(update => this.onUpdate(update)),
        EditorView.domEventHandlers({
          keydown: event => {
            if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
              this.root.classList.add('is-typing');
            }
            return false;
          },
          // Dropped files become notes (handled at the window level), not pasted text.
          drop: event => !!event.dataTransfer?.files.length,
        }),
      ],
    });

    this.sidebar = new Sidebar(
      {
        open: note => this.open(note),
        create: title => void this.newNote(title),
        focusEditor: () => this.view.focus(),
        settings: () => this.showSettings(),
        help: () => this.showHelp(),
        close: () => this.setDrawer(false),
      },
      platform.newNoteKey,
    );

    this.titleEl = h('div', { class: 'topbar-title', dir: 'auto' });
    this.moreBtn = h('button', {
      class: 'icon-btn',
      title: 'Note actions',
      'aria-label': 'Note actions',
      html: icon('more'),
      onclick: () => this.showNoteMenu(),
    });
    this.wordsEl = h('span', { class: 'status-words' });
    this.saveEl = h('span', { class: 'status-save' });
    const editorHost = h('div', { class: 'editor-host' });
    const mod = isMac ? '⌘' : 'Ctrl';

    this.root = h(
      'div',
      { class: 'app' },
      this.sidebar.el,
      h('div', { class: 'scrim', onclick: () => this.setDrawer(false) }),
      h(
        'main',
        { class: 'main' },
        h(
          'header',
          { class: 'topbar' },
          h('button', {
            class: 'icon-btn',
            title: `Sidebar (${mod}+\\)`,
            'aria-label': 'Toggle sidebar',
            html: icon('sidebar'),
            onclick: () => this.toggleSidebar(),
          }),
          this.titleEl,
          h(
            'div',
            { class: 'topbar-actions' },
            h('div', { class: 'status' }, this.wordsEl, this.saveEl),
            h('button', {
              class: 'search-btn',
              title: `Search or create (${mod}+K)`,
              onclick: () => this.showSwitcher(),
              html: `${icon('search')}<span>Search</span><kbd>${mod} K</kbd>`,
            }),
            this.moreBtn,
          ),
        ),
        editorHost,
      ),
    );
    mount.replaceChildren(this.root);
    this.view = new EditorView({ parent: editorHost, state: EditorState.create({ extensions: this.extensions }) });
    this.applySidebarSetting();
  }

  async start() {
    applyAppearance();
    settings.subscribe((_, changed) => this.onSettings(changed));
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyAppearance());

    this.notes = await this.platform.store.load();
    await this.applyRescue();
    if (!this.notes.length) this.notes.push(await this.platform.store.create(welcomeNote()));

    const lastId = localStorage.getItem(LAST_KEY);
    const first = this.notes.find(n => n.id === lastId) ?? searchNotes(this.notes, '')[0].note;
    this.open(first, { focus: !matchMedia(NARROW).matches });

    window.addEventListener('keydown', e => this.onKey(e));
    window.addEventListener('mousemove', e => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) this.root.classList.remove('is-typing');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.saveRescue();
    });
    window.addEventListener('pagehide', () => this.saveRescue());
    this.platform.onOpenRequest?.(notes => this.addAndOpen(notes));
    this.platform.onBeforeClose?.(() => this.flush());
    this.platform.store.watch?.(change => {
      if (change.kind === 'modified' && change.note) this.reloadNote(change.note);
      else if (change.kind === 'added' && change.note) this.addAndOpen([change.note], false);
      else if (change.kind === 'removed' && change.id) this.removedOutside(change.id);
    });
  }

  /** Brings in notes from files (import, drop, "Open with"). */
  addAndOpen(notes: Note[], open = true) {
    for (const note of notes) if (!this.notes.some(n => n.id === note.id)) this.notes.push(note);
    if (open && notes.length) this.open(this.notes.find(n => n.id === notes[0].id)!);
    else this.renderSidebar();
    if (open && notes.length > 1) toast(`Opened ${notes.length} files`);
  }

  // -------------------------------------------------------------------------
  // Notes

  open(note: Note, { focus = true }: { focus?: boolean } = {}) {
    const prev = this.current;
    if (prev?.id !== note.id) {
      if (prev) {
        this.states.set(prev.id, this.view.state);
        this.rememberCursor(prev.id);
        void this.flush();
        this.dropIfEmpty(prev);
      }
      this.current = note;
      let state = this.states.get(note.id);
      if (state && !this.dirty.has(note.id) && state.doc.toString() !== note.text) state = undefined;
      this.view.setState(state ?? this.createState(note));
      this.view.dispatch({ effects: this.spell.reconfigure(spellAttrs()) });
      this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.selection.main.head, { y: 'center' }) });
      try {
        localStorage.setItem(LAST_KEY, note.id);
      } catch {
        // Not remembering the last note is fine.
      }
    }
    this.updateChrome();
    this.renderSidebar();
    if (matchMedia(NARROW).matches) this.setDrawer(false);
    if (focus) this.view.focus();
  }

  private createState(note: Note): EditorState {
    const cursor = readJson<Record<string, number>>(CURSORS_KEY, {})[note.id];
    const anchor = Math.min(cursor ?? 0, note.text.length);
    return EditorState.create({ doc: note.text, selection: EditorSelection.cursor(anchor), extensions: this.extensions });
  }

  private rememberCursor(id: string) {
    const cursors = readJson<Record<string, number>>(CURSORS_KEY, {});
    delete cursors[id];
    cursors[id] = this.view.state.selection.main.head;
    const keys = Object.keys(cursors);
    for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete cursors[k];
    writeJson(CURSORS_KEY, cursors);
  }

  async newNote(title = '') {
    await this.flush();
    const text = title ? `${title}\n` : '';
    const note = await this.platform.store.create(text);
    this.notes.push(note);
    this.createdThisSession.add(note.id);
    this.open(note);
    this.view.dispatch({ selection: { anchor: text.length } });
  }

  /** A note created and left empty disappears instead of cluttering the list. */
  private dropIfEmpty(note: Note) {
    const state = this.states.get(note.id);
    if (!this.createdThisSession.has(note.id) || (state?.doc.toString() ?? note.text).trim()) return;
    this.dirty.delete(note.id);
    this.forgetNote(note.id);
    void this.platform.store.remove(note);
  }

  private forgetNote(id: string) {
    this.notes = this.notes.filter(n => n.id !== id);
    this.states.delete(id);
    if (this.current?.id === id) {
      this.current = null;
      const next = searchNotes(this.notes, '')[0]?.note;
      if (next) this.open(next);
      else void this.newNote();
    } else {
      this.renderSidebar();
    }
  }

  /** Deletes the note; a file opened from elsewhere is only closed (desktop). */
  private async deleteCurrent() {
    const note = this.current;
    if (!note) return;
    if (note.external) await this.flush();
    const text = this.view.state.doc.toString();
    this.dirty.delete(note.id);
    if (!text.trim()) {
      this.forgetNote(note.id);
      await this.platform.store.remove(note);
      return;
    }
    await this.platform.store.remove(note);
    this.forgetNote(note.id);
    const title = titleOf(text) || 'Note';
    toast(`“${title.slice(0, 40)}” ${note.external ? 'closed' : 'deleted'}`, {
      timeout: 7000,
      action: { label: 'Undo', run: () => void this.restoreNote({ ...note, text }) },
    });
  }

  private async restoreNote(note: Note) {
    const store = this.platform.store;
    const restored = store.restore ? await store.restore(note) : await store.create(note.text);
    this.notes.push(restored);
    this.open(restored);
  }

  /** Another program deleted a note's file (desktop): let it go, but offer to keep it. */
  private removedOutside(id: string) {
    const note = this.notes.find(n => n.id === id);
    if (!note) return;
    const state = this.current?.id === id ? this.view.state : this.states.get(id);
    const text = state?.doc.toString() ?? note.text;
    this.dirty.delete(id);
    this.forgetNote(id);
    if (!text.trim()) return;
    toast(`“${(titleOf(text) || 'Note').slice(0, 40)}” was deleted outside Notetome`, {
      timeout: 10000,
      action: { label: 'Keep it', run: () => void this.restoreNote({ ...note, text, external: false }) },
    });
  }

  /** A file changed on disk (desktop). Take the new text unless there are unsaved edits. */
  private reloadNote(fresh: Note) {
    const note = this.notes.find(n => n.id === fresh.id);
    if (!note || note.text === fresh.text) return;
    if (this.dirty.has(note.id)) {
      toast('This note changed on disk; your version will be saved over it.');
      return;
    }
    note.text = fresh.text;
    note.updatedAt = fresh.updatedAt;
    this.states.delete(note.id);
    if (this.current?.id === note.id) {
      const head = Math.min(this.view.state.selection.main.head, fresh.text.length);
      this.view.dispatch({
        changes: { from: 0, to: this.view.state.doc.length, insert: fresh.text },
        selection: { anchor: head },
        userEvent: 'external',
      });
      this.dirty.delete(note.id);
      this.updateChrome();
    }
    this.renderSidebar();
  }

  // -------------------------------------------------------------------------
  // Saving

  private onUpdate(update: ViewUpdate) {
    if (!update.docChanged || !this.current) return;
    if (update.transactions.every(tr => tr.isUserEvent('external'))) return;
    this.dirty.add(this.current.id);
    this.setSaveStatus('saving');
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.flush(), SAVE_DELAY);
    clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      if (!this.current) return;
      this.current.text = this.view.state.doc.toString();
      this.current.updatedAt = Date.now();
      this.updateChrome();
      this.renderSidebar();
    }, 250);
  }

  flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    const ids = [...this.dirty];
    this.dirty.clear();
    if (!ids.length) return this.saving;
    this.saving = this.saving.then(async () => {
      for (const id of ids) {
        const note = this.notes.find(n => n.id === id);
        const state = this.current?.id === id ? this.view.state : this.states.get(id);
        if (!note || !state) continue;
        const text = state.doc.toString();
        try {
          const saved = await this.platform.store.save(note, text);
          note.text = text;
          note.updatedAt = saved.updatedAt;
          note.path = saved.path;
        } catch (err) {
          console.error('Save failed', err);
          this.dirty.add(id);
          this.setSaveStatus('error');
          clearTimeout(this.saveTimer);
          this.saveTimer = window.setTimeout(() => void this.flush(), 3000);
          return;
        }
      }
      if (!this.dirty.size) {
        this.setSaveStatus('saved');
        this.clearRescue();
      }
      this.renderSidebar();
    });
    return this.saving;
  }

  private setSaveStatus(status: 'saving' | 'saved' | 'error') {
    this.saveEl.dataset.status = status;
    this.saveEl.textContent = status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : 'Not saved — retrying';
  }

  /** A synchronous copy of unsaved text, in case the tab closes before IndexedDB finishes. */
  private saveRescue() {
    void this.flush();
    if (!this.current || this.platform.kind !== 'web') return;
    const rescue: Rescue = { id: this.current.id, text: this.view.state.doc.toString(), at: Date.now() };
    writeJson(RESCUE_KEY, rescue);
  }

  private clearRescue() {
    try {
      localStorage.removeItem(RESCUE_KEY);
    } catch {
      // Nothing to clear.
    }
  }

  private async applyRescue() {
    const rescue = readJson<Rescue | null>(RESCUE_KEY, null);
    if (!rescue) return;
    const note = this.notes.find(n => n.id === rescue.id);
    if (note && rescue.at > note.updatedAt && rescue.text !== note.text) {
      const saved = await this.platform.store.save(note, rescue.text);
      note.text = rescue.text;
      note.updatedAt = saved.updatedAt;
    }
    this.clearRescue();
  }

  // -------------------------------------------------------------------------
  // Chrome

  private renderSidebar() {
    this.sidebar.update(this.notes, this.current?.id ?? null);
  }

  private updateChrome() {
    const text = this.current ? this.view.state.doc.toString() : '';
    const title = titleOf(text);
    this.titleEl.textContent = title;
    document.title = title ? `${title} — Notetome` : 'Notetome';
    const words = countWords(text);
    this.wordsEl.textContent = `${words.toLocaleString()} word${words === 1 ? '' : 's'}`;
    if (!this.dirty.size && !this.saveEl.dataset.status) this.setSaveStatus('saved');
  }

  private applySidebarSetting() {
    this.root.classList.toggle('sidebar-hidden', !settings.get('sidebar'));
  }

  private toggleSidebar() {
    if (matchMedia(NARROW).matches) this.setDrawer(!this.root.classList.contains('drawer-open'));
    else settings.set({ sidebar: !settings.get('sidebar') });
  }

  private setDrawer(open: boolean) {
    this.root.classList.toggle('drawer-open', open);
  }

  private onSettings(changed: string[]) {
    applyAppearance();
    if (changed.includes('spellcheck')) this.view.dispatch({ effects: this.spell.reconfigure(spellAttrs()) });
    if (changed.includes('sidebar')) this.applySidebarSetting();
    if (changed.some(k => k === 'fontSize' || k === 'font' || k === 'width')) this.view.requestMeasure();
  }

  // -------------------------------------------------------------------------
  // Dialogs and menus

  private showSwitcher() {
    void this.flush();
    if (this.current) this.current.text = this.view.state.doc.toString();
    openSwitcher(this.notes, {
      open: note => this.open(note),
      create: title => void this.newNote(title),
      restoreFocus: () => this.view.focus(),
    });
  }

  private showSettings() {
    const p = this.platform;
    openSettings({
      folder: p.notesFolder
        ? {
            path: p.notesFolder(),
            change: async () => {
              await this.flush();
              const changed = await p.changeNotesFolder!();
              if (changed) await this.reloadAll();
              return changed;
            },
            reveal: p.revealFolder ? () => p.revealFolder!() : undefined,
          }
        : undefined,
      exportAll: p.exportAll ? () => void this.exportAll() : undefined,
      importFiles: p.kind === 'web' ? () => void this.openFiles() : undefined,
      learnedCount: this.learn.size,
      forgetLearned: () => this.learn.clear(),
      onClose: () => this.view.focus(),
    });
  }

  private showHelp() {
    openHelp(this.platform.newNoteKey, () => this.view.focus());
  }

  private showNoteMenu() {
    const note = this.current;
    if (!note) return;
    const p = this.platform;
    openMenu(this.moreBtn, [
      { label: 'New note', icon: 'plus', run: () => void this.newNote() },
      {
        label: p.kind === 'web' ? 'Download as Markdown' : 'Save a copy…',
        icon: 'download',
        run: () => void this.exportCurrent(),
      },
      ...(p.revealNote && note.path ? [{ label: 'Show in folder', icon: 'folder' as const, run: () => p.revealNote!(note) }] : []),
      note.external
        ? { label: 'Close file', icon: 'close', run: () => void this.deleteCurrent() }
        : { label: 'Delete note', icon: 'trash', danger: true, run: () => void this.deleteCurrent() },
    ]);
  }

  private async exportCurrent() {
    if (!this.current) return;
    const text = this.view.state.doc.toString();
    await this.platform.exportNote({ title: titleOf(text) || 'Untitled', text });
  }

  private async exportAll() {
    await this.flush();
    const items = this.notes.map(n => ({ title: titleOf(n.text) || 'Untitled', text: n.text }));
    await this.platform.exportAll?.(items);
  }

  private async openFiles() {
    const notes = await this.platform.openFiles();
    this.addAndOpen(notes);
  }

  private async reloadAll() {
    this.states.clear();
    this.current = null;
    this.notes = await this.platform.store.load();
    if (!this.notes.length) this.notes.push(await this.platform.store.create(welcomeNote()));
    this.open(searchNotes(this.notes, '')[0].note);
  }

  // -------------------------------------------------------------------------
  // Keyboard

  private onKey(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const inDialog = !!document.querySelector('dialog[open]');
    const act = (fn: () => void) => {
      e.preventDefault();
      fn();
    };
    if (inDialog) return;
    const code = e.code;

    if (mod && !e.altKey && !e.shiftKey && (code === 'KeyK' || code === 'KeyP')) return act(() => this.showSwitcher());
    if ((mod && code === 'KeyN' && this.platform.kind === 'desktop') || (e.altKey && !mod && code === 'KeyN')) {
      return act(() => void this.newNote());
    }
    if (mod && !e.shiftKey && code === 'KeyO') return act(() => void this.openFiles());
    if (mod && code === 'KeyS') {
      return act(() =>
        e.shiftKey ? void this.exportCurrent() : void this.flush().then(() => toast('Saved', { timeout: 1200 })),
      );
    }
    if (mod && code === 'Backslash') return act(() => this.toggleSidebar());
    if (mod && code === 'Slash') return act(() => this.showHelp());
    if (mod && code === 'Comma') return act(() => this.showSettings());
    if (mod && (code === 'Equal' || code === 'NumpadAdd')) {
      return act(() => settings.set({ fontSize: Math.min(24, settings.get('fontSize') + 1) }));
    }
    if (mod && (code === 'Minus' || code === 'NumpadSubtract')) {
      return act(() => settings.set({ fontSize: Math.max(14, settings.get('fontSize') - 1) }));
    }
    if (mod && code === 'Digit0') return act(() => settings.set({ fontSize: 17 }));
  }
}
