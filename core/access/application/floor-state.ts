import { permissionKey } from '@loomtiq/auth';
import type { BadgeData, PersonFloorState } from '@loomtiq/contracts';
import { z } from 'zod';
import { badgesSave, pinsSave } from '../domain/permissions';
import { findUser } from '../infra/repository';
import { guard, mapIdentity, notFound, read, type AdminDeps, type AdminPrincipal } from './admin';

const SAVE_BADGES = permissionKey(badgesSave);
const SAVE_PINS = permissionKey(pinsSave);

const personIdSchema = z.uuid();

/**
 * One person's floor state for the Floor sign-in screen: the badge they hold now and where their
 * PIN stands, never the QR text or the PIN. Either floor key is enough to read, and the caller
 * needs a corporate assignment. It is a read: IAM owns the state, so nothing is written or audited.
 */
export async function readPersonFloorState(
  deps: AdminDeps,
  principal: AdminPrincipal,
  personId: string,
): Promise<{ ['data']: PersonFloorState }> {
  const ready = guardEitherKey(deps, principal);
  const floor = deps.floor;
  if (!floor) {
    throw notFound();
  }
  const parsed = personIdSchema.safeParse(personId);
  if (!parsed.success) {
    // An id that is not a UUID names no person, as for a device.
    throw notFound();
  }
  const person = await read(deps, ready, (tx) => findUser(tx, parsed.data));
  if (!person) {
    throw notFound();
  }
  const input = { organizationId: ready.auth.tenantId, userId: parsed.data };
  try {
    const held = await floor.readBadge(input);
    const pin = await floor.readPinState(input);
    return { ['data']: { badge: held === null ? null : toBadgeData(input.userId, held), pin } };
  } catch (error) {
    throw mapIdentity(error);
  }
}

/** The badge key or the PIN key opens the read; a caller with neither is refused for the PIN key. */
function guardEitherKey(deps: AdminDeps, principal: AdminPrincipal) {
  const key = principal.permissions.has(SAVE_BADGES) ? SAVE_BADGES : SAVE_PINS;
  guard(deps, principal, key);
  return principal;
}

function toBadgeData(userId: string, held: { issuedAt: Date; expiresAt: Date | null }): BadgeData {
  return {
    userId,
    issuedAt: held.issuedAt.toISOString(),
    expiresAt: held.expiresAt === null ? null : held.expiresAt.toISOString(),
  };
}
