/**
 * Global barcode-burst detector (spec 9.2.6).
 *
 * A USB scanner "types" its code much faster than a person (a few ms between
 * keys) and ends with Enter or Tab. When such a burst lands anywhere other
 * than the scan field of the Caixa screen, it must never be treated as typed
 * input: the text is removed from the focused field, the final Enter/Tab is
 * swallowed (so it cannot finalize a sale or press a button) and the current
 * handler is told about it.
 *
 * Broader than the spec on purpose: ANY burst is blocked, not only the ones
 * that look like a tier code, so no barcode can ever become "amount received".
 */

/** Keys closer together than this belong to a scanner burst. */
export const BURST_GAP_MS = 35;
/** The Enter/Tab suffix may lag a little behind the last character. */
export const BURST_END_GAP_MS = 60;
/** Shortest burst treated as a scan. People do not type 3 keys + Enter at < 35 ms each. */
export const MIN_BURST_LENGTH = 3;
/** Scanners set to CR+LF send Enter twice; the second one is swallowed for this long after a burst. */
export const BURST_SUFFIX_MS = 150;

export const SCAN_FIELD_ATTR = 'data-scan-field';

export type BlockedScanHandler = (text: string) => void;

type TextField = HTMLInputElement | HTMLTextAreaElement;

let chars = '';
let lastKeyAt = Number.NEGATIVE_INFINITY;
let currentKeyInBurst = false;
let swallowSuffixUntil = Number.NEGATIVE_INFINITY;
let snapshot: { field: TextField; value: string } | null = null;
const handlers: BlockedScanHandler[] = [];

function isTextField(element: Element | null): element is TextField {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
}

/** Sets the value of a (possibly React-controlled) field and lets React know. */
export function setNativeValue(field: TextField, value: string): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

function reset(): void {
  chars = '';
  snapshot = null;
}

function onKeyDown(event: KeyboardEvent): void {
  const now = performance.now();
  const gap = now - lastKeyAt;
  // This key continues a fast sequence that is already under way.
  currentKeyInBurst = chars !== '' && gap <= BURST_GAP_MS;

  if (event.key === 'Shift' || event.key === 'CapsLock') return; // scanners send Shift for capitals
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
    reset();
    return;
  }

  if (event.key.length === 1) {
    if (chars === '' || gap > BURST_GAP_MS) {
      // First key of a possible burst: remember the field as it is *before* this key.
      const active = document.activeElement;
      chars = '';
      snapshot = isTextField(active) ? { field: active, value: active.value } : null;
    }
    chars += event.key;
    lastKeyAt = now;
    return;
  }

  if (event.key === 'Enter' || event.key === 'Tab') {
    if (chars === '' && now <= swallowSuffixUntil) {
      // Second half of a CR+LF (or Enter+Tab) suffix: it must not confirm or finalize anything.
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const text = chars;
    const taken = snapshot;
    const isBurst = text.length >= MIN_BURST_LENGTH && gap <= BURST_END_GAP_MS;
    reset();
    if (!isBurst) return;
    swallowSuffixUntil = now + BURST_SUFFIX_MS;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.hasAttribute(SCAN_FIELD_ATTR)) return; // the normal path
    event.preventDefault();
    event.stopImmediatePropagation();
    if (taken && taken.field.isConnected) setNativeValue(taken.field, taken.value);
    handlers.at(-1)?.(text);
    return;
  }

  reset();
}

let installed = false;

/** Idempotent. Capture phase on window: runs before any other key handler. */
export function installScanGuard(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', onKeyDown, true);
}

/** The most recently registered handler receives blocked scans. Returns an unsubscribe function. */
export function onBlockedScan(handler: BlockedScanHandler): () => void {
  handlers.push(handler);
  return () => {
    const index = handlers.lastIndexOf(handler);
    if (index >= 0) handlers.splice(index, 1);
  };
}

/**
 * True when the key event being handled right now came too soon after the
 * previous key to be a person: single-key shortcuts must ignore it (the "1"
 * inside "BZ001" is not "choose Dinheiro").
 */
export function isPartOfBurst(): boolean {
  return currentKeyInBurst;
}

/** Test helper. */
export function resetScanGuardForTests(): void {
  reset();
  lastKeyAt = Number.NEGATIVE_INFINITY;
  currentKeyInBurst = false;
  swallowSuffixUntil = Number.NEGATIVE_INFINITY;
  handlers.length = 0;
}
