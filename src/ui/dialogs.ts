import { modKey } from '../platform';
import { type Settings, settings } from '../settings';
import { h } from './dom';
import { icon } from './icons';

function modal(title: string, className: string, body: HTMLElement[], onClose?: () => void) {
  const dialog = h(
    'dialog',
    { class: `modal ${className}`, 'aria-label': title },
    h(
      'div',
      { class: 'modal-head' },
      h('h2', null, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', html: icon('close'), onclick: () => close() }),
    ),
    h('div', { class: 'modal-body' }, ...body),
  );
  const close = () => {
    dialog.close();
    dialog.remove();
    onClose?.();
  };
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener('mousedown', e => {
    if (e.target === dialog) close();
  });
  document.body.append(dialog);
  dialog.showModal();
  return close;
}

function segmented<K extends keyof Settings>(key: K, options: [Settings[K], string][]) {
  const wrap = h('div', { class: 'segmented', role: 'radiogroup' });
  const render = () =>
    wrap.replaceChildren(
      ...options.map(([value, label]) =>
        h(
          'button',
          {
            class: settings.get(key) === value ? 'is-on' : '',
            role: 'radio',
            'aria-checked': String(settings.get(key) === value),
            onclick: () => {
              settings.set({ [key]: value } as Partial<Settings>);
              render();
            },
          },
          label,
        ),
      ),
    );
  render();
  return wrap;
}

function toggle(key: 'typography' | 'spellcheck') {
  const input = h('input', {
    type: 'checkbox',
    class: 'switch',
    checked: settings.get(key),
    onchange: () => settings.set({ [key]: input.checked }),
  });
  return input;
}

function row(label: string, hint: string | null, control: HTMLElement) {
  return h(
    'div',
    { class: 'setting' },
    h('div', { class: 'setting-text' }, h('div', { class: 'setting-label' }, label), hint ? h('div', { class: 'setting-hint' }, hint) : null),
    control,
  );
}

export interface SettingsExtras {
  /** Desktop: notes folder row. */
  folder?: { path: string | null; change(): Promise<boolean>; reveal?(): void };
  exportAll?(): void;
  importFiles?(): void;
  learnedCount: number;
  forgetLearned(): void;
  onClose(): void;
}

export function openSettings(extras: SettingsExtras) {
  const size = h('input', {
    type: 'range',
    min: '14',
    max: '24',
    step: '1',
    value: String(settings.get('fontSize')),
    'aria-label': 'Text size',
    oninput: () => settings.set({ fontSize: Number(size.value) }),
  });

  const forget = h('button', {
    class: 'btn',
    disabled: extras.learnedCount === 0,
    onclick: () => {
      extras.forgetLearned();
      forget.textContent = 'Forgotten';
      forget.setAttribute('disabled', '');
    },
  }, 'Forget');

  const body: HTMLElement[] = [
    h('h3', null, 'Appearance'),
    row('Theme', null, segmented('theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']])),
    row('Font', null, segmented('font', [['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']])),
    row('Text size', null, size),
    row('Line width', null, segmented('width', [['narrow', 'Narrow'], ['medium', 'Medium'], ['wide', 'Wide'], ['full', 'Full']])),
    h('h3', null, 'Writing'),
    row(
      'Lists after “:”',
      'Smart creates the list when the title is clear and suggests it otherwise.',
      segmented('colonMode', [['smart', 'Smart'], ['suggest', 'Suggest'], ['off', 'Off']]),
    ),
    row('Remembered list choices', `${extras.learnedCount} title${extras.learnedCount === 1 ? '' : 's'} learned from your corrections.`, forget),
    row('Smart arrows', '-> becomes →, <- becomes ←, => becomes ⇒', toggle('typography')),
    row('Spellcheck', null, toggle('spellcheck')),
  ];

  if (extras.folder) {
    const path = h('code', { class: 'folder-path', dir: 'ltr' }, extras.folder.path ?? '—');
    const folder = extras.folder;
    body.push(
      h('h3', null, 'Files'),
      h(
        'div',
        { class: 'setting setting-stack' },
        h('div', { class: 'setting-text' }, h('div', { class: 'setting-label' }, 'Notes folder'), path),
        h(
          'div',
          { class: 'btn-row' },
          folder.reveal ? h('button', { class: 'btn', onclick: () => folder.reveal!() }, 'Open folder') : null,
          h('button', {
            class: 'btn',
            onclick: async () => {
              if (await folder.change()) path.textContent = settings.get('notesFolder') ?? '—';
            },
          }, 'Change…'),
        ),
      ),
    );
  }
  if (extras.exportAll || extras.importFiles) {
    body.push(
      h('h3', null, 'Your notes'),
      h(
        'p',
        { class: 'setting-hint' },
        'Notes on this website are stored only in this browser on this device. Export them now and then as a backup.',
      ),
      h(
        'div',
        { class: 'btn-row' },
        extras.exportAll ? h('button', { class: 'btn', onclick: () => extras.exportAll!() }, h('span', { html: icon('download') }), 'Export all (.zip)') : null,
        extras.importFiles ? h('button', { class: 'btn', onclick: () => extras.importFiles!() }, h('span', { html: icon('upload') }), 'Import files') : null,
      ),
    );
  }
  return modal('Settings', 'settings-modal', body, extras.onClose);
}

