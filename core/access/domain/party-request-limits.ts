/** Request limits for a supplier user (ADR-0031 Q11), counted in each process. */
export const partyRequestLimits = {
  windowMs: 60_000,
  perUser: 120,
  writesPerUser: 20,
  perAddress: 600,
  maxKeys: 10_000,
} as const;
