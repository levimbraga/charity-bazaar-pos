// Money taken out of the drawer ("sangria") or put into it ("reforço de troco").
import { buildMovement, isDayOpen } from '@charity-bazaar-pos/domain/cashDay';
import { NoOpenSessionError } from '@charity-bazaar-pos/domain/errors';
import { toWireMovement } from '@charity-bazaar-pos/domain/sync';
import type {
  CashMovement,
  CashMovementType,
  Cents,
  ISODateTime,
} from '@charity-bazaar-pos/domain/types';
import { db, newId } from '../schema';
import { enqueue } from './outboxRepo';
import { sellingContext } from './terminalRepo';

export interface MovementInput {
  type: CashMovementType;
  amountCents: Cents;
  reason: string;
}

export async function createMovement(
  input: MovementInput,
  now: ISODateTime,
): Promise<CashMovement> {
  return db.transaction('rw', [db.settings, db.cashDays, db.cashMovements, db.outbox], async () => {
    const context = await sellingContext(now);
    if (!context) throw new NoOpenSessionError();
    const built = buildMovement(input, {
      id: newId(),
      cashDayId: context.day.id,
      terminalId: context.identity.terminal.id,
      terminalCode: context.identity.terminal.shortCode,
      operatorName: context.operator.name,
      now,
    });
    // Like a sale: after the closing this computer knows about, it is marked at once.
    const movement: CashMovement = { ...built, lateAfterClose: !isDayOpen(context.day) };
    await db.cashMovements.add(movement);
    await enqueue(
      { opId: newId(), type: 'movement.create', movement: toWireMovement(movement) },
      now,
    );
    return movement;
  });
}
