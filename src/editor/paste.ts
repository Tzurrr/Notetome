// Pasting: lists copied from other apps (•, ☐, ✓…) become Markdown lists,
// and several lines pasted into a list item become items of that list.

import { isolateHistory } from '@codemirror/commands';
import type { Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { forceRenumber, inFencedCode } from './commands';
import { indentCols, leadingWhitespace, markerText, parseListItem } from './markers';

const VS = '\\uFE0F?';
const UNCHECKED = new RegExp(`^(\\s*)[☐□❏⬜]${VS}\\s*`, 'u');
const CHECKED = new RegExp(`^(\\s*)[☑☒✓✔✅]${VS}\\s*`, 'u');
const BULLET = new RegExp(`^(\\s*)[•◦▪▫●○‣⁃∙·–]${VS}\\s+`, 'u');
const ANY = /[☐□❏⬜☑☒✓✔✅•◦▪▫●○‣⁃∙·–]/u;

/** "• a" → "- a", "☐ a" → "- [ ] a", "✓ a" → "- [x] a". */
export function normalizePastedText(text: string): string {
  if (!ANY.test(text)) return text;
  return text
    .split('\n')
    .map(line => line.replace(CHECKED, '$1- [x] ').replace(UNCHECKED, '$1- [ ] ').replace(BULLET, '$1- '))
    .join('\n');
}

export const pasteNormalizer = EditorView.clipboardInputFilter.of(text => normalizePastedText(text));

interface Piece {
  cols: number;
  content: string;
  checked: boolean;
}

function toPiece(text: string): Piece {
  const item = parseListItem(text);
  if (item) return { cols: indentCols(item.indent), content: text.slice(item.markerEnd), checked: item.checked };
  const ws = leadingWhitespace(text);
  return { cols: indentCols(ws), content: text.slice(ws.length), checked: false };
}

/** Nesting depth of a pasted line, relative to the lines before it. */
function depthOf(levels: number[], cols: number): number {
  while (levels.length > 1 && cols < levels[levels.length - 1]) levels.pop();
  if (cols > levels[levels.length - 1]) levels.push(cols);
  return levels.length - 1;
}

export interface PasteEdit {
  /** Replaces [from, to) of the original document; always covers the pasted range. */
  from: number;
  to: number;
  insert: string;
  /** Caret offset within `insert`. */
  caret: number;
}

/**
 * How `text` pasted over [from, to) inside a list item should land: each
 * pasted line becomes an item of that list (its kind wins over the pasted
 * markers), keeping the pasted nesting. Null to paste as is.
 */
export function listPaste(doc: Text, from: number, to: number, text: string): PasteEdit | null {
  const line = doc.lineAt(from);
  const target = parseListItem(line.text);
  if (!target || to > line.to || from < line.from + target.markerEnd) return null;
  const lines = text.split('\n');
  while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
  const linewise = parseListItem(lines[0]) !== null;
  if (lines.length < 2 && !linewise) return null;

  const pieces = lines.map(toPiece);
  const step = target.kind === 'ordered' ? target.bullet.length + target.delim.length + 1 : 2;
  const levels = [pieces[0].cols];
  const rendered = pieces.map((p, i) => {
    const depth = i === 0 ? 0 : depthOf(levels, p.cols);
    const marker = markerText(target.kind, {
      n: depth === 0 && target.kind === 'ordered' ? Number(target.bullet) : 1,
      delim: target.delim,
      bullet: target.kind === 'ordered' ? undefined : target.bullet,
      checked: target.kind === 'task' && p.checked,
    });
    return { blank: !p.content.trim(), text: target.indent + ' '.repeat(depth * step) + marker + p.content };
  });
  const items = (list: typeof rendered) => list.filter(r => !r.blank).map(r => r.text);
  const empty = !line.text.slice(target.markerEnd).trim();

  if (empty) {
    // The pasted lines fill this item and continue after it.
    const insert = items(rendered).join('\n');
    return insert ? { from: line.from, to: line.to, insert, caret: insert.length } : null;
  }
  if (linewise && from === to && to === line.to) {
    // Whole items pasted at the end of an item: they go after it.
    const insert = '\n' + items(rendered).join('\n');
    return { from: to, to, insert, caret: insert.length };
  }
  if (linewise && from === to && from === line.from + target.markerEnd) {
    // ...or before it, when pasted at the start of its text.
    const block = items(rendered).join('\n');
    return { from: line.from, to, insert: `${block}\n${line.text.slice(0, target.markerEnd)}`, caret: block.length };
  }
  if (lines.length < 2) return null;
  // Text pasted inside an item: the first line joins it, the rest become items.
  const insert = [linewise ? pieces[0].content : lines[0], ...items(rendered.slice(1))].join('\n');
  return { from, to, insert, caret: insert.length };
}

/**
 * Pastes `text` over the selection, turning it into list items when it lands
 * in a list. The conversion is a second undo step, so Ctrl+Z gives back the
 * text exactly as it was pasted. False when a plain paste is all it takes.
 */
export function pasteIntoList(view: EditorView, text: string): boolean {
  const { state } = view;
  if (state.readOnly || state.selection.ranges.length > 1) return false;
  text = state.toText(text).toString();
  const { from, to } = state.selection.main;
  if (inFencedCode(state, from)) return false;
  const edit = listPaste(state.doc, from, to, text);
  if (!edit || state.sliceDoc(edit.from, from) + text + state.sliceDoc(to, edit.to) === edit.insert) return false;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
    userEvent: 'input.paste',
    filter: false,
  });
  view.dispatch({
    changes: { from: edit.from, to: edit.to + text.length - (to - from), insert: edit.insert },
    selection: { anchor: edit.from + edit.caret },
    annotations: [forceRenumber.of(true), isolateHistory.of('full')],
    userEvent: 'input.paste.list',
    scrollIntoView: true,
  });
  return true;
}

export const listPasteHandler = EditorView.domEventHandlers({
  paste(event, view) {
    let text = event.clipboardData?.getData('text/plain');
    if (!text) return false;
    for (const filter of view.state.facet(EditorView.clipboardInputFilter)) text = filter(text, view.state);
    if (!pasteIntoList(view, text)) return false;
    event.preventDefault();
    return true;
  },
});
