// What the first request would have to prepare is prepared while the Worker loads.
//
// Loading has its own time limit; a request has 10 ms of CPU on the free plan. The
// routes, the date formatter and the validation run slowly the first time (5 to 8 ms
// together), and a server nobody used for a while starts from zero.
// Only plain computation is allowed here: no database, network or random values.
import { cashDayIdFor } from '@charity-bazaar-pos/domain/dates';
import {
  AdminLoginSchema,
  parsePushEnvelope,
  parseSyncOp,
  parseWith,
} from '@charity-bazaar-pos/domain/schemas';
import { saleBundleProblems } from '@charity-bazaar-pos/domain/sync';
import type { Hono } from 'hono';
import type { AppEnv } from './env';
import { addressKey } from './limits';

const AT = '2026-12-01T12:00:00.000Z';
const ID = '00000000-0000-4000-8000-000000000000';

/** A sale that is never stored. */
const SAMPLE_OP = {
  opId: ID,
  type: 'sale.create',
  sale: {
    id: ID,
    cashDayId: 'day-2026-12-01',
    number: 1,
    operatorName: 'Exemplo',
    totalCents: 500,
    itemCount: 1,
    createdAt: AT,
  },
  items: [{ id: ID, tierId: null, label: 'R$ 5', priceCents: 500, qty: 1, position: 0 }],
  payments: [
    {
      id: ID,
      method: 'cash',
      amountCents: 500,
      receivedCents: 1000,
      changeCents: 500,
      position: 0,
    },
  ],
};

/** Returns whether the sample was accepted, so a test notices when it gets out of date. */
export function warmUp(app: Hono<AppEnv>): boolean {
  app.router.match('GET', '/api/health');
  cashDayIdFor(AT);
  addressKey('2001:db8::1');
  const login = parseWith(AdminLoginSchema, { password: 'transitória'.normalize('NFC') });
  const envelope = parsePushEnvelope({ ops: [SAMPLE_OP], pending: 0, clientTime: AT });
  const op = parseSyncOp(SAMPLE_OP);
  return (
    login.ok &&
    envelope.ok &&
    op.ok &&
    op.value.type === 'sale.create' &&
    saleBundleProblems(op.value).length === 0
  );
}
