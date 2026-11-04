// Small typing conveniences ("->" becomes "→"), each undone by one Backspace.

import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Extension, StateEffect, StateField } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { smartConfig } from './config';

interface Replacement {
  from: number;
  to: number;
  original: string;
}

const setReplacement = StateEffect.define<Replacement | null>();

const replacementField = StateField.define<Replacement | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setReplacement)) return e.value;
    return value && !tr.docChanged && !tr.selection ? value : null;
  },
});

/** [what was typed, what it becomes]; the last character is the trigger. */
const RULES: [string, string][] = [
  ['->', '→'],
  ['<-', '←'],
  ['=>', '⇒'],
];

const CODE_NODES = new Set(['InlineCode', 'FencedCode', 'CodeText', 'CodeBlock', 'URL', 'Autolink']);

export function inCode(state: EditorState, pos: number): boolean {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (CODE_NODES.has(node.name)) return true;
  }
  return false;
}

const input = EditorView.inputHandler.of((view, from, to, text) => {
  if (!view.state.facet(smartConfig).typography || view.composing || from !== to || from < 1) return false;
  const rule = RULES.find(([pattern]) => pattern[1] === text && view.state.sliceDoc(from - 1, from) === pattern[0]);
  if (!rule || inCode(view.state, from)) return false;
  const [original, glyph] = rule;
  // Leave runs like "-->" or "<=>" alone.
  if (from >= 2 && /[-<=>]/.test(view.state.sliceDoc(from - 2, from - 1))) return false;
  const start = from - 1;
  view.dispatch({
    changes: { from: start, to, insert: glyph },
    selection: { anchor: start + glyph.length },
    effects: setReplacement.of({ from: start, to: start + glyph.length, original }),
    userEvent: 'input.type',
  });
  return true;
});

/** Backspace right after a replacement restores what was typed. */
export function revertTypography(view: EditorView): boolean {
  const r = view.state.field(replacementField, false);
  const sel = view.state.selection;
  if (!r || sel.ranges.length > 1 || !sel.main.empty || sel.main.head !== r.to) return false;
  view.dispatch({
    changes: { from: r.from, to: r.to, insert: r.original },
    selection: { anchor: r.from + r.original.length },
    effects: setReplacement.of(null),
    userEvent: 'delete.backward',
  });
  return true;
}

export function typography(): Extension {
  return [replacementField, input];
}
