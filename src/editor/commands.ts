// Keyboard behavior for lists: the colon trigger, continuation, nesting,
// kind switching, plus the filters that keep numbering and the caret tidy.

import { indentLess, insertTab, isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import {
  Annotation,
  type ChangeSpec,
  EditorSelection,
  EditorState,
  type Line,
  type SelectionRange,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import type { Command, EditorView, KeyBinding } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { classifyTitle, endsWithListColon, normalizeTitle, suggestList } from './classify';
import { smartConfig } from './config';
import {
  findListBlock,
  findParent,
  findPrevSibling,
  nearestKindAbove,
  renumberChanges,
  setKindChanges,
  shiftIndent,
  subtreeEnd,
} from './lists';
import {
  KIND_CYCLE,
  type ListItem,
  type ListKind,
  childIndentCols,
  continuationMarker,
  indentCols,
  kindForTypedMarker,
  leadingWhitespace,
  markerText,
  parseListItem,
} from './markers';
import { lineShape } from './structure';
import { freshField, ghostField, setFresh, setGhost, setPending } from './suggest';
import { revertTypography } from './typography';
import { noteToggle } from './widgets';

/** Renumber touched ordered lists even if they weren't sequential before. */
export const forceRenumber = Annotation.define<boolean>();
/** A selection change that should stop at content start instead of leaving the line. */
export const clampCaret = Annotation.define<boolean>();

const SMART_EVENT = 'input.smartlist';

export function inFencedCode(state: EditorState, pos: number): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (n.name === 'FencedCode') return true;
  }
  return false;
}

function singleRange(state: EditorState): SelectionRange | null {
  return state.selection.ranges.length === 1 ? state.selection.main : null;
}

/** Dispatches `spec`, then follow-up changes computed on the resulting document, as one transaction. */
function dispatchWithFollowup(view: EditorView, spec: TransactionSpec, followup: (doc: Text) => ChangeSpec[]) {
  const extra = followup(view.state.update(spec).state.doc);
  if (extra.length) view.dispatch(spec, { changes: extra, sequential: true });
  else view.dispatch(spec);
}

// ---------------------------------------------------------------------------
// Enter

export const smartEnter: Command = view => {
  const { state } = view;
  const range = singleRange(state);
  if (!range || state.readOnly || inFencedCode(state, range.head)) return false;
  const line = state.doc.lineAt(range.from);
  if (state.doc.lineAt(range.to).number !== line.number) return false;
  const item = parseListItem(line.text);
  if (item) return listEnter(view, line, item, range);
  const shape = lineShape(state.doc, line);
  if (shape && range.from >= line.from + shape.hide) return continuationEnter(view, line, range);
  if (range.empty && range.head === line.to) return colonEnter(view, line);
  return false;
};

function colonEnter(view: EditorView, line: Line): boolean {
  const { state } = view;
  const config = state.facet(smartConfig);
  const next = line.number < state.doc.lines ? parseListItem(state.doc.line(line.number + 1).text) : null;
  const suggestion = suggestList(line.text, {
    mode: config.colonMode,
    nextKind: next?.kind ?? null,
    prevKind: nearestKindAbove(state.doc, line.number),
    learned: title => config.learn.get(title),
  });
  if (!suggestion) return false;

  const indent = next ? next.indent : leadingWhitespace(line.text);
  const lineFrom = line.to + 1;
  const at = lineFrom + indent.length;
  // The newline is an ordinary undo step; the marker gets its own, so Ctrl+Z
  // leaves a plain new line instead of undoing the Enter.
  view.dispatch({
    changes: { from: line.to, insert: '\n' + indent },
    selection: { anchor: at },
    scrollIntoView: true,
    userEvent: 'input',
  });
  const pending = setPending.of({ lineFrom, title: suggestion.title, kind: suggestion.kind, mode: suggestion.mode });
  if (suggestion.mode === 'auto') {
    const marker = next && next.kind === suggestion.kind && next.kind !== 'ordered'
      ? markerText(next.kind, { bullet: next.bullet })
      : markerText(suggestion.kind);
    view.dispatch({
      changes: { from: at, insert: marker },
      selection: { anchor: at + marker.length },
      effects: [setFresh.of({ lineFrom, kind: suggestion.kind }), pending],
      annotations: isolateHistory.of('full'),
      userEvent: SMART_EVENT,
    });
  } else {
    view.dispatch({ effects: [setGhost.of({ pos: at, kind: suggestion.kind, title: suggestion.title }), pending] });
  }
  return true;
}

