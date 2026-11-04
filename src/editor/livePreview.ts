// Renders the plain-text note as a document: markers become checkboxes,
// bullets and numbers, indentation becomes real nesting, headings and
// dividers lose their syntax when the caret is elsewhere.

import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Line, type Range, RangeSet } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { endsWithListColon } from './classify';
import { chooseKind, toggleTaskAt } from './commands';
import { smartConfig } from './config';
import { subtreeEnd } from './lists';
import { type ListKind, isHorizontalRule, parseHeading, parseListItem, parseQuote } from './markers';
import { type ShapeMemo, lineShape } from './structure';
import { HrWidget, MarkerWidget, ProgressWidget } from './widgets';

const hidden = Decoration.replace({});
const hrLine = Decoration.line({ class: 'cm-nt-hr-line' });
const quoteLine = Decoration.line({ class: 'cm-nt-quote' });
const codeLine = Decoration.line({ class: 'cm-nt-codeline' });
const syntaxMark = Decoration.mark({ class: 'cm-nt-syntax' });
const doneMark = Decoration.mark({ class: 'cm-nt-done' });
const headingLines = [1, 2, 3, 4, 5, 6].map(level => Decoration.line({ class: `cm-nt-h cm-nt-h${level}` }));

function fencedRanges(state: EditorState, from: number, to: number): [number, number][] {
  const ranges: [number, number][] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: node => {
      if (node.name === 'FencedCode') {
        ranges.push([node.from, node.to]);
        return false;
      }
      return undefined;
    },
  });
  return ranges;
}

/** Lines whose syntax is revealed: those with the caret, while the editor has focus. */
function caretLines(state: EditorState, focused: boolean): Set<number> {
  const lines = new Set<number>();
  if (!focused) return lines;
  for (const r of state.selection.ranges) {
    const last = state.doc.lineAt(r.to).number;
    for (let n = state.doc.lineAt(r.from).number; n <= last; n++) lines.add(n);
  }
  return lines;
}

/** "2/5" for a colon header whose list contains tasks. */
function progressFor(state: EditorState, line: Line): { done: number; total: number } | null {
  if (line.number >= state.doc.lines || !endsWithListColon(line.text)) return null;
  const doc = state.doc;
  const header = parseListItem(line.text);
  const end = header ? subtreeEnd(doc, line.number) : Math.min(doc.lines, line.number + 500);
  let done = 0, total = 0;
  for (let n = line.number + 1; n <= end; n++) {
    const text = doc.line(n).text;
    const item = parseListItem(text);
    if (!item && !header && !/^[ \t]/.test(text)) break;
    if (item?.kind === 'task' && text.length > item.markerEnd) {
      total++;
      if (item.checked) done++;
    }
  }
  return total ? { done, total } : null;
}

interface Built {
  decorations: DecorationSet;
  atomic: DecorationSet;
}

function build(view: EditorView): Built {
  const { state } = view;
  const doc = state.doc;
  const decos: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const memo: ShapeMemo = new Map();
  const active = caretLines(state, view.hasFocus);

  for (const { from, to } of view.visibleRanges) {
    const fences = fencedRanges(state, from, to);
    let fence = 0;
    for (let pos = from; pos <= to; ) {
      const line = doc.lineAt(pos);
      pos = line.to + 1;
      while (fence < fences.length && fences[fence][1] < line.from) fence++;
      if (fence < fences.length && fences[fence][0] <= line.from) {
        decos.push(codeLine.range(line.from));
        continue;
      }
      buildLine(state, line, memo, active, decos, atomic);
    }
  }
  return { decorations: Decoration.set(decos, true), atomic: Decoration.set(atomic, true) };
}

