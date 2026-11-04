// Ctrl/⌘+K: jump to a note by typing, or create one with that title.

import type { Note } from '../store/types';
import { h, relativeTime } from './dom';
import { icon } from './icons';
import { searchNotes } from './search';

export interface SwitcherHandlers {
  open(note: Note): void;
  create(title: string): void;
  restoreFocus(): void;
}

export function openSwitcher(notes: Note[], handlers: SwitcherHandlers) {
  let selected = 0;
  let rows: { el: HTMLElement; run: () => void }[] = [];

  const input = h('input', {
    class: 'switcher-input',
    placeholder: 'Search or create a note…',
    'aria-label': 'Search or create a note',
    spellcheck: 'false',
    dir: 'auto',
  });
  const list = h('div', { class: 'switcher-list', role: 'listbox' });
  const dialog = h(
    'dialog',
    { class: 'switcher', 'aria-label': 'Go to note' },
    h('div', { class: 'switcher-field', html: icon('search') }, input),
    list,
    h('div', { class: 'switcher-hint' }, '↑↓ to choose · Enter to open · Esc to close'),
  );

  const close = (restore = true) => {
    dialog.close();
    dialog.remove();
    if (restore) handlers.restoreFocus();
  };

  const select = (i: number) => {
    selected = Math.max(0, Math.min(rows.length - 1, i));
    rows.forEach((r, n) => r.el.setAttribute('aria-selected', String(n === selected)));
    rows[selected]?.el.scrollIntoView({ block: 'nearest' });
  };

  const render = () => {
    const query = input.value.trim();
    const results = searchNotes(notes, query).slice(0, 50);
    const now = Date.now();
    rows = results.map(({ note, title, snippet }) => {
      const run = () => {
        close(false);
        handlers.open(note);
      };
      const el = h(
        'div',
        { class: 'switcher-row', role: 'option', onmousedown: (e: MouseEvent) => (e.preventDefault(), run()) },
        h('span', { class: 'switcher-icon', html: icon('file') }),
        h('span', { class: 'switcher-title', dir: 'auto' }, title || 'New note'),
        h('span', { class: 'switcher-snippet', dir: 'auto' }, snippet),
        h('span', { class: 'switcher-time' }, relativeTime(note.updatedAt, now)),
      );
      return { el, run };
    });
    if (query) {
      const run = () => {
        close(false);
        handlers.create(query);
      };
      const el = h(
        'div',
        { class: 'switcher-row is-create', role: 'option', onmousedown: (e: MouseEvent) => (e.preventDefault(), run()) },
        h('span', { class: 'switcher-icon', html: icon('plus') }),
        h('span', { class: 'switcher-title', dir: 'auto' }, `Create “${query}”`),
      );
      rows.push({ el, run });
    }
    list.replaceChildren(...rows.map(r => r.el));
    select(0);
  };

  input.addEventListener('input', render);
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) {
      e.preventDefault();
      select(selected + 1);
    } else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) {
      e.preventDefault();
      select(selected - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if ((e.metaKey || e.ctrlKey) && input.value.trim()) rows[rows.length - 1]?.run();
      else rows[selected]?.run();
    }
  });
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener('mousedown', e => {
    if (e.target === dialog) close();
  });

  document.body.append(dialog);
  dialog.showModal();
  render();
  input.focus();
}
