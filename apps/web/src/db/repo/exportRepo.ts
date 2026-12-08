import { buildItemsCsv, buildSalesCsv, type CsvItemRow, type CsvSaleRow } from '@caixa/domain/v1/csv';
import type { CashSession, Payment, UUID } from '@caixa/domain/v1/types';
import { db } from '../schema';
import type { SalesData } from './salesRepo';

export interface CsvFiles {
  /** One line per sale. */
  salesCsv: string;
  /** One line per item sold. */
  itemsCsv: string;
}

const UNKNOWN_SESSION: Pick<CashSession, 'registerName' | 'operatorName'> = {
  registerName: '',
  operatorName: '',
};

/** Builds both CSV files (spec section 15) for a set of sales, oldest first. */
export async function buildCsvFiles(data: SalesData): Promise<CsvFiles> {
  const [sessions, tiers] = await Promise.all([db.cashSessions.toArray(), db.priceTiers.toArray()]);
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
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
    session: sessionById.get(sale.sessionId) ?? UNKNOWN_SESSION,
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
        session: sessionById.get(sale.sessionId) ?? UNKNOWN_SESSION,
        item,
        tierCode: item.tierId ? (tierCodeById.get(item.tierId) ?? '') : '',
      };
    });

  return { salesCsv: buildSalesCsv(saleRows), itemsCsv: buildItemsCsv(itemRows) };
}
