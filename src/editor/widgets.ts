import { WidgetType } from '@codemirror/view';
import { KIND_CYCLE, type ListKind } from './markers';

const CHECK_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.6 8.4l2.9 2.9 5.9-6.6" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// A task toggled in the last moment animates its check mark; one that merely
// scrolls into view does not.
let lastToggle = { pos: -1, at: 0 };
export function noteToggle(pos: number) {
  lastToggle = { pos, at: performance.now() };
}

export interface MarkerSpec {
  kind: ListKind;
  checked?: boolean;
  /** The text of an ordered marker, e.g. "12." */
  label?: string;
  depth?: number;
  widthEm: number;
  ghost?: boolean;
  pos?: number;
}

/** The rendered list marker: a checkbox, a bullet or a number. */
export class MarkerWidget extends WidgetType {
  constructor(readonly spec: MarkerSpec) {
    super();
  }

  eq(other: MarkerWidget) {
    const a = this.spec;
    const b = other.spec;
    return (
      a.kind === b.kind &&
      a.checked === b.checked &&
      a.label === b.label &&
      a.depth === b.depth &&
      a.widthEm === b.widthEm &&
      a.ghost === b.ghost
    );
  }

  toDOM() {
    const { kind, checked, label, depth = 0, widthEm, ghost, pos } = this.spec;
    const el = document.createElement('span');
    el.className = `cm-nt-marker cm-nt-${kind}`;
    if (ghost) el.classList.add('is-ghost');
    el.style.width = `${widthEm}em`;
    if (kind === 'task') {
      el.classList.toggle('is-checked', !!checked);
      if (checked && pos === lastToggle.pos && performance.now() - lastToggle.at < 400) el.classList.add('is-animating');
      el.setAttribute('role', 'checkbox');
      el.setAttribute('aria-checked', String(!!checked));
      el.innerHTML = `<span class="cm-nt-box">${CHECK_SVG}</span>`;
    } else if (kind === 'bullet') {
      el.dataset.depth = String(depth % 3);
      el.innerHTML = '<span class="cm-nt-dot"></span>';
    } else {
      el.textContent = label ?? '1.';
    }
    return el;
  }

  ignoreEvent() {
    return false;
  }
}

const KIND_LABEL: Record<ListKind, string> = { task: '☐', ordered: '1.', bullet: '•' };
const KIND_TITLE: Record<ListKind, string> = { task: 'Checklist', ordered: 'Numbered list', bullet: 'Bullet list' };

/** The small "☐ 1. •" switcher shown on a freshly suggested list item. */
export class ChipWidget extends WidgetType {
  constructor(readonly current: ListKind, readonly ghost: boolean) {
    super();
  }

  eq(other: ChipWidget) {
    return other.current === this.current && other.ghost === this.ghost;
  }

  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-nt-chip';
    el.dir = 'ltr';
    el.setAttribute('aria-label', 'List type');
    const key = document.createElement('span');
    key.className = 'cm-nt-chip-key';
    key.textContent = 'Tab';
    key.title = this.ghost ? 'Tab accepts the suggestion' : 'Tab switches the list type';
    el.append(key);
    for (const kind of KIND_CYCLE) {
      const opt = document.createElement('span');
      opt.className = 'cm-nt-chip-opt';
      if (kind === this.current) opt.classList.add('is-on');
      opt.dataset.ntKind = kind;
      opt.title = KIND_TITLE[kind];
      opt.textContent = KIND_LABEL[kind];
      el.append(opt);
    }
    return el;
  }

  ignoreEvent() {
    return false;
  }
}

export class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-nt-hr';
    return el;
  }
}

/** "2/5" on the colon header of a checklist. */
export class ProgressWidget extends WidgetType {
  constructor(readonly done: number, readonly total: number) {
    super();
  }
  eq(other: ProgressWidget) {
    return other.done === this.done && other.total === this.total;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-nt-progress';
    el.dir = 'ltr';
    if (this.done === this.total) el.classList.add('is-complete');
    el.textContent = `${this.done}/${this.total}`;
    return el;
  }
}
