/** `org.company` or `org.branch` is not in the database yet. The org module owns those tables. */
export class OrgSchemaMissingError extends Error {
  constructor() {
    super('org.company and org.branch are not in this database. The org module owns those tables.');
    this.name = 'OrgSchemaMissingError';
  }
}

/** A tenant-isolation subject leaked or failed its own-row control. */
export class TenantIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantIsolationError';
  }
}

/** The bearer token was not signed by this issuer, or it does not match the user. */
export class RejectedTestTokenError extends Error {
  constructor() {
    super('rejected test token');
    this.name = 'RejectedTestTokenError';
  }
}
