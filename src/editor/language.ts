// The Markdown dialect notes are parsed with: GFM (task lists, strikethrough,
// tables, bare URLs) minus the CommonMark rules that make no sense in a
// notepad, where indentation is nesting rather than code, a line of dashes is
// a divider, and there is no HTML. Built on @lezer/markdown directly, which
// keeps the HTML, CSS and JavaScript parsers of @codemirror/lang-markdown out
// of the bundle.

import { Language, LanguageSupport, defineLanguageFacet, languageDataProp } from '@codemirror/language';
import { GFM, parser } from '@lezer/markdown';

const data = defineLanguageFacet();

const noteParser = parser.configure([
  GFM,
  { remove: ['IndentedCode', 'SetextHeading', 'HTMLBlock', 'HTMLTag'] },
  { props: [languageDataProp.add({ Document: data })] },
]);

export const noteLanguage = new Language(data, noteParser, [], 'markdown');

export function noteMarkdown(): LanguageSupport {
  return new LanguageSupport(noteLanguage);
}
