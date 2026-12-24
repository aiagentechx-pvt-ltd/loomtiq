import { permissionKey } from '@loomtiq/auth';
import {
  confirmPurchaseOrderSchema,
  documentNumberErrors,
  inventoryCommandErrors,
  itemMasterMessages,
  orderImportErrors,
  purchaseOrderResultSchema,
  purchasingCommandErrors,
  savePurchaseOrderSchema,
  type ConfirmPurchaseOrderInput,
  type PurchaseOrderResult,
  type SavePurchaseOrderInput,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { allocate } from '@loomtiq/numbering';
import {
  isUniqueViolationOn,
  refuseUniqueViolation,
  type CommandDefinition,
  type CommandSession,
  type WriteStamp,
} from '@loomtiq/write';
import { purchaseOrderApprove, purchaseOrderSave } from '../domain/permissions';
import {
  confirmPurchaseOrderRow,
  findPurchaseOrder,
  insertPurchaseOrder,
  PURCHASE_ORDER_NUMBER_INDEX,
  PURCHASE_ORDER_LINE_PRIMARY_KEY,
  PURCHASE_ORDER_SOURCE_INDEX,
  type NewPurchaseOrderLine,
  type PurchaseOrderRecord,
} from '../infra/purchase-order-repository';
import { assertBranchInScope, invalid, notFound, refuseWith, versionConflict } from './errors';
import type { PurchasingCommandOptions } from './options';
import { assertEntryDecimals } from './quantity-decimals';
import { refuseStoredLineId } from './stored-line-id';

const DEFAULT_SOURCE_SYSTEM = 'loomtiq';
const PURCHASE_ORDER_NUMBER = 'purchase_order';
const SOURCE_FIELD = 'source.externalId';

type OrderSource = NonNullable<SavePurchaseOrderInput['source']>;

/** Refuses a second order from one source document, naming the document's external id. */
export function refuseArrived(source: OrderSource): never {
  return refuseWith(orderImportErrors.alreadyArrived, SOURCE_FIELD, source.externalId);
}

/** Two saves can race on one source or one line id, so the unique indexes have the last word. */
async function insertOrderOrRefuse(
  tx: AppDatabase,
  source: OrderSource | null,
  draft: Parameters<typeof insertPurchaseOrder>[1],
): Promise<void> {
  try {
    await insertPurchaseOrder(tx, draft);
  } catch (error) {
    if (source !== null && isUniqueViolationOn(error, PURCHASE_ORDER_SOURCE_INDEX)) {
      refuseArrived(source);
    }
    refuseStoredLineId(error, PURCHASE_ORDER_LINE_PRIMARY_KEY);
    throw error;
  }
}

async function checkSuppliersAndItems(
  options: PurchasingCommandOptions,
  session: Pick<CommandSession<SavePurchaseOrderInput>, 'tx' | 'input' | 'scope'>,
): Promise<void> {
  const { tx, input, scope } = session;
  const suppliers = await options.ports.lookupSuppliers(tx, [input.supplierId]);
  if (suppliers.get(input.supplierId)?.active !== true) {
    refuseWith(purchasingCommandErrors.supplierInactive, 'supplierId');
  }
  const items = await options.ports.lookupItems(
    tx,
    input.lines.map((line) => line.itemId),
  );
  input.lines.forEach((line, index) => {
    if (items.get(line.itemId)?.active !== true) {
      throw invalid(`lines.${index}.itemId`, itemMasterMessages.itemInactive);
    }
    if (line.variantId !== null) {
      throw invalid(`lines.${index}.variantId`, inventoryCommandErrors.notSupportedYet.message);
    }
  });
  await assertEntryDecimals(options.ports, tx, {
    scope,
    branchId: options.branchId,
    lines: input.lines.map((line, index) => ({
      field: `lines.${index}.orderedQuantity`,
      quantity: line.orderedQuantity,
    })),
  });
}

function toNewLine(
  line: SavePurchaseOrderInput['lines'][number],
  index: number,
): NewPurchaseOrderLine {
  return {
    id: line.lineId ?? uuidv7(),
    lineNumber: index + 1,
    itemId: line.itemId,
    orderedValue: line.orderedQuantity.value,
    orderedUnit: line.orderedQuantity.unit,
    expectedDate: line.expectedDate,
    unitPriceAmount: line.unitPrice?.amount ?? null,
    unitPriceCurrency: line.unitPrice?.currency ?? null,
    note: line.note,
  };
}

export function savePurchaseOrderCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<SavePurchaseOrderInput, PurchaseOrderResult> {
  return {
    module: 'purchasing',
    name: 'save_purchase_order',
    permission: { kind: 'catalogue', key: permissionKey(purchaseOrderSave) },
    schema: savePurchaseOrderSchema,
    commandId: (input) => input.commandId,
    resultSchema: purchaseOrderResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      if (input.purchaseOrderId !== null) {
        throw invalid('purchaseOrderId', inventoryCommandErrors.notSupportedYet.message);
      }
      await checkSuppliersAndItems(options, { tx, input, scope });
      const id = uuidv7();
      await insertOrderOrRefuse(tx, input.source, {
        order: {
          id,
          branchId: options.branchId,
          supplierId: input.supplierId,
          orderDate: input.orderDate,
          currency: input.currency,
          note: input.note,
          sourceSystemKey: input.source?.systemKey ?? DEFAULT_SOURCE_SYSTEM,
          sourceExternalId: input.source?.externalId ?? null,
        },
        lines: input.lines.map(toNewLine),
        stamp,
      });
      return {
        result: { commandId: input.commandId, purchaseOrderId: id, revision: 1, status: 'draft' },
        auditedRows: [
          {
            entity: 'purchase_order',
            entityId: id,
            action: 'insert',
            branchId: options.branchId,
            fields: [
              { field: 'supplier_id', after: input.supplierId },
              { field: 'order_date', after: input.orderDate },
              { field: 'status', after: 'draft' },
              { field: 'line_count', after: input.lines.length },
            ],
          },
        ],
      };
    },
  };
}