function listEnter(view: EditorView, line: Line, item: ListItem, range: SelectionRange): boolean {
  const { state } = view;
  const contentFrom = line.from + item.markerEnd;
  const from = Math.max(range.from, contentFrom);
  const to = Math.max(range.to, contentFrom);

  // Enter on an empty item steps out: one level up, or out of the list entirely.
  if (!line.text.slice(item.markerEnd).trim()) {
    if (item.indent.length) return shiftItem(view, line.number, -1);
    view.dispatch({ changes: { from: line.from, to: line.to }, selection: { anchor: line.from }, userEvent: 'delete.list' });
    return true;
  }

  // At the very start of the text: open an empty item above, keep the caret here.
  if (from === contentFrom && to === contentFrom) {
    const marker = item.kind === 'ordered'
      ? markerText('ordered', { n: Number(item.bullet), delim: item.delim })
      : continuationMarker(item);
    const insert = item.indent + marker + '\n';
    view.dispatch({
      changes: { from: line.from, insert },
      selection: { anchor: contentFrom + insert.length },
      scrollIntoView: true,
      userEvent: 'input',
    });
    return true;
  }

  // An item ending in ":" gets a nested child list; otherwise split here.
  const before = line.text.slice(0, from - line.from);
  const config = state.facet(smartConfig);
  const nest = to === line.to && config.colonMode !== 'off' && endsWithListColon(before);
  if (nest) {
    const title = normalizeTitle(before);
    const learned = config.learn.get(title);
    const kind = (learned && learned !== 'none' ? learned : null) ?? classifyTitle(title) ?? item.kind;
    const insert = '\n' + ' '.repeat(childIndentCols(item)) + markerText(kind, { bullet: item.kind === 'ordered' ? '-' : item.bullet });
    const lineFrom = from + 1;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      effects: [setFresh.of({ lineFrom, kind }), setPending.of({ lineFrom, title, kind, mode: 'auto' })],
      scrollIntoView: true,
      userEvent: 'input',
    });
    return true;
  }
  const insert = '\n' + item.indent + continuationMarker(item);
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: 'input',
  });
  return true;
}

/** Enter on text continuing an item (after Shift+Enter) starts the next item. */
function continuationEnter(view: EditorView, line: Line, range: SelectionRange): boolean {
  const parent = findParent(view.state.doc, line.number);
  if (!parent) return false;
  const insert = '\n' + parent.item.indent + continuationMarker(parent.item);
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + insert.length },
    scrollIntoView: true,
    userEvent: 'input',
  });
  return true;
}

/** Shift+Enter: a line break that stays inside the current item. */
export const softBreak: Command = view => {
  const { state } = view;
  const range = singleRange(state);
  if (!range) return false;
  const line = state.doc.lineAt(range.head);
  const item = parseListItem(line.text);
  const shape = item ? null : lineShape(state.doc, line);
  const indent = item ? ' '.repeat(childIndentCols(item)) : shape ? line.text.slice(0, shape.hide) : leadingWhitespace(line.text);
  const insert = '\n' + indent;
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + insert.length },
    scrollIntoView: true,
    userEvent: 'input',
  });
  return true;
};

/** Enter on a plain line keeps its indentation. */
export const plainEnter: Command = view => {
  const { state } = view;
  view.dispatch(
    state.changeByRange(range => {
      const indent = leadingWhitespace(state.doc.lineAt(range.from).text);
      const insert = '\n' + indent;
      return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(range.from + insert.length) };
    }),
    { scrollIntoView: true, userEvent: 'input' },
  );
  return true;
};

// ---------------------------------------------------------------------------
// Backspace / Delete

