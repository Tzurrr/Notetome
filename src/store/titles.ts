import { parseHeading, parseListItem, parseQuote } from '../editor/markers';

function stripLine(line: string): string {
  let text = line;
  const heading = parseHeading(text);
  if (heading) text = text.slice(heading.markerEnd);
  const quote = parseQuote(text);
  if (quote) text = text.slice(quote.markerEnd);
  const item = parseListItem(text);
  if (item) text = text.slice(item.markerEnd);
  return text.replace(/[*_~`]+/g, '').replace(/\s+/g, ' ').trim();
}

function meaningfulLines(text: string, limit: number): string[] {
  const out: string[] = [];
  let start = 0;
  while (start <= text.length && out.length < limit) {
    let end = text.indexOf('\n', start);
    if (end < 0) end = text.length;
    const line = stripLine(text.slice(start, end));
    if (line && !/^[-*_]{3,}$/.test(line)) out.push(line);
    start = end + 1;
  }
  return out;
}

/** The note's title: its first meaningful line, without markers or a trailing colon. */
export function titleOf(text: string): string {
  const first = meaningfulLines(text, 1)[0];
  if (!first) return '';
  return first.replace(/\s*:\s*$/, '').slice(0, 80);
}

/** A short preview of what follows the title. */
export function snippetOf(text: string): string {
  return meaningfulLines(text, 3).slice(1).join(' · ').slice(0, 140);
}

const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** A safe file name (without extension) for a title, on every OS. */
export function fileNameFor(title: string): string {
  let name = title.replace(ILLEGAL, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (RESERVED.test(name)) name = `${name} note`;
  return name.slice(0, 80) || 'Untitled';
}

const NIQQUD = /[֑-ׇ]/g;

/** Lowercase and niqqud-free, for matching search queries. */
export function searchKey(text: string): string {
  return text.toLowerCase().replace(NIQQUD, '');
}
