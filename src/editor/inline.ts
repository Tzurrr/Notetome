// Inline Markdown: bold, italic, strikethrough, code and links show as
// formatting, with their markers hidden unless the caret is on them.

import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type Range } from '@codemirror/state';
import {
  type Command,
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';

const hide = Decoration.replace({});
const codeMark = Decoration.mark({ class: 'cm-nt-code' });
const linkMark = Decoration.mark({ class: 'cm-nt-link' });

const MARK_NODES = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark']);
const FORMAT_NODES = new Set(['Emphasis', 'StrongEmphasis', 'Strikethrough', 'InlineCode', 'Link']);

function touched(state: EditorState, from: number, to: number, focused: boolean): boolean {
  if (!focused) return false;
  return state.selection.ranges.some(r => r.from <= to && r.to >= from);
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const decos: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: node => {
        if (node.name === 'FencedCode') return false;
        if (!FORMAT_NODES.has(node.name)) return undefined;
        const editing = touched(state, node.from, node.to, view.hasFocus);
        if (node.name === 'InlineCode') decos.push(codeMark.range(node.from, node.to));
        if (node.name === 'Link') {
          const marks = node.node.getChildren('LinkMark');
          // [text](url): keep the text, hide the brackets and the URL. Plain
          // "[text]" is left alone; in a note it's usually just brackets.
          if (marks.length >= 2 && marks[0].to < marks[1].from && node.node.getChild('URL')) {
            decos.push(linkMark.range(marks[0].to, marks[1].from));
            if (!editing) {
              decos.push(hide.range(marks[0].from, marks[0].to));
              decos.push(hide.range(marks[1].from, node.to));
            }
          }
          return false;
        }
        if (!editing) {
          for (let child = node.node.firstChild; child; child = child.nextSibling) {
            if (MARK_NODES.has(child.name)) decos.push(hide.range(child.from, child.to));
          }
        }
        return undefined;
      },
    });
  }
  return Decoration.set(decos, true);
}

export const inlineMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        update.focusChanged ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      ) {
        this.decorations = build(update.view);
      }
    }
  },
  { decorations: v => v.decorations },
);

/**
 * Ctrl+B / Ctrl+I: wraps the selection (or the word at the caret) in `width`
 * copies of `ch`, or unwraps it if it already is. Runs of "*" are counted, so
 * italic inside bold ("***a***") toggles correctly.
 */
export const toggleMark = (ch: string, width: 1 | 2): Command => view => {
  const { state } = view;
  const mark = ch.repeat(width);
  const run = (pos: number, dir: -1 | 1) => {
    let n = 0;
    while (n < 3) {
      const at = dir < 0 ? pos - n - 1 : pos + n;
      if (at < 0 || state.sliceDoc(at, at + 1) !== ch) break;
      n++;
    }
    return n;
  };
  const has = (n: number) => (width === 2 ? n >= 2 : n % 2 === 1);
  view.dispatch(
    state.changeByRange(range => {
      let { from, to } = range;
      if (range.empty) {
        const word = state.wordAt(range.head);
        if (word) ({ from, to } = word);
      } else {
        // "**a **" isn't bold: keep the marks against the text.
        const text = state.sliceDoc(from, to);
        if (text.trim()) {
          from += text.length - text.trimStart().length;
          to -= text.length - text.trimEnd().length;
        }
      }
      if (has(Math.min(run(from, -1), run(to, 1)))) {
        const changes = state.changes([
          { from: from - width, to: from },
          { from: to, to: to + width },
        ]);
        return { changes, range: range.map(changes) };
      }
      if (to - from > 2 * width && has(Math.min(run(from, 1), run(to, -1)))) {
        // The selection includes the marks: "**a**" selected.
        const changes = state.changes([
          { from, to: from + width },
          { from: to - width, to },
        ]);
        return { changes, range: range.map(changes) };
      }
      const changes = state.changes([
        { from, insert: mark },
        { from: to, insert: mark },
      ]);
      return {
        changes,
        range: range.empty ? EditorSelection.cursor(range.head + width) : range.map(changes),
      };
    }),
    { userEvent: 'input.format', scrollIntoView: true },
  );
  return true;
};
