// Typed domain errors. The UI maps `code` to a Portuguese message (src/lib/errorMessages.ts).

export type DomainErrorCode =
  | 'NO_OPEN_SESSION'
  | 'SESSION_ALREADY_OPEN'
  | 'SESSION_CLOSED'
  | 'CART_NOT_EMPTY'
  | 'CART_EMPTY'
  | 'CART_LIMIT'
  | 'INVALID_AMOUNT'
  | 'ALREADY_PAID'
  | 'INVALID_PAYMENT'
  | 'PAYMENT_MISMATCH'
  | 'SALE_NOT_FOUND'
  | 'SALE_ALREADY_CANCELLED'
  | 'INVALID_CANCEL_REASON'
  | 'UNDO_NOT_ALLOWED'
  | 'INVALID_OPERATOR_NAME'
  | 'INVALID_TIER'
  | 'INVALID_TEMPLATE'
  | 'INVALID_BACKUP'
  | 'INVALID_PIN'
  | 'INVALID_MOVEMENT'
  | 'INVALID_CLOSING'
  | 'NOT_PAIRED';

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class NoOpenSessionError extends DomainError {
  constructor() {
    super('NO_OPEN_SESSION', 'There is no open cash session');
  }
}
export class SessionAlreadyOpenError extends DomainError {
  constructor() {
    super('SESSION_ALREADY_OPEN', 'A cash session is already open');
  }
}
export class SessionClosedError extends DomainError {
  constructor() {
    super('SESSION_CLOSED', 'The cash session is closed (read-only)');
  }
}
export class CartNotEmptyError extends DomainError {
  constructor() {
    super('CART_NOT_EMPTY', 'There is a sale in progress');
  }
}
export class CartEmptyError extends DomainError {
  constructor() {
    super('CART_EMPTY', 'The cart is empty');
  }
}
export class CartLimitError extends DomainError {
  readonly limit: 'lines' | 'qty';
  constructor(limit: 'lines' | 'qty') {
    super('CART_LIMIT', `Cart limit reached: ${limit}`);
    this.limit = limit;
  }
}
export class InvalidAmountError extends DomainError {
  constructor(detail: string) {
    super('INVALID_AMOUNT', `Invalid amount: ${detail}`);
  }
}
export class AlreadyPaidError extends DomainError {
  constructor() {
    super('ALREADY_PAID', 'The sale is already fully paid');
  }
}
export class InvalidPaymentError extends DomainError {
  constructor(detail: string) {
    super('INVALID_PAYMENT', `Invalid payment: ${detail}`);
  }
}
export class PaymentMismatchError extends DomainError {
  constructor() {
    super('PAYMENT_MISMATCH', 'Payments do not match the sale total');
  }
}
export class SaleNotFoundError extends DomainError {
  constructor() {
    super('SALE_NOT_FOUND', 'Sale not found');
  }
}
export class SaleAlreadyCancelledError extends DomainError {
  constructor() {
    super('SALE_ALREADY_CANCELLED', 'Sale is already cancelled');
  }
}
export class InvalidCancelReasonError extends DomainError {
  constructor() {
    super('INVALID_CANCEL_REASON', 'Cancel reason must have 3 to 120 characters');
  }
}
export class UndoNotAllowedError extends DomainError {
  constructor(detail: string) {
    super('UNDO_NOT_ALLOWED', `Undo not allowed: ${detail}`);
  }
}
export class InvalidOperatorNameError extends DomainError {
  constructor() {
    super('INVALID_OPERATOR_NAME', 'Operator name must have at least 2 characters');
  }
}
export class InvalidTierError extends DomainError {
  constructor(detail: string) {
    super('INVALID_TIER', `Invalid price tier: ${detail}`);
  }
}
/** `problems` are ready-to-show Portuguese sentences (the template editor lists them). */
export class InvalidTemplateError extends DomainError {
  readonly problems: string[];
  constructor(problems: string[]) {
    super('INVALID_TEMPLATE', `Invalid label template: ${problems.join(' ')}`);
    this.problems = problems;
  }
}
export type BackupProblem =
  | 'not_json'
  | 'not_object'
  | 'wrong_app'
  | 'unknown_version'
  | 'missing_table'
  | 'bad_record'
  | 'duplicate_id'
  | 'broken_reference';

export class InvalidBackupError extends DomainError {
  readonly problem: BackupProblem;
  readonly detail: string;
  constructor(problem: BackupProblem, detail = '') {
    super('INVALID_BACKUP', `Invalid backup (${problem}) ${detail}`.trim());
    this.problem = problem;
    this.detail = detail;
  }
}
export class InvalidPinError extends DomainError {
  constructor() {
    super('INVALID_PIN', 'PIN must have exactly 4 digits');
  }
}

export class InvalidMovementError extends DomainError {
  constructor(message = 'Invalid cash movement') {
    super('INVALID_MOVEMENT', message);
  }
}
export class InvalidClosingError extends DomainError {
  constructor(message = 'Invalid closing data') {
    super('INVALID_CLOSING', message);
  }
}
export class NotPairedError extends DomainError {
  constructor() {
    super('NOT_PAIRED', 'This computer is not paired with the bazaar yet');
  }
}