export const smartBackspace: Command = view => {
  if (revertTypography(view)) return true;
  const { state } = view;
  const range = singleRange(state);
  if (!range || !range.empty) return false;
  const line = state.doc.lineAt(range.head);
  const shape = lineShape(state.doc, line);
  if (!shape || range.head !== line.from + shape.hide) return false;
  if (shape.item) {
    // Drop the whole marker; a nested item becomes text under its parent.
    const from = line.from + shape.item.indent.length;
    view.dispatch({
      changes: { from, to: line.from + shape.item.markerEnd },
      selection: { anchor: from },
      userEvent: 'delete.backward',
    });
  } else {
    view.dispatch({ changes: { from: line.from, to: line.from + shape.hide }, userEvent: 'delete.backward' });
  }
  return true;
};

/** Delete at the end of a line joins the next item's text without its marker. */
export const smartDelete: Command = view => {
  const { state } = view;
  const range = singleRange(state);
  if (!range || !range.empty) return false;
  const line = state.doc.lineAt(range.head);
  if (range.head !== line.to || line.number === state.doc.lines) return false;
  const next = state.doc.line(line.number + 1);
  const shape = lineShape(state.doc, next);
  if (!shape) return false;
  view.dispatch({ changes: { from: line.to, to: next.from + shape.hide }, userEvent: 'delete.forward' });
  return true;
};

// ---------------------------------------------------------------------------
// Suggestions: accept, cycle, dismiss

/** Turns the ghost suggestion into a real item (of `kind`, or the suggested one). */
export function acceptGhost(view: EditorView, kind?: ListKind): boolean {
  const ghost = view.state.field(ghostField, false);
  if (!ghost) return false;
  const chosen = kind ?? ghost.kind;
  const marker = markerText(chosen);
  const lineFrom = view.state.doc.lineAt(ghost.pos).from;
  view.dispatch({
    changes: { from: ghost.pos, insert: marker },
    selection: { anchor: ghost.pos + marker.length },
    effects: [setGhost.of(null), setFresh.of({ lineFrom, kind: chosen })],
    annotations: isolateHistory.of('full'),
    userEvent: SMART_EVENT,
  });
  return true;
}

/** Switches the fresh item to `kind`, or to the next kind in the cycle. */
export function switchFreshKind(view: EditorView, kind?: ListKind): boolean {
  const fresh = view.state.field(freshField, false);
  if (!fresh) return false;
  const line = view.state.doc.lineAt(fresh.lineFrom);
  const item = parseListItem(line.text);
  if (!item) return false;
  const next = kind ?? KIND_CYCLE[(KIND_CYCLE.indexOf(item.kind) + 1) % KIND_CYCLE.length];
  if (next === item.kind) return true;
  const from = line.from + item.indent.length;
  const marker = markerText(next, { bullet: item.kind === 'ordered' ? '-' : item.bullet });
  view.dispatch({
    changes: { from, to: line.from + item.markerEnd, insert: marker },
    selection: { anchor: from + marker.length },
    effects: setFresh.of({ lineFrom: line.from, kind: next }),
    annotations: isolateHistory.of('full'),
    userEvent: SMART_EVENT,
  });
  return true;
}

/** Removes the marker the app just added, leaving a plain line. */
function dropFresh(view: EditorView): boolean {
  const fresh = view.state.field(freshField, false);
  if (!fresh) return false;
  const line = view.state.doc.lineAt(fresh.lineFrom);
  const item = parseListItem(line.text);
  if (!item) return false;
  const from = line.from + item.indent.length;
  view.dispatch({
    changes: { from, to: line.from + item.markerEnd },
    selection: { anchor: from },
    effects: setFresh.of(null),
    userEvent: 'delete.smartlist',
  });
  return true;
}

export const smartEscape: Command = view => {
  if (view.state.field(ghostField, false)) {
    view.dispatch({ effects: setGhost.of(null) });
    return true;
  }
  return dropFresh(view);
};

// ---------------------------------------------------------------------------
// Indentation

