import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import type { PushPlatform } from '@loomtiq/contracts';
import { pushDevice } from './schema';

/** The device row as it was before a registration replaced it. */
export interface PushDeviceBefore {
  readonly userId: string;
  readonly platform: string;
  readonly appVersion: string;
}

export interface SavePushDeviceInput {
  readonly userId: string;
  readonly deviceInstallId: string;
  readonly platform: PushPlatform;
  readonly token: string;
  readonly appVersion: string;
  readonly stamp: WriteStamp;
}

/** One token a person can be sent a notification on. */
export interface PushToken {
  readonly userId: string;
  readonly deviceInstallId: string;
  readonly platform: string;
  readonly token: string;
}

/**
 * Stores the token of a device. The same install id again replaces the row, whoever held it: the
 * device now belongs to `userId`. `before` is null when the device is new.
 */
export async function savePushDevice(
  tx: AppDatabase,
  input: SavePushDeviceInput,
): Promise<{ id: string; before: PushDeviceBefore | null }> {
  const inserted = await tx
    .insert(pushDevice)
    .values({
      ...stampInsert(input.stamp),
      userId: input.userId,
      deviceInstallId: input.deviceInstallId,
      platform: input.platform,
      token: input.token,
      appVersion: input.appVersion,
    })
    .onConflictDoNothing({ target: [pushDevice.tenantId, pushDevice.deviceInstallId] })
    .returning({ id: pushDevice.id });
  const created = inserted[0];
  if (created) {
    return { id: created.id, before: null };
  }
  const [stored] = await tx
    .select({
      id: pushDevice.id,
      userId: pushDevice.userId,
      platform: pushDevice.platform,
      appVersion: pushDevice.appVersion,
      version: pushDevice.version,
    })
    .from(pushDevice)
    .where(eq(pushDevice.deviceInstallId, input.deviceInstallId))
    .for('update');
  if (!stored) {
    throw new Error(
      `Push device ${input.deviceInstallId} was not visible after the insert conflicted.`,
    );
  }
  await tx
    .update(pushDevice)
    .set({
      ...stampUpdate({ ...input.stamp, version: stored.version + 1 }),
      userId: input.userId,
      platform: input.platform,
      token: input.token,
      appVersion: input.appVersion,
    })
    .where(eq(pushDevice.id, stored.id));
  return {
    id: stored.id,
    before: { userId: stored.userId, platform: stored.platform, appVersion: stored.appVersion },
  };
}

/** Removes the device of `userId`. A device that now belongs to someone else is left alone. */
export async function deletePushDevice(
  tx: AppDatabase,
  input: { userId: string; deviceInstallId: string },
): Promise<{ id: string } | null> {
  const removed = await tx
    .delete(pushDevice)
    .where(
      and(
        eq(pushDevice.deviceInstallId, input.deviceInstallId),
        eq(pushDevice.userId, input.userId),
      ),
    )
    .returning({ id: pushDevice.id });
  return removed[0] ?? null;
}

/** The tokens of these people, one query. The host sends notifications to them. */
export async function pushTokensForUsers(
  tx: AppDatabase,
  userIds: readonly string[],
): Promise<PushToken[]> {
  if (userIds.length === 0) {
    return [];
  }
  return tx
    .select({
      userId: pushDevice.userId,
      deviceInstallId: pushDevice.deviceInstallId,
      platform: pushDevice.platform,
      token: pushDevice.token,
    })
    .from(pushDevice)
    .where(inArray(pushDevice.userId, [...userIds]))
    .orderBy(asc(pushDevice.userId), asc(pushDevice.deviceInstallId));
}

/** A device row removed because its token was refused. */
export interface RemovedPushDevice {
  readonly id: string;
  readonly userId: string;
  readonly deviceInstallId: string;
}

/** Removes every device that holds one of these tokens, whoever it belongs to. */
export async function deletePushDevicesByToken(
  tx: AppDatabase,
  tokens: readonly string[],
): Promise<RemovedPushDevice[]> {
  return tx
    .delete(pushDevice)
    .where(inArray(pushDevice.token, [...tokens]))
    .returning({
      id: pushDevice.id,
      userId: pushDevice.userId,
      deviceInstallId: pushDevice.deviceInstallId,
    });
}
