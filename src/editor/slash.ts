// "/" at the start of a line (or after a space) opens a small command menu.

import { type Completion, type CompletionContext, autocompletion, pickedCompletion } from '@codemirror/autocomplete';
import { ChangeSet, type ChangeSpec, type Line, type Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { forceRenumber, inFencedCode } from './commands';
import { setKindChanges } from './lists';
import { type ListKind, parseHeading, parseListItem, parseQuote } from './markers';

type Run = (view: EditorView, completion: Completion, from: number, to: number) => void;

interface SlashCommand {
  label: string;
  detail: () => string;
  keywords: string[];
  run: Run;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const longDate = (d = new Date()) =>
  d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

const insertText =
  (text: () => string): Run =>
  (view, completion, from, to) => {
    const insert = text();
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      annotations: pickedCompletion.of(completion),
      userEvent: 'input.slash',
    });
  };

/**
 * Removes the typed "/query" and applies `edit` to the line it was on, as one
 * undo step, leaving the caret where the "/" was (but never inside a marker).
 */
const editLine =
  (edit: (doc: Text, line: Line) => ChangeSpec): Run =>
  (view, completion, from, to) => {
    const { state } = view;
    const removal = state.changes({ from, to });
    const doc = removal.apply(state.doc);
    const changes = removal.compose(ChangeSet.of(edit(doc, doc.lineAt(from)), doc.length));
    const newDoc = changes.apply(state.doc);
    let head = changes.mapPos(from, 1);
    const line = newDoc.lineAt(head);
    const item = parseListItem(line.text);
    const prefix = item ? item.markerEnd : (parseHeading(line.text) ?? parseQuote(line.text))?.markerEnd ?? 0;
    head = Math.max(head, line.from + prefix);
    view.dispatch({
      changes,
      selection: { anchor: head },
      annotations: [pickedCompletion.of(completion), forceRenumber.of(true)],
      userEvent: 'input.slash',
    });
  };

const setKind = (kind: ListKind) => editLine((doc, line) => setKindChanges(doc, [line.number], kind));

/** Replaces whatever marker the line has (list, heading, quote) with `marker`. */
const linePrefix = (marker: string) =>
  editLine((_doc, line) => {
    const item = parseListItem(line.text);
    const end = item ? item.markerEnd : (parseHeading(line.text) ?? parseQuote(line.text))?.markerEnd ?? 0;
    return { from: line.from, to: line.from + end, insert: marker };
  });

const divider: Run = (view, completion, from, to) => {
  const { state } = view;
  const line = state.doc.lineAt(from);
  const rest = (line.text.slice(0, from - line.from) + line.text.slice(to - line.from)).trimEnd();
  const above = line.number > 1 && state.doc.line(line.number - 1).text.trim() !== '';
  // A blank line keeps "---" under text from reading as a heading underline elsewhere.
  const insert = rest ? `${rest}\n\n---\n` : above ? '\n---\n' : '---\n';
  view.dispatch({
    changes: { from: line.from, to: line.to, insert },
    selection: { anchor: line.from + insert.length },
    annotations: pickedCompletion.of(completion),
    userEvent: 'input.slash',
  });
};

const COMMANDS: SlashCommand[] = [
  { label: 'Checklist', detail: () => '☐', keywords: ['todo', 'task', 'check', 'משימות', 'משימה', 'צקליסט'], run: setKind('task') },
  { label: 'Numbered list', detail: () => '1.', keywords: ['number', 'ordered', 'ol', 'steps', 'ממוספר', 'מספרים', 'שלבים'], run: setKind('ordered') },
  { label: 'Bullet list', detail: () => '•', keywords: ['bullet', 'list', 'ul', 'תבליטים', 'רשימה'], run: setKind('bullet') },
  { label: 'Heading', detail: () => 'H1', keywords: ['h1', 'title', 'כותרת'], run: linePrefix('# ') },
  { label: 'Subheading', detail: () => 'H2', keywords: ['h2', 'subtitle', 'section', 'כותרת'], run: linePrefix('## ') },
  { label: 'Small heading', detail: () => 'H3', keywords: ['h3'], run: linePrefix('### ') },
  { label: 'Date', detail: () => isoDate(), keywords: ['today', 'date', 'תאריך', 'היום'], run: insertText(() => isoDate()) },
  { label: 'Long date', detail: () => longDate(), keywords: ['today', 'date', 'day', 'תאריך', 'היום'], run: insertText(() => longDate()) },
  { label: 'Time', detail: () => clock(), keywords: ['now', 'time', 'clock', 'שעה', 'עכשיו'], run: insertText(() => clock()) },
  { label: 'Date and time', detail: () => `${isoDate()} ${clock()}`, keywords: ['now', 'timestamp', 'עכשיו'], run: insertText(() => `${isoDate()} ${clock()}`) },
  { label: 'Divider', detail: () => '———', keywords: ['hr', 'line', 'separator', 'rule', 'קו', 'מפריד'], run: divider },
  { label: 'Quote', detail: () => '❝', keywords: ['blockquote', 'ציטוט'], run: linePrefix('> ') },
];

function rank(cmd: SlashCommand, q: string): number {
  if (!q) return 1;
  const label = cmd.label.toLowerCase();
  if (label.startsWith(q)) return 4;
  if (cmd.keywords.some(k => k.startsWith(q))) return 3;
  if (label.split(' ').some(w => w.startsWith(q))) return 2;
  return 0;
}

export function slashSource(context: CompletionContext) {
  const match = context.matchBefore(/\/[\p{L}\p{N}]*$/u);
  if (!match) return null;
  const line = context.state.doc.lineAt(match.from);
  const offset = match.from - line.from;
  if (offset > 0 && !/\s/.test(line.text[offset - 1])) return null;
  if (inFencedCode(context.state, match.from)) return null;
  const q = match.text.slice(1).toLowerCase();
  const options: Completion[] = COMMANDS.map(cmd => ({ cmd, r: rank(cmd, q) }))
    .filter(x => x.r > 0)
    .sort((a, b) => b.r - a.r)
    .map(({ cmd }, i) => ({ label: cmd.label, detail: cmd.detail(), boost: -i, apply: cmd.run }));
  if (!options.length) return null;
  return { from: match.from, to: context.pos, options, filter: false };
}

export const slashCommands = autocompletion({
  override: [slashSource],
  icons: false,
  closeOnBlur: true,
  maxRenderedOptions: 20,
  // Open at once and let a quick "/check⏎" pick the command.
  activateOnTypingDelay: 0,
  interactionDelay: 0,
});
