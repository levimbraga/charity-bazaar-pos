import { beforeEach, describe, expect, it } from 'vitest';
import { addTier, addCustom, emptyCart } from '@caixa/domain/cart';
import { CSV_BOM } from '@caixa/domain/v1/csv';
import { addPayment } from '@caixa/domain/payment';
import { at, resetDb } from '../test/db';
import { T0 } from '@caixa/domain/v1/test/factories';
import { buildCsvFiles } from './repo/exportRepo';
import { cancelSale, finalizeSale, getSessionSalesData } from './repo/salesRepo';
import { openSession } from './repo/sessionsRepo';
import { listTiers } from './repo/tiersRepo';

let nextLine = 0;
const lineId = () => `line-${++nextLine}`;

beforeEach(resetDb);

describe('buildCsvFiles', () => {
  it('produces both files with one line per sale and per item', async () => {
    const session = await openSession(
      { registerName: 'Caixa 1', operatorName: 'Maria; a "boa"', openingFloatCents: 5000 },
      T0,
    );
    const tiers = await listTiers();
    const ten = tiers.find((tier) => tier.code === 'BZ003')!;

    let cart = addTier(addTier(emptyCart(), ten, lineId()), ten, lineId());
    cart = addCustom(cart, 1250, lineId(), '=SOMA(A1)');
    cart = addPayment(cart, { method: 'pix', amountCents: 1000 });
    cart = addPayment(cart, { method: 'cash', receivedCents: 5000 });
    const first = await finalizeSale(cart, at(60_000));

    let second = addTier(emptyCart(), ten, lineId());
    second = addPayment(second, { method: 'debit' });
    await finalizeSale(second, at(120_000));
    await cancelSale(first.id, 'Cliente desistiu', at(180_000));

    const { salesCsv, itemsCsv } = await buildCsvFiles(await getSessionSalesData(session.id));

    expect(salesCsv.startsWith(CSV_BOM)).toBe(true);
    const saleLines = salesCsv.slice(1).trimEnd().split('\r\n');
    expect(saleLines).toHaveLength(3);
    expect(saleLines[1]).toContain(
      ';Cancelada;Cliente desistiu;3;32,50;22,50;0,00;0,00;10,00;27,50',
    );
    // Separator and quotes inside a name are escaped.
    expect(saleLines[1]).toContain('"Maria; a ""boa"""');
    expect(saleLines[2]).toContain(';2;Concluída;;1;10,00;0,00;10,00;0,00;0,00;0,00');

    const itemLines = itemsCsv.slice(1).trimEnd().split('\r\n');
    expect(itemLines).toHaveLength(4);
    expect(itemLines[1]).toContain(';BZ003;10,00;2;20,00');
    // A custom amount has no tier code, and a formula-looking text is neutralized.
    expect(itemLines[2]).toContain(";'=SOMA(A1);;12,50;1;12,50");
    expect(itemLines[3]).toContain(';2;Concluída;');
  });

  it('gives only the header for a session without sales', async () => {
    const session = await openSession(
      { registerName: 'Caixa 1', operatorName: 'Maria', openingFloatCents: 0 },
      T0,
    );
    const { salesCsv, itemsCsv } = await buildCsvFiles(await getSessionSalesData(session.id));
    expect(salesCsv.slice(1).trimEnd().split('\r\n')).toHaveLength(1);
    expect(itemsCsv.slice(1).trimEnd().split('\r\n')).toHaveLength(1);
  });
});
