import type { AppDatabase } from '@loomtiq/db';
import type { OutboundRecordKind } from '@loomtiq/contracts';
import type { GoodsReceiptOfEvent } from '../domain/goods-receipt-lines';
import { orderingKeyOf } from '../domain/intake-plan';
import { masterIdsOf } from '../domain/master-ids';
import {
  buildOutboundRecord,
  GOODS_RECEIPT_DOCUMENT,
  type MasterCodes,
  type RecordSource,
} from '../domain/outbound-record';
import { OutboundRecordProblem } from '../domain/outbound-record-problem';
import { MESSAGE_LENGTH } from '../infra/delivery-schema';
import type { NewDelivery } from '../infra/delivery-repository';
import type { IntegrationPorts, OutboxEvent } from './ports';

export type RecordPorts = Pick<IntegrationPorts, 'masters' | 'goodsReceipts'>;

interface TakenEvent {
  readonly event: OutboxEvent;
  readonly flowKey: OutboundRecordKind;
}

/** The goods receipt a receipt was posted for. Null for any other event. */
function goodsReceiptIdOf({ event, flowKey }: TakenEvent): string | null {
  const { sourceDocument } = event.payload;
  return flowKey === 'goods_receipt' && sourceDocument?.type === GOODS_RECEIPT_DOCUMENT
    ? sourceDocument.id
    : null;
}

/** The record, or the reason it cannot be built: that is a fault of the document, for a person to see. */
function builtRecord(source: RecordSource) {
  try {
    return { status: 'queued', record: buildOutboundRecord(source) } as const;
  } catch (error) {
    if (!(error instanceof OutboundRecordProblem)) {
      throw error;
    }
    return {
      status: 'error',
      errorClass: 'data',
      errorMessage: error.message.slice(0, MESSAGE_LENGTH),
      dataTries: 1,
    } as const;
  }
}

function draftOf(
  taken: TakenEvent,
  masters: MasterCodes,
  goodsReceipts: ReadonlyMap<string, GoodsReceiptOfEvent>,
): NewDelivery {
  const { event, flowKey } = taken;
  const { movementId, sourceDocument, businessDate } = event.payload;
  const goodsReceiptId = goodsReceiptIdOf(taken);
  return {
    flowKey,
    sourceEventId: event.eventId,
    sourceEventName: event.eventName,
    sourceMovementId: movementId,
    orderingKey: orderingKeyOf(event.payload),
    documentCode: sourceDocument?.code ?? null,
    businessDate,
    record: null,
    errorClass: null,
    errorMessage: null,
    dataTries: 0,
    ...builtRecord({
      event: event.payload,
      flowKey,
      masters,
      goodsReceipt: goodsReceiptId === null ? null : (goodsReceipts.get(goodsReceiptId) ?? null),
    }),
  };
}

/** The deliveries of these events, with their records. Codes and goods receipts are read once for all. */
export async function draftDeliveries(
  tx: AppDatabase,
  ports: RecordPorts,
  { branchId, taken }: { readonly branchId: string; readonly taken: readonly TakenEvent[] },
): Promise<NewDelivery[]> {
  if (taken.length === 0) {
    return [];
  }
  const ids = masterIdsOf(taken.map(({ event }) => event.payload));
  const masters = await ports.masters(tx, { ...ids, branchId });
  const goodsReceipts = await ports.goodsReceipts(
    tx,
    taken.map(goodsReceiptIdOf).filter((id) => id !== null),
  );
  return taken.map((takenEvent) => draftOf(takenEvent, masters, goodsReceipts));
}
