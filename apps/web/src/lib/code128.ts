import JsBarcode from 'jsbarcode';

/**
 * Code 128 pattern of `text` as a string of modules: '1' = bar, '0' = space.
 * JsBarcode is used only as the encoder (its "object" target): its own SVG
 * renderer writes inline `style` attributes, which our CSP forbids, and it
 * sizes bars in pixels — the labels need exact millimetres.
 */
export function encodeCode128(text: string): string {
  if (!/^[\x20-\x7e]+$/.test(text)) throw new Error(`Cannot encode "${text}" as Code 128`);
  const target: { encodings?: { data: string }[] } = {};
  JsBarcode(target, text, { format: 'CODE128' });
  const data = (target.encodings ?? []).map((encoding) => encoding.data).join('');
  if (!/^1[01]*1$/.test(data)) throw new Error(`Cannot encode "${text}" as Code 128`);
  return data;
}

export interface BarRun {
  /** First module of the bar (0-based). */
  start: number;
  /** Width in modules. */
  width: number;
}

/** Consecutive '1' modules merged into bars, so each bar is one crisp rectangle. */
export function barRuns(modules: string): BarRun[] {
  const runs: BarRun[] = [];
  let start = -1;
  for (let index = 0; index <= modules.length; index++) {
    const isBar = modules[index] === '1';
    if (isBar && start < 0) start = index;
    if (!isBar && start >= 0) {
      runs.push({ start, width: index - start });
      start = -1;
    }
  }
  return runs;
}