/** Moves the item at `lineNo` (with its children) one level in (`dir` 1) or out (-1). */
function shiftItem(view: EditorView, lineNo: number, dir: 1 | -1): boolean {
  const { doc } = view.state;
  const item = parseListItem(doc.line(lineNo).text);
  if (!item) return false;
  const cols = indentCols(item.indent);
  let target: number;
  if (dir > 0) {
    const sibling = findPrevSibling(doc, lineNo);
    target = sibling ? childIndentCols(sibling.item) : cols + 2;
  } else {
    if (cols === 0) return true;
    const parent = findParent(doc, lineNo);
    target = parent ? indentCols(parent.item.indent) : 0;
  }
  const changes = shiftIndent(doc, lineNo, subtreeEnd(doc, lineNo), target - cols);
  if (!changes.length) return true;
  const spec: TransactionSpec = {
    changes,
    annotations: forceRenumber.of(true),
    userEvent: dir > 0 ? 'input.indent' : 'delete.dedent',
  };
  dispatchWithFollowup(view, spec, newDoc => {
    // An ordered item that becomes the first child starts counting from 1.
    const moved = parseListItem(newDoc.line(lineNo).text);
    if (moved?.kind !== 'ordered' || moved.bullet === '1' || findPrevSibling(newDoc, lineNo)) return [];
    const at = newDoc.line(lineNo).from + moved.indent.length;
    return [{ from: at, to: at + moved.bullet.length, insert: '1' }];
  });
  return true;
}

function indentList(view: EditorView, dir: 1 | -1): boolean {
  const { state } = view;
  const range = singleRange(state);
  if (!range) return false;
  const first = state.doc.lineAt(range.from);
  const last = state.doc.lineAt(range.to);
  if (first.number === last.number) return shiftItem(view, first.number, dir);
  let hasItem = false;
  for (let n = first.number; n <= last.number && !hasItem; n++) hasItem = !!parseListItem(state.doc.line(n).text);
  if (!hasItem) return false;
  const changes = shiftIndent(state.doc, first.number, last.number, dir * 2);
  if (changes.length) {
    view.dispatch({ changes, annotations: forceRenumber.of(true), userEvent: dir > 0 ? 'input.indent' : 'delete.dedent' });
  }
  return true;
}

/** Tab: accept a ghost, cycle a fresh item's kind, nest a list item, or insert a tab. */
export const smartTab: Command = view =>
  acceptGhost(view) || switchFreshKind(view) || indentList(view, 1) || insertTab(view);

export const smartShiftTab: Command = view => indentList(view, -1) || indentLess(view) || true;

// ---------------------------------------------------------------------------
// Checkboxes and list kinds

function selectedLines(state: EditorState): number[] {
  const lines = new Set<number>();
  for (const r of state.selection.ranges) {
    const first = state.doc.lineAt(r.from).number;
    let last = state.doc.lineAt(r.to).number;
    // A selection ending at the start of a line doesn't include that line.
    if (last > first && r.to === state.doc.line(last).from) last--;
    for (let n = first; n <= last; n++) lines.add(n);
  }
  return [...lines].sort((a, b) => a - b);
}

/** Toggles the checkbox on the line starting at `lineFrom` (mouse clicks). */
export function toggleTaskAt(view: EditorView, lineFrom: number): boolean {
  const line = view.state.doc.lineAt(lineFrom);
  const item = parseListItem(line.text);
  if (item?.kind !== 'task') return false;
  const at = line.from + item.indent.length + 3;
  if (!item.checked) noteToggle(line.from);
  view.dispatch({ changes: { from: at, to: at + 1, insert: item.checked ? ' ' : 'x' }, userEvent: 'input.toggle' });
  return true;
}

/** Ctrl+Enter: check/uncheck tasks, or turn the lines into tasks. */
export const toggleTask: Command = view => {
  const { state } = view;
  const lines = selectedLines(state).map(n => ({ line: state.doc.line(n), item: parseListItem(state.doc.line(n).text) }));
  const changes: ChangeSpec[] = [];
  if (lines.every(l => l.item?.kind === 'task')) {
    const check = lines.some(l => !l.item!.checked);
    for (const { line, item } of lines) {
      if (item!.checked === check) continue;
      const at = line.from + item!.indent.length + 3;
      if (check) noteToggle(line.from);
      changes.push({ from: at, to: at + 1, insert: check ? 'x' : ' ' });
    }
  } else {
    const convert = lines.filter(l => l.item?.kind !== 'task').map(l => l.line.number);
    changes.push(...setKindChanges(state.doc, convert, 'task'));
  }
  if (changes.length) view.dispatch({ changes, annotations: forceRenumber.of(true), userEvent: 'input.toggle' });
  return true;
};

