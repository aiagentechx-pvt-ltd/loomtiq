import { permissionKey } from '@loomtiq/auth';
import {
  expectedReceiptResultSchema,
  inventoryCommandErrors,
  purchasingCommandErrors,
  saveExpectedReceiptSchema,
  submitExpectedReceiptSchema,
  type ExpectedReceiptResult,
  type SaveExpectedReceiptInput,
  type SubmitExpectedReceiptInput,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { allocate } from '@loomtiq/numbering';
import type { AuditedRow, CommandDefinition } from '@loomtiq/write';
import { expectedReceiptEdit, expectedReceiptSave } from '../domain/permissions';
import {
  findExpectedReceipt,
  insertExpectedReceipt,
  submitExpectedReceiptRow,
  type NewExpectedReceiptLine,
} from '../infra/expected-receipt-repository';
import { findOrderLines, type OrderLineRecord } from '../infra/purchase-order-repository';
import { assertBranchInScope, invalid, notFound, versionConflict } from './errors';
import type { PurchasingCommandOptions } from './options';

const EXPECTED_RECEIPT_NUMBER = 'expected_receipt';

/** The first reason a line cannot be received against, or null. */
export function orderLineRefusal(
  line: OrderLineRecord | undefined,
  supplierId: string,
  unit: string,
): string | null {
  if (!line || line.orderStatus !== 'confirmed' || line.supplierId !== supplierId) {
    return purchasingCommandErrors.purchaseOrderNotOpen.message;
  }
  if (line.status !== 'open') {
    return purchasingCommandErrors.purchaseOrderLineClosed.message;
  }
  return line.unit === unit ? null : purchasingCommandErrors.unitNotAllowed.message;
}

async function checkSupplierAndLines(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  input: SaveExpectedReceiptInput,
): Promise<void> {
  const suppliers = await options.ports.lookupSuppliers(tx, [input.supplierId]);
  if (suppliers.get(input.supplierId)?.active !== true) {
    throw invalid('supplierId', purchasingCommandErrors.supplierInactive.message);
  }
  const orderLines = await findOrderLines(
    tx,
    input.lines.map((line) => line.purchaseOrderLineId),
  );
  input.lines.forEach((line, index) => {
    if (line.units.length > 0) {
      throw invalid(`lines.${index}.units`, inventoryCommandErrors.notSupportedYet.message);
    }
    const refusal = orderLineRefusal(
      orderLines.find((candidate) => candidate.id === line.purchaseOrderLineId),
      input.supplierId,
      line.quantity.unit,
    );
    if (refusal !== null) {
      throw invalid(`lines.${index}.purchaseOrderLineId`, refusal);
    }
  });
}

function toNewLine(line: SaveExpectedReceiptInput['lines'][number]): NewExpectedReceiptLine {
  return {
    id: uuidv7(),
    purchaseOrderLineId: line.purchaseOrderLineId,
    quantityValue: line.quantity.value,
    quantityUnit: line.quantity.unit,
    supplierLotCode: line.supplierLotCode,
  };
}

/** The result and audit row of a command that moves a stored expected receipt to the next version. */
export function statusChangeOutcome(
  input: { commandId: string; branchId: string },
  receipt: { id: string; version: number },
  fields: AuditedRow['fields'],
): { result: ExpectedReceiptResult; auditedRows: AuditedRow[] } {
  return {
    result: {
      commandId: input.commandId,
      expectedReceiptId: receipt.id,
      version: receipt.version + 1,
    },
    auditedRows: [
      {
        entity: 'expected_receipt',
        entityId: receipt.id,
        action: 'update',
        branchId: input.branchId,
        fields,
      },
    ],
  };
}

export function saveExpectedReceiptCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<SaveExpectedReceiptInput, ExpectedReceiptResult> {
  return {
    module: 'purchasing',
    name: 'save_expected_receipt',
    permission: { kind: 'catalogue', key: permissionKey(expectedReceiptSave) },
    schema: saveExpectedReceiptSchema,
    commandId: (input) => input.commandId,
    resultSchema: expectedReceiptResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      if (input.expectedReceiptId !== null) {
        throw invalid('expectedReceiptId', inventoryCommandErrors.notSupportedYet.message);
      }
      await checkSupplierAndLines(options, tx, input);
      const id = uuidv7();
      await insertExpectedReceipt(tx, {
        receipt: {
          id,
          branchId: options.branchId,
          supplierId: input.supplierId,
          expectedArrivalDate: input.expectedArrivalDate,
          supplierDocumentRef: input.supplierDocumentRef,
          vehicleRef: input.vehicleRef,
          replaces: input.replaces,
        },
        lines: input.lines.map(toNewLine),
        stamp,
      });
      return {
        result: { commandId: input.commandId, expectedReceiptId: id, version: 1 },
        auditedRows: [
          {
            entity: 'expected_receipt',
            entityId: id,
            action: 'insert',
            branchId: options.branchId,
            fields: [
              { field: 'supplier_id', after: input.supplierId },
              { field: 'expected_arrival_date', after: input.expectedArrivalDate },
              { field: 'status', after: 'draft' },
              { field: 'line_count', after: input.lines.length },
            ],
          },
        ],
      };
    },
  };
}

export function submitExpectedReceiptCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<SubmitExpectedReceiptInput, ExpectedReceiptResult> {
  return {
    module: 'purchasing',
    name: 'submit_expected_receipt',
    permission: { kind: 'catalogue', key: permissionKey(expectedReceiptEdit) },
    schema: submitExpectedReceiptSchema,
    commandId: (input) => input.commandId,
    resultSchema: expectedReceiptResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      const receipt = await findExpectedReceipt(tx, input.expectedReceiptId);
      if (!receipt) {
        throw notFound('Expected receipt', input.expectedReceiptId);
      }
      if (receipt.status === 'voided') {
        throw invalid('expectedReceiptId', purchasingCommandErrors.expectedReceiptVoided.message);
      }
      if (receipt.status !== 'draft') {
        throw invalid('expectedReceiptId', `The expected receipt is already ${receipt.status}.`);
      }
      if (receipt.version !== input.expectedVersion) {
        throw versionConflict(receipt);
      }
      const { number } = await allocate(tx, {
        companyId: options.companyId,
        documentType: EXPECTED_RECEIPT_NUMBER,
      });
      const written = await submitExpectedReceiptRow(tx, { current: receipt, number, stamp });
      if (written === 'conflict') {
        throw versionConflict(receipt);
      }
      return statusChangeOutcome(
        { commandId: input.commandId, branchId: options.branchId },
        receipt,
        [
          { field: 'status', before: receipt.status, after: 'submitted' },
          { field: 'number', before: null, after: number },
        ],
      );
    },
  };
}
