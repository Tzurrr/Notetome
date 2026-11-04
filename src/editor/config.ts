import { Facet } from '@codemirror/state';
import type { ColonMode, Learned } from './classify';

/** Remembers how the user corrected list suggestions, keyed by normalized title. */
export interface LearnStore {
  get(title: string): Learned | undefined;
  set(title: string, value: Learned): void;
}

/**
 * Live settings read by the smart behaviors. The app passes an object whose
 * properties are getters, so a settings change applies without reconfiguring.
 */
export interface SmartConfig {
  readonly colonMode: ColonMode;
  readonly typography: boolean;
  readonly learn: LearnStore;
  /** Opens a link the user Ctrl/Cmd-clicked. */
  openLink(url: string): void;
}

export const defaultSmartConfig: SmartConfig = {
  colonMode: 'smart',
  typography: true,
  learn: { get: () => undefined, set: () => {} },
  openLink: url => void window.open(url, '_blank', 'noopener'),
};

export const smartConfig = Facet.define<SmartConfig, SmartConfig>({
  combine: values => values[0] ?? defaultSmartConfig,
});
