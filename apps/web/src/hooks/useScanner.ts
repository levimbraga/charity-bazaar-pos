import { useCallback, useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { normalizeScan } from '@charity-bazaar-pos/domain/barcode';
import { onBlockedScan } from '../lib/scanGuard';

export interface UseScannerOptions {
  /** False while a modal is open: the field stops grabbing focus and scans are refused. */
  active: boolean;
  /** A code was read (or typed + Enter) in the scan field. Already normalized, never empty. */
  onScan: (code: string) => void;
  /** A scanner burst arrived while a modal was open; nothing was typed anywhere. */
  onRefusedScan: (text: string) => void;
}

/**
 * The scan field of the Caixa screen (spec 9.2). A USB scanner is just a fast
 * keyboard: it types the code into whatever has focus and presses Enter (or
 * Tab). So the field is kept focused: on load, after any click on the screen,
 * when a modal closes and when the window regains focus.
 * Returns the keydown handler for the field.
 */
export function useScanner(
  inputRef: RefObject<HTMLInputElement | null>,
  { active, onScan, onRefusedScan }: UseScannerOptions,
): (event: KeyboardEvent<HTMLInputElement>) => void {
  const latest = useRef({ active, onScan, onRefusedScan });
  useEffect(() => {
    latest.current = { active, onScan, onRefusedScan };
  });

  const focus = useCallback(() => {
    const input = inputRef.current;
    if (input && document.activeElement !== input) input.focus({ preventScroll: true });
  }, [inputRef]);

  useEffect(() => {
    if (!active) return;
    focus();
    const refocusSoon = () => setTimeout(() => latest.current.active && focus(), 0);
    window.addEventListener('focus', focus);
    document.addEventListener('pointerup', refocusSoon);
    return () => {
      window.removeEventListener('focus', focus);
      document.removeEventListener('pointerup', refocusSoon);
    };
  }, [active, focus]);

  // Bursts that land outside the scan field (see lib/scanGuard).
  useEffect(
    () =>
      onBlockedScan((text) => {
        const current = latest.current;
        if (!current.active) {
          current.onRefusedScan(text);
          return;
        }
        // No modal open, the focus was just somewhere else (e.g. on a button): it is a normal scan.
        const code = normalizeScan(text);
        if (code !== '') current.onScan(code);
        focus();
      }),
    [focus],
  );

  return useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    // Some scanners send Tab as the suffix. With an empty field Tab keeps its normal meaning.
    if (event.key !== 'Enter' && !(event.key === 'Tab' && input.value !== '')) return;
    event.preventDefault();
    const code = normalizeScan(input.value);
    input.value = '';
    if (code !== '') latest.current.onScan(code);
  }, []);
}
