import { setNativeValue } from './scanGuard';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Development helper: reproduces what a USB scanner does — a fast burst of key
 * events on the focused element, ending with Enter — so the real code path
 * (scan field, burst guard, shortcuts) is exercised instead of a direct call.
 */
export async function simulateScan(
  code: string,
  gapMs = 4,
  suffix: readonly string[] = ['Enter'],
): Promise<void> {
  for (const key of [...code, ...suffix]) {
    const target = document.activeElement ?? document.body;
    const notCancelled = target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
    // Synthetic key events do not insert text; do what the browser would have done.
    if (
      notCancelled &&
      key.length === 1 &&
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
    ) {
      setNativeValue(target, target.value + key);
    }
    target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
    await wait(gapMs);
  }
}
