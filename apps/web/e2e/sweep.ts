// Cheap accessibility sweep of one screen: each control has a name a screen
// reader can say, and is big enough for a finger or a hurried mouse.
import type { Page } from '@playwright/test';

/** The cash register is used with a mouse and a keyboard. */
export const MIN_TARGET_PX = 40;
/** The panel is used with a finger on a phone. */
export const MIN_TOUCH_TARGET_PX = 44;

export interface Problem {
  screen: string;
  what: string;
}

/** Controls with no accessible name, and click targets smaller than `min` px. */
export async function sweep(page: Page, screen: string, min = MIN_TARGET_PX): Promise<Problem[]> {
  const snapshot = await page.locator('body').ariaSnapshot();
  const unnamed = snapshot
    .split('\n')
    .map((line) => line.trim())
    .filter((line) =>
      /^- (button|link|textbox|checkbox|radio|combobox|spinbutton|dialog|img)\b(?! ")/.test(line),
    )
    .map((line) => ({ screen, what: `no accessible name: ${line}` }));

  const small = await page.evaluate((minPx) => {
    const found: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      'button, a[href], input:not([type=hidden]), select, textarea, [role=button]',
    );
    for (const element of controls) {
      if (element.closest('[inert]')) continue;
      // Checkboxes, radios and visually hidden inputs are clicked through their label.
      const target =
        element instanceof HTMLInputElement &&
        (element.type === 'checkbox' || element.type === 'radio' || element.type === 'file')
          ? (element.closest('label') ?? element)
          : element;
      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.height < minPx || box.width < minPx) {
        found.push(
          `${Math.round(box.width)}x${Math.round(box.height)} ${element.tagName.toLowerCase()} "${(
            element.getAttribute('aria-label') ??
            element.textContent ??
            ''
          )
            .trim()
            .slice(0, 40)}"`,
        );
      }
    }
    return found;
  }, min);

  return [...unnamed, ...small.map((what) => ({ screen, what: `small target: ${what}` }))];
}
