import { type ChangeSpec, EditorState, Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { findListBlock, findParent, findPrevSibling, renumberChanges, setKindChanges, shiftIndent, subtreeEnd } from './lists';
import { childIndentCols, kindForTypedMarker, parseListItem } from './markers';

const doc = (...lines: string[]) => Text.of(lines);
const apply = (d: Text, changes: ChangeSpec[]) => EditorState.create({ doc: d }).update({ changes }).state.doc.toString();

describe('parseListItem', () => {
  it('parses tasks, bullets and numbers', () => {
    expect(parseListItem('- [ ] milk')).toMatchObject({ kind: 'task', checked: false, markerEnd: 6 });
    expect(parseListItem('  * [x] done')).toMatchObject({ kind: 'task', checked: true, indent: '  ' });
    expect(parseListItem('- [ ]')).toMatchObject({ kind: 'task', markerEnd: 5 });
    expect(parseListItem('- item')).toMatchObject({ kind: 'bullet', bullet: '-', markerEnd: 2 });
    expect(parseListItem('12) step')).toMatchObject({ kind: 'ordered', bullet: '12', delim: ')', markerEnd: 4 });
  });
  it('rejects look-alikes', () => {
    expect(parseListItem('1.5 kg flour')).toBe(null);
    expect(parseListItem('1.')).toBe(null);
    expect(parseListItem('---')).toBe(null);
    expect(parseListItem('- - -')).toBe(null);
    expect(parseListItem('-5 degrees')).toBe(null);
    expect(parseListItem('#tag')).toBe(null);
  });
  it('computes the child indent column', () => {
    expect(childIndentCols(parseListItem('- a')!)).toBe(2);
    expect(childIndentCols(parseListItem('- [ ] a')!)).toBe(2);
    expect(childIndentCols(parseListItem('10. a')!)).toBe(4);
    expect(childIndentCols(parseListItem('  1. a')!)).toBe(5);
  });
  it('recognizes typed markers', () => {
    expect(kindForTypedMarker('1.')).toBe('ordered');
    expect(kindForTypedMarker('-')).toBe('bullet');
    expect(kindForTypedMarker('[]')).toBe('task');
    expect(kindForTypedMarker('[ ]')).toBe('task');
    expect(kindForTypedMarker('milk')).toBe(null);
  });
});

describe('findListBlock', () => {
  it('spans list and continuation lines, stops at blanks and plain lines', () => {
    const d = doc('Title:', '1. a', '  more', '2. b', '', '- c');
    expect(findListBlock(d, 3)).toEqual({ from: 2, to: 4 });
    expect(findListBlock(d, 1)).toBe(null);
    expect(findListBlock(d, 6)).toEqual({ from: 6, to: 6 });
  });
});

describe('renumberChanges', () => {
  it('renumbers each level independently and keeps the start number', () => {
    const d = doc('5. a', '5. b', '   1. x', '   1. y', '9. c');
    expect(apply(d, renumberChanges(d, 1, d.lines))).toBe('5. a\n6. b\n   1. x\n   2. y\n7. c');
  });
  it('restarts after a different kind at the same level', () => {
    const d = doc('1. a', '- b', '4. c', '7. d');
    expect(apply(d, renumberChanges(d, 1, d.lines))).toBe('1. a\n- b\n1. c\n2. d');
  });
  it('treats blank lines as separate lists', () => {
    const d = doc('1. a', '2. b', '', '1. c');
    expect(renumberChanges(d, 1, d.lines)).toEqual([]);
  });
});

describe('tree helpers', () => {
  const d = doc('- a', '  - b', '    - c', '  - d', '- e');
  it('finds parents and siblings', () => {
    expect(findParent(d, 3)?.line.number).toBe(2);
    expect(findParent(d, 4)?.line.number).toBe(1);
    expect(findParent(d, 5)).toBe(null);
    expect(findPrevSibling(d, 4)?.line.number).toBe(2);
    expect(findPrevSibling(d, 5)?.line.number).toBe(1);
    expect(findPrevSibling(d, 2)).toBe(null);
  });
  it('finds the end of a subtree', () => {
    expect(subtreeEnd(d, 1)).toBe(4);
    expect(subtreeEnd(d, 2)).toBe(3);
    expect(subtreeEnd(d, 5)).toBe(5);
  });
  it('shifts indentation', () => {
    expect(apply(d, shiftIndent(d, 2, 3, -2))).toBe('- a\n- b\n  - c\n  - d\n- e');
  });
});

describe('setKindChanges', () => {
  it('converts between kinds and to plain text', () => {
    const d = doc('- [ ] a', '1. b', 'c', '', '  - d');
    expect(apply(d, setKindChanges(d, [1, 2, 3, 4, 5], 'bullet'))).toBe('- a\n- b\n- c\n\n  - d');
    expect(apply(d, setKindChanges(d, [1, 2, 3, 5], null))).toBe('a\nb\nc\n\n  d');
    expect(apply(d, setKindChanges(d, [3], 'task'))).toBe('- [ ] a\n1. b\n- [ ] c\n\n  - d');
  });
});
