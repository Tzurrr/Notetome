// State behind the colon trigger: the faded "ghost" suggestion, the "fresh"
// item the app just created, and the pending outcome used for learning.

import {
  type Extension,
  type Range,
  StateEffect,
  type StateEffectType,
  StateField,
  type Transaction,
} from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import { smartConfig } from './config';
import { type ListKind, parseListItem } from './markers';
import { ChipWidget, MarkerWidget } from './widgets';

export interface Ghost {
  /** Caret position on the empty line where the suggestion is drawn. */
  pos: number;
  kind: ListKind;
  title: string;
}

export interface Fresh {
  lineFrom: number;
  kind: ListKind;
}

/** The line after a colon trigger, watched until it gets content so the app can learn. */
export interface Pending {
  lineFrom: number;
  title: string;
  kind: ListKind;
  mode: 'auto' | 'ghost';
}

export const setGhost = StateEffect.define<Ghost | null>({
  map: (v, m) => v && { ...v, pos: m.mapPos(v.pos) },
});
export const setFresh = StateEffect.define<Fresh | null>({
  map: (v, m) => v && { ...v, lineFrom: m.mapPos(v.lineFrom, 1) },
});
export const setPending = StateEffect.define<Pending | null>({
  map: (v, m) => v && { ...v, lineFrom: m.mapPos(v.lineFrom, 1) },
});

function effectValue<T>(tr: Transaction, type: StateEffectType<T>): { value: T } | null {
  for (const e of tr.effects) if (e.is(type)) return { value: e.value };
  return null;
}

function caretLine(tr: Transaction): number | null {
  const sel = tr.newSelection;
  if (sel.ranges.length > 1 || !sel.main.empty) return null;
  return tr.newDoc.lineAt(sel.main.head).number;
}

function contentOf(text: string): string {
  const item = parseListItem(text);
  return item ? text.slice(item.markerEnd) : text;
}

export const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(value, tr) {
    const set = effectValue(tr, setGhost);
    if (set) return set.value;
    if (!value || tr.docChanged) return null;
    const sel = tr.newSelection;
    if (sel.ranges.length > 1 || !sel.main.empty || sel.main.head !== value.pos) return null;
    return value;
  },
});

export const freshField = StateField.define<Fresh | null>({
  create: () => null,
  update(value, tr) {
    const set = effectValue(tr, setFresh);
    if (set) return set.value;
    if (!value) return null;
    const line = tr.newDoc.lineAt(tr.changes.mapPos(value.lineFrom, 1));
    const item = parseListItem(line.text);
    // It stops being fresh once it has content, loses its marker, or the caret leaves.
    if (!item || line.text.length > item.markerEnd || caretLine(tr) !== line.number) return null;
    if (line.from === value.lineFrom && item.kind === value.kind) return value;
    return { lineFrom: line.from, kind: item.kind };
  },
});

export const pendingField = StateField.define<Pending | null>({
  create: () => null,
  update(value, tr) {
    const set = effectValue(tr, setPending);
    if (set) return set.value;
    if (!value) return null;
    const line = tr.newDoc.lineAt(tr.changes.mapPos(value.lineFrom, 1));
    if (contentOf(line.text).trim() || caretLine(tr) !== line.number) return null;
    return line.from === value.lineFrom ? value : { ...value, lineFrom: line.from };
  },
});

const GHOST_WIDTH: Record<ListKind, number> = { task: 1.75, bullet: 1.35, ordered: 1.6 };

const suggestDecorations = EditorView.decorations.compute([ghostField, freshField], state => {
  const ghost = state.field(ghostField);
  const fresh = state.field(freshField);
  const decos: Range<Decoration>[] = [];
  if (ghost) {
    const marker = new MarkerWidget({ kind: ghost.kind, ghost: true, widthEm: GHOST_WIDTH[ghost.kind], label: '1.' });
    decos.push(Decoration.widget({ widget: marker, side: -1 }).range(ghost.pos));
    decos.push(Decoration.widget({ widget: new ChipWidget(ghost.kind, true), side: 1 }).range(ghost.pos));
  }
  if (fresh) {
    const line = state.doc.lineAt(fresh.lineFrom);
    decos.push(Decoration.widget({ widget: new ChipWidget(fresh.kind, false), side: 1 }).range(line.to));
  }
  return Decoration.set(decos, true);
});

// Once the line after a colon gets content, its final shape tells us whether
// the suggestion was right.
const learner = EditorView.updateListener.of(update => {
  const pending = update.startState.field(pendingField, false);
  if (!pending || !update.docChanged) return;
  const line = update.state.doc.lineAt(update.changes.mapPos(pending.lineFrom, 1));
  const item = parseListItem(line.text);
  if (!contentOf(line.text).trim()) return;
  const learn = update.state.facet(smartConfig).learn;
  if (item) {
    if (item.kind !== pending.kind || pending.mode === 'ghost') learn.set(pending.title, item.kind);
  } else if (pending.mode === 'auto') {
    learn.set(pending.title, 'none');
  }
});

export function suggestions(): Extension {
  return [ghostField, freshField, pendingField, suggestDecorations, learner];
}