/** Lines that a list-kind change applies to: the selection, or the current list level. */
function listKindTargets(state: EditorState): number[] {
  const lines = selectedLines(state);
  if (lines.length !== 1) return lines;
  const n = lines[0];
  const item = parseListItem(state.doc.line(n).text);
  const block = item && findListBlock(state.doc, n);
  if (!item || !block) return lines;
  const cols = indentCols(item.indent);
  const parent = findParent(state.doc, n)?.line.number ?? null;
  const siblings: number[] = [];
  for (let i = block.from; i <= block.to; i++) {
    const other = parseListItem(state.doc.line(i).text);
    if (!other || indentCols(other.indent) !== cols) continue;
    if ((findParent(state.doc, i)?.line.number ?? null) === parent) siblings.push(i);
  }
  return siblings;
}

/** Ctrl+Shift+7/8/9: make the current list numbered/bullets/checklist; again to undo. */
export const setListKind = (kind: ListKind): Command => view => {
  const { state } = view;
  const lines = listKindTargets(state);
  const all = lines.every(n => parseListItem(state.doc.line(n).text)?.kind === kind);
  const changes = setKindChanges(state.doc, lines, all ? null : kind);
  if (changes.length) view.dispatch({ changes, annotations: forceRenumber.of(true), userEvent: 'input.list' });
  return true;
};

/** Chip clicks: accept the ghost as `kind`, or switch the fresh item to it. */
export function chooseKind(view: EditorView, kind: ListKind): boolean {
  return acceptGhost(view, kind) || switchFreshKind(view, kind);
}

// ---------------------------------------------------------------------------
// Typed markers: "1. " on an empty ☐ makes it numbered, "[] " starts a checkbox

/** Handles a space completing a list marker typed at the end of a line. */
export const markerRetype = (view: EditorView, from: number, to: number, text: string): boolean => {
  if (from !== to || view.composing || !/^[^\n]*[ \t]$/.test(text)) return false;
  const line = view.state.doc.lineAt(from);
  if (from !== line.to) return false;
  const item = parseListItem(line.text);
  const indent = item ? item.indent : leadingWhitespace(line.text);
  const typed = (line.text.slice(item ? item.markerEnd : indent.length) + text).trim();
  const kind = kindForTypedMarker(typed);
  // A plain line only needs help for "[] "; "- " and "1. " are already list syntax.
  if (!kind || (!item && kind !== 'task')) return false;
  const start = line.from + indent.length;
  const marker = kind === 'ordered'
    ? markerText('ordered', { n: Number(typed.slice(0, -1)), delim: typed.slice(-1) })
    : markerText(kind, { checked: /x/i.test(typed) });
  view.dispatch({
    changes: { from: start, to: line.to, insert: marker },
    selection: { anchor: start + marker.length },
    userEvent: 'input.type',
  });
  return true;
};

// ---------------------------------------------------------------------------
// Home: stop at the start of an item's text, never before its marker

function homeTo(view: EditorView, extend: boolean): boolean {
  const { state } = view;
  const range = singleRange(state);
  if (!range) return false;
  const line = state.doc.lineAt(range.head);
  const shape = lineShape(state.doc, line);
  if (!shape) return false;
  const start = line.from + shape.hide;
  const boundary = view.moveToLineBoundary(range, false, true).head;
  const head = Math.max(boundary, start);
  view.dispatch({
    selection: extend ? EditorSelection.range(range.anchor, head) : EditorSelection.cursor(head),
    scrollIntoView: true,
    userEvent: 'select',
    annotations: clampCaret.of(true),
  });
  return true;
}

export const smartHome: Command = view => homeTo(view, false);
export const smartSelectHome: Command = view => homeTo(view, true);

// ---------------------------------------------------------------------------
// Filters