async function storeConfirmation(
  tx: AppDatabase,
  confirmation: { order: PurchaseOrderRecord; number: string; stamp: WriteStamp },
): Promise<void> {
  const { order, number, stamp } = confirmation;
  const written = await refuseUniqueViolation(
    confirmPurchaseOrderRow(tx, { current: order, number, stamp }),
    {
      constraint: PURCHASE_ORDER_NUMBER_INDEX,
      refuse: () =>
        refuseWith(
          documentNumberErrors.numberTaken,
          'number',
          `${PURCHASE_ORDER_NUMBER} ${number}`,
        ),
    },
  );
  if (written === 'conflict') {
    throw versionConflict(order);
  }
}

export function confirmPurchaseOrderCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<ConfirmPurchaseOrderInput, PurchaseOrderResult> {
  return {
    module: 'purchasing',
    name: 'confirm_purchase_order',
    permission: { kind: 'catalogue', key: permissionKey(purchaseOrderApprove) },
    schema: confirmPurchaseOrderSchema,
    commandId: (input) => input.commandId,
    resultSchema: purchaseOrderResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      const order = await findPurchaseOrder(tx, input.purchaseOrderId);
      if (!order || order.branchId !== options.branchId) {
        throw notFound('Purchase order', input.purchaseOrderId);
      }
      if (order.status !== 'draft') {
        refuseWith(purchasingCommandErrors.purchaseOrderNotOpen, 'purchaseOrderId');
      }
      if (order.version !== input.expectedVersion) {
        throw versionConflict(order);
      }
      const { number } = await allocate(tx, {
        companyId: options.companyId,
        documentType: PURCHASE_ORDER_NUMBER,
      });
      await storeConfirmation(tx, { order, number, stamp });
      return {
        result: {
          commandId: input.commandId,
          purchaseOrderId: order.id,
          revision: order.revision,
          status: 'confirmed',
        },
        auditedRows: [
          {
            entity: 'purchase_order',
            entityId: order.id,
            action: 'update',
            branchId: order.branchId,
            fields: [
              { field: 'status', before: order.status, after: 'confirmed' },
              { field: 'number', before: null, after: number },
            ],
          },
        ],
      };
    },
  };
}
