import { z } from 'zod';

/** The place of a delivery in the list: the instant it was queued, then its id. */
const deliveryCursorSchema = z.object({
  /** As `toISOString()` writes it. PostgreSQL has no year 0. */
  queuedAt: z.iso.datetime({ precision: 3 }).refine((instant) => !instant.startsWith('0000-')),
  deliveryId: z.uuid(),
});
export type DeliveryCursor = z.output<typeof deliveryCursorSchema>;

/** The page token of the page after this delivery. */
export const encodeDeliveryCursor = (place: DeliveryCursor): string =>
  Buffer.from(JSON.stringify(place)).toString('base64url');

/** Null when the token is not one that `encodeDeliveryCursor` made. */
export function decodeDeliveryCursor(token: string): DeliveryCursor | null {
  try {
    const place: unknown = JSON.parse(Buffer.from(token, 'base64url').toString());
    return deliveryCursorSchema.safeParse(place).data ?? null;
  } catch {
    return null;
  }
}
