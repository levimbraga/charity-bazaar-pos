import { describe, expect, it } from 'vitest';
import { makeItem, makeMovement, makePayment, makeSale } from './test/factories';
import {
  CSV_BOM,
  ITEMS_CSV_HEADERS,
  SALES_CSV_HEADERS,
  buildItemsCsv,
  buildMovementsCsv,
  buildSalesCsv,
  csvEscape,
  csvFileName,
  csvMoney,
  csvText,
  toCsv,
} from './csv';

const SP = 'America/Sao_Paulo';
const terminalName = 'Caixa 1';

describe('escaping', () => {
  it('quotes only when needed and doubles the quotes', () => {
    expect(csvEscape('simples')).toBe('simples');
    expect(csvEscape('a;b')).toBe('"a;b"');
    expect(csvEscape('diz "oi"')).toBe('"diz ""oi"""');
    expect(csvEscape('linha1\nlinha2')).toBe('"linha1\nlinha2"');
    expect(csvEscape('linha1\r\nlinha2')).toBe('"linha1\r\nlinha2"');
    expect(csvEscape('10,00')).toBe('10,00');
  });

  it('typed text can never become an Excel formula', () => {
    expect(csvText('=SOMA(A1:A9)')).toBe("'=SOMA(A1:A9)");
    expect(csvText('+55 11')).toBe("'+55 11");
    expect(csvText('-desconto')).toBe("'-desconto");
    expect(csvText('@maria')).toBe("'@maria");
    expect(csvText('Maria')).toBe('Maria');
  });

  it('money has a decimal comma and no symbol', () => {
    expect(csvMoney(1000)).toBe('10,00');
    expect(csvMoney(123456)).toBe('1234,56');
    expect(csvMoney(0)).toBe('0,00');
  });
});

describe('toCsv', () => {
  it('BOM, semicolons and CRLF', () => {
    const csv = toCsv(
      ['A', 'B'],
      [
        ['1', 'x;y'],
        ['2', 'z'],
      ],
    );
    expect(csv).toBe('\ufeffA;B\r\n1;"x;y"\r\n2;z\r\n');
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });
});

describe('sales CSV', () => {
  it('has the exact header', () => {
    const [header] = buildSalesCsv([], SP).replace(CSV_BOM, '').split('\r\n');
    expect(header).toBe(
      'Data;Hora;Caixa;Operador;Venda;Status;Motivo do cancelamento;Peças;Total;Dinheiro;Débito;Crédito;Pix;Troco;Após o fechamento',
    );
    expect(SALES_CSV_HEADERS).toHaveLength(15);
  });

  it('one line per sale, local date and time, amounts per method and change', () => {
    const sale = makeSale({
      id: 'a',
      number: 3,
      totalCents: 3700,
      itemCount: 4,
      createdAt: '2026-12-16T02:59:00.000Z', // 15/12 23:59 in São Paulo
    });
    const cancelled = makeSale({
      id: 'b',
      number: 4,
      totalCents: 1000,
      itemCount: 1,
      status: 'cancelled',
      cancelReason: 'Cliente desistiu; "voltou"',
      createdAt: '2026-12-16T03:00:00.000Z',
    });
    const csv = buildSalesCsv(
      [
        {
          sale,
          terminalName,
          payments: [
            makePayment('a', 'pix', 1000),
            makePayment('a', 'cash', 2700, { receivedCents: 5000, changeCents: 2300 }),
          ],
        },
        { sale: cancelled, terminalName, payments: [makePayment('b', 'debit', 1000)] },
      ],
      SP,
    );
    const lines = csv.replace(CSV_BOM, '').split('\r\n');
    expect(lines[1]).toBe(
      '15/12/2026;23:59;Caixa 1;Maria;A-3;Concluída;;4;37,00;27,00;0,00;0,00;10,00;23,00;',
    );
    expect(lines[2]).toBe(
      '16/12/2026;00:00;Caixa 1;Maria;A-4;Cancelada;"Cliente desistiu; ""voltou""";1;10,00;0,00;10,00;0,00;0,00;0,00;',
    );
    expect(lines[3]).toBe('');
    expect(lines).toHaveLength(4);
  });
});

describe('items CSV', () => {
  it('has the exact header', () => {
    const [header] = buildItemsCsv([], SP).replace(CSV_BOM, '').split('\r\n');
    expect(header).toBe(
      'Data;Hora;Caixa;Venda;Status da venda;Item;Código;Preço unitário;Quantidade;Subtotal',
    );
    expect(ITEMS_CSV_HEADERS).toHaveLength(10);
  });

  it('one line per item with unit price, quantity and subtotal', () => {
    const sale = makeSale({ id: 'a', number: 3, createdAt: '2026-12-15T16:30:00.000Z' });
    const csv = buildItemsCsv(
      [
        {
          sale,
          terminalName,
          item: makeItem({ label: 'R$ 10', priceCents: 1000, qty: 2 }),
          tierCode: 'BZ003',
        },
        {
          sale,
          terminalName,
          item: makeItem({ label: '=1+1', priceCents: 1250, qty: 1 }),
          tierCode: '',
        },
      ],
      SP,
    );
    const lines = csv.replace(CSV_BOM, '').split('\r\n');
    expect(lines[1]).toBe('15/12/2026;13:30;Caixa 1;A-3;Concluída;R$ 10;BZ003;10,00;2;20,00');
    expect(lines[2]).toBe("15/12/2026;13:30;Caixa 1;A-3;Concluída;'=1+1;;12,50;1;12,50");
  });
});

describe('file names', () => {
  it('single day and period', () => {
    expect(csvFileName('vendas', '2026-12-14')).toBe('bazar-vendas-2026-12-14.csv');
    expect(csvFileName('vendas', '2026-12-14', '2026-12-14')).toBe('bazar-vendas-2026-12-14.csv');
    expect(csvFileName('itens', '2026-12-01', '2026-12-14')).toBe(
      'bazar-itens-2026-12-01_a_2026-12-14.csv',
    );
  });
});

describe('movements CSV', () => {
  it('one line per withdrawal or deposit', () => {
    const csv = buildMovementsCsv(
      [
        {
          movement: makeMovement({ createdAt: '2026-12-15T17:05:00.000Z', reason: '-banco' }),
          terminalName: 'Caixa 2',
        },
        {
          movement: makeMovement({ type: 'deposit', amountCents: 2050, lateAfterClose: true }),
          terminalName: 'Caixa 1',
        },
      ],
      SP,
    );
    const lines = csv.replace(CSV_BOM, '').split('\r\n');
    expect(lines[0]).toBe('Data;Hora;Caixa;Operador;Tipo;Valor;Motivo;Após o fechamento');
    expect(lines[1]).toBe("15/12/2026;14:05;Caixa 2;Maria;Sangria;50,00;'-banco;");
    expect(lines[2]).toBe(
      '15/12/2026;13:00;Caixa 1;Maria;Reforço de troco;20,50;Depósito no banco;Sim',
    );
    expect(csvFileName('movimentos', '2026-12-15')).toBe('bazar-movimentos-2026-12-15.csv');
  });
});
