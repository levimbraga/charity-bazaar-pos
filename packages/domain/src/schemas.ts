// Shape validation of everything that crosses the network, shared by the
// terminal and the server (valibot). Money is always an integer >= 0 with a
// ceiling; unknown keys are dropped. Rules that need more than the shape
// (totals adding up, one-way transitions) live in sync.ts and closing.ts.
import * as v from 'valibot';
import { MAX_LINES, MAX_LINE_QTY } from './cart';
import {
  CARD_MACHINE_LABEL_MAX,
  CLOSING_NOTES_MAX,
  MAX_CARD_MACHINES,
  MOVEMENT_REASON_MAX,
  MOVEMENT_REASON_MIN,
  TERMINAL_NAME_MAX,
  TERMINAL_NAME_MIN,
} from './cashDay';
import { isCashDayId, isMonthKey } from './dates';
import { MAX_DRAWER_CENTS, MAX_INPUT_CENTS } from './money';
import {
  SUPPORT_HOURS_MAX,
  SUPPORT_NAME_MAX,
  SUPPORT_PHONE_MAX,
  isValidSupportPhone,
} from './support';
import {
  CANCEL_REASON_MAX,
  CANCEL_REASON_MIN,
  OPERATOR_NAME_MAX,
  OPERATOR_NAME_MIN,
} from './sales';
import { PUSH_MAX_OPS, STORE_NAME_MAX, type PushRequest, type SyncOp } from './sync';
import { MAX_TIER_LABEL_LENGTH, TIER_COLORS } from './tiers';
import type { TierColorKey } from './types';

/** The largest total of a single sale: 200 lines of 999 pieces would be absurd; cap at R$ 999.999,99. */
export const MAX_SALE_CENTS = 99_999_999;
export const ADMIN_PASSWORD_MIN = 14;
/** Shown wherever a password of the panel is chosen. */
export const ADMIN_PASSWORD_HINT = "use uma frase, por exemplo 'bazar casa transitória 2027'";
export const ADMIN_PASSWORD_MAX = 200;
export const PIN_PATTERN = /^\d{4}$/;
export const PAIRING_CODE_PATTERN = /^\d{6}$/;

const text = (min: number, max: number) =>
  v.pipe(v.string(), v.trim(), v.minLength(min), v.maxLength(max));

export const IdSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9-]{8,64}$/));
/** The app always sends `toISOString()`; a text that is not an instant would break every screen that shows it. */
export const IsoSchema = v.pipe(
  v.string(),
  v.maxLength(30),
  v.isoTimestamp(),
  v.check((value: string) => Number.isFinite(Date.parse(value)), 'not an instant'),
);
export const CashDayIdSchema = v.pipe(
  v.string(),
  v.check((value: string) => isCashDayId(value), 'not a cash day id'),
);
export const MonthKeySchema = v.pipe(
  v.string(),
  v.check((value: string) => isMonthKey(value), 'not a month'),
);
const int = (min: number, max: number) =>
  v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));
/** Money that may be zero, up to the drawer limit. */
export const DrawerCentsSchema = int(0, MAX_DRAWER_CENTS);
/** A price or an amount of one field: > 0, up to R$ 9.999,99. */
export const PriceCentsSchema = int(1, MAX_INPUT_CENTS);
const OperatorSchema = text(OPERATOR_NAME_MIN, OPERATOR_NAME_MAX);
const MethodSchema = v.picklist(['cash', 'debit', 'credit', 'pix']);
const ColorSchema = v.picklist(
  TIER_COLORS.map((color) => color.key) as [TierColorKey, ...TierColorKey[]],
);

const WireSaleSchema = v.object({
  id: IdSchema,
  cashDayId: CashDayIdSchema,
  number: int(1, 99_999),
  operatorName: OperatorSchema,
  totalCents: int(1, MAX_SALE_CENTS),
  itemCount: int(1, MAX_LINES * MAX_LINE_QTY),
  createdAt: IsoSchema,
});

const WireItemSchema = v.object({
  id: IdSchema,
  tierId: v.nullable(IdSchema),
  label: text(1, 40),
  priceCents: PriceCentsSchema,
  qty: int(1, MAX_LINE_QTY),
  position: int(0, MAX_LINES),
});

