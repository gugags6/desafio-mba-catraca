/** Códigos estáveis de erro de domínio (contracts.md §1). Rotas traduzem code → HTTP. */
export type DomainErrorCode =
  | 'validation_failed'
  | 'not_found'
  | 'forbidden'
  | 'unauthenticated'
  | 'invalid_event_state'
  | 'capacity_below_occupied'
  | 'event_not_available'
  | 'sold_out'
  | 'email_taken';

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly fields?: Record<string, string>;

  constructor(code: DomainErrorCode, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.fields = fields;
  }
}

export function isDomainError(err: unknown, code?: DomainErrorCode): err is DomainError {
  return err instanceof DomainError && (code === undefined || err.code === code);
}
