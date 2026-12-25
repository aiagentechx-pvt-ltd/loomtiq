export const FieldApiErrorKind = {
  unreachable: 'unreachable',
  signedOut: 'signed-out',
  forbidden: 'forbidden',
  notFound: 'not-found',
  refused: 'refused',
  failed: 'failed',
} as const;

export type FieldApiErrorKind = (typeof FieldApiErrorKind)[keyof typeof FieldApiErrorKind];

export interface FieldApiErrorDetails {
  /** The status our API answered; absent when it did not answer. */
  status?: number;
  /** The stable refusal code of a 422, such as `route_not_allowed`. */
  code?: string;
  /** The first field a 422 names. */
  field?: string;
  /** The message of that field: for a 400 it is the sentence to show, the top message being general. */
  fieldMessage?: string;
}

export class FieldApiError extends Error {
  readonly kind: FieldApiErrorKind;
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly field: string | undefined;
  readonly fieldMessage: string | undefined;

  constructor(kind: FieldApiErrorKind, message: string, details: FieldApiErrorDetails = {}) {
    super(message);
    this.name = 'FieldApiError';
    this.kind = kind;
    this.status = details.status;
    this.code = details.code;
    this.field = details.field;
    this.fieldMessage = details.fieldMessage;
  }
}