const WirePaymentSchema = v.object({
  id: IdSchema,
  method: MethodSchema,
  amountCents: int(1, MAX_SALE_CENTS),
  receivedCents: v.nullable(int(0, MAX_SALE_CENTS + MAX_DRAWER_CENTS)),
  changeCents: v.nullable(DrawerCentsSchema),
  position: int(0, 20),
});

const WireMovementSchema = v.object({
  id: IdSchema,
  cashDayId: CashDayIdSchema,
  type: v.picklist(['withdrawal', 'deposit']),
  amountCents: int(1, MAX_DRAWER_CENTS),
  reason: text(MOVEMENT_REASON_MIN, MOVEMENT_REASON_MAX),
  operatorName: OperatorSchema,
  createdAt: IsoSchema,
});

export const SyncOpSchema = v.variant('type', [
  v.object({
    opId: IdSchema,
    type: v.literal('day.open'),
    dayId: CashDayIdSchema,
    openingFloatCents: DrawerCentsSchema,
    openedBy: OperatorSchema,
    openedAt: IsoSchema,
  }),
  v.object({
    opId: IdSchema,
    type: v.literal('sale.create'),
    sale: WireSaleSchema,
    items: v.pipe(v.array(WireItemSchema), v.minLength(1), v.maxLength(MAX_LINES)),
    payments: v.pipe(v.array(WirePaymentSchema), v.minLength(1), v.maxLength(20)),
  }),
  v.object({
    opId: IdSchema,
    type: v.literal('sale.cancel'),
    saleId: IdSchema,
    cancelledAt: IsoSchema,
    reason: text(CANCEL_REASON_MIN, CANCEL_REASON_MAX),
    operatorName: OperatorSchema,
  }),
  v.object({
    opId: IdSchema,
    type: v.literal('movement.create'),
    movement: WireMovementSchema,
  }),
]);

/** Largest number of waiting operations a terminal may report. */
export const PENDING_MAX = 1_000_000;

/**
 * The envelope of a push. Each operation is validated on its own afterwards
 * (SyncOpSchema), so one bad operation is rejected without stopping the others.
 */
export const PushEnvelopeSchema = v.object({
  ops: v.pipe(v.array(v.unknown()), v.maxLength(PUSH_MAX_OPS)),
  pending: int(0, PENDING_MAX),
  clientTime: IsoSchema,
});

/** 256 random bits, URL-safe (43 characters): the shape of a terminal token. */
export const TERMINAL_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const PairRequestSchema = v.object({
  code: v.pipe(v.string(), v.regex(PAIRING_CODE_PATTERN)),
  name: text(TERMINAL_NAME_MIN, TERMINAL_NAME_MAX),
  /**
   * The token this terminal will use, made by the terminal itself. Sending the
   * same code and token again answers with the same terminal instead of
   * "invalid code", so a pairing cut in the middle or repeated is safe.
   * Without it the server makes the token (older terminals).
   */
  token: v.optional(v.pipe(v.string(), v.regex(TERMINAL_TOKEN_PATTERN))),
});

export const AdminLoginSchema = v.object({
  password: v.pipe(v.string(), v.minLength(1), v.maxLength(ADMIN_PASSWORD_MAX)),
});

export const ChangePasswordSchema = v.object({
  newPassword: v.pipe(v.string(), v.minLength(ADMIN_PASSWORD_MIN), v.maxLength(ADMIN_PASSWORD_MAX)),
});

export const TierCreateSchema = v.object({
  priceCents: PriceCentsSchema,
  label: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(MAX_TIER_LABEL_LENGTH))),
  colorKey: ColorSchema,
});

export const TierUpdateSchema = v.object({
  priceCents: v.optional(PriceCentsSchema),
  label: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(MAX_TIER_LABEL_LENGTH))),
  colorKey: v.optional(ColorSchema),
  active: v.optional(v.boolean()),
});

export const TerminalUpdateSchema = v.object({
  name: v.optional(text(TERMINAL_NAME_MIN, TERMINAL_NAME_MAX)),
  /**
   * One way only: a computer that was removed never gets its old access back
   * (it may be in somebody else's hands). If it comes back, it is paired again.
   */
  active: v.optional(v.literal(false)),
});

const CardMachineSchema = v.object({
  label: v.pipe(v.string(), v.trim(), v.maxLength(CARD_MACHINE_LABEL_MAX)),
  totalCents: DrawerCentsSchema,
});

