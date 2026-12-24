import {
  actionableDeliveryStatuses,
  deliveryRowSchema,
  errorQueueStatuses,
  integrationOperationErrors,
  inventoryReadLimits,
  type Deliveries,
  type DeliveryActionResult,
  type DeliveryDetail,
  type DeliveryStatus,
  type Health,
  type IgnoreDelivery,
  type IntegrationBacklog,
  type MarkPostedManually,
  type RetryDeliveries,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import type { DeliveriesRequest, IntegrationWriteResult } from './integration-api';
import { samplePerson } from './integration-sample';
import { MemoryReceipts } from './memory-receipts';

type ActionAnswer = Promise<IntegrationWriteResult<DeliveryActionResult>>;

const actionable: readonly DeliveryStatus[] = actionableDeliveryStatuses;
const queueStatuses: readonly DeliveryStatus[] = errorQueueStatuses;

/** The deliveries of the sample store, with the server's rule for what a person may still act on. */
export class MemoryDeliveries {
  private readonly byId: Map<string, DeliveryDetail>;
  private readonly receipts = new MemoryReceipts<DeliveryActionResult>();

  constructor(deliveries: readonly DeliveryDetail[]) {
    this.byId = new Map(deliveries.map((delivery) => [delivery.deliveryId, delivery]));
  }

  /** The error queue. A page token is the place of its first row. */
  queue({ connectionId, pageToken }: DeliveriesRequest): Promise<Deliveries> {
    const open = this.open().filter(
      ({ connection }) => connectionId === undefined || connection.id === connectionId,
    );
    const start = Number(pageToken ?? 0);
    const end = start + inventoryReadLimits.pageSizeDefault;
    return Promise.resolve({
      rows: open.slice(start, end).map((delivery) => deliveryRowSchema.parse(delivery)),
      nextPageToken: end < open.length ? String(end) : null,
      openCount: open.length,
    });
  }

  find(deliveryId: string): Promise<DeliveryDetail> {
    const delivery = this.byId.get(deliveryId);
    return delivery === undefined
      ? Promise.reject(new Error(`The sample store has no delivery ${deliveryId}.`))
      : Promise.resolve(structuredClone(delivery));
  }

  /** The health rows with the open errors that are in the queue now. */
  withOpenErrorCounts(rows: Health['rows']): Health['rows'] {
    const open = this.open();
    return rows.map((row) => {
      const ofConnection = open.filter(({ connection }) => connection.id === row.connection.id);
      return {
        ...row,
        openErrors: ofConnection.length,
        flows: row.flows.map((flow) => ({
          ...flow,
          openErrors: ofConnection.filter(({ flowKey }) => flowKey === flow.flowKey).length,
        })),
      };
    });
  }

  /**
   * The samples were queued long ago and a retry keeps that time, so every one counted is old.
   * Only a retry puts one on its way, with status queued.
   */
  backlog(): IntegrationBacklog {
    const failed = this.open().length;
    const pending = [...this.byId.values()].filter(({ status }) => status === 'queued').length;
    return { pending, failed, olderThanOneDay: pending + failed };
  }

  retry(command: RetryDeliveries): ActionAnswer {
    return this.change(command, { status: 'queued' });
  }

  ignore(command: IgnoreDelivery): ActionAnswer {
    return this.change(command, {
      status: 'ignored',
      closedBy: samplePerson,
      closeReason: command.reason,
    });
  }

  markPosted(command: MarkPostedManually): ActionAnswer {
    return this.change(command, {
      status: 'marked_posted',
      closedBy: samplePerson,
      externalReference: {
        system: 'file',
        documentNumber: command.documentNumber,
        year: command.year,
        lines: [],
        unitMappingsVersion: null,
        sandbox: false,
      },
    });
  }

  private open(): DeliveryDetail[] {
    return [...this.byId.values()].filter(({ status }) => queueStatuses.includes(status));
  }

  /** Changes every document named, or none when one of them is no longer open. */
  private change(
    command: RetryDeliveries | IgnoreDelivery | MarkPostedManually,
    changes: Partial<DeliveryDetail>,
  ): ActionAnswer {
    return this.receipts.answer(command, () => {
      const isBatch = 'deliveryIds' in command;
      const deliveryIds = isBatch ? command.deliveryIds : [command.deliveryId];
      const deliveries: DeliveryDetail[] = [];
      for (const [index, deliveryId] of deliveryIds.entries()) {
        const delivery = this.byId.get(deliveryId);
        if (delivery === undefined || !actionable.includes(delivery.status)) {
          const field = isBatch ? `deliveryIds.${index}` : 'deliveryId';
          return writeRefusal(integrationOperationErrors.deliveryNotOpen, field);
        }
        deliveries.push(delivery);
      }
      for (const delivery of deliveries) {
        this.byId.set(delivery.deliveryId, { ...delivery, ...changes });
      }
      return { ok: true, result: { commandId: command.commandId, deliveryIds } };
    });
  }
}
