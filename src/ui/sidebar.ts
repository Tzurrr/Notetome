import type { Note } from '../store/types';
import { h, relativeTime } from './dom';
import { icon } from './icons';
import { searchNotes } from './search';

export interface SidebarHandlers {
  open(note: Note): void;
  create(title?: string): void;
  focusEditor(): void;
  settings(): void;
  help(): void;
  close(): void;
}

export class Sidebar {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private search: HTMLInputElement;
  private notes: Note[] = [];
  private currentId: string | null = null;

  constructor(private handlers: SidebarHandlers, newNoteKey: string) {
    this.search = h('input', {
      class: 'sidebar-search',
      type: 'search',
      placeholder: 'Search notes',
      'aria-label': 'Search notes',
      spellcheck: 'false',
      dir: 'auto',
      oninput: () => this.render(),
      onkeydown: (e: KeyboardEvent) => this.onSearchKey(e),
    });
    this.list = h('nav', { class: 'note-list', 'aria-label': 'Notes' });
    this.el = h(
      'aside',
      { class: 'sidebar' },
      h(
        'div',
        { class: 'sidebar-head' },
        h('div', { class: 'brand' }, h('span', { class: 'brand-mark', html: icon('note') }), 'Notetome'),
        h('button', {
          class: 'icon-btn',
          title: `New note (${newNoteKey})`,
          'aria-label': 'New note',
          html: icon('plus'),
          onclick: () => handlers.create(),
        }),
      ),
      h('div', { class: 'sidebar-search-wrap', html: icon('search') }, this.search),
      this.list,
      h(
        'div',
        { class: 'sidebar-foot' },
        h('button', { class: 'foot-btn', onclick: () => handlers.settings() }, h('span', { html: icon('settings') }), 'Settings'),
        h('button', { class: 'foot-btn', onclick: () => handlers.help() }, h('span', { html: icon('keyboard') }), 'Shortcuts'),
      ),
    );
  }

  update(notes: Note[], currentId: string | null) {
    this.notes = notes;
    this.currentId = currentId;
    this.render();
  }

  focusSearch() {
    this.search.focus();
    this.search.select();
  }

  private render() {
    const results = searchNotes(this.notes, this.search.value);
    const now = Date.now();
    const items = results.map(({ note, title, snippet }) =>
      h(
        'button',
        {
          class: `note-item${note.id === this.currentId ? ' is-active' : ''}`,
          'aria-current': note.id === this.currentId ? 'true' : undefined,
          onclick: () => this.handlers.open(note),
        },
        h('div', { class: `note-item-title${title ? '' : ' is-empty'}`, dir: 'auto' }, title || 'New note'),
        h(
          'div',
          { class: 'note-item-meta' },
          h('span', { class: 'note-item-time' }, relativeTime(note.updatedAt, now)),
          snippet ? h('span', { class: 'note-item-snippet', dir: 'auto' }, snippet) : null,
        ),
      ),
    );
    if (!items.length && this.search.value.trim()) {
      items.push(
        h(
          'button',
          { class: 'note-item is-create', onclick: () => this.createFromSearch() },
          h('div', { class: 'note-item-title', dir: 'auto' }, `Create “${this.search.value.trim()}”`),
          h('div', { class: 'note-item-meta' }, 'Press Enter'),
        ),
      );
    }
    this.list.replaceChildren(...items);
    this.list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }

  private createFromSearch() {
    const title = this.search.value.trim();
    this.search.value = '';
    this.handlers.create(title);
  }

  private onSearchKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = searchNotes(this.notes, this.search.value)[0];
      if (first && this.search.value.trim()) {
        this.search.value = '';
        this.handlers.open(first.note);
        this.render();
      } else if (this.search.value.trim()) {
        this.createFromSearch();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.search.value = '';
      this.render();
      this.handlers.focusEditor();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      (this.list.querySelector('.note-item') as HTMLElement | null)?.focus();
    }
  }
}
