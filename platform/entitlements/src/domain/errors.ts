export type EntitlementErrorCode = 'ENT-001' | 'ENT-002';

export interface EntitlementErrorBody {
  readonly code: EntitlementErrorCode;
  readonly message: string;
  /** The resource kind the refused request asked for. */
  readonly kind: string;
  readonly limit?: number;
  readonly inUse?: number;
}

/** A refused reservation. Every failure of this package that a person sees carries a stable `code`. */
export class EntitlementError extends Error {
  readonly status = 409;

  constructor(
    readonly code: EntitlementErrorCode,
    message: string,
    readonly detail: { readonly kind: string; readonly limit?: number; readonly inUse?: number },
  ) {
    super(message);
    this.name = 'EntitlementError';
  }

  get limit(): number | undefined {
    return this.detail.limit;
  }

  get inUse(): number | undefined {
    return this.detail.inUse;
  }

  toBody(): EntitlementErrorBody {
    return {
      code: this.code,
      message: this.message,
      kind: this.detail.kind,
      ...(this.detail.limit === undefined ? {} : { limit: this.detail.limit }),
      ...(this.detail.inUse === undefined ? {} : { inUse: this.detail.inUse }),
    };
  }
}

export function limitReached(kind: string, limit: number, inUse: number): EntitlementError {
  return new EntitlementError(
    'ENT-001',
    `Your plan allows ${limit} ${kind}, and ${inUse} are in use.`,
    { kind, limit, inUse },
  );
}

export function planNotActive(kind: string, reason: 'suspended' | 'expired'): EntitlementError {
  return new EntitlementError(
    'ENT-002',
    `Your plan is ${reason}, so no new ${kind} can be added until it is renewed.`,
    { kind },
  );
}
