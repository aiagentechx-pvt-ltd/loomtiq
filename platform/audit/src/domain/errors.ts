export class AuditInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuditInputError';
  }
}

/** The transaction is missing the tenant, actor, or change-set session. */
export class AuditSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuditSessionError';
  }
}
