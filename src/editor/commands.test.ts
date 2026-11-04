import { history, undo } from '@codemirror/commands';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { noteMarkdown } from './language';
import type { Learned } from './classify';
import {
  listFilters,
  markerRetype,
  setListKind,
  smartBackspace,
  smartEnter,
  smartEscape,
  smartShiftTab,
  smartTab,
  plainEnter,
  toggleTask,
} from './commands';
import { defaultSmartConfig, smartConfig } from './config';
import { freshField, ghostField, suggestions } from './suggest';
import { typography } from './typography';

/** A view stand-in: the list commands only read state and dispatch. */
function setup(text: string, learned = new Map<string, Learned>()) {
  // "|" marks the caret.
  const cursor = text.indexOf('|');
  const doc = cursor >= 0 ? text.slice(0, cursor) + text.slice(cursor + 1) : text;
  let state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor >= 0 ? cursor : doc.length),
    extensions: [
      history(),
      noteMarkdown(),
      smartConfig.of({ ...defaultSmartConfig, learn: { get: t => learned.get(t), set: (t, v) => void learned.set(t, v) } }),
      suggestions(),
      typography(),
      listFilters,
    ],
  });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch(...specs: TransactionSpec[]) {
      state = state.update(...specs).state;
    },
  } as unknown as EditorView;
  const run = (cmd: (v: EditorView) => boolean) => cmd(view);
  const enter = () => run(smartEnter) || run(plainEnter);
  const text_ = () => {
    const s = state.doc.toString();
    const h = state.selection.main.head;
    return s.slice(0, h) + '|' + s.slice(h);
  };
  const type = (t: string) => {
    for (const ch of t) {
      const { from, to } = state.selection.main;
      if (!markerRetype(view, from, to, ch)) view.dispatch({ changes: { from, to, insert: ch }, selection: { anchor: from + 1 }, userEvent: 'input.type' });
    }
  };
  return { view, run, enter, type, text: text_, get state() { return state; } };
}

describe('colon trigger', () => {
  it('auto-creates a checklist for a confident title', () => {
    const t = setup('Shopping:|');
    t.enter();
    expect(t.text()).toBe('Shopping:\n- [ ] |');
    expect(t.state.field(freshField)).toMatchObject({ kind: 'task' });
  });

  it('auto-creates numbers and bullets from Hebrew and English keywords', () => {
    const steps = setup('Steps:|');
    steps.enter();
    expect(steps.text()).toBe('Steps:\n1. |');
    const ideas = setup('רעיונות למתנה:|');
    ideas.enter();
    expect(ideas.text()).toBe('רעיונות למתנה:\n- |');
  });

  it('undo removes only the marker, keeping the new line', () => {
    const t = setup('Shopping:|');
    t.enter();
    t.run(undo);
    expect(t.state.doc.toString()).toBe('Shopping:\n');
  });

  it('shows a ghost when unsure; Tab accepts and then cycles kinds', () => {
    const t = setup('Dear Dan:|');
    t.enter();
    expect(t.text()).toBe('Dear Dan:\n|');
    expect(t.state.field(ghostField)).toMatchObject({ kind: 'task' });
    t.run(smartTab);
    expect(t.text()).toBe('Dear Dan:\n- [ ] |');
    t.run(smartTab);
    expect(t.text()).toBe('Dear Dan:\n1. |');
    t.run(smartTab);
    expect(t.text()).toBe('Dear Dan:\n- |');
    t.run(smartTab);
    expect(t.text()).toBe('Dear Dan:\n- [ ] |');
  });

  it('typing dismisses the ghost', () => {
    const t = setup('Dear Dan:|');
    t.enter();
    t.type('Hi');
    expect(t.state.field(ghostField)).toBe(null);
    expect(t.text()).toBe('Dear Dan:\nHi|');
  });

  it('Escape and Backspace turn a fresh item into a plain line', () => {
    const esc = setup('Todo:|');
    esc.enter();
    esc.run(smartEscape);
    expect(esc.text()).toBe('Todo:\n|');
    const bs = setup('Todo:|');
    bs.enter();
    bs.run(smartBackspace);
    expect(bs.text()).toBe('Todo:\n|');
  });

  it('typing a different marker converts the fresh item', () => {
    const t = setup('Groceries:|');
    t.enter();
    t.type('1. ');
    expect(t.text()).toBe('Groceries:\n1. |');
  });

  it('learns from corrections', () => {
    const learned = new Map<string, Learned>();
    const t = setup('Shopping:|', learned);
    t.enter();
    t.run(smartTab); // → numbered
    t.type('Milk');
    // The learner is a view listener; emulate what it records.
    expect(t.text()).toBe('Shopping:\n1. Milk|');
    learned.set('shopping', 'ordered');
    const again = setup('Shopping:|', learned);
    again.enter();
    expect(again.text()).toBe('Shopping:\n1. |');
  });

  it('follows the kind of a list that already comes next', () => {
    const t = setup('Plan:|\n1. one\n2. two');
    t.enter();
    expect(t.state.doc.toString()).toBe('Plan:\n1. \n2. one\n3. two');
  });

  it('nests under a list item that ends with a colon', () => {
    const t = setup('- [ ] Trip prep:|');
    t.enter();
    expect(t.text()).toBe('- [ ] Trip prep:\n  - [ ] |');
  });

  it('ignores colons that are not at the end of the line', () => {
    const t = setup('Meet at 10:30|');
    t.enter();
    expect(t.text()).toBe('Meet at 10:30\n|');
    const url = setup('see https://example.com/a:|');
    url.enter();
    expect(url.text()).toBe('see https://example.com/a:\n|');
  });
});

