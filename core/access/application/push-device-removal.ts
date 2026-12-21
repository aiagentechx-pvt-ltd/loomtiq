import { permissionKey } from '@loomtiq/auth';
import {
  executeWrite,
  type VersionedRecord,
  type WriteCaller,
  type WriteCommand,
} from '@loomtiq/write';
import { z } from 'zod';
import { pushDeviceEdit } from '../domain/permissions';
import { deletePushDevicesByToken, type RemovedPushDevice } from '../infra/push-device-repository';

const PUSH_DEVICE_EDIT = permissionKey(pushDeviceEdit);

const removalSchema = z.object({ tokens: z.array(z.string().min(1)).min(1).max(500) });

const removedCountSchema = z.object({ removed: z.number().int() });

type Removal = z.infer<typeof removalSchema>;

interface RemovalRecord extends VersionedRecord {
  readonly removed: readonly RemovedPushDevice[];
}

/** Raised inside the write to roll it back: no device held the tokens, so there is nothing to audit. */
class NothingToRemove extends Error {}

/**
 * Removes the devices whose token the push service refused as dead, and returns how many were
 * removed. The caller is a system caller for the tenant of the message, holding only
 * `access.push-device.edit`. A token that is already gone removes nothing and writes nothing.
 * The token is a credential, so the audit row names the person and device and never the token.
 */
export async function removeDeadPushTokens(
  caller: WriteCaller,
  tokens: readonly string[],
): Promise<number> {
  try {
    const written = await executeWrite(caller, removalCommand(), { tokens });
    return removedCountSchema.parse(written.data).removed;
  } catch (error) {
    if (error instanceof NothingToRemove) {
      return 0;
    }
    throw error;
  }
}

function removalCommand(): WriteCommand<Removal, RemovalRecord> {
  return {
    module: 'access',
    entity: 'push_device',
    permission: { kind: 'catalogue', key: PUSH_DEVICE_EDIT },
    schema: removalSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const removed = await deletePushDevicesByToken(session.tx, session.input.tokens);
      const first = removed[0];
      if (!first) {
        throw new NothingToRemove();
      }
      return {
        id: first.id,
        version: 1,
        updatedAt: session.stamp.at,
        updatedBy: session.actor.label,
        removed,
      };
    },
    auditedRows: (_session, record) =>
      record.removed.map((device) => ({
        entity: 'push_device',
        entityId: device.id,
        action: 'delete',
        branchId: null,
        fields: [
          { field: 'device_install_id', after: device.deviceInstallId },
          { field: 'user_id', before: device.userId },
        ],
      })),
    toData: (record) => ({ removed: record.removed.length }),
  };
}
