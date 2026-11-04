import { CompletionContext, type Completion } from '@codemirror/autocomplete';
import { history, undo } from '@codemirror/commands';
import { EditorSelection, EditorState, Text, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { noteMarkdown } from './language';
import { listFilters } from './commands';
import { toggleMark } from './inline';
import { listPaste, normalizePastedText, pasteIntoList } from './paste';
import { slashSource } from './slash';

/** Same stand-in as commands.test.ts: "|" marks the caret, "[" … "]" is not special. */
function setup(text: string, anchor?: number) {
  const cursor = text.indexOf('|');
  const doc = text.slice(0, cursor) + text.slice(cursor + 1);
  let state = EditorState.create({
    doc,
    selection: anchor === undefined ? EditorSelection.cursor(cursor) : EditorSelection.range(anchor, cursor),
    extensions: [
      history(),
      noteMarkdown(),
      listFilters,
    ],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(...specs: TransactionSpec[]) {
      state = state.update(...specs).state;
    },
  } as unknown as EditorView;
  return {
    view,
    text() {
      const s = state.doc.toString();
      const { head } = state.selection.main;
      return s.slice(0, head) + '|' + s.slice(head);
    },
    undo: () => undo(view),
    get state() {
      return state;
    },
  };
}

describe('pasted symbols', () => {
  it('turns bullets and boxes from other apps into Markdown', () => {
    expect(normalizePastedText('• milk\n  ◦ whole\n☐ eggs\n☑️ bread\n✓ jam')).toBe(
      '- milk\n  - whole\n- [ ] eggs\n- [x] bread\n- [x] jam',
    );
  });

  it('leaves ordinary text alone', () => {
    expect(normalizePastedText('a • b\n–– no')).toBe('a • b\n–– no');
    expect(normalizePastedText('plain')).toBe('plain');
  });
});

describe('paste into a list', () => {
  const paste = (text: string, pasted: string) => {
    const t = setup(text);
    const handled = pasteIntoList(t.view, pasted);
    return { t, handled };
  };

  it('fills an empty item and continues the list', () => {
    const { t } = paste('Shopping:\n- [ ] |', 'milk\neggs\n');
    expect(t.text()).toBe('Shopping:\n- [ ] milk\n- [ ] eggs|');
  });

  it("uses the list's kind and keeps the pasted nesting", () => {
    const { t } = paste('  1. |', normalizePastedText('• a\n  • b\n• c'));
    expect(t.text()).toBe('  1. a\n     1. b\n  2. c|');
  });

  it('continues the numbering', () => {
    const { t } = paste('1. a\n2. |', 'x\ny');
    expect(t.text()).toBe('1. a\n2. x\n3. y|');
  });

  it('keeps checked boxes checked', () => {
    const { t } = paste('- [ ] |', '- [x] done\n- [ ] todo');
    expect(t.text()).toBe('- [x] done\n- [ ] todo|');
  });

  it('adds whole items after the item the caret ends', () => {
    const { t } = paste('- [ ] milk|', '- [ ] eggs');
    expect(t.text()).toBe('- [ ] milk\n- [ ] eggs|');
  });

  it('adds whole items before the item the caret starts', () => {
    const { t } = paste('- [ ] |milk', '- eggs\n- bread');
    expect(t.text()).toBe('- [ ] eggs\n- [ ] bread|\n- [ ] milk');
  });

  it('splits text pasted inside an item into items', () => {
    const { t } = paste('- [ ] mi|lk', 'x\ny');
    expect(t.text()).toBe('- [ ] mix\n- [ ] y|lk');
  });

  it('pastes normally outside lists and for a single line', () => {
    expect(paste('plain |', 'a\nb').handled).toBe(false);
    expect(paste('- [ ] milk|', ' and eggs').handled).toBe(false);
    expect(paste('```\n- |\n```', 'a\nb').handled).toBe(false);
  });

  it('undoes the conversion first, then the paste', () => {
    const { t } = paste('- [ ] |', 'milk\neggs');
    t.undo();
    expect(t.text()).toBe('- [ ] milk\neggs|');
    t.undo();
    expect(t.text()).toBe('- [ ] |');
  });

  it('computes edits that cover the pasted range', () => {
    const doc = Text.of(['- [ ] ab']);
    expect(listPaste(doc, 7, 7, 'x\ny')).toEqual({ from: 7, to: 7, insert: 'x\n- [ ] y', caret: 9 });
  });
});

describe('bold and italic', () => {
  const bold = toggleMark('*', 2);
  const italic = toggleMark('*', 1);

  it('wraps the word at the caret, and unwraps it', () => {
    const t = setup('foo b|ar');
    bold(t.view);
    expect(t.text()).toBe('foo **b|ar**');
    bold(t.view);
    expect(t.text()).toBe('foo b|ar');
  });

  it('tells italic from bold', () => {
    const t = setup('**ba|r**');
    italic(t.view);
    expect(t.text()).toBe('***ba|r***');
    bold(t.view);
    expect(t.text()).toBe('*ba|r*');
    italic(t.view);
    expect(t.text()).toBe('ba|r');
  });

  it('keeps marks against the text and handles selected marks', () => {
    const t = setup('foo bar |', 0);
    bold(t.view);
    expect(t.state.doc.toString()).toBe('**foo bar** ');
    const u = setup('**foo**|', 0);
    bold(u.view);
    expect(u.state.doc.toString()).toBe('foo');
  });

  it('starts an empty pair where there is no word', () => {
    const t = setup('|');
    bold(t.view);
    expect(t.text()).toBe('**|**');
  });
});

describe('slash commands', () => {
  const run = (text: string, label: string) => {
    const t = setup(text);
    const pos = t.state.selection.main.head;
    const result = slashSource(new CompletionContext(t.state, pos, false));
    const option = result?.options.find(o => o.label === label);
    if (!result || !option) throw new Error(`no "${label}" for ${text}`);
    const apply = option.apply as (v: EditorView, c: Completion, from: number, to: number) => void;
    apply(t.view, option, result.from, result.to ?? pos);
    return t;
  };

  it('turns the line into a list', () => {
    expect(run('/check|', 'Checklist').text()).toBe('- [ ] |');
    expect(run('Milk /num|', 'Numbered list').text()).toBe('1. Milk |');
    expect(run('- [ ] /bul|', 'Bullet list').text()).toBe('- |');
  });

  it('matches Hebrew aliases', () => {
    expect(run('/משימות|', 'Checklist').text()).toBe('- [ ] |');
  });

  it('adds headings, dates and dividers', () => {
    expect(run('- a /head|', 'Heading').text()).toBe('# a |');
    expect(run('Due /date|', 'Date').text()).toMatch(/^Due \d{4}-\d\d-\d\d\|$/);
    expect(run('Text\n/div|', 'Divider').text()).toBe('Text\n\n---\n|');
  });

  it('only opens at a line start or after a space, outside code', () => {
    const at = (text: string) => {
      const t = setup(text);
      return slashSource(new CompletionContext(t.state, t.state.selection.main.head, false));
    };
    expect(at('a/b|')).toBeNull();
    expect(at('```\n/che|\n```')).toBeNull();
    expect(at('see /|')).not.toBeNull();
  });

  it('is one undo step', () => {
    const t = run('/check|', 'Checklist');
    t.undo();
    expect(t.text()).toBe('/check|');
  });
});
