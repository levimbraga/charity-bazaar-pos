import { expect, type Page } from '@playwright/test';
import { server } from './fixtures';

/** What a USB scanner does: types the code very fast and presses Enter. */
export async function scan(page: Page, code: string): Promise<void> {
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
}

export async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
}

/** E2E_CPU=4: the whole test on a processor 4 times slower. */
async function slowDown(page: Page): Promise<void> {
  const rate = Number(process.env.E2E_CPU ?? 1);
  if (rate <= 1) return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
}

const scanField = (page: Page) => page.getByPlaceholder('Leia a etiqueta ou digite o código');

/** Links this browser to the bazaar with a fresh code, as the person in charge would hand out. */
export async function pair(page: Page, name = 'Caixa 1', givenCode?: string): Promise<void> {
  const code = givenCode ?? (await server().pairingCode());
  await slowDown(page);
  await page.goto('/');
  await page.getByLabel('Código de 6 números').fill(code);
  await page.getByLabel('Nome deste computador').fill(name);
  await page.getByRole('button', { name: 'Ligar este computador' }).click();
  await expect(page.getByRole('link', { name: 'Vender' })).toBeVisible();
  // The first synchronisation brings the price tiers.
  await waitForSync(page);
}

/** Waits until this terminal has nothing left to send and the last round worked. */
export async function waitForSync(page: Page): Promise<void> {
  await expect(page.getByTestId('sync-indicator')).toHaveAttribute('data-sync', 'ok', {
    timeout: 30_000,
  });
}

/** Pairs the computer (if needed) and opens today's cash day. */
export async function openRegister(page: Page, operator = 'Maria', float = '50'): Promise<void> {
  await page.goto('/');
  await expect(
    page.getByRole('link', { name: 'Vender' }).or(page.getByLabel('Código de 6 números')),
  ).toBeVisible();
  if (await page.getByLabel('Código de 6 números').isVisible()) await pair(page);
  await page.getByRole('link', { name: 'Abrir caixa' }).click();
  await page.getByLabel('Seu nome').fill(operator);
  await page.getByLabel(/fundo de troco/).fill(float);
  await page.getByRole('button', { name: 'Abrir caixa' }).click();
  await expect(scanField(page)).toBeFocused();
}

/** On a paired computer whose day was opened elsewhere: only the name is asked. */
export async function joinRegister(page: Page, operator: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Entrar no caixa' }).click();
  await page.getByLabel('Seu nome').fill(operator);
  await page.getByRole('button', { name: 'Entrar no caixa' }).click();
  await expect(scanField(page)).toBeFocused();
}

/** Goes back to the sale screen and waits until it is ready to read labels. */
export async function goToSale(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Vender' }).click();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();
}

export const total = (page: Page) => page.locator('footer').filter({ hasText: 'TOTAL' });

/** "R$ 37,00" with the non-breaking space Intl puts after the symbol. */
export const brl = (text: string) => new RegExp(text.replaceAll('R$ ', 'R\\$\\s'));

/**
 * Waits until the draft cart on disk has this many payments. The screen updates
 * a few milliseconds before IndexedDB commits; a person can never reload that
 * fast, but Playwright can.
 */
export async function waitForDraftPayments(page: Page, count: number): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open('caixa-bazar');
            open.onsuccess = () => {
              const request = open.result
                .transaction('draftCart')
                .objectStore('draftCart')
                .get('current');
              request.onsuccess = () => {
                const draft = request.result as { cart: { payments: unknown[] } } | undefined;
                open.result.close();
                resolve(draft ? draft.cart.payments.length : -1);
              };
            };
          }),
      ),
    )
    .toBe(count);
}

/** Sells the given labels and pays everything with one method (cash: exact amount). */
export async function quickSale(
  page: Page,
  codes: string[],
  method: 'Dinheiro' | 'Débito' | 'Crédito' | 'Pix',
  cashReceived?: string,
): Promise<void> {
  for (const code of codes) await scan(page, code);
  await expect(page.getByText(new RegExp(`^${codes.length} peças?$`))).toBeVisible();
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: new RegExp(`^${method}`) }).click();
  if (method === 'Dinheiro') {
    await payment.getByLabel('Dinheiro — valor recebido').fill(cashReceived ?? '0');
    if (cashReceived === undefined) {
      await payment
        .getByRole('group', { name: 'Valores rápidos' })
        .getByRole('button')
        .first()
        .click();
    }
  }
  await payment.getByRole('button', { name: /FINALIZAR/ }).click();
  await expect(page.getByText(/Venda [A-Z]+-\d+ registrada/)).toBeVisible();
  await expect(payment).toBeHidden();
}

export interface ClosingInput {
  /** What is counted in the drawer. */
  cash: string;
  /** Totals read on the card machine(s); none = not checked. */
  machines?: string[];
  pix?: string;
  /** The computers that must be up to date before going on. */
  terminals?: string[];
  /** Computers with no contact since the day was opened, that a person says were not used. */
  notUsed?: string[];
}

/** Walks "Fechar o dia" up to the last step (the check), without closing. */
export async function closingToReview(page: Page, input: ClosingInput): Promise<void> {
  await page.getByRole('link', { name: 'Fechar o dia' }).click();
  const status = page.getByTestId('terminal-status');
  for (const terminal of input.terminals ?? ['Caixa 1 (A)'])
    await expect(status).toContainText(`${terminal}: em dia`, { timeout: 30_000 });
  if (input.notUsed?.length) {
    // One box for all of them: "Ninguém vendeu em A e B hoje."
    const box = page.getByRole('checkbox', { name: /^Ninguém vendeu em .+ hoje\.$/ });
    for (const name of input.notUsed)
      await expect(box).toHaveAccessibleName(
        new RegExp(` ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ ,]`),
      );
    await box.check();
  }
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill(input.cash);
  await page.getByRole('button', { name: 'Continuar' }).click();
  for (const [index, machineTotal] of (input.machines ?? []).entries()) {
    if (index > 0) await page.getByRole('button', { name: '+ outra maquininha' }).click();
    await page
      .getByLabel(
        index === 0
          ? 'Total de cartão na maquininha'
          : `Total de cartão na maquininha ${index + 1}`,
        { exact: true },
      )
      .fill(machineTotal);
  }
  if (input.pix !== undefined) await page.getByLabel(/Total de Pix conferido/).fill(input.pix);
  await page.getByRole('button', { name: 'Conferir' }).click();
  await expect(page.getByTestId('cash-difference')).toBeVisible({ timeout: 15_000 });
}

/** The last click of the closing, from the check step to the summary of the day. */
export async function confirmClosing(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Fechar o dia' }).click();
  await page
    .getByRole('dialog', { name: 'Fechar o dia?' })
    .getByRole('button', { name: 'Fechar o dia' })
    .click();
  await expect(page.getByRole('heading', { name: /^Resumo do dia/, level: 1 })).toBeVisible();
}

/** As if what waits to be sent had been recorded this long ago. Reload the page to see it. */
export async function ageOutbox(page: Page, minutes: number): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('caixa-bazar');
        open.onerror = () => reject(new Error('no database'));
        open.onsuccess = () => {
          const transaction = open.result.transaction('outbox', 'readwrite');
          const cursor = transaction.objectStore('outbox').openCursor();
          cursor.onsuccess = () => {
            const at = cursor.result;
            if (!at) return;
            const entry = at.value as { createdAt: string };
            at.update({
              ...entry,
              createdAt: new Date(Date.parse(entry.createdAt) - ms).toISOString(),
            });
            at.continue();
          };
          transaction.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    minutes * 60_000,
  );
}