function buildLine(
  state: EditorState,
  line: Line,
  memo: ShapeMemo,
  active: Set<number>,
  decos: Range<Decoration>[],
  atomic: Range<Decoration>[],
) {
  const { text } = line;
  const shape = lineShape(state.doc, line, memo);

  if (shape) {
    // padding = indent + marker; text-indent pulls the first line back so wrapped lines hang under the text.
    const style = `padding-inline-start:${shape.contentEm.toFixed(3)}em;text-indent:-${shape.markerEm.toFixed(3)}em`;
    const item = shape.item;
    const classes = ['cm-nt-li'];
    if (item?.kind === 'task' && item.checked) classes.push('cm-nt-li-done');
    decos.push(Decoration.line({ attributes: { style, class: classes.join(' ') } }).range(line.from));
    const end = line.from + shape.hide;
    if (item) {
      const widget = new MarkerWidget({
        kind: item.kind,
        checked: item.checked,
        label: item.kind === 'ordered' ? item.bullet + item.delim : undefined,
        depth: shape.depth,
        widthEm: shape.markerEm,
        pos: line.from,
      });
      const marker = Decoration.replace({ widget }).range(line.from, end);
      decos.push(marker);
      atomic.push(marker);
      if (item.kind === 'task' && item.checked && line.to > end) decos.push(doneMark.range(end, line.to));
    } else {
      const ws = hidden.range(line.from, end);
      decos.push(ws);
      atomic.push(ws);
    }
  } else {
    const heading = parseHeading(text);
    if (heading) {
      decos.push(headingLines[heading.level - 1].range(line.from));
      const marks = line.from + heading.markerEnd;
      decos.push((active.has(line.number) ? syntaxMark : hidden).range(line.from, marks));
    } else if (isHorizontalRule(text)) {
      decos.push(hrLine.range(line.from));
      decos.push(
        active.has(line.number)
          ? syntaxMark.range(line.from, line.to)
          : Decoration.replace({ widget: new HrWidget() }).range(line.from, line.to),
      );
    } else {
      const quote = parseQuote(text);
      if (quote) {
        decos.push(quoteLine.range(line.from));
        if (quote.markerEnd) decos.push(syntaxMark.range(line.from, line.from + quote.markerEnd));
      }
    }
  }

  const progress = progressFor(state, line);
  if (progress) {
    decos.push(Decoration.widget({ widget: new ProgressWidget(progress.done, progress.total), side: 1 }).range(line.to));
  }
}

export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    atomic: DecorationSet;

    constructor(view: EditorView) {
      ({ decorations: this.decorations, atomic: this.atomic } = build(view));
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        update.focusChanged ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      ) {
        ({ decorations: this.decorations, atomic: this.atomic } = build(update.view));
      }
    }
  },
  {
    decorations: v => v.decorations,
    provide: plugin =>
      EditorView.atomicRanges.of(view => view.plugin(plugin)?.atomic ?? RangeSet.empty),
  },
);

const LINK_RE = /\bhttps?:\/\/[^\s<>()[\]]+[^\s<>()[\].,;:!?'"’”]/g;
const MD_LINK_RE = /\[[^\]\n]*\]\(([^)\s]+)\)/g;

function linkAt(state: EditorState, pos: number): string | null {
  const line = state.doc.lineAt(pos);
  const offset = pos - line.from;
  for (const re of [MD_LINK_RE, LINK_RE]) {
    re.lastIndex = 0;
    for (let m; (m = re.exec(line.text)); ) {
      if (offset >= m.index && offset <= m.index + m[0].length) return m[1] ?? m[0];
    }
  }
  return null;
}

/** Checkbox and chip clicks, and Ctrl/Cmd+click on links. */
export const previewHandlers = EditorView.domEventHandlers({
  mousedown(event, view) {
    const target = event.target as HTMLElement;
    const chipOpt = target.closest<HTMLElement>('[data-nt-kind]');
    if (chipOpt) {
      event.preventDefault();
      return chooseKind(view, chipOpt.dataset.ntKind as ListKind);
    }
    if (target.closest('.cm-nt-chip')) {
      event.preventDefault();
      return true;
    }
    const box = target.closest('.cm-nt-task');
    if (box && !box.classList.contains('is-ghost')) {
      event.preventDefault();
      return toggleTaskAt(view, view.posAtDOM(box));
    }
    if (event.button === 0 && (event.ctrlKey || event.metaKey)) {
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      const url = pos === null ? null : linkAt(view.state, pos);
      if (url) {
        event.preventDefault();
        view.state.facet(smartConfig).openLink(url);
        return true;
      }
    }
    return false;
  },
});
