// Line-level grammar for the plain-text note format.
//
// Notes are stored as Markdown-ish text ("- [ ] task", "1. step", "- bullet"),
// but block structure is decided per line, like a notepad would, instead of
// following CommonMark's paragraph-interruption rules.

export type ListKind = 'task' | 'ordered' | 'bullet';

/** The order Tab cycles through on a freshly suggested item. */
export const KIND_CYCLE: readonly ListKind[] = ['task', 'ordered', 'bullet'];

export interface ListItem {
  kind: ListKind;
  /** Leading whitespace of the line. */
  indent: string;
  /** "-", "*" or "+" for bullets and tasks; the digits for ordered items. */
  bullet: string;
  /** "." or ")" for ordered items, "" otherwise. */
  delim: string;
  checked: boolean;
  /** Offset in the line where the content starts (after marker and spaces). */
  markerEnd: number;
}

const TASK_RE = /^([ \t]*)([-*+]) \[([ xX])\](?:[ \t]+|$)/;
const BULLET_RE = /^([ \t]*)([-*+])[ \t]+/;
const ORDERED_RE = /^([ \t]*)(\d{1,9})([.)])[ \t]+/;
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const HEADING_RE = /^(#{1,6})[ \t]+/;
const QUOTE_RE = /^([ \t]*)>[ \t]?/;
const INDENT_RE = /^[ \t]*/;

export function parseListItem(text: string): ListItem | null {
  if (!text) return null;
  let m = TASK_RE.exec(text);
  if (m) {
    return {
      kind: 'task',
      indent: m[1],
      bullet: m[2],
      delim: '',
      checked: m[3] !== ' ',
      markerEnd: m[0].length,
    };
  }
  if (HR_RE.test(text)) return null;
  m = BULLET_RE.exec(text);
  if (m) {
    return { kind: 'bullet', indent: m[1], bullet: m[2], delim: '', checked: false, markerEnd: m[0].length };
  }
  m = ORDERED_RE.exec(text);
  if (m) {
    return { kind: 'ordered', indent: m[1], bullet: m[2], delim: m[3], checked: false, markerEnd: m[0].length };
  }
  return null;
}

export function isHorizontalRule(text: string): boolean {
  return HR_RE.test(text);
}

export function parseHeading(text: string): { level: number; markerEnd: number } | null {
  const m = HEADING_RE.exec(text);
  return m ? { level: m[1].length, markerEnd: m[0].length } : null;
}

export function parseQuote(text: string): { markerEnd: number } | null {
  const m = QUOTE_RE.exec(text);
  return m ? { markerEnd: m[0].length } : null;
}

export function leadingWhitespace(text: string): string {
  return INDENT_RE.exec(text)![0];
}

/** Visual column width of a run of indentation (tabs count as `tabSize`). */
export function indentCols(indent: string, tabSize = 4): number {
  let cols = 0;
  for (const ch of indent) cols = ch === '\t' ? cols + tabSize - (cols % tabSize) : cols + 1;
  return cols;
}

/** The column children of this item align to ("- " → 2, "12. " → 4). */
export function childIndentCols(item: ListItem): number {
  const own = item.kind === 'ordered' ? item.bullet.length + item.delim.length + 1 : 2;
  return indentCols(item.indent) + own;
}

export interface MarkerOptions {
  n?: number;
  delim?: string;
  bullet?: string;
  checked?: boolean;
}

/** The source text for a list marker, including its trailing space. */
export function markerText(kind: ListKind, opts: MarkerOptions = {}): string {
  switch (kind) {
    case 'task':
      return `${opts.bullet ?? '-'} [${opts.checked ? 'x' : ' '}] `;
    case 'bullet':
      return `${opts.bullet ?? '-'} `;
    case 'ordered':
      return `${opts.n ?? 1}${opts.delim ?? '.'} `;
  }
}

/** The marker that continues `item` on the next line (tasks restart unchecked). */
export function continuationMarker(item: ListItem): string {
  if (item.kind === 'ordered') {
    return markerText('ordered', { n: Number(item.bullet) + 1, delim: item.delim });
  }
  return markerText(item.kind, { bullet: item.bullet });
}

export function itemContent(text: string, item: ListItem): string {
  return text.slice(item.markerEnd);
}

/** Matches a list marker typed as the whole content of an empty item, e.g. "1. ". */
const TYPED_MARKER_RE = /^(?:(\[[ xX]?\])|(\d{1,9}[.)])|([-*+]))$/;

/** If `typed` is a list marker on its own, the kind it asks for. */
export function kindForTypedMarker(typed: string): ListKind | null {
  const m = TYPED_MARKER_RE.exec(typed);
  if (!m) return null;
  if (m[1]) return 'task';
  if (m[2]) return 'ordered';
  return 'bullet';
}
