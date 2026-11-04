import { describe, expect, it } from 'vitest';
import { classifyTitle, endsWithListColon, normalizeTitle, suggestList } from './classify';

describe('normalizeTitle', () => {
  it('strips markers, colon, case and niqqud', () => {
    expect(normalizeTitle('## Shopping List:  ')).toBe('shopping list');
    expect(normalizeTitle('- [ ] Trip prep:')).toBe('trip prep');
    expect(normalizeTitle('שָׁלוֹם:')).toBe('שלום');
  });
});

describe('endsWithListColon', () => {
  it('accepts a trailing colon', () => {
    expect(endsWithListColon('Shopping:')).toBe(true);
    expect(endsWithListColon('לקנות:   ')).toBe(true);
  });
  it('rejects colons that do not introduce a list', () => {
    expect(endsWithListColon('Meet at 10:30')).toBe(false);
    expect(endsWithListColon('Note: text')).toBe(false);
    expect(endsWithListColon('std::')).toBe(false);
    expect(endsWithListColon('see https://example.com/a:')).toBe(false);
    expect(endsWithListColon(':')).toBe(false);
    expect(endsWithListColon('- [ ] :')).toBe(false);
  });
});

describe('classifyTitle', () => {
  const cases: [string, string | null][] = [
    ['shopping', 'task'],
    ['shopping list', 'task'],
    ['things to do today', 'task'],
    ['todo', 'task'],
    ['לקנות', 'task'],
    ['צריך לקנות', 'task'],
    ['המשימות שלי', 'task'],
    ['ולקנות גם', 'task'],
    ['דברים לעשות היום', 'task'],
    ['steps', 'ordered'],
    ['steps to buy a car', 'ordered'],
    ['buy for the recipe', 'task'],
    ['שלבים', 'ordered'],
    ['הוראות הכנה', 'ordered'],
    ['top 10 movies', 'ordered'],
    ['5 reasons', 'ordered'],
    ['3 דברים', 'ordered'],
    ['ideas', 'bullet'],
    ['meeting notes', 'bullet'],
    ['רעיונות למתנה', 'bullet'],
    ['יתרונות', 'bullet'],
    ['dear dan', null],
    ['שלום לכולם', null],
  ];
  it.each(cases)('%s → %s', (title, kind) => {
    expect(classifyTitle(title)).toBe(kind);
  });

  it('does not match keywords inside longer words', () => {
    expect(classifyTitle('packaging design')).toBe(null);
    expect(classifyTitle('buyers')).toBe(null);
  });
});

describe('suggestList', () => {
  it('auto-creates for confident titles', () => {
    expect(suggestList('Shopping:')).toEqual({ mode: 'auto', kind: 'task', title: 'shopping' });
    expect(suggestList('Steps:')).toMatchObject({ mode: 'auto', kind: 'ordered' });
    expect(suggestList('# רעיונות:')).toMatchObject({ mode: 'auto', kind: 'bullet' });
  });

  it('suggests a ghost checkbox when unsure', () => {
    expect(suggestList('Dear Dan:')).toEqual({ mode: 'ghost', kind: 'task', title: 'dear dan' });
  });

  it('uses the nearest list kind above for the ghost', () => {
    expect(suggestList('Dear Dan:', { prevKind: 'bullet' })).toMatchObject({ mode: 'ghost', kind: 'bullet' });
  });

  it('follows a list that already comes next', () => {
    expect(suggestList('Dear Dan:', { nextKind: 'ordered' })).toMatchObject({ mode: 'auto', kind: 'ordered' });
  });

  it('lets learned titles win', () => {
    const learned = (t: string) => (t === 'shopping' ? 'ordered' : t === 'ideas' ? 'none' : undefined);
    expect(suggestList('Shopping:', { learned })).toMatchObject({ mode: 'auto', kind: 'ordered' });
    // Turned down before: still suggested, but only as a ghost.
    expect(suggestList('Ideas:', { learned })).toMatchObject({ mode: 'ghost', kind: 'task' });
  });

  it('respects suggest-only and off modes', () => {
    expect(suggestList('Shopping:', { mode: 'suggest' })).toMatchObject({ mode: 'ghost', kind: 'task' });
    expect(suggestList('Shopping:', { mode: 'off' })).toBe(null);
  });

  it('ignores lines without a list colon', () => {
    expect(suggestList('Meet at 10:30')).toBe(null);
  });
});
