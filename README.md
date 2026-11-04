# Notetome

A notepad that thinks ahead. End a line with a colon, press Enter, and a list
starts by itself: a checklist for “Shopping:”, numbers for “Steps:”, bullets
for “Ideas:”. Anything it guesses can be changed or undone with one key.

**Use it in the browser:** https://tzurrr.github.io/Notetome/ (installable, works offline)
**Desktop app:** see [Releases](https://github.com/Tzurrr/Notetome/releases)

## What it does

- **Lists that start themselves.** A line ending in `:` becomes a list header.
  Clear titles get a list right away; others get a faint suggestion that Tab
  accepts. Hebrew titles work too (“צריך לקנות:”).
- **Easy to change your mind.** On a new item, Tab cycles ☐ → 1. → •, the chip
  at the end of the line can be clicked, Esc or Backspace turns it back into
  text, and Ctrl+Z undoes just the list. Typing `1.`, `-` or `[]` on an empty
  item switches it too. Choices are remembered per title.
- **List editing that stays out of the way.** Enter continues a list,
  numbers renumber themselves, Tab / Shift+Tab nest, Ctrl+Enter checks a box,
  Ctrl+Shift+7 / 8 / 9 switch a whole list.
- **Pasting lists.** Bullets and boxes copied from other apps become real lists;
  several lines pasted on a list item become items.
- **Hebrew and English side by side.** Every line takes its own direction.
- **Light formatting.** `/` opens commands (headings, date, divider…),
  Ctrl+B / Ctrl+I for bold and italic, and Markdown marks hide until the caret
  is on them.

## Where notes live

- **Website:** in your browser's storage on that device. Settings → Export all
  makes a zip backup.
- **Desktop:** plain Markdown files in `Documents/Notetome` (changeable in
  Settings), named after their titles. Any `.md` or `.txt` file can also be
  opened and edited in place.

## Development

```bash
npm install
npm run dev        # website at http://localhost:5173
npm test           # unit tests
npm run typecheck
npm run tauri dev  # desktop app (needs Rust and the Tauri prerequisites)
```

Pushing to `main` deploys the website to GitHub Pages. Pushing a `v*` tag
builds the desktop installers into a draft release.
