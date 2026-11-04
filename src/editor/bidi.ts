// Every line gets its own direction from its first strong letter, so Hebrew
// lines read right-to-left and English lines left-to-right in one note.

import type { Range, Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { parseListItem } from './markers';

export type Dir = 'ltr' | 'rtl';

const FIRST_LETTER = /\p{L}/u;
const RTL_LETTER = /[֐-ࣿיִ-﷿ﹰ-﻿\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const LOOK_BACK = 30;

/** Direction from the first letter after any list marker, or null if there is none. */
export function textDirection(text: string): Dir | null {
  const item = parseListItem(text);
  const m = FIRST_LETTER.exec(item ? text.slice(item.markerEnd) : text);
  if (!m) return null;
  return RTL_LETTER.test(m[0]) ? 'rtl' : 'ltr';
}

/** A line without letters (empty, or just "☐ ") follows the line above it. */
export function lineDirection(doc: Text, lineNo: number): Dir {
  for (let n = lineNo; n >= 1 && lineNo - n <= LOOK_BACK; n--) {
    const dir = textDirection(doc.line(n).text);
    if (dir) return dir;
  }
  for (let n = lineNo + 1; n <= doc.lines && n - lineNo <= 3; n++) {
    const dir = textDirection(doc.line(n).text);
    if (dir) return dir;
  }
  return 'ltr';
}

const lineDecos = { ltr: Decoration.line({ attributes: { dir: 'ltr' } }), rtl: Decoration.line({ attributes: { dir: 'rtl' } }) };

function build(view: EditorView): DecorationSet {
  const decos: Range<Decoration>[] = [];
  const { doc } = view.state;
  for (const { from, to } of view.visibleRanges) {
    let prev: Dir | null = null;
    for (let pos = from; pos <= to; ) {
      const line = doc.lineAt(pos);
      pos = line.to + 1;
      // Reuse the previous line's answer for letterless lines inside the viewport.
      const own = textDirection(line.text);
      const dir: Dir = own ?? prev ?? lineDirection(doc, line.number);
      prev = dir;
      decos.push(lineDecos[dir].range(line.from));
    }
  }
  return Decoration.set(decos);
}

export const bidi = [
  EditorView.perLineTextDirection.of(true),
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) this.decorations = build(update.view);
      }
    },
    { decorations: v => v.decorations },
  ),
];
