import { permissionKey } from '@loomtiq/auth';
import {
  actionableDeliveryStatuses,
  deliveryActionResultSchema,
  ignoreDeliverySchema,
  integrationOperationErrors,
  markPostedManuallySchema,
  retryDeliveriesSchema,
  type DeliveryActionResult,
  type DeliveryStatus,
  type IgnoreDelivery,
  type MarkPostedManually,
  type RetryDeliveries,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, CommandDefinition, WriteStamp } from '@loomtiq/write';
import { deliverySave } from '../domain/permissions';
import { findConnection } from '../infra/connection-queries';
import { lockDeliveries, updateDeliveries, type DeliveryRow } from '../infra/delivery-repository';
import { deliveryAudit } from './connection-audit';
import { connectionNotFound } from './connections';
import { IntegrationRefusal } from './refusal';

/** What the commands share by which a person retries, ignores or marks a delivery posted. */
const deliveryCommand = {
  module: 'integration',
  permission: { kind: 'catalogue', key: permissionKey(deliverySave) },
  resultSchema: deliveryActionResultSchema,
} as const;

const actionable: readonly DeliveryStatus[] = actionableDeliveryStatuses;

/** A delivery the command names, and the field that names it. */
interface NamedDelivery {
  readonly deliveryId: string;
  readonly field: string;
}

/** Locks the deliveries, and refuses the command when a person may not act on every one of them. */
async function lockedForPerson(
  tx: AppDatabase,
  named: readonly NamedDelivery[],
): Promise<DeliveryRow[]> {
  const locked = await lockDeliveries(
    tx,
    named.map(({ deliveryId }) => deliveryId),
  );
  const statuses = new Map(locked.map(({ id, status }) => [id, status]));
  // The database answers an id in lower case, however it was asked for.
  const refused = named.flatMap(({ deliveryId, field }) => {
    const status = statuses.get(deliveryId.toLowerCase());
    return status !== undefined && actionable.includes(status)
      ? []
      : [{ field, detail: `${deliveryId} is ${status ?? 'not found'}` }];
  });
  if (refused.length > 0) {
    throw new IntegrationRefusal(integrationOperationErrors.deliveryNotOpen, refused);
  }
  return locked;
}

async function lockedOne(tx: AppDatabase, deliveryId: string): Promise<DeliveryRow> {
  const [locked] = await lockedForPerson(tx, [{ deliveryId, field: 'deliveryId' }]);
  if (!locked) {
    throw new Error(`Delivery ${deliveryId} was locked and is not there.`);
  }
  return locked;
}

/** Stores a change to each locked delivery, with one audit row for each. */
async function changeDeliveries(
  tx: AppDatabase,
  locked: readonly DeliveryRow[],
  {
    change,
    stamp,
  }: {
    readonly change: (before: DeliveryRow) => Partial<DeliveryRow>;
    readonly stamp: WriteStamp;
  },
): Promise<AuditedRow[]> {
  const changes = locked.map((before) => ({
    before,
    after: { ...before, ...change(before), version: before.version + 1 },
  }));
  await updateDeliveries(
    tx,
    changes.map(({ after }) => after),
    stamp,
  );
  return changes.map(({ before, after }) => deliveryAudit(before, { before, after }));
}

/**
 * A `waiting` delivery keeps its error: when the last send may have arrived, the worker still has to
 * know. A person who retries a `held` one says that it did not arrive.
 */
const queuedAgain = (before: DeliveryRow): Partial<DeliveryRow> => ({
  status: 'queued',
  dataTries: 0,
  nextAttemptAt: null,
  ...(before.status === 'waiting' ? {} : { errorClass: null, errorMessage: null }),
});

/** Queues the deliveries again, at the place they had. All of them, or none. */
export function retryDeliveriesCommand(): CommandDefinition<RetryDeliveries, DeliveryActionResult> {
  return {
    ...deliveryCommand,
    name: 'retry_deliveries',
    schema: retryDeliveriesSchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input, stamp }) => {
      const { commandId, deliveryIds } = input;
      const named = deliveryIds.map((deliveryId, index) => ({
        deliveryId,
        field: `deliveryIds.${index}`,
      }));
      const locked = await lockedForPerson(tx, named);
      return {
        result: { commandId, deliveryIds },
        auditedRows: await changeDeliveries(tx, locked, { change: queuedAgain, stamp }),
      };
    },
  };
}

/** What closing a delivery writes. Only a waiting delivery has a next attempt, so that is cleared. */
const closedByPerson = ({ id, label }: { readonly id: string; readonly label: string }) => ({
  nextAttemptAt: null,
  closedById: id,
  closedByName: label,
});

/** Closes a delivery that is not to be sent any more. A reversal of it is not sent either. */
export function ignoreDeliveryCommand(): CommandDefinition<IgnoreDelivery, DeliveryActionResult> {
  return {
    ...deliveryCommand,
    name: 'ignore_delivery',
    schema: ignoreDeliverySchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input, stamp, actor }) => {
      const { commandId, deliveryId, reason } = input;
      const change = () => ({
        ...closedByPerson(actor),
        status: 'ignored' as const,
        closeReason: reason,
      });
      const locked = await lockedOne(tx, deliveryId);
      return {
        result: { commandId, deliveryIds: [deliveryId] },
        auditedRows: await changeDeliveries(tx, [locked], { change, stamp }),
      };
    },
  };
}

/** Closes a delivery that a person posted in the external system, with the number it got there. */
export function markPostedManuallyCommand(): CommandDefinition<
  MarkPostedManually,
  DeliveryActionResult
> {
  return {
    ...deliveryCommand,
    name: 'mark_posted_manually',
    schema: markPostedManuallySchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input, stamp, actor }) => {
      const { commandId, deliveryId, documentNumber, year } = input;
      const locked = await lockedOne(tx, deliveryId);
      const connection = await findConnection(tx, locked.connectionId);
      if (!connection) {
        throw connectionNotFound(locked.connectionId);
      }
      const change = () => ({
        ...closedByPerson(actor),
        status: 'marked_posted' as const,
        // A person posts in the real system, and uses no mapping.
        sandbox: false,
        unitMappingsVersion: null,
        externalSystem: connection.adapterKey,
        externalDocumentNumber: documentNumber,
        externalYear: year,
        externalLines: [],
      });
      return {
        result: { commandId, deliveryIds: [deliveryId] },
        auditedRows: await changeDeliveries(tx, [locked], { change, stamp }),
      };
    },
  };
}
