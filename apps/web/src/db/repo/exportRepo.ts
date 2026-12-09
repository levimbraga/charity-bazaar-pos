import {
  buildItemsCsv,
  buildMovementsCsv,
  buildSalesCsv,
  type CsvItemRow,
  type CsvSaleRow,
} from '@charity-bazaar-pos/domain/csv';
import type { CashMovement, Payment, UUID } from '@charity-bazaar-pos/domain/types';
import { db } from '../schema';
import type { SalesData } from './salesRepo';

export interface CsvFiles {
  /** One line per sale. */
  salesCsv: string;
  /** One line per item sold. */
  itemsCsv: string;
}

async function terminalNames(): Promise<(id: UUID, code: string) => string> {
  const names = new Map(
    (await db.terminals.toArray()).map((terminal) => [terminal.id, terminal.name]),
  );
  return (id, code) => names.get(id) ?? `Caixa ${code}`;
}

/** Builds both CSV files for a set of sales (from any terminal), oldest first. */
export async function buildCsvFiles(data: SalesData): Promise<CsvFiles> {
  const [nameOf, tiers] = await Promise.all([terminalNames(), db.priceTiers.toArray()]);
  const tierCodeById = new Map(tiers.map((tier) => [tier.id, tier.code]));

  const paymentsBySale = new Map<UUID, Payment[]>();
  for (const payment of data.payments) {
    const list = paymentsBySale.get(payment.saleId);
    if (list) list.push(payment);
    else paymentsBySale.set(payment.saleId, [payment]);
  }

  const sales = [...data.sales].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const saleRows: CsvSaleRow[] = sales.map((sale) => ({
    sale,
    terminalName: nameOf(sale.terminalId, sale.terminalCode),
    payments: paymentsBySale.get(sale.id) ?? [],
  }));

  const saleById = new Map(sales.map((sale) => [sale.id, sale]));
  const order = new Map(sales.map((sale, index) => [sale.id, index]));
  const itemRows: CsvItemRow[] = data.items
    .filter((item) => saleById.has(item.saleId))
    .sort(
      (a, b) => (order.get(a.saleId) ?? 0) - (order.get(b.saleId) ?? 0) || a.position - b.position,
    )
    .map((item) => {
      const sale = saleById.get(item.saleId)!;
      return {
        sale,
        terminalName: nameOf(sale.terminalId, sale.terminalCode),
        item,
        tierCode: item.tierId ? (tierCodeById.get(item.tierId) ?? '') : '',
      };
    });

  return { salesCsv: buildSalesCsv(saleRows), itemsCsv: buildItemsCsv(itemRows) };
}

/** One line per drawer movement ("sangria" / "reforço"), oldest first. */
export async function buildMovementsCsvFile(movements: readonly CashMovement[]): Promise<string> {
  const nameOf = await terminalNames();
  return buildMovementsCsv(
    [...movements]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((movement) => ({
        movement,
        terminalName: nameOf(movement.terminalId, movement.terminalCode),
      })),
  );
}
