import { h } from './dom';

interface ToastOptions {
  action?: { label: string; run: () => void };
  /** Milliseconds; 0 keeps it until dismissed. */
  timeout?: number;
}

let host: HTMLElement | null = null;

export function toast(message: string, { action, timeout = 3200 }: ToastOptions = {}): () => void {
  host ??= document.body.appendChild(h('div', { class: 'toasts', 'aria-live': 'polite' }));
  const el = h('div', { class: 'toast', role: 'status' }, h('span', null, message));
  const dismiss = () => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 180);
  };
  if (action) {
    el.append(
      h('button', {
        class: 'toast-action',
        onclick: () => {
          action.run();
          dismiss();
        },
      }, action.label),
    );
  }
  host.append(el);
  if (timeout) setTimeout(dismiss, timeout);
  return dismiss;
}
