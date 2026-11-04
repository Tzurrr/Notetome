// Decides what list (if any) should follow a line that ends with ":".
// Pure and synchronous so it can be unit-tested and run on every Enter.

import { type ListKind, parseHeading, parseListItem } from './markers';

export type ColonMode = 'smart' | 'suggest' | 'off';
export type Learned = ListKind | 'none';

export interface Suggestion {
  /** "auto" inserts a real marker; "ghost" only shows a faded one. */
  mode: 'auto' | 'ghost';
  kind: ListKind;
  /** Normalized title, used as the key for learning. */
  title: string;
}

export interface ColonContext {
  mode?: ColonMode;
  /** Kind of the list item directly below the line, if there is one. */
  nextKind?: ListKind | null;
  /** Kind of the nearest list above, used as the ghost's default. */
  prevKind?: ListKind | null;
  learned?: (title: string) => Learned | undefined;
}

interface KeywordSet {
  kind: ListKind;
  en: string[];
  he: string[];
}

// Earliest match in the title wins, so "Steps to buy a car" is numbered and
// "Buy for the recipe" is a checklist. Ties go to the earlier set below.
const KEYWORDS: KeywordSet[] = [
  {
    kind: 'task',
    en: [
      'todo', 'todos', 'to do', 'to-do', 'to dos', 'to-dos', 'tasks', 'task list', 'checklist', 'check list',
      'buy', 'to buy', 'shopping', 'groceries', 'grocery', 'packing', 'pack', 'errands', 'chores', 'need to',
      'needs', 'must', 'remember to', "don't forget", 'dont forget', 'action items', 'next steps', 'bring',
      'to bring', 'to get', 'fix', 'to fix', 'pending', 'backlog', 'deliverables', 'homework', 'reminders',
      'to pack', 'prepare', 'to prepare', 'to check',
    ],
    he: [
      'משימות', 'משימה', 'לעשות', 'מטלות', 'מטלה', 'צריך', 'צריכה', 'צריכים', 'צריכות', 'לקנות', 'קניות',
      'קנייה', 'קניה', 'לארוז', 'אריזה', 'להביא', 'סידורים', 'לזכור', 'לא לשכוח', 'לבדוק', 'לתקן', 'להכין',
      'לסדר', "צ'קליסט", 'צקליסט', 'תזכורות', 'לטפל', 'לסיים', 'להזמין', 'לשלוח', 'לקחת',
    ],
  },
  {
    kind: 'ordered',
    en: [
      'steps', 'step by step', 'instructions', 'directions', 'recipe', 'how to', 'procedure', 'process',
      'agenda', 'ranking', 'ranked', 'priorities', 'sequence', 'itinerary', 'method', 'setup', 'set up',
      'installation', 'install', 'walkthrough', 'order of', 'timeline', 'roadmap', 'phases', 'stages',
    ],
    he: [
      'שלבים', 'שלב', 'הוראות', 'הוראות הכנה', 'אופן ההכנה', 'אופן הכנה', 'מתכון', 'צעדים', 'איך', 'סדר',
      'דירוג', 'עדיפויות', 'סדר יום', 'תוכנית', 'תכנית', 'מסלול', 'לוח זמנים', 'התקנה', 'הדרכה', 'תהליך',
    ],
  },
  {
    kind: 'bullet',
    en: [
      'ideas', 'notes', 'pros', 'cons', 'advantages', 'disadvantages', 'questions', 'examples', 'features',
      'thoughts', 'points', 'key points', 'highlights', 'summary', 'reasons', 'options', 'topics', 'takeaways',
      'requirements', 'ingredients', 'details', 'links', 'resources', 'references', 'participants',
      'attendees', 'the following', 'as follows', 'observations', 'findings', 'issues', 'problems', 'risks',
      'goals', 'insights', 'facts', 'quotes', 'names', 'contacts', 'tips', 'lessons', 'learnings',
    ],
    he: [
      'רעיונות', 'רעיון', 'הערות', 'הערה', 'יתרונות', 'חסרונות', 'שאלות', 'שאלה', 'דוגמאות', 'דוגמה',
      'דוגמא', 'נקודות', 'מחשבות', 'סיכום', 'פרטים', 'נושאים', 'מצרכים', 'רכיבים', 'קישורים', 'משתתפים',
      'דרישות', 'בעיות', 'סיכונים', 'מטרות', 'יעדים', 'תובנות', 'כדלקמן', 'הבאים', 'הבאות', 'טיפים',
      'עובדות', 'ציטוטים', 'שמות', 'אנשי קשר', 'לקחים',
    ],
  },
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const spaced = (s: string) => escapeRe(s).replace(/ /g, '\\s+');

// Hebrew attaches prepositions and articles as prefixes (ה, ו, ל, ב, מ, ש, כ),
// so "המשימות" and "ולקנות" should still match their keywords.
const HE_PREFIX = '[והבכלמש]{0,2}';
const NOT_LETTER_BEFORE = '(?<![\\p{L}\\p{M}\\d])';
const NOT_LETTER_AFTER = '(?![\\p{L}\\p{M}])';

const MATCHERS: { kind: ListKind; priority: number; re: RegExp }[] = KEYWORDS.flatMap((set, priority) => [
  {
    kind: set.kind,
    priority,
    re: new RegExp(`${NOT_LETTER_BEFORE}(?:${set.en.map(spaced).join('|')})${NOT_LETTER_AFTER}`, 'iu'),
  },
  {
    kind: set.kind,
    priority,
    re: new RegExp(`${NOT_LETTER_BEFORE}${HE_PREFIX}(?:${set.he.map(spaced).join('|')})${NOT_LETTER_AFTER}`, 'u'),
  },
]);

// "Top 10 movies", "5 reasons", "3 דברים" read as a numbered list.
const COUNTED_RE = /(?:^|\s)(?:top\s+)?\d{1,3}\s+[\p{L}]/iu;

const NIQQUD_RE = /[֑-ׇ]/g;

/** Strips markers, the trailing colon, case and niqqud: the key for learning. */
export function normalizeTitle(line: string): string {
  let text = line;
  const heading = parseHeading(text);
  if (heading) text = text.slice(heading.markerEnd);
  const item = parseListItem(text);
  if (item) text = text.slice(item.markerEnd);
  return text
    .replace(NIQQUD_RE, '')
    .replace(/[\s:：]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 80);
}

/** The list kind a title asks for, judged by its keywords. */
export function classifyTitle(title: string): ListKind | null {
  let best: { kind: ListKind; index: number; priority: number } | null = null;
  for (const { kind, priority, re } of MATCHERS) {
    const m = re.exec(title);
    if (!m) continue;
    if (!best || m.index < best.index || (m.index === best.index && priority < best.priority)) {
      best = { kind, index: m.index, priority };
    }
  }
  const counted = COUNTED_RE.exec(title);
  if (counted && (!best || counted.index < best.index)) return 'ordered';
  return best?.kind ?? null;
}

/** True if the line ends with a colon that could introduce a list. */
export function endsWithListColon(line: string): boolean {
  if (!/:\s*$/.test(line) || /::\s*$/.test(line)) return false;
  const lastToken = line.trim().split(/\s+/).pop() ?? '';
  if (lastToken.includes('://')) return false;
  return normalizeTitle(line).length > 0;
}

export function suggestList(line: string, ctx: ColonContext = {}): Suggestion | null {
  const mode = ctx.mode ?? 'smart';
  if (mode === 'off' || !endsWithListColon(line)) return null;
  const title = normalizeTitle(line);
  const confident = (kind: ListKind): Suggestion => ({ mode: mode === 'smart' ? 'auto' : 'ghost', kind, title });

  const ghost: Suggestion = { mode: 'ghost', kind: ctx.prevKind ?? 'task', title };

  if (ctx.nextKind) return confident(ctx.nextKind);
  // A title the user turned down before still gets a suggestion, just never an automatic one.
  const learned = ctx.learned?.(title);
  if (learned === 'none') return ghost;
  if (learned) return confident(learned);
  const kind = classifyTitle(title);
  return kind ? confident(kind) : ghost;
}
