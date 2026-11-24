/** A scoped read found no visible row. Hidden and missing ids use the same result. */
export class ScopedRecordNotFoundError extends Error {
  readonly code = 'not_found' as const;

  constructor(message = 'Record not found.') {
    super(message);
    this.name = 'ScopedRecordNotFoundError';
  }
}

export function requireScopedRow<T>(row: T | undefined | null): T {
  if (row === undefined || row === null) {
    throw new ScopedRecordNotFoundError();
  }
  return row;
}
