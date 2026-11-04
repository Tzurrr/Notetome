import { defaultKeymap, history, historyKeymap, toggleBlockComment, toggleComment } from '@codemirror/commands';
import { EditorState, type Extension, Prec } from '@codemirror/state';
import { search, searchKeymap } from '@codemirror/search';
import { EditorView, drawSelection, dropCursor, keymap, placeholder } from '@codemirror/view';
import { bidi } from './bidi';
import { listFilters, markerRetype, smartKeymap } from './commands';
import { type SmartConfig, smartConfig } from './config';
import { inlineMarks, toggleMark } from './inline';
import { noteMarkdown } from './language';
import { livePreview, previewHandlers } from './livePreview';
import { listPasteHandler, pasteNormalizer } from './paste';
import { slashCommands } from './slash';
import { suggestions } from './suggest';
import { editorTheme, noteHighlight } from './theme';
import { typography } from './typography';

export type { SmartConfig, LearnStore } from './config';

const unwanted = new Set<unknown>([toggleComment, toggleBlockComment]);

export interface NoteEditorOptions {
  config: SmartConfig;
  placeholder?: string;
  /** Extra extensions (e.g. compartments the app reconfigures). */
  extra?: Extension[];
}

/** Everything a note's EditorState needs; build once and share across notes. */
export function noteExtensions(options: NoteEditorOptions): Extension[] {
  return [
    history(),
    drawSelection(),
    dropCursor(),
    EditorView.lineWrapping,
    EditorState.allowMultipleSelections.of(true),
    noteMarkdown(),
    noteHighlight,
    placeholder(options.placeholder ?? 'Start typing…'),
    search({ top: true }),
    smartConfig.of(options.config),
    suggestions(),
    typography(),
    EditorView.inputHandler.of(markerRetype),
    listFilters,
    pasteNormalizer,
    listPasteHandler,
    slashCommands,
    livePreview,
    inlineMarks,
    previewHandlers,
    bidi,
    Prec.high(
      keymap.of([
        ...smartKeymap,
        { key: 'Mod-b', run: toggleMark('*', 2) },
        { key: 'Mod-i', run: toggleMark('*', 1) },
      ]),
    ),
    keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap.filter(b => !b.run || !unwanted.has(b.run))]),
    editorTheme,
    options.extra ?? [],
  ];
}
