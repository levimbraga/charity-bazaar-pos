// The operator guide must fit on one printed A4 page (spec section 21).
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('the operator guide prints on a single A4 page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ajuda e atalhos' }).click();
  await page.getByRole('link', { name: 'Guia do operador' }).click();
  await expect(page.getByRole('heading', { name: 'Guia do operador', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: '7. Fazer o backup' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Imprimir o guia' })).toBeVisible();

  const pdf = await page.pdf({ preferCSSPageSize: true });
  writeFileSync('../../docs/guia-do-operador.pdf', pdf);
  const text = pdf.toString('latin1');
  expect((text.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
  // A4 in PDF points (595 x 842), give or take rounding.
  const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
  expect(Number(box?.[1])).toBeCloseTo(595, -1);
  expect(Number(box?.[2])).toBeCloseTo(842, -1);
});
