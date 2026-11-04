// Pure list operations over a CodeMirror `Text`, independent of the view.

import type { ChangeSpec, Line, Text } from '@codemirror/state';
import {
  type ListItem,
  type ListKind,
  indentCols,
  leadingWhitespace,
  markerText,
  parseListItem,
} from './markers';

const MAX_SCAN = 2000;

const isBlank = (text: string) => text.trim() === '';

/** A list line, or an indented line continuing one (e.g. after Shift+Enter). */
function inBlock(line: Line): boolean {
  if (isBlank(line.text)) return false;
  return parseListItem(line.text) !== null || leadingWhitespace(line.text).length > 0;
}

/**
 * The contiguous run of list and continuation lines around `lineNo`.
 * Blank lines and unindented plain lines end a block.
 */
export function findListBlock(doc: Text, lineNo: number): { from: number; to: number } | null {
  if (!inBlock(doc.line(lineNo))) return null;
  let from = lineNo;
  let to = lineNo;
  while (from > 1 && lineNo - from < MAX_SCAN && inBlock(doc.line(from - 1))) from--;
  while (to < doc.lines && to - lineNo < MAX_SCAN && inBlock(doc.line(to + 1))) to++;
  for (let n = from; n <= to; n++) if (parseListItem(doc.line(n).text)) return { from, to };
  return null;
}

/** Changes that make every ordered run in the blocks touching [fromLine, toLine] count up by one. */
export function renumberChanges(doc: Text, fromLine: number, toLine: number): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  let n = Math.max(1, fromLine);
  const last = Math.min(doc.lines, toLine);
  while (n <= last) {
    const block = findListBlock(doc, n);
    if (!block) {
      n++;
      continue;
    }
    renumberBlock(doc, block.from, block.to, changes);
    n = block.to + 1;
  }
  return changes;
}

function renumberBlock(doc: Text, from: number, to: number, out: ChangeSpec[]) {
  const stack: { cols: number; kind: ListKind; next: number }[] = [];
  for (let n = from; n <= to; n++) {
    const line = doc.line(n);
    const item = parseListItem(line.text);
    if (!item) continue;
    const cols = indentCols(item.indent);
    while (stack.length && stack[stack.length - 1].cols > cols) stack.pop();
    const top = stack[stack.length - 1];
    const num = item.kind === 'ordered' ? Number(item.bullet) : 0;
    if (top && top.cols === cols) {
      if (item.kind === 'ordered') {
        // A run that follows another kind of sibling starts over at 1.
        const expected = top.kind === 'ordered' ? top.next : 1;
        if (num !== expected) {
          const at = line.from + item.indent.length;
          out.push({ from: at, to: at + item.bullet.length, insert: String(expected) });
        }
        top.kind = 'ordered';
        top.next = expected + 1;
      } else {
        top.kind = item.kind;
      }
    } else {
      // The first item of a level keeps its own number, so "5." can start a list.
      stack.push({ cols, kind: item.kind, next: num + 1 });
    }
  }
}

/** The nearest list item above `lineNo` that `lineNo` is nested under. */
export function findParent(doc: Text, lineNo: number): { line: Line; item: ListItem } | null {
  const cols = indentCols(leadingWhitespace(doc.line(lineNo).text));
  if (cols === 0) return null;
  for (let n = lineNo - 1; n >= 1 && lineNo - n < MAX_SCAN; n--) {
    const line = doc.line(n);
    if (!inBlock(line)) return null;
    const item = parseListItem(line.text);
    if (item && indentCols(item.indent) < cols) return { line, item };
  }
  return null;
}

/** The nearest list item above `lineNo` at exactly the same indentation. */
export function findPrevSibling(doc: Text, lineNo: number): { line: Line; item: ListItem } | null {
  const cols = indentCols(leadingWhitespace(doc.line(lineNo).text));
  for (let n = lineNo - 1; n >= 1 && lineNo - n < MAX_SCAN; n--) {
    const line = doc.line(n);
    if (!inBlock(line)) return null;
    const item = parseListItem(line.text);
    if (!item) continue;
    const c = indentCols(item.indent);
    if (c === cols) return { line, item };
    if (c < cols) return null;
  }
  return null;
}

/** Last line of the subtree rooted at `lineNo` (the item plus everything nested under it). */
export function subtreeEnd(doc: Text, lineNo: number): number {
  const cols = indentCols(leadingWhitespace(doc.line(lineNo).text));
  let end = lineNo;
  for (let n = lineNo + 1; n <= doc.lines && n - lineNo < MAX_SCAN; n++) {
    const line = doc.line(n);
    if (isBlank(line.text) || indentCols(leadingWhitespace(line.text)) <= cols) break;
    end = n;
  }
  return end;
}

/** Nearest list kind above `lineNo` within a few lines, for default suggestions. */
export function nearestKindAbove(doc: Text, lineNo: number, maxLines = 8): ListKind | null {
  for (let n = lineNo - 1; n >= 1 && lineNo - n <= maxLines; n--) {
    const item = parseListItem(doc.line(n).text);
    if (item) return item.kind;
  }
  return null;
}

/** Re-indents lines [fromLine, toLine] by `delta` columns (spaces), never below zero. */
export function shiftIndent(doc: Text, fromLine: number, toLine: number, delta: number): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (let n = fromLine; n <= toLine; n++) {
    const line = doc.line(n);
    if (isBlank(line.text)) continue;
    const ws = leadingWhitespace(line.text);
    const cols = Math.max(0, indentCols(ws) + delta);
    const next = ' '.repeat(cols);
    if (next !== ws) changes.push({ from: line.from, to: line.from + ws.length, insert: next });
  }
  return changes;
}

/**
 * Changes that turn the given lines into `kind` items (or, with `kind` null,
 * plain lines). Empty lines are skipped; numbering is fixed up separately.
 */
export function setKindChanges(doc: Text, lines: number[], kind: ListKind | null): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (const n of lines) {
    const line = doc.line(n);
    const item = parseListItem(line.text);
    if (!item && isBlank(line.text) && lines.length > 1) continue;
    const indent = item ? item.indent : leadingWhitespace(line.text);
    const from = line.from + indent.length;
    const to = item ? line.from + item.markerEnd : from;
    const insert = kind ? markerText(kind, { bullet: item && item.kind !== 'ordered' ? item.bullet : '-' }) : '';
    if (doc.sliceString(from, to) !== insert) changes.push({ from, to, insert });
  }
  return changes;
}
