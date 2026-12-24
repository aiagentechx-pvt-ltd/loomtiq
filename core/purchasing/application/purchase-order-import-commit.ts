import {
  orderImportCommitResultSchema,
  orderImportErrors,
  type ImportPurchaseOrderInput,
  type OrderImportCommitResult,
  type OrderImportOrder,
  type PurchaseOrderImportPreview,
} from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import type { MappedRow } from '@loomtiq/migration';
import { executeCommand, WriteError, WriteErrorCode, type WriteCaller } from '@loomtiq/write';
import { PurchasingRefusal } from './errors';
import type { PurchasingCommandOptions } from './options';
import type { NamedRecord } from './ports';
import { importPurchaseOrderCommand, purchaseOrderSourceCommandId } from './purchase-order-import';
import { parsePurchaseOrderImport } from './purchase-order-import-parse';
import {
  lookupNamedByCodesInChunks,
  previewPurchaseOrderImport,
} from './purchase-order-import-preview';
import { quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

function assertCommitable(preview: PurchaseOrderImportPreview): void {
  const refused = preview.rows.filter((row) => row.outcome === 'refused');
  if (refused.length > 0) {
    throw new PurchasingRefusal(
      orderImportErrors.rowsRefused,
      refused.map((row) => ({ field: `rows.${row.rowNumber}`, detail: row.issues[0]?.code })),
    );
  }
}

function currencyOf(rows: readonly MappedRow[]): string | null {
  const raw = rows[0]?.values['currency']?.trim();
  if (raw === undefined || raw === '') return null;
  return raw.toUpperCase();
}

function unitPriceOf(
  values: MappedRow['values'],
  currency: string | null,
): ImportPurchaseOrderInput['lines'][number]['unitPrice'] {
  const amount = values['unitPrice'];
  const unit = values['unit'];
  if (amount === undefined || currency === null || unit === undefined) return null;
  return { amount: plainString(parseDecimal(amount)), currency, unit };
}

function importBodyOf(args: {
  readonly order: OrderImportOrder;
  readonly mapped: readonly MappedRow[];
  readonly itemsByCode: ReadonlyMap<string, NamedRecord>;
  readonly sourceSystemKey: string;
}): ImportPurchaseOrderInput {
  const { order, mapped, itemsByCode, sourceSystemKey } = args;
  if (order.supplier === null || order.orderDate === null) {
    throw new Error(`Order ${order.orderNumber} is not ready to import.`);
  }
  const ofOrder = mapped.filter((row) => row.values['orderNumber'] === order.orderNumber);
  const currency = currencyOf(ofOrder);
  const source = { systemKey: sourceSystemKey, externalId: order.orderNumber };
  return {
    commandId: purchaseOrderSourceCommandId(source),
    supplierId: order.supplier.id,
    orderDate: order.orderDate,
    currency,
    note: null,
    source,
    lines: ofOrder.map((row) => {
      const itemCode = row.values['itemCode'];
      const quantity = row.values['quantity'];
      const unit = row.values['unit'];
      const item = itemCode === undefined ? undefined : itemsByCode.get(itemCode.toLowerCase());
      if (item === undefined || quantity === undefined || unit === undefined) {
        throw new Error(`Order ${order.orderNumber} row ${row.rowNumber} is not ready to import.`);
      }
      return {
        itemId: item.id,
        orderedQuantity: quantityOf(quantity, unit),
        expectedDate: row.values['expectedDate'] ?? null,
        unitPrice: unitPriceOf(row.values, currency),
        note: row.values['lineNote'] ?? null,
      };
    }),
  };
}

function arrivedIssue(orderNumber: string): OrderImportCommitResult['orders'][number]['issue'] {
  return {
    code: orderImportErrors.alreadyArrived.code,
    field: 'source.externalId',
    message: orderImportErrors.alreadyArrived.message,
    value: orderNumber,
  };
}

/**
 * The order was imported before: its source is taken, or its command id was used with other contents
 * because the order changed since.
 */
function isAlreadyArrived(error: unknown): boolean {
  if (error instanceof PurchasingRefusal) {
    return error.refusalCode === orderImportErrors.alreadyArrived.code;
  }
  return error instanceof WriteError && error.code === WriteErrorCode.idempotencyConflict;
}

async function importOneOrder(args: {
  readonly writer: WriteCaller;
  readonly options: PurchasingCommandOptions;
  readonly order: OrderImportOrder;
  readonly mapped: readonly MappedRow[];
  readonly itemsByCode: ReadonlyMap<string, NamedRecord>;
  readonly sourceSystemKey: string;
}): Promise<OrderImportCommitResult['orders'][number]> {
  const body = importBodyOf(args);
  try {
    const imported = await executeCommand(
      args.writer,
      importPurchaseOrderCommand(args.options),
      body,
    );
    return {
      orderNumber: args.order.orderNumber,
      outcome: args.order.existingOrder ? 'replayed' : 'created',
      purchaseOrderId: imported.data.purchaseOrderId,
      number: imported.data.number,
      issue: null,
    };
  } catch (error) {
    if (isAlreadyArrived(error)) {
      return {
        orderNumber: args.order.orderNumber,
        outcome: 'refused',
        purchaseOrderId: null,
        number: null,
        issue: arrivedIssue(args.order.orderNumber),
      };
    }
    throw error;
  }
}

/** Re-runs the preview, then imports each ready order with its derived command id. */
export async function commitPurchaseOrderImport(args: {
  readonly reader: PurchasingReadCaller;
  readonly writer: WriteCaller;
  readonly options: PurchasingCommandOptions;
  readonly payload: unknown;
  readonly fileBytes: Uint8Array;
}): Promise<OrderImportCommitResult> {
  const preview = await previewPurchaseOrderImport(args.reader, {
    payload: args.payload,
    fileBytes: args.fileBytes,
  });
  assertCommitable(preview);
  const { request, mapped } = await parsePurchaseOrderImport(args.reader, {
    payload: args.payload,
    fileBytes: args.fileBytes,
  });
  const itemCodes = [
    ...new Set(
      mapped.map((row) => row.values['itemCode']).filter((code): code is string => !!code),
    ),
  ];
  const items = await readInScope(args.reader, (tx) =>
    lookupNamedByCodesInChunks(args.reader.ports.lookupItemsByCode, tx, itemCodes),
  );
  const itemsByCode = new Map(items.map((item) => [item.code.toLowerCase(), item]));
  const orders: OrderImportCommitResult['orders'] = [];
  for (const order of preview.orders) {
    orders.push(
      await importOneOrder({
        writer: args.writer,
        options: args.options,
        order,
        mapped,
        itemsByCode,
        sourceSystemKey: request.sourceSystemKey,
      }),
    );
  }
  return orderImportCommitResultSchema.parse({ orders });
}
