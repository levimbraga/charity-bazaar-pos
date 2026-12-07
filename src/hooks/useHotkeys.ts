import { useEffect, useRef } from 'react';
import { BURST_GAP_MS, isPartOfBurst } from '../lib/scanGuard';

export type HotkeyMap = Record<string, (event: KeyboardEvent) => void>;

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return (
    target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type)
  );
}

/** How long a single-character shortcut waits to be sure no scanner burst follows it. */
export const HOTKEY_DELAY_MS = BURST_GAP_MS + 10;

/**
 * Global keyboard shortcuts. Keys are `KeyboardEvent.key` values ('F4', '?', '1').
 * Function keys fire at once. Single-character shortcuts never fire while the
 * focus is in a text field, and they wait a few milliseconds: if another key
 * arrives right behind, it was a barcode ("2000…" must not choose Débito).
 */
export function useHotkeys(map: HotkeyMap, enabled = true): void {
  const mapRef = useRef(map);
  useEffect(() => {
    mapRef.current = map;
  });

  useEffect(() => {
    if (!enabled) return;
    let pending: number | undefined;
    // Capture phase: sees every key, even the ones the scan guard swallows later.
    function cancelPending() {
      clearTimeout(pending);
      pending = undefined;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const handler = mapRef.current[event.key];
      if (!handler) return;
      if (event.key.length > 1) {
        event.preventDefault();
        handler(event);
        return;
      }
      if (isTextEntry(event.target) || isPartOfBurst()) return;
      event.preventDefault();
      pending = window.setTimeout(() => {
        pending = undefined;
        handler(event);
      }, HOTKEY_DELAY_MS);
    }
    window.addEventListener('keydown', cancelPending, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelPending();
      window.removeEventListener('keydown', cancelPending, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled]);
}
