import { createHash } from 'node:crypto';

const TICKET_PREFIX = 'password-change:';

/** The key prefix of a floor PIN-change ticket; revokeUser clears these with the password ones. */
export const floorPinTicketIdentifierPrefix = 'floor-pin-change:';

/** The stored key is a hash, so a read of the table does not give out a usable ticket. */
export function ticketIdentifier(ticket: string): string {
  return `${TICKET_PREFIX}${createHash('sha256').update(ticket).digest('hex')}`;
}

/**
 * A ticket belongs to one user and to one issue of the temporary password: the instant that
 * password was used. A reset gives the login a new password and clears that instant, so a ticket
 * from the earlier issue no longer matches.
 */
export function ticketValue(userId: string, consumedAt: Date): string {
  return `${userId}:${consumedAt.getTime()}`;
}

export function parseTicketValue(value: string): { userId: string; consumedAt: Date } | null {
  const separator = value.indexOf(':');
  if (separator <= 0) {
    return null;
  }
  const millis = Number(value.slice(separator + 1));
  return Number.isInteger(millis)
    ? { userId: value.slice(0, separator), consumedAt: new Date(millis) }
    : null;
}

/** The value prefix that finds every pending ticket of a user. */
export function ticketValuePrefix(userId: string): string {
  return `${userId}:`;
}

export const changeTicketIdentifierPrefix = TICKET_PREFIX;