export const ClosingSchema = v.object({
  countedCashCents: v.nullable(DrawerCentsSchema),
  cardMachineTotals: v.pipe(v.array(CardMachineSchema), v.maxLength(MAX_CARD_MACHINES)),
  pixCheckedCents: v.nullable(DrawerCentsSchema),
  closingNotes: v.pipe(v.string(), v.maxLength(CLOSING_NOTES_MAX)),
  closedBy: OperatorSchema,
  recounts: int(0, 99),
  /** Close even though some terminal still has operations to send. */
  force: v.boolean(),
  /**
   * Made by the caller once per "Fechar o dia" and kept across its retries: the
   * same request again answers with the closing it already made.
   */
  requestId: v.optional(IdSchema),
  /**
   * The totals the person was looking at when they confirmed. If something
   * arrived meanwhile the server refuses (`totals_changed`), because a closed
   * day never reopens.
   */
  seen: v.optional(
    v.object({
      grossCents: int(0, Number.MAX_SAFE_INTEGER),
      expectedCashCents: int(-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
      salesCount: int(0, 1_000_000),
    }),
  ),
});

export const TAG_CONTACT_MAX = 60;
export const TAG_WIDTH_RANGE_MM = { min: 30, max: 120 } as const;
export const TAG_HEIGHT_RANGE_MM = { min: 40, max: 200 } as const;
const contact = v.pipe(v.string(), v.trim(), v.maxLength(TAG_CONTACT_MAX));
export const SettingsUpdateSchema = v.object({
  pin: v.optional(v.pipe(v.string(), v.regex(PIN_PATTERN))),
  storeName: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(STORE_NAME_MAX))),
  contacts: v.optional(v.object({ whatsapp: contact, facebook: contact, instagram: contact })),
  support: v.optional(
    v.object({
      name: v.pipe(v.string(), v.trim(), v.maxLength(SUPPORT_NAME_MAX)),
      whatsapp: v.pipe(
        v.string(),
        v.trim(),
        v.maxLength(SUPPORT_PHONE_MAX),
        v.check(isValidSupportPhone, 'support phone'),
      ),
      hours: v.pipe(v.string(), v.trim(), v.maxLength(SUPPORT_HOURS_MAX)),
      showCall: v.boolean(),
    }),
  ),
  tagWidthMm: v.optional(
    v.pipe(v.number(), v.minValue(TAG_WIDTH_RANGE_MM.min), v.maxValue(TAG_WIDTH_RANGE_MM.max)),
  ),
  tagHeightMm: v.optional(
    v.pipe(v.number(), v.minValue(TAG_HEIGHT_RANGE_MM.min), v.maxValue(TAG_HEIGHT_RANGE_MM.max)),
  ),
});

export type PairRequest = v.InferOutput<typeof PairRequestSchema>;
export type ClosingRequest = v.InferOutput<typeof ClosingSchema>;
export type TierCreateRequest = v.InferOutput<typeof TierCreateSchema>;
export type TierUpdateRequest = v.InferOutput<typeof TierUpdateSchema>;
export type TerminalUpdateRequest = v.InferOutput<typeof TerminalUpdateSchema>;
export type SettingsUpdateRequest = v.InferOutput<typeof SettingsUpdateSchema>;
export type ChangePasswordRequest = v.InferOutput<typeof ChangePasswordSchema>;

export type Parsed<T> = { ok: true; value: T } | { ok: false; detail: string };

/** Validates and returns a clean copy, or a short description of the first problems. */
export function parseWith<TSchema extends v.GenericSchema>(
  schema: TSchema,
  input: unknown,
): Parsed<v.InferOutput<TSchema>> {
  const result = v.safeParse(schema, input);
  if (result.success) return { ok: true, value: result.output };
  const detail = result.issues
    .slice(0, 3)
    .map((issue) => {
      const path = issue.path?.map((item) => String(item.key)).join('.') ?? '';
      return path === '' ? issue.message : `${path}: ${issue.message}`;
    })
    .join('; ');
  return { ok: false, detail };
}

export function parseSyncOp(input: unknown): Parsed<SyncOp> {
  return parseWith(SyncOpSchema, input);
}

export function parsePushEnvelope(
  input: unknown,
): Parsed<Omit<PushRequest, 'ops'> & { ops: unknown[] }> {
  return parseWith(PushEnvelopeSchema, input);
}
