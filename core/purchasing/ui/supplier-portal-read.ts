import { SupplierPortalRateLimitedError } from './supplier-portal-api';

export type PortalRead<Value> =
  { kind: 'read'; value: Value } | { kind: 'limited'; message: string };

/** A 429 becomes a value, so a screen can show the contract's message; any other failure rejects. */
export function portalRead<Value>(read: Promise<Value>): Promise<PortalRead<Value>> {
  return read.then(
    (value): PortalRead<Value> => ({ kind: 'read', value }),
    (error: unknown) =>
      error instanceof SupplierPortalRateLimitedError
        ? { kind: 'limited', message: error.message }
        : Promise.reject(error),
  );
}
