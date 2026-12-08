import { useSyncExternalStore } from 'react';

// How many modals are open right now. The Caixa screen uses it to stop
// refocusing the scan field and to pause its shortcuts.
let count = 0;
const open: symbol[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Registers an open modal and returns its token (see isTopModal). */
export function pushModal(): symbol {
  const token = Symbol('modal');
  open.push(token);
  count = open.length;
  emit();
  return token;
}

export function popModal(token: symbol): void {
  const index = open.lastIndexOf(token);
  if (index >= 0) open.splice(index, 1);
  count = open.length;
  emit();
}

/** True for the modal on top of the others: the only one that reacts to the keyboard. */
export const isTopModal = (token: symbol) => open.at(-1) === token;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const isAnyModalOpen = () => count > 0;

export function useAnyModalOpen(): boolean {
  return useSyncExternalStore(subscribe, isAnyModalOpen, () => false);
}