/** Does a change in the old doc edit the digits of an existing ordered marker? */
function editsOrderedNumber(doc: Text, from: number, to: number): boolean {
  const first = doc.lineAt(from).number;
  const last = doc.lineAt(to).number;
  for (let n = first; n <= last; n++) {
    const line = doc.line(n);
    const item = parseListItem(line.text);
    if (item?.kind !== 'ordered') continue;
    const d0 = line.from + item.indent.length;
    const d1 = d0 + item.bullet.length;
    const end = line.from + item.markerEnd;
    const coversMarker = from <= d0 && to >= end;
    if (from === to ? from > d0 && from <= d1 : from < d1 && to > d0 && !coversMarker) return true;
  }
  return false;
}

/**
 * Keeps ordered lists counting 1, 2, 3 as items are added, removed, moved or
 * re-indented, but only where they already were sequential (so "2019." or a
 * deliberately odd sequence is never rewritten), and never while the user is
 * editing a number by hand.
 */
const renumberFilter = EditorState.transactionFilter.of(tr => {
  if (!tr.docChanged) return tr;
  const force = !!tr.annotation(forceRenumber);
  if (!force && !(tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move'))) return tr;
  const oldDoc = tr.startState.doc;
  const newDoc = tr.newDoc;
  let newMin = Infinity, newMax = 0, oldMin = Infinity, oldMax = 0, editsNumber = false;
  tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    newMin = Math.min(newMin, newDoc.lineAt(fromB).number);
    newMax = Math.max(newMax, newDoc.lineAt(toB).number);
    oldMin = Math.min(oldMin, oldDoc.lineAt(fromA).number);
    oldMax = Math.max(oldMax, oldDoc.lineAt(toA).number);
    if (!force && editsOrderedNumber(oldDoc, fromA, toA)) editsNumber = true;
  });
  if (editsNumber) return tr;
  const changes = renumberChanges(newDoc, newMin, Math.min(newDoc.lines, newMax + 1));
  if (!changes.length) return tr;
  if (!force && renumberChanges(oldDoc, oldMin, Math.min(oldDoc.lines, oldMax + 1)).length) return tr;
  return [tr, { changes, sequential: true }];
});

/**
 * The caret never rests inside a hidden marker or indentation. Moving back
 * from the start of an item's text goes to the end of the previous line, as
 * if the marker weren't there.
 */
const caretFilter = EditorState.transactionFilter.of(tr => {
  if (!tr.selection && !tr.docChanged) return tr;
  const doc = tr.newDoc;
  const sel = tr.newSelection;
  const backward =
    !tr.docChanged &&
    tr.isUserEvent('select') &&
    !tr.isUserEvent('select.pointer') &&
    !tr.annotation(clampCaret) &&
    sel.ranges.length === 1 &&
    tr.startState.selection.ranges.length === 1;
  let changed = false;
  const ranges = sel.ranges.map(r => {
    const line = doc.lineAt(r.head);
    const shape = lineShape(doc, line);
    if (!shape || r.head >= line.from + shape.hide) return r;
    let head = line.from + shape.hide;
    if (backward && line.number > 1 && tr.startState.selection.main.head === head) head = line.from - 1;
    changed = true;
    return r.empty ? EditorSelection.cursor(head) : EditorSelection.range(r.anchor, head);
  });
  return changed ? [tr, { selection: EditorSelection.create(ranges, sel.mainIndex) }] : tr;
});

export const listFilters = [renumberFilter, caretFilter];

export const smartKeymap: readonly KeyBinding[] = [
  { key: 'Enter', run: smartEnter },
  { key: 'Enter', run: plainEnter },
  { key: 'Shift-Enter', run: softBreak },
  { key: 'Backspace', run: smartBackspace },
  { key: 'Delete', run: smartDelete },
  { key: 'Tab', run: smartTab, shift: smartShiftTab },
  { key: 'Escape', run: smartEscape },
  { key: 'Mod-Enter', run: toggleTask },
  { key: 'Mod-Shift-7', run: setListKind('ordered') },
  { key: 'Mod-Shift-8', run: setListKind('bullet') },
  { key: 'Mod-Shift-9', run: setListKind('task') },
  { key: 'Home', run: smartHome, shift: smartSelectHome },
  { mac: 'Mod-ArrowLeft', run: smartHome, shift: smartSelectHome },
];