const SHORTCUTS = (newNoteKey: string): [string, [string, string][]][] => {
  const mod = modKey();
  return [
    [
      'Lists',
      [
        ['Line ending in “:” then Enter', 'Start a list'],
        ['Tab (on a new item)', 'Switch ☐ → 1. → •'],
        ['Esc / Backspace (on a new item)', 'Back to plain text'],
        [`${mod}+Enter`, 'Check / uncheck a box'],
        [`${mod}+Shift+7 / 8 / 9`, 'Numbered / bullets / checklist'],
        ['Tab / Shift+Tab', 'Nest / un-nest an item'],
        ['Shift+Enter', 'New line inside an item'],
        ['Alt+↑ / Alt+↓', 'Move line up / down'],
      ],
    ],
    [
      'Notes',
      [
        [`${mod}+K`, 'Search or create a note'],
        [newNoteKey, 'New note'],
        [`${mod}+O`, 'Open a file'],
        [`${mod}+S`, 'Save now (it saves on its own anyway)'],
        [`${mod}+Shift+S`, 'Save a copy / download'],
        [`${mod}+\\`, 'Show / hide the sidebar'],
      ],
    ],
    [
      'Editing',
      [
        ['/', 'Commands (at the start of a line)'],
        [`${mod}+F`, 'Find and replace'],
        [`${mod}+B / ${mod}+I`, 'Bold / italic'],
        [`${mod}+Click`, 'Open a link'],
        [`${mod}+= / ${mod}+-`, 'Bigger / smaller text'],
        [`${mod}+,`, 'Settings'],
      ],
    ],
  ];
};

export function openHelp(newNoteKey: string, onClose: () => void) {
  const groups = SHORTCUTS(newNoteKey).map(([title, items]) =>
    h(
      'section',
      { class: 'shortcut-group' },
      h('h3', null, title),
      ...items.map(([keys, what]) => h('div', { class: 'shortcut' }, h('kbd', null, keys), h('span', null, what))),
    ),
  );
  return modal('Keyboard shortcuts', 'help-modal', groups, onClose);
}

export interface MenuItem {
  label: string;
  icon: Parameters<typeof icon>[0];
  run(): void;
  danger?: boolean;
}

/** A small popover anchored to `anchor`. */
export function openMenu(anchor: HTMLElement, items: MenuItem[]) {
  const menu = h(
    'div',
    { class: 'menu', role: 'menu' },
    ...items.map(item =>
      h(
        'button',
        {
          class: `menu-item${item.danger ? ' is-danger' : ''}`,
          role: 'menuitem',
          onclick: () => {
            close();
            item.run();
          },
        },
        h('span', { html: icon(item.icon) }),
        item.label,
      ),
    ),
  );
  const rect = anchor.getBoundingClientRect();
  menu.style.top = `${rect.bottom + 6}px`;
  menu.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
  const onDown = (e: Event) => {
    if (!menu.contains(e.target as Node)) close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    menu.remove();
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
  };
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  document.body.append(menu);
  (menu.querySelector('button') as HTMLElement | null)?.focus();
}
