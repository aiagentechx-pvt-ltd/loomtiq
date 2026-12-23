import { permissionKey } from '@loomtiq/auth';
import {
  documentNumberErrors,
  expectedReceiptResultSchema,
  inventoryCommandErrors,
  packingListErrors,
  purchasingCommandErrors,
  saveExpectedReceiptSchema,
  submitExpectedReceiptSchema,
  type ExpectedReceiptResult,
  type SaveExpectedReceiptInput,
  type SubmitExpectedReceiptInput,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { allocate, allocateBlock } from '@loomtiq/numbering';
import {
  isUniqueViolationOn,
  refuseUniqueViolation,
  type AuditedRow,
  type CommandDefinition,
  type WriteStamp,
} from '@loomtiq/write';
import { expectedReceiptEdit, expectedReceiptSave } from '../domain/permissions';
import {
  DECLARED_PACKAGE_CODE_INDEX,
  insertDeclaredPackages,
  type NewDeclaredPackage,
  type NewDeclaredPackageAttribute,
} from '../infra/declared-package-repository';
import {
  EXPECTED_RECEIPT_LIVE_SUPPLIER_DOCUMENT_INDEX,
  findExpectedReceipt,
  findExpectedReceiptReplaceTarget,
  findLiveReceiptBySupplierDocument,
  insertExpectedReceipt,
  submitExpectedReceiptRow,
  type NewExpectedReceiptLine,
} from '../infra/expected-receipt-repository';
import { findOrderLines, type OrderLineRecord } from '../infra/purchase-order-repository';
import { assertDeclaredPackages } from './declared-package-check';
import { assertDeclaredWithinTolerance } from './declared-quantity-check';
import { assertBranchInScope, invalid, notFound, refuseWith, versionConflict } from './errors';
import type { PurchasingCommandOptions } from './options';
import { typedAttributeValue } from './package-attribute-check';
import { assertQuantityDecimals } from './quantity-decimals';
import { assertOwnSupplier, submitterOf } from './supplier-party';

const EXPECTED_RECEIPT_NUMBER = 'expected_receipt';
const DECLARED_PACKAGE_NUMBER = 'declared_package';

type ReceiptLineErrorKey = 'purchaseOrderNotOpen' | 'purchaseOrderLineClosed' | 'unitNotAllowed';

/** The first contract error that stops a line being received against, or null. */
function orderLineError(
  line: OrderLineRecord | undefined,
  supplierId: string,
  unit: string,
): (typeof purchasingCommandErrors)[ReceiptLineErrorKey] | null {
  if (!line || line.orderStatus !== 'confirmed' || line.supplierId !== supplierId) {
    return purchasingCommandErrors.purchaseOrderNotOpen;
  }
  if (line.status !== 'open') {
    return purchasingCommandErrors.purchaseOrderLineClosed;
  }
  return line.unit === unit ? null : purchasingCommandErrors.unitNotAllowed;
}

/** The first reason a line cannot be received against, or null. */
export function orderLineRefusal(
  line: OrderLineRecord | undefined,
  supplierId: string,
  unit: string,
): string | null {
  return orderLineError(line, supplierId, unit)?.message ?? null;
}

async function checkSupplierAndLines(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  input: SaveExpectedReceiptInput,
): Promise<void> {
  assertOwnSupplier(options.partyId, input.supplierId);
  const suppliers = await options.ports.lookupSuppliers(tx, [input.supplierId]);
  if (suppliers.get(input.supplierId)?.active !== true) {
    refuseWith(purchasingCommandErrors.supplierInactive, 'supplierId');
  }
  // The unit list first: an unknown unit is refused as unknown, not as the wrong unit for the line.
  await assertQuantityDecimals(
    options.ports,
    tx,
    input.lines.map((line, index) => ({
      field: `lines.${index}.quantity`,
      quantity: line.quantity,
    })),
  );
  const orderLines = await findOrderLines(
    tx,
    options.branchId,
    input.lines.map((line) => line.purchaseOrderLineId),
  );
  input.lines.forEach((line, index) => {
    const refusal = orderLineError(
      orderLines.find((candidate) => candidate.id === line.purchaseOrderLineId),
      input.supplierId,
      line.quantity.unit,
    );
    if (refusal !== null) {
      refuseWith(refusal, `lines.${index}.purchaseOrderLineId`);
    }
  });
  await assertDeclaredPackages(options.ports, tx, input.lines);
}

/**
 * One live receipt (draft or submitted) per supplier document. `replaces` must name a voided
 * receipt of the same branch, supplier and document. The partial unique index decides a race.
 */
async function assertSupplierDocumentRules(
  tx: AppDatabase,
  input: Pick<SaveExpectedReceiptInput, 'supplierId' | 'supplierDocumentRef' | 'replaces'>,
  branchId: string,
): Promise<void> {
  if (input.replaces !== null) {
    const replaced = await findExpectedReceiptReplaceTarget(tx, input.replaces);
    if (
      replaced === null ||
      replaced.branchId !== branchId ||
      replaced.status !== 'voided' ||
      replaced.supplierId !== input.supplierId ||
      replaced.supplierDocumentRef !== input.supplierDocumentRef
    ) {
      refuseWith(packingListErrors.replacesInvalid, 'replaces');
    }
  }
  if (input.supplierDocumentRef === null) {
    return;
  }
  const live = await findLiveReceiptBySupplierDocument(
    tx,
    input.supplierId,
    input.supplierDocumentRef,
  );
  if (live !== null) {
    refuseWith(purchasingCommandErrors.supplierDocumentInUse, 'supplierDocumentRef');
  }
}

async function insertReceiptOrRefuse(
  tx: AppDatabase,
  input: {
    receipt: Parameters<typeof insertExpectedReceipt>[1]['receipt'];
    lines: readonly NewExpectedReceiptLine[];
    submittedBy: Parameters<typeof insertExpectedReceipt>[1]['submittedBy'];
    stamp: WriteStamp;
  },
): Promise<void> {
  try {
    await insertExpectedReceipt(tx, input);
  } catch (error) {
    if (isUniqueViolationOn(error, EXPECTED_RECEIPT_LIVE_SUPPLIER_DOCUMENT_INDEX)) {
      refuseWith(purchasingCommandErrors.supplierDocumentInUse, 'supplierDocumentRef');
    }
    throw error;
  }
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
      // The document first: one in use is refused as in use, not as beyond tolerance.
      await assertSupplierDocumentRules(tx, input, options.branchId);
      await assertDeclaredWithinTolerance(tx, input.lines);
      const id = uuidv7();
      const lines = input.lines.map(toNewLine);
      await insertReceiptOrRefuse(tx, {
        receipt: {
          id,
          branchId: options.branchId,
          supplierId: input.supplierId,
          expectedArrivalDate: input.expectedArrivalDate,
          supplierDocumentRef: input.supplierDocumentRef,
          vehicleRef: input.vehicleRef,
          replaces: input.replaces,
        },
        lines,
        submittedBy: submitterOf(options.partyId),
        stamp,
      });
      await storeDeclaredPackages(options, tx, {
        expectedReceiptId: id,
        inputLines: input.lines,
        storedLines: lines,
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

type DeclaredUnit = SaveExpectedReceiptInput['lines'][number]['units'][number];

/** Typed supplier attribute rows for the packages just numbered. */
function declaredAttributeRows(options: {
  readonly branchId: string;
  readonly declared: readonly { unit: DeclaredUnit }[];
  readonly packages: readonly NewDeclaredPackage[];
  readonly packageTypes: ReturnType<PurchasingCommandOptions['ports']['packageTypes']>;
}): NewDeclaredPackageAttribute[] {
  const attributes: NewDeclaredPackageAttribute[] = [];
  options.declared.forEach(({ unit }, index) => {
    const stored = options.packages[index];
    const type = options.packageTypes.find((candidate) => candidate.typeKey === unit.typeKey);
    if (!stored || !type) {
      return;
    }
    for (const attribute of unit.attributes) {
      const definition = type.attributes.find((entry) => entry.code === attribute.code);
      if (!definition) {
        throw new Error(
          `Declared attribute ${attribute.code} on ${unit.label} passed checks without a type definition.`,
        );
      }
      attributes.push({
        id: uuidv7(),
        branchId: options.branchId,
        expectedReceiptUnitId: stored.id,
        attributeCode: attribute.code,
        ...typedAttributeValue(definition.valueType, attribute),
      });
    }
  });
  return attributes;
}

/**
 * Names the codes allocated to this save. PostgreSQL does not say which of them another package
 * already has, so several codes are named as a range.
 */
function refuseTakenPackageCode(packages: readonly NewDeclaredPackage[]): never {
  const firstCode = packages.at(0)?.packageCode;
  const lastCode = packages.at(-1)?.packageCode;
  const allocatedCodes = firstCode === lastCode ? firstCode : `${firstCode} to ${lastCode}`;
  refuseWith(
    documentNumberErrors.numberTaken,
    'number',
    `${DECLARED_PACKAGE_NUMBER} ${allocatedCodes}`,
  );
}

/** Two number series can print one code, so a code another package has is refused by name. */
async function insertPackagesOrRefuse(
  tx: AppDatabase,
  rows: Parameters<typeof insertDeclaredPackages>[1],
): Promise<void> {
  await refuseUniqueViolation(insertDeclaredPackages(tx, rows), {
    constraint: DECLARED_PACKAGE_CODE_INDEX,
    refuse: () => refuseTakenPackageCode(rows.packages),
  });
}

/** Allocates package codes and writes every declared package of a new expected receipt. */
async function storeDeclaredPackages(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  input: {
    expectedReceiptId: string;
    inputLines: SaveExpectedReceiptInput['lines'];
    storedLines: readonly NewExpectedReceiptLine[];
    stamp: WriteStamp;
  },
): Promise<void> {
  const declared: { lineId: string; unit: DeclaredUnit }[] = [];
  input.inputLines.forEach((line, index) => {
    const stored = input.storedLines[index];
    if (stored) {
      for (const unit of line.units) {
        declared.push({ lineId: stored.id, unit });
      }
    }
  });
  if (declared.length === 0) {
    return;
  }
  const numbers = await allocateBlock(
    tx,
    { companyId: options.companyId, documentType: DECLARED_PACKAGE_NUMBER },
    {},
    declared.length,
  );
  const packages: NewDeclaredPackage[] = declared.map(({ lineId, unit }, index) => ({
    id: uuidv7(),
    branchId: options.branchId,
    expectedReceiptId: input.expectedReceiptId,
    expectedReceiptLineId: lineId,
    packageCode: numbers[index]?.number ?? '',
    label: unit.label,
    typeKey: unit.typeKey,
    lotCode: unit.lotCode,
    quantityValue: unit.quantity.value,
    quantityUnit: unit.quantity.unit,
    netWeightValue: unit.netWeight?.value ?? null,
    netWeightUnit: unit.netWeight?.unit ?? null,
    grossWeightValue: unit.grossWeight?.value ?? null,
    grossWeightUnit: unit.grossWeight?.unit ?? null,
  }));
  if (packages.some((row) => row.packageCode === '')) {
    throw new Error('declared_package allocateBlock returned fewer numbers than packages.');
  }
  await insertPackagesOrRefuse(tx, {
    packages,
    attributes: declaredAttributeRows({
      branchId: options.branchId,
      declared,
      packages,
      packageTypes: options.ports.packageTypes(),
    }),
    stamp: input.stamp,
  });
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
      if (!receipt || receipt.branchId !== options.branchId) {
        throw notFound('Expected receipt', input.expectedReceiptId);
      }
      if (receipt.status === 'voided') {
        refuseWith(purchasingCommandErrors.expectedReceiptVoided, 'expectedReceiptId');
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
