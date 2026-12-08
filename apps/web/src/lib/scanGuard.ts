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
 * And a bazaar label is blocked even when it arrives slowly (see SLOW_SCAN_GAP_MS).
 */

/** Keys closer together than this belong to a scanner burst. */
export const BURST_GAP_MS = 35;
/** The Enter/Tab suffix may lag a little behind the last character. */
export const BURST_END_GAP_MS = 60;
/** Shortest burst treated as a scan. People do not type 3 keys + Enter at < 35 ms each. */
export const MIN_BURST_LENGTH = 3;
/** Scanners set to CR+LF send Enter twice; the second one is swallowed for this long after a burst. */
export const BURST_SUFFIX_MS = 150;
/**
 * Slow scanners (an inter-character delay of 40-50 ms is a common setting) do
 * not look like a burst. Their keys are judged by content instead: a bazaar
 * label (BZ + 3 digits) followed by Enter/Tab is a scan at any speed up to this
 * gap, because nobody types that into an amount or a description.
 */
export const SLOW_SCAN_GAP_MS = 300;
const LABEL_CODE = /^BZ\d{3}$/i;
const LABEL_CODE_LENGTH = 5;
/** "B", "BZ", "BZ0", "BZ00": what comes before the last digit of a label. */
const LABEL_CODE_START = /BZ\d{0,2}$/i;

export const SCAN_FIELD_ATTR = 'data-scan-field';

export type BlockedScanHandler = (text: string) => void;

type TextField = HTMLInputElement | HTMLTextAreaElement;

let chars = '';
let lastKeyAt = Number.NEGATIVE_INFINITY;
let currentKeyInBurst = false;
let swallowSuffixUntil = Number.NEGATIVE_INFINITY;
let snapshot: { field: TextField; value: string } | null = null;
/** The last few characters typed, each with the focused field as it was before the key. */
interface RecentKey {
  key: string;
  at: number;
  before: { field: TextField; value: string } | null;
}
let recent: RecentKey[] = [];
let currentKeyInLabel = false;
const handlers: BlockedScanHandler[] = [];
let fallbackHandler: BlockedScanHandler | null = null;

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

/**
 * When the key was pressed. The event's own time stamp is taken by the browser
 * when the key arrives, so a busy page (slow computer) does not stretch the
 * gaps the way reading the clock inside the handler would.
 */
function keyTime(event: KeyboardEvent): number {
  return event.timeStamp > 0 ? event.timeStamp : performance.now();
}

/** The label that the last keys spell, if they came one right after the other. */
function slowLabelScan(now: number): RecentKey[] | null {
  const keys = recent.slice(-LABEL_CODE_LENGTH);
  const last = keys.at(-1);
  if (keys.length < LABEL_CODE_LENGTH || !last || now - last.at > SLOW_SCAN_GAP_MS) return null;
  if (!LABEL_CODE.test(keys.map((entry) => entry.key).join(''))) return null;
  for (let index = 1; index < keys.length; index++) {
    const previous = keys[index - 1];
    const current = keys[index];
    if (!previous || !current || current.at - previous.at > SLOW_SCAN_GAP_MS) return null;
  }
  return keys;
}

function onKeyDown(event: KeyboardEvent): void {
  const now = keyTime(event);
  const gap = now - lastKeyAt;
  // This key continues a fast sequence that is already under way.
  currentKeyInBurst = chars !== '' && gap <= BURST_GAP_MS;
  currentKeyInLabel = false;
  // Only an Enter/Tab that comes straight behind the scan is the reader's second suffix key.
  if (event.key !== 'Enter' && event.key !== 'Tab') swallowSuffixUntil = Number.NEGATIVE_INFINITY;

  if (event.key === 'Shift' || event.key === 'CapsLock') return; // scanners send Shift for capitals
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
    reset();
    recent = [];
    return;
  }

  if (event.key.length === 1) {
    const active = document.activeElement;
    const before = isTextField(active) ? { field: active, value: active.value } : null;
    if (chars === '' || gap > BURST_GAP_MS) {
      // First key of a possible burst: remember the field as it is *before* this key.
      chars = '';
      snapshot = before;
    }
    chars += event.key;
    lastKeyAt = now;

    const previous = recent.at(-1);
    if (previous && now - previous.at > SLOW_SCAN_GAP_MS) recent = [];
    // A digit right behind "BZ" belongs to a label, however slowly it came.
    currentKeyInLabel =
      event.key >= '0' &&
      event.key <= '9' &&
      LABEL_CODE_START.test(recent.map((entry) => entry.key).join('')) &&
      recent.length >= 2;
    recent = [...recent.slice(-(LABEL_CODE_LENGTH - 1)), { key: event.key, at: now, before }];
    return;
  }

  if (event.key === 'Enter' || event.key === 'Tab') {
    if (chars === '' && now <= swallowSuffixUntil) {
      // Second half of a CR+LF (or Enter+Tab) suffix: it must not confirm or finalize anything.
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    let text = chars;
    let taken = snapshot;
    let isScan = text.length >= MIN_BURST_LENGTH && gap <= BURST_END_GAP_MS;
    if (!isScan) {
      const label = slowLabelScan(now);
      if (label) {
        isScan = true;
        text = label.map((entry) => entry.key).join('');
        taken = label[0]?.before ?? null;
      }
    }
    reset();
    recent = [];
    if (!isScan) return;
    swallowSuffixUntil = now + BURST_SUFFIX_MS;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.hasAttribute(SCAN_FIELD_ATTR)) return; // the normal path
    event.preventDefault();
    event.stopImmediatePropagation();
    if (taken && taken.field.isConnected) setNativeValue(taken.field, taken.value);
    (handlers.at(-1) ?? fallbackHandler)?.(text);
    return;
  }

  reset();
  recent = [];
}

let installed = false;

/** Idempotent. Capture phase on window: runs before any other key handler. */
export function installScanGuard(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', onKeyDown, true);
  // A click or a tap between the scan and an Enter means a person is acting.
  window.addEventListener(
    'pointerdown',
    () => {
      swallowSuffixUntil = Number.NEGATIVE_INFINITY;
    },
    true,
  );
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
 * Receives blocked scans while no screen is listening (any screen other than
 * the Caixa), so the person is told why nothing happened.
 */
export function setFallbackScanHandler(handler: BlockedScanHandler | null): void {
  fallbackHandler = handler;
}

/**
 * True when the key event being handled right now came too soon after the
 * previous key to be a person, or is a digit right behind "BZ": single-key
 * shortcuts must ignore it (the "1" inside "BZ001" is not "choose Dinheiro").
 */
export function isPartOfBurst(): boolean {
  return currentKeyInBurst || currentKeyInLabel;
}

/** Test helper. */
export function resetScanGuardForTests(): void {
  reset();
  lastKeyAt = Number.NEGATIVE_INFINITY;
  currentKeyInBurst = false;
  currentKeyInLabel = false;
  recent = [];
  swallowSuffixUntil = Number.NEGATIVE_INFINITY;
  handlers.length = 0;
  fallbackHandler = null;
}
