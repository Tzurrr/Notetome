import { modKey } from './platform';

/** The first note a new user sees; it doubles as the tutorial. */
export function welcomeNote(): string {
  const mod = modKey();
  return `# Welcome to Notetome

A notepad that thinks ahead. Everything you type is saved as you go.

## Lists that start themselves
End a line with a colon and press Enter:

Shopping:
- [ ] Milk
- [x] Eggs
- [ ] Coffee

Steps to make coffee:
1. Boil water
2. Grind the beans
3. Pour slowly

Ideas:
- Notes that learn how you like your lists
- Hebrew and English side by side

צריך לקנות:
- [ ] חלב
- [ ] לחם טרי

## Changing your mind
- Tab on a brand-new item switches ☐ → 1. → •
- Type 1. or - or [] on an empty item to change it
- ${mod}+Shift+7 / 8 / 9 makes a list numbered / bullets / checklist
- ${mod}+Enter checks a box (or turns a line into one)
- Esc or Backspace turns a suggestion back into plain text

## Getting around
- ${mod}+K searches your notes or creates a new one
- Alt+↑ / Alt+↓ moves lines
- Type / at the start of a line for commands
- Paste a few lines onto a list item and each becomes an item
- ${mod}+/ shows every shortcut
`;
}
