import { and, asc, count, desc, eq, gt, isNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import type { IamDatabase } from './db.js';
import { floorDevice, floorRecent, login, user } from './schema.js';

/** A person on a device's recent list: names only, never a role, a code, a hash or a token. */
export interface RecentPerson {
  userId: string;
  displayName: string;
  initials: string;
}

interface DeviceScope {
  organizationId: string;
  deviceId: string;
}

export interface NoteRecentInput extends DeviceScope {
  userId: string;
}

export interface ListRecentInput extends DeviceScope {
  limit: number;
}

/** How many words of a name give a letter to the initials. */
const INITIALS_WORDS = 2;

/** The first letter of the first two words of the name, upper case, as the sign-in page shows them. */
export function initialsOf(displayName: string): string {
  return displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, INITIALS_WORDS)
    .map((word) => Array.from(word)[0]?.toUpperCase() ?? '')
    .join('');
}

/** Builds the list entry from the person's name, so no other field of the row can reach a caller. */
export function toRecentPerson(person: { userId: string; name: string }): RecentPerson {
  return {
    userId: person.userId,
    displayName: person.name,
    initials: initialsOf(person.name),
  };
}

/**
 * Remembers that the person signed in on the device now, and says whether it did. A repeat moves
 * the person's one row to the front. A device that is revoked or belongs to another organisation,
 * and a person who has no login in the device's organisation, are not noted.
 */
export async function noteRecent(db: IamDatabase, input: NoteRecentInput): Promise<boolean> {
  const [allowed] = await db
    .select({ deviceId: floorDevice.id })
    .from(floorDevice)
    .innerJoin(
      login,
      and(eq(login.organizationId, floorDevice.organizationId), eq(login.userId, input.userId)),
    )
    .where(
      and(
        eq(floorDevice.organizationId, input.organizationId),
        eq(floorDevice.id, input.deviceId),
        isNull(floorDevice.revokedAt),
      ),
    );
  if (!allowed) {
    return false;
  }
  const lastSignedInAt = new Date();
  await db
    .insert(floorRecent)
    .values({ deviceId: input.deviceId, userId: input.userId, lastSignedInAt })
    .onConflictDoUpdate({
      target: [floorRecent.deviceId, floorRecent.userId],
      set: { lastSignedInAt },
    });
  return true;
}

/**
 * The people who signed in on the device, newest first, up to `limit`. Only people whose login is
 * active are listed, and a revoked device or one of another organisation lists nobody.
 */
export async function listRecent(db: IamDatabase, input: ListRecentInput): Promise<RecentPerson[]> {
  const rows = await db
    .select({ userId: floorRecent.userId, name: user.name })
    .from(floorRecent)
    .innerJoin(
      floorDevice,
      and(
        eq(floorDevice.id, floorRecent.deviceId),
        eq(floorDevice.organizationId, input.organizationId),
        isNull(floorDevice.revokedAt),
      ),
    )
    .innerJoin(
      login,
      and(
        eq(login.userId, floorRecent.userId),
        eq(login.organizationId, floorDevice.organizationId),
        isNull(login.disabledAt),
      ),
    )
    .innerJoin(user, eq(user.id, floorRecent.userId))
    .where(eq(floorRecent.deviceId, input.deviceId))
    .orderBy(desc(floorRecent.lastSignedInAt), asc(floorRecent.userId))
    .limit(input.limit);
  return rows.map(toRecentPerson);
}

export interface IsRecentInput extends NoteRecentInput {
  /** How many people count as recent: the tile may be a few places further down than what is shown. */
  window: number;
}

/**
 * Whether the person has a row on the device and fewer than `window` active other people signed
 * in there more recently (the order of `listRecent`). The person's own login may be disabled: a
 * tile shown earlier may be answered after that, and the check then says so. A value that is not a
 * user id, and a revoked device, are not recent.
 */
export async function isRecentOnDevice(db: IamDatabase, input: IsRecentInput): Promise<boolean> {
  if (!z.uuid().safeParse(input.userId).success) {
    return false;
  }
  const [own] = await db
    .select({ lastSignedInAt: floorRecent.lastSignedInAt })
    .from(floorRecent)
    .innerJoin(
      floorDevice,
      and(
        eq(floorDevice.id, floorRecent.deviceId),
        eq(floorDevice.organizationId, input.organizationId),
        isNull(floorDevice.revokedAt),
      ),
    )
    .where(and(eq(floorRecent.deviceId, input.deviceId), eq(floorRecent.userId, input.userId)));
  if (!own) {
    return false;
  }
  const [newer] = await db
    .select({ count: count() })
    .from(floorRecent)
    .innerJoin(
      login,
      and(
        eq(login.userId, floorRecent.userId),
        eq(login.organizationId, input.organizationId),
        isNull(login.disabledAt),
      ),
    )
    .where(
      and(
        eq(floorRecent.deviceId, input.deviceId),
        or(
          gt(floorRecent.lastSignedInAt, own.lastSignedInAt),
          and(
            eq(floorRecent.lastSignedInAt, own.lastSignedInAt),
            lt(floorRecent.userId, input.userId),
          ),
        ),
      ),
    );
  return (newer?.count ?? 0) < input.window;
}
