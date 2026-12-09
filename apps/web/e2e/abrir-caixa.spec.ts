// Opening the day is the one step the three computers do together, at the start
// of the bazaar. One day must come out of it, and nobody may be stopped by it.
import type { Browser } from '@playwright/test';
import { expect, server, test, type Page } from './fixtures';
import { pair, waitForSync } from './helpers';

const PEOPLE = ['Maria', 'João', 'Ana'];

/** The internet of a real bazaar: every answer takes 0.2 to 0.9 s. */
async function slowInternet(page: Page): Promise<void> {
  await page.route('**/api/sync/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 700));
    // The page may have been closed meanwhile, at the end of the test.
    await route.continue().catch(() => undefined);
  });
}

/** Three paired computers with the opening form filled in, and nobody has clicked yet. */
async function threeReadyToOpen(browser: Browser, internet?: typeof slowInternet): Promise<Page[]> {
  const pages: Page[] = [];
  for (const index of PEOPLE.keys()) {
    const page = await (await browser.newContext()).newPage();
    await pair(page, `Caixa ${index + 1}`);
    await internet?.(page);
    pages.push(page);
  }
  await Promise.all(
    pages.map(async (page, index) => {
      await page.getByRole('link', { name: 'Abrir caixa' }).click();
      await page.getByLabel('Seu nome').fill(PEOPLE[index]!);
      await page.getByLabel(/fundo de troco/).fill(String(50 + index * 10));
    }),
  );
  return pages;
}

/** The server answers the whole time: nobody may be told there is no internet. */
async function openWithoutBeingStopped(page: Page): Promise<void> {
  // "Entrar no caixa" when the day of another computer arrived before the click.
  await page.getByRole('button', { name: /^(Abrir|Entrar no) caixa$/ }).click();
  const selling = page.getByPlaceholder('Leia a etiqueta ou digite o código');
  const stopped = page.getByLabel(/^Hoje é mesmo/);
  await expect(selling.or(stopped)).toBeVisible({ timeout: 15_000 });
  await expect(stopped).toBeHidden();
  await expect(selling).toBeFocused();
}

/** The first opening is the day's; the others joined it or are kept as a difference to check. */
async function expectOneDay(pages: Page[]): Promise<void> {
  for (const page of pages) await waitForSync(page);
  const { days } = await server().admin<{ days: { openedBy: string }[] }>('GET', '/backup');
  expect(days).toHaveLength(1);
  expect(PEOPLE).toContain(days[0]!.openedBy);
  for (const page of pages) await page.context().close();
}

test('three computers open the day at the same moment: one day, and nobody is stopped', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const pages = await threeReadyToOpen(browser);
  await Promise.all(pages.map(openWithoutBeingStopped));
  await expectOneDay(pages);
});

// The click used to fall in the middle of a sync round, and the page took the
// round that came next for "no internet" (notes/decisions.md, F2-M12).
test('with slow internet, each one clicks when they like: still one day, nobody is stopped', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const pages = await threeReadyToOpen(browser, slowInternet);
  await Promise.all(
    pages.map(async (page) => {
      await page.waitForTimeout(Math.random() * 3000);
      await openWithoutBeingStopped(page);
    }),
  );
  await expectOneDay(pages);
});
