import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

// Colors come from CSS variables (src/styles), so switching light/dark is
// just a class on <html>, with no editor reconfiguration.
export const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--nt-text)',
    backgroundColor: 'transparent',
    fontSize: 'var(--nt-font-size)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--nt-font)',
    lineHeight: 'var(--nt-line-height)',
    overflowX: 'hidden',
  },
  '.cm-content': {
    maxWidth: 'var(--nt-width)',
    width: '100%',
    margin: '0 auto',
    padding: 'var(--nt-pad-top) var(--nt-gutter) 45vh',
    caretColor: 'var(--nt-accent)',
  },
  '.cm-line': { padding: '0' },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--nt-accent)', marginLeft: '-1px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    { backgroundColor: 'var(--nt-selection) !important' },
  '.cm-placeholder': { color: 'var(--nt-faint)' },
  '.cm-panels': {
    backgroundColor: 'var(--nt-surface)',
    color: 'var(--nt-text)',
    fontFamily: 'var(--nt-ui-font)',
    fontSize: '13px',
  },
  '.cm-panels-top': { borderBottom: '1px solid var(--nt-border)' },
  '.cm-search': { padding: '8px 12px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' },
  '.cm-search label': { display: 'inline-flex', gap: '4px', alignItems: 'center', color: 'var(--nt-muted)' },
  '.cm-search br': { display: 'none' },
  '.cm-textfield': {
    font: 'inherit',
    background: 'var(--nt-bg)',
    color: 'var(--nt-text)',
    border: '1px solid var(--nt-border)',
    borderRadius: '6px',
    padding: '4px 8px',
  },
  '.cm-button': {
    font: 'inherit',
    backgroundImage: 'none',
    background: 'var(--nt-bg)',
    color: 'var(--nt-text)',
    border: '1px solid var(--nt-border)',
    borderRadius: '6px',
    padding: '4px 10px',
  },
  '.cm-panel.cm-search [name=close]': { color: 'var(--nt-muted)', fontSize: '18px', right: '8px' },
  '.cm-searchMatch': { backgroundColor: 'var(--nt-match)', borderRadius: '2px' },
  '.cm-searchMatch-selected': { backgroundColor: 'var(--nt-match-strong)' },
  '.cm-tooltip': {
    border: '1px solid var(--nt-border)',
    backgroundColor: 'var(--nt-surface)',
    borderRadius: '10px',
    boxShadow: 'var(--nt-shadow)',
    overflow: 'hidden',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--nt-ui-font)', maxHeight: '18em', padding: '4px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '6px 10px', borderRadius: '6px', lineHeight: '1.3' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { background: 'var(--nt-accent-soft)', color: 'var(--nt-text)' },
  '.cm-completionDetail': { color: 'var(--nt-muted)', fontStyle: 'normal', marginInlineStart: '10px' },
  '.cm-completionLabel': { fontWeight: '500' },
});

export const noteHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.strong, fontWeight: '700' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.strikethrough, textDecoration: 'line-through', color: 'var(--nt-muted)' },
    { tag: t.monospace, fontFamily: 'var(--nt-mono)', fontSize: '0.92em' },
    { tag: [t.link, t.url], color: 'var(--nt-accent)' },
    { tag: t.processingInstruction, color: 'var(--nt-faint)' },
    { tag: t.quote, color: 'var(--nt-muted)' },
  ]),
);