describe('list editing', () => {
  it('continues tasks unchecked', () => {
    const t = setup('- [x] done|');
    t.enter();
    expect(t.text()).toBe('- [x] done\n- [ ] |');
  });

  it('splits ordered items and renumbers the rest', () => {
    const t = setup('1. ab|c\n2. d');
    t.enter();
    expect(t.text()).toBe('1. ab\n2. |c\n3. d');
  });

  it('Enter on an empty item leaves the list, or outdents when nested', () => {
    const top = setup('- a\n- |');
    top.enter();
    expect(top.text()).toBe('- a\n|');
    const nested = setup('- a\n  - |');
    nested.enter();
    expect(nested.text()).toBe('- a\n- |');
  });

  it('Enter at the start of an item opens one above', () => {
    const t = setup('- [ ] |milk');
    t.enter();
    expect(t.text()).toBe('- [ ] \n- [ ] |milk');
  });

  it('Tab nests an ordered item as a new list starting at 1, Shift+Tab undoes it', () => {
    const t = setup('1. a\n2. b|\n3. c');
    t.run(smartTab);
    expect(t.state.doc.toString()).toBe('1. a\n   1. b\n2. c');
    t.run(smartShiftTab);
    expect(t.state.doc.toString()).toBe('1. a\n2. b\n3. c');
  });

  it('Backspace at the start of an item removes the whole marker', () => {
    const t = setup('- [ ] |milk');
    t.run(smartBackspace);
    expect(t.text()).toBe('|milk');
  });

  it('Ctrl+Enter converts and toggles', () => {
    const t = setup('milk|');
    t.run(toggleTask);
    expect(t.state.doc.toString()).toBe('- [ ] milk');
    t.run(toggleTask);
    expect(t.state.doc.toString()).toBe('- [x] milk');
    t.run(toggleTask);
    expect(t.state.doc.toString()).toBe('- [ ] milk');
  });

  it('Ctrl+Shift+7/8/9 convert the whole list level and toggle off', () => {
    const t = setup('Title:\n- [ ] a|\n- [x] b\n  - c');
    t.run(setListKind('ordered'));
    expect(t.state.doc.toString()).toBe('Title:\n1. a\n2. b\n  - c');
    t.run(setListKind('ordered'));
    expect(t.state.doc.toString()).toBe('Title:\na\nb\n  - c');
  });

  it('"[] " on a plain line starts a checkbox', () => {
    const t = setup('|');
    t.type('[] ');
    expect(t.text()).toBe('- [ ] |');
  });
});

describe('caret', () => {
  it('never rests inside a marker', () => {
    const t = setup('- [ ] milk');
    t.view.dispatch({ selection: { anchor: 2 } });
    expect(t.state.selection.main.head).toBe(6);
  });
});
