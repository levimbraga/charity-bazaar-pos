import { useSyncExternalStore } from 'react';

// How many modals are open right now. The Caixa screen uses it to stop
// refocusing the scan field and to pause its shortcuts.
let count = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function pushModal(): void {
  count++;
  emit();
}

export function popModal(): void {
  count = Math.max(0, count - 1);
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const isAnyModalOpen = () => count > 0;

export function useAnyModalOpen(): boolean {
  return useSyncExternalStore(subscribe, isAnyModalOpen, () => false);
}
