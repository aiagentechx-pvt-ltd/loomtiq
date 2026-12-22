import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { floorPinTicketIdentifierPrefix } from './change-ticket.js';
import type { IamDatabase } from './db.js';
import { pinCredential, verification } from './schema.js';

/** The ticket of a temporary PIN. Its own prefix, so the password change can never redeem it. */
export const PIN_CHANGE_TICKET_BYTES = 32;

/** The stored key is a hash, so a read of the table does not give out a usable ticket. */
export function pinTicketIdentifier(ticket: string): string {
  return `${floorPinTicketIdentifierPrefix}${createHash('sha256').update(ticket).digest('hex')}`;
}

/**
 * A ticket belongs to one person, one device and one issue of the PIN (its `issued_at`), so a
 * reissued or changed PIN voids every older ticket. It starts with the user id, so `revokeUser`
 * finds it by that prefix.
 */
export function pinTicketValue(userId: string, deviceId: string, pinIssuedAt: Date): string {
  return `${userId}:${deviceId}:${pinIssuedAt.getTime()}`;
}

/** What a ticket value holds, or null for one this file did not write. */
function parsePinTicketValue(value: string) {
  const [userId, deviceId, issuedAtMillis, ...rest] = value.split(':');
  const millis = Number(issuedAtMillis);
  if (!userId || !deviceId || rest.length > 0 || !Number.isInteger(millis)) {
    return null;
  }
  return { userId, deviceId, pinIssuedAt: millis };
}

/**
 * The person, device and PIN issue of a PIN change ticket that is still good: stored, not expired,
 * and of the PIN the person holds now in this organisation. Null otherwise. `setPinAtFloor` redeems the ticket; it still
 * checks the device itself, and `setPin` that the PIN is still the temporary one.
 */
export async function readPinChangeTicket(
  db: IamDatabase,
  organizationId: string,
  ticket: string,
): Promise<{ userId: string; deviceId: string; pinIssuedAt: Date } | null> {
  const [stored] = await db
    .select({ value: verification.value, expiresAt: verification.expiresAt })
    .from(verification)
    .where(eq(verification.identifier, pinTicketIdentifier(ticket)));
  const bound = stored ? parsePinTicketValue(stored.value) : null;
  if (!stored || !bound || stored.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  const [pin] = await db
    .select({ issuedAt: pinCredential.issuedAt })
    .from(pinCredential)
    .where(
      and(eq(pinCredential.organizationId, organizationId), eq(pinCredential.userId, bound.userId)),
    );
  if (pin?.issuedAt.getTime() !== bound.pinIssuedAt) {
    return null;
  }
  return { userId: bound.userId, deviceId: bound.deviceId, pinIssuedAt: pin.issuedAt };
}
