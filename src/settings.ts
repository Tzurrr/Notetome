import type { ColonMode } from './editor/classify';

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  font: 'sans' | 'serif' | 'mono';
  fontSize: number;
  width: 'narrow' | 'medium' | 'wide' | 'full';
  colonMode: ColonMode;
  typography: boolean;
  spellcheck: boolean;
  sidebar: boolean;
  /** Desktop only: where notes live. */
  notesFolder: string | null;
}

const DEFAULTS: Settings = {
  theme: 'system',
  font: 'sans',
  fontSize: 17,
  width: 'medium',
  colonMode: 'smart',
  typography: true,
  spellcheck: false,
  sidebar: true,
  notesFolder: null,
};

const KEY = 'notetome:settings';

export const WIDTHS: Record<Settings['width'], string> = {
  narrow: '620px',
  medium: '720px',
  wide: '900px',
  full: '100%',
};

type Listener = (settings: Settings, changed: (keyof Settings)[]) => void;

function readStored(): Partial<Settings> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
  } catch {
    return {};
  }
}

class SettingsStore {
  private value: Settings = { ...DEFAULTS, ...readStored() };
  private listeners = new Set<Listener>();

  get current(): Readonly<Settings> {
    return this.value;
  }

  get<K extends keyof Settings>(key: K): Settings[K] {
    return this.value[key];
  }

  set(patch: Partial<Settings>) {
    const changed = (Object.keys(patch) as (keyof Settings)[]).filter(k => patch[k] !== this.value[k]);
    if (!changed.length) return;
    this.value = { ...this.value, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      // Storage can be unavailable (private mode); settings then last for the session.
    }
    for (const listener of this.listeners) listener(this.value, changed);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const settings = new SettingsStore();

/** Pushes appearance settings into CSS variables and <html> attributes. */
export function applyAppearance(s: Settings = settings.current) {
  const root = document.documentElement;
  if (s.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = s.theme;
  root.dataset.font = s.font;
  root.style.setProperty('--nt-font-size', `${s.fontSize}px`);
  root.style.setProperty('--nt-width', WIDTHS[s.width]);
  const dark = s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = dark ? '#17181b' : '#fbfaf7';
  }
}
