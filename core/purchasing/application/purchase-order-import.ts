import { permissionKey } from '@loomtiq/auth';
import {
  importPurchaseOrderResultSchema,
  importPurchaseOrderSchema,
  type ImportPurchaseOrderInput,
  type ImportPurchaseOrderResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { deriveCommandId, type AuditedRow, type CommandDefinition } from '@loomtiq/write';
import { purchaseOrderSave } from '../domain/permissions';
import { findPurchaseOrder, findPurchaseOrderBySource } from '../infra/purchase-order-repository';
import { assertBranchInScope, notFound } from './errors';
import type { PurchasingCommandOptions } from './options';
import {
  confirmPurchaseOrderCommand,
  refuseArrived,
  savePurchaseOrderCommand,
} from './purchase-order';

/** A fixed namespace, so one source document gets the same command id in every tenant and on every retry. */
const SOURCE_NAMESPACE = '01950000-0000-7000-8000-000000286001';
const FIRST_VERSION = 1;

type ImportedSource = ImportPurchaseOrderInput['source'];

/** The command id of the import of one source document: the same system key and number always give the same id. */
export function purchaseOrderSourceCommandId(
  source: Pick<ImportedSource, 'systemKey' | 'externalId'>,
): string {
  return deriveCommandId(SOURCE_NAMESPACE, `${source.systemKey}:${source.externalId}`);
}

function draftBodyOf(input: ImportPurchaseOrderInput, commandId: string) {
  return {
    commandId,
    purchaseOrderId: null,
    expectedVersion: null,
    supplierId: input.supplierId,
    orderDate: input.orderDate,
    currency: input.currency,
    note: input.note,
    source: input.source,
    lines: input.lines.map((line) => ({ ...line, lineId: null, variantId: null })),
  };
}

async function confirmedNumber(tx: AppDatabase, purchaseOrderId: string): Promise<string> {
  const order = await findPurchaseOrder(tx, purchaseOrderId);
  if (!order) {
    throw notFound('Purchase order', purchaseOrderId);
  }
  if (order.number === null) {
    throw new Error(`Purchase order ${purchaseOrderId} was confirmed without a number.`);
  }
  return order.number;
}

/** The save and the confirm audit their own changes; this row says the order came from an import and from which source. */
function importedAudit(
  imported: { purchaseOrderId: string; number: string; source: ImportedSource },
  branchId: string,
): AuditedRow {
  const { purchaseOrderId, number, source } = imported;
  return {
    entity: 'purchase_order',
    entityId: purchaseOrderId,
    action: 'insert',
    branchId,
    fields: [
      { field: 'number', after: number },
      { field: 'status', after: 'confirmed' },
      { field: 'source_system_key', after: source.systemKey },
      { field: 'source_external_id', after: source.externalId },
    ],
  };
}

export function importPurchaseOrderCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<ImportPurchaseOrderInput, ImportPurchaseOrderResult> {
  return {
    module: 'purchasing',
    name: 'import_purchase_order',
    permission: { kind: 'catalogue', key: permissionKey(purchaseOrderSave) },
    schema: importPurchaseOrderSchema,
    commandId: (input) => input.commandId,
    resultSchema: importPurchaseOrderResultSchema,
    handle: async ({ tx, input, scope, executeNested }) => {
      assertBranchInScope(scope, options.branchId);
      // The early, cheap refusal; the save refuses the import that loses a race.
      const arrived = await findPurchaseOrderBySource(tx, input.source);
      if (arrived) {
        refuseArrived(input.source);
      }
      const { purchaseOrderId } = await executeNested(
        savePurchaseOrderCommand(options),
        draftBodyOf(input, deriveCommandId(input.commandId, 'save-purchase-order')),
      );
      await executeNested(confirmPurchaseOrderCommand(options), {
        commandId: deriveCommandId(input.commandId, 'confirm-purchase-order'),
        purchaseOrderId,
        expectedVersion: FIRST_VERSION,
      });
      const number = await confirmedNumber(tx, purchaseOrderId);
      return {
        result: { commandId: input.commandId, purchaseOrderId, number },
        auditedRows: [
          importedAudit({ purchaseOrderId, number, source: input.source }, options.branchId),
        ],
      };
    },
  };
}
