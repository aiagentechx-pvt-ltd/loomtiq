import {
  inventoryCommandErrors,
  openOrderLinesQuerySchema,
  purchasingCommandErrors,
  saveExpectedReceiptSchema,
  submitExpectedReceiptSchema,
  voidExpectedReceiptSchema,
  type ExpectedReceiptDetail,
  type ExpectedReceiptResult,
  type GoodsReceiptDetail,
  type OpenOrderLinePage,
  type OpenOrderLinesQuery,
  type OpenOrderSuppliers,
  type SaveExpectedReceiptInput,
  type SubmitExpectedReceiptInput,
  type VoidExpectedReceiptInput,
} from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { memoryPage } from '@loomtiq/ui/form';
import {
  fieldsFromIssues,
  WriteErrorCode,
  writeErrorMessage,
  type FieldError,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';
import type { z } from 'zod';
import { MemoryPackageIssues } from './memory-package-issues';
import { fail } from './memory-receiving-helpers';
import type {
  ExpectedReceiptWriteResult,
  PackageTypes,
  PurchasingEntryApi,
} from './purchasing-read-api';
import {
  LAST_SAMPLE_RECEIPT_NUMBER,
  numberText,
  openOrderLineSample,
  packageTypeSample,
  type SampleOpenOrderLine,
} from './purchasing-sample';

export type Refusal = { ok: false; failure: WriteFailureBody };
type SaveLine = SaveExpectedReceiptInput['lines'][number];

export interface ExpectedReceiptState {
  expectedReceipts: Map<string, ExpectedReceiptDetail>;
  goodsReceipts: Map<string, GoodsReceiptDetail>;
  /** What each applied command id did, so a repeat gives the same result. */
  expectedReceiptCommands: Map<string, { payloadKey: string; result: ExpectedReceiptResult }>;
}

/** The server's general refusal for a code, with any reasons at their fields. */
function refuseWith(code: WriteErrorCode, fields?: FieldError[]): Refusal {
  return { ok: false, failure: { code, message: writeErrorMessage(code), fields } };
}

function sampleLineOf(purchaseOrderLineId: string): SampleOpenOrderLine | undefined {
  return openOrderLineSample.find((row) => row.line.purchaseOrderLineId === purchaseOrderLineId);
}

function detailLineOf(line: SaveLine): ExpectedReceiptDetail['lines'][number] {
  const sample = sampleLineOf(line.purchaseOrderLineId);
  if (!sample) throw new Error(`The sample has no open order line ${line.purchaseOrderLineId}.`);
  return {
    ...line,
    lineId: crypto.randomUUID(),
    purchaseOrder: sample.line.purchaseOrder,
    item: sample.line.item,
    variant: null,
    trackedByLot: false,
    units: line.units.map((unit) => ({ unitId: crypto.randomUUID(), ...unit })),
    progress: null,
  };
}

function lineRefusal(line: SaveLine, supplierId: string, field: string): Refusal | null {
  const sample = sampleLineOf(line.purchaseOrderLineId);
  if (sample?.supplier.id !== supplierId) {
    return fail(purchasingCommandErrors.purchaseOrderNotOpen, `${field}.purchaseOrderLineId`);
  }
  const { openQuantity, unitDecimals } = sample.line;
  if (line.quantity.unit !== openQuantity.unit) {
    return fail(purchasingCommandErrors.unitNotAllowed, `${field}.purchaseOrderLineId`);
  }
  return parseDecimal(line.quantity.value).decimalPlaces() > unitDecimals
    ? fail(purchasingCommandErrors.tooManyDecimals, `${field}.quantity`)
    : null;
}

function saveRefusal(input: SaveExpectedReceiptInput): Refusal | null {
  if (input.expectedReceiptId !== null) {
    const { message } = inventoryCommandErrors.notSupportedYet;
    return refuseWith(WriteErrorCode.invalid, [{ field: 'expectedReceiptId', message }]);
  }
  for (const [index, line] of input.lines.entries()) {
    const refusal = lineRefusal(line, input.supplierId, `lines.${index}`);
    if (refusal) return refusal;
  }
  return null;
}

/**
 * The open order lines of the memory purchasing API, and saving, submitting and voiding an expected
 * receipt against them. The server's rules for tolerance, repeated supplier documents, replacing a
 * receipt and declared packages are not applied here.
 */
export class MemoryExpectedReceipts extends MemoryPackageIssues implements PurchasingEntryApi {
  protected receipts: ExpectedReceiptState = {
    expectedReceipts: new Map(),
    goodsReceipts: new Map(),
    expectedReceiptCommands: new Map(),
  };

  protected bindExpectedReceipts(receipts: ExpectedReceiptState): void {
    this.receipts = receipts;
  }

  openOrderSuppliers(): Promise<OpenOrderSuppliers> {
    const suppliers = new Map(openOrderLineSample.map(({ supplier }) => [supplier.id, supplier]));
    const rows = [...suppliers.values()].sort((a, b) => a.name.localeCompare(b.name));
    return Promise.resolve({ rows: structuredClone(rows) });
  }

  async openOrderLines(query: OpenOrderLinesQuery): Promise<OpenOrderLinePage> {
    const { supplierId, pageToken, pageSize } = openOrderLinesQuerySchema.parse(query);
    const rows = openOrderLineSample.filter(({ supplier }) => supplier.id === supplierId);
    return memoryPage(
      rows.map(({ line }) => structuredClone(line)),
      pageToken,
      pageSize,
    );
  }

  packageTypes(): Promise<PackageTypes> {
    return Promise.resolve({ rows: structuredClone(packageTypeSample) });
  }

  async saveExpectedReceipt(
    command: SaveExpectedReceiptInput,
  ): Promise<ExpectedReceiptWriteResult> {
    return this.applyOnce('save', { command, schema: saveExpectedReceiptSchema }, (input) => {
      const { supplier } =
        openOrderLineSample.find((row) => row.supplier.id === input.supplierId) ?? {};
      if (!supplier) return fail(purchasingCommandErrors.supplierInactive, 'supplierId');
      const refusal = saveRefusal(input);
      if (refusal) return refusal;
      return {
        id: crypto.randomUUID(),
        number: null,
        version: 1,
        status: 'draft',
        submittedBy: 'buyer',
        supplier,
        expectedArrivalDate: input.expectedArrivalDate,
        supplierDocumentRef: input.supplierDocumentRef,
        vehicleRef: input.vehicleRef,
        replaces: input.replaces,
        openGoodsReceiptId: null,
        vehicleOnSite: false,
        gatePassIssued: false,
        lines: input.lines.map(detailLineOf),
      };
    });
  }

  async submitExpectedReceipt(
    command: SubmitExpectedReceiptInput,
  ): Promise<ExpectedReceiptWriteResult> {
    return this.applyOnce('submit', { command, schema: submitExpectedReceiptSchema }, (input) =>
      this.moveReceipt(input, (receipt) =>
        receipt.status === 'draft'
          ? { ...receipt, status: 'submitted', number: this.nextNumber() }
          : refuseWith(WriteErrorCode.invalid, [
              {
                field: 'expectedReceiptId',
                message: `The expected receipt is already ${receipt.status}.`,
              },
            ]),
      ),
    );
  }

  async voidExpectedReceipt(
    command: VoidExpectedReceiptInput,
  ): Promise<ExpectedReceiptWriteResult> {
    return this.applyOnce('void', { command, schema: voidExpectedReceiptSchema }, (input) =>
      this.moveReceipt(input, (receipt) =>
        this.isBeingReceived(receipt.id)
          ? fail(purchasingCommandErrors.expectedReceiptInUse, 'expectedReceiptId')
          : { ...receipt, status: 'voided' },
      ),
    );
  }

  /** The stored receipt at its next version, or why it cannot change. */
  protected moveReceipt(
    input: Pick<SubmitExpectedReceiptInput, 'expectedReceiptId' | 'expectedVersion'>,
    change: (receipt: ExpectedReceiptDetail) => ExpectedReceiptDetail | Refusal,
  ): ExpectedReceiptDetail | Refusal {
    const receipt = this.receipts.expectedReceipts.get(input.expectedReceiptId);
    if (!receipt) return refuseWith(WriteErrorCode.notFound);
    if (receipt.status === 'voided') {
      return fail(purchasingCommandErrors.expectedReceiptVoided, 'expectedReceiptId');
    }
    const changed = change(receipt);
    if ('failure' in changed) return changed;
    return receipt.version === input.expectedVersion
      ? { ...changed, version: receipt.version + 1 }
      : refuseWith(WriteErrorCode.conflict);
  }

  /** Runs a command once per id: a repeat gives the stored result, another body is refused. */
  protected applyOnce<Input extends { commandId: string }>(
    action: 'save' | 'submit' | 'void' | 'close-rest',
    { command, schema }: { command: Input; schema: z.ZodType<Input> },
    change: (input: Input) => ExpectedReceiptDetail | Refusal,
  ): ExpectedReceiptWriteResult {
    const parsed = schema.safeParse(command);
    if (!parsed.success) {
      return refuseWith(WriteErrorCode.invalid, fieldsFromIssues(parsed.error.issues));
    }
    const { commandId } = parsed.data;
    const payloadKey = JSON.stringify([action, parsed.data]);
    const replay = this.receipts.expectedReceiptCommands.get(commandId);
    if (replay) {
      return replay.payloadKey === payloadKey
        ? { ok: true, result: replay.result }
        : fail(purchasingCommandErrors.idempotencyConflict);
    }
    const changed = change(parsed.data);
    if ('failure' in changed) return changed;
    this.receipts.expectedReceipts.set(changed.id, changed);
    const result = { commandId, expectedReceiptId: changed.id, version: changed.version };
    this.receipts.expectedReceiptCommands.set(commandId, { payloadKey, result });
    return { ok: true, result };
  }

  private isBeingReceived(expectedReceiptId: string): boolean {
    return [...this.receipts.goodsReceipts.values()].some(
      (goods) => goods.expectedReceiptId === expectedReceiptId && goods.status !== 'discarded',
    );
  }

  private nextNumber(): string {
    const receipts = [...this.receipts.expectedReceipts.values()];
    const numberedCount = receipts.filter((receipt) => receipt.number !== null).length;
    return numberText('ER', LAST_SAMPLE_RECEIPT_NUMBER + numberedCount);
  }
}
