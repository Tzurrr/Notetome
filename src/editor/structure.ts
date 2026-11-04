// Per-line layout facts shared by the live preview, caret normalization and
// atomic ranges, so all three agree on what part of a line is "marker".

import type { Line, Text } from '@codemirror/state';
import { findParent } from './lists';
import { type ListItem, indentCols, leadingWhitespace, parseListItem } from './markers';

export interface LineShape {
  /** Characters at the line start that are hidden and unreachable by the caret. */
  hide: number;
  item: ListItem | null;
  /** Visual width (em) of the marker widget; 0 for continuation lines. */
  markerEm: number;
  /** Where the line's content starts (em from the content edge). */
  contentEm: number;
  /** Nesting depth, 0 for top-level items. */
  depth: number;
}

const FALLBACK_EM_PER_COL = 0.6;

export function markerWidthEm(item: ListItem): number {
  switch (item.kind) {
    case 'task':
      return 1.75;
    case 'bullet':
      return 1.35;
    case 'ordered':
      return Math.max(1.6, (item.bullet.length + item.delim.length) * 0.62 + 0.55);
  }
}

export type ShapeMemo = Map<number, LineShape | null>;

/** Layout for list items and the indented lines that continue them; null for plain lines. */
export function lineShape(doc: Text, line: Line, memo?: ShapeMemo): LineShape | null {
  const cached = memo?.get(line.number);
  if (cached !== undefined) return cached;
  const shape = computeShape(doc, line, memo);
  memo?.set(line.number, shape);
  return shape;
}

function computeShape(doc: Text, line: Line, memo?: ShapeMemo): LineShape | null {
  const item = parseListItem(line.text);
  const ws = item ? item.indent : leadingWhitespace(line.text);
  const parent = ws.length ? findParent(doc, line.number) : null;
  const parentShape = parent ? lineShape(doc, parent.line, memo) : null;

  if (item) {
    const markerEm = markerWidthEm(item);
    const indentEm = parentShape ? parentShape.contentEm : indentCols(ws) * FALLBACK_EM_PER_COL;
    return {
      hide: item.markerEnd,
      item,
      markerEm,
      contentEm: indentEm + markerEm,
      depth: parentShape ? parentShape.depth + 1 : 0,
    };
  }
  // An indented plain line under an item (Shift+Enter) lines up with the item's text.
  if (parentShape && ws.length && line.text.length > ws.length) {
    return { hide: ws.length, item: null, markerEm: 0, contentEm: parentShape.contentEm, depth: parentShape.depth + 1 };
  }
  return null;
}

/** Document position where the editable content of `line` starts. */
export function contentStart(doc: Text, line: Line): number {
  const shape = lineShape(doc, line);
  return line.from + (shape ? shape.hide : 0);
}
