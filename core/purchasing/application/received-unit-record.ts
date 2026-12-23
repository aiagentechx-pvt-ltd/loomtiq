import { permissionKey } from '@loomtiq/auth';
import {
  inventoryCommandLimits,
  packageWeightErrors,
  purchasingCommandErrors,
  receivedUnitErrors,
  receivedUnitLimits,
  receivedUnitResultSchema,
  recordReceivedUnitSchema,
  type ReceivedUnitResult,
  type RecordReceivedUnitInput,
  type StockAttribute,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { goodsReceiptSave } from '../domain/permissions';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import {
  countUnitsOfReceipt,
  countUnitsOnPallet,
  findPalletByCode,
  insertPallet,
  insertReceivedUnit,
  type NewReceivedUnitAttribute,
  type PalletWithClosure,
} from '../infra/received-unit-repository';
import {
  type DeclaredPackageForScan,
  findDeclaredPackageForScan,
  findEarlierReceiptOfPackage,
  findExpectedReceiptOfPackageCode,
  findSupplierAttributesOfPackage,
} from '../infra/package-scan-queries';
import { lockGoodsReceipt } from '../infra/unloading-repository';
import { stockAttributeOf, typedAttributeValue } from './package-attribute-check';
import { assertBranchInScope, refuseWith } from './errors';
import { loadOpenDraft } from './goods-receipt-load';
import type { PurchasingCommandOptions } from './options';
import type { PurchasingPorts } from './ports';
import { assertItemKeptInUnits } from './received-unit-tracking';

/** The package, with the values its supplier declared for it. */
interface PackageOnReceipt {
  readonly declaredPackage: DeclaredPackageForScan;
  readonly supplierAttributes: readonly StockAttribute[];
}

type ScanPorts = Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'>;

/** The package must be declared on the receipt's own expected receipt. */
async function loadPackageOnReceipt(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
  packageId: string,
): Promise<PackageOnReceipt> {
  const declaredPackage = await findDeclaredPackageForScan(tx, packageId);
  if (declaredPackage === null || declaredPackage.expectedReceiptId !== receipt.expectedReceiptId) {
    refuseWith(packageWeightErrors.packageNotOnReceipt, 'packageId', packageId);
  }
  const supplierAttributes = await findSupplierAttributesOfPackage(tx, packageId);
  return { declaredPackage, supplierAttributes: supplierAttributes.map(stockAttributeOf) };
}

/** One received unit per declared package, across the draft and confirmed receipts of its expected receipt. */
async function assertNotReceivedYet(
  tx: AppDatabase,
  declaredPackage: DeclaredPackageForScan,
): Promise<void> {
  const earlier = await findEarlierReceiptOfPackage(
    tx,
    declaredPackage.expectedReceiptId,
    declaredPackage.id,
  );
  if (earlier === null) {
    return;
  }
  const receiptNote = earlier.receiptNumber === null ? '' : `, receipt ${earlier.receiptNumber}`;
  refuseWith(
    receivedUnitErrors.packageAlreadyReceived,
    'packageId',
    `${declaredPackage.label}, pallet ${earlier.palletCode}${receiptNote}`,
  );
}

async function assertRoomForAnotherUnit(tx: AppDatabase, receipt: GoodsReceiptRecord) {
  if ((await countUnitsOfReceipt(tx, receipt.id)) >= receivedUnitLimits.perReceiptMax) {
    refuseWith(receivedUnitErrors.receivedUnitsLimitReached, 'goodsReceiptId', receipt.id);
  }
}

async function assertPalletIsNotAPackage(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
  pallet: RecordReceivedUnitInput['pallet'],
): Promise<void> {
  const packageReceiptId = await findExpectedReceiptOfPackageCode(tx, pallet.code);
  if (packageReceiptId !== null && packageReceiptId === receipt.expectedReceiptId) {
    refuseWith(receivedUnitErrors.palletCodeIsAPackage, 'pallet', pallet.code);
  }
}

/** The pallet already opened under this code when it takes another unit, or null when the scan opens it. */
async function findPalletToUse(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
  pallet: RecordReceivedUnitInput['pallet'],
): Promise<PalletWithClosure | null> {
  const stored = await findPalletByCode(tx, receipt.id, pallet.code);
  if (stored === null) {
    return null;
  }
  if (stored.typeKey !== pallet.typeKey) {
    refuseWith(
      receivedUnitErrors.palletTypeDiffers,
      'pallet',
      `${pallet.code}, ${stored.typeKey}, not ${pallet.typeKey}`,
    );
  }
  if (stored.closure !== null) {
    refuseWith(receivedUnitErrors.palletClosed, 'pallet', pallet.code);
  }
  return stored;
}

/**
 * The pack says which package types a pallet type may hold. A host that gives no `mayContain`, or
 * no such pallet type, is not checked here: inventory still refuses the nesting at confirm.
 */
function assertPalletMayHold(
  ports: ScanPorts,
  pallet: RecordReceivedUnitInput['pallet'],
  declaredPackage: DeclaredPackageForScan,
): void {
  const mayContain = ports
    .packageTypes()
    .find((type) => type.typeKey === pallet.typeKey)?.mayContain;
  if (mayContain === undefined || mayContain.includes(declaredPackage.typeKey)) {
    return;
  }
  refuseWith(
    receivedUnitErrors.palletTypeMayNotHold,
    'pallet',
    `${pallet.typeKey} may not hold ${declaredPackage.typeKey}`,
  );
}

/**
 * Measured values must fit the package type. A value the supplier did not declare is not demanded
 * here. With the supplier's values they stay within inventory's limit and never repeat a code and
 * source, so the confirm that posts them cannot fail on a scan that was accepted.
 */
function measuredAttributeRows(
  ports: ScanPorts,
  onReceipt: PackageOnReceipt,
  measured: readonly StockAttribute[],
): NewReceivedUnitAttribute[] {
  const { declaredPackage, supplierAttributes } = onReceipt;
  const { label, typeKey } = declaredPackage;
  const problem = ports
    .checkPackageAttributes(typeKey, measured)
    .find((candidate) => candidate.problem === 'invalid');
  if (problem !== undefined) {
    refuseWith(
      purchasingCommandErrors.packageAttributeInvalid,
      'attributes',
      `${label}, ${problem.attributeCode}`,
    );
  }
  const keys = new Set<string>();
  [...supplierAttributes, ...measured].forEach((attribute, position) => {
    const key = `${attribute.code}:${attribute.source}`;
    if (keys.has(key) || position >= inventoryCommandLimits.attributesMax) {
      refuseWith(
        purchasingCommandErrors.packageAttributeInvalid,
        'attributes',
        `${label}, ${attribute.code}`,
      );
    }
    keys.add(key);
  });
  const definitions = new Map(
    (ports.packageTypes().find((type) => type.typeKey === typeKey)?.attributes ?? []).map(
      (definition) => [definition.code, definition],
    ),
  );
  return measured.map((attribute) => {
    const definition = definitions.get(attribute.code);
    if (definition === undefined) {
      refuseWith(
        purchasingCommandErrors.packageAttributeInvalid,
        'attributes',
        `${label}, ${attribute.code}`,
      );
    }
    return {
      attributeCode: attribute.code,
      ...typedAttributeValue(definition.valueType, attribute),
    };
  });
}

/** The audit lists what was measured as `code=value` pairs; a scan that measured nothing adds no field. */
function measuredFields(measured: readonly StockAttribute[]) {
  if (measured.length === 0) {
    return [];
  }
  return [
    {
      field: 'measured_attributes',
      after: measured.map(({ code, value }) => `${code}=${value}`).join(', '),
    },
  ];
}

/** The result and the audited inserts: the unit, and the pallet when this scan opened it. */
function recordedOutcome(recorded: {
  input: RecordReceivedUnitInput;
  receipt: GoodsReceiptRecord;
  declaredPackage: DeclaredPackageForScan;
  unitId: string;
  openedPalletId: string | null;
  unitCount: number;
}) {
  const { input, receipt, declaredPackage, unitId, openedPalletId, unitCount } = recorded;
  const { pallet } = input;
  const unitRow = {
    entity: 'goods_receipt_received_unit',
    entityId: unitId,
    action: 'insert' as const,
    branchId: receipt.branchId,
    fields: [
      { field: 'expected_receipt_unit_id', after: declaredPackage.id },
      { field: 'code', after: declaredPackage.packageCode },
      { field: 'type_key', after: declaredPackage.typeKey },
      {
        field: 'quantity',
        after: `${declaredPackage.quantityValue} ${declaredPackage.quantityUnit}`,
      },
      { field: 'pallet_code', after: pallet.code },
      ...measuredFields(input.attributes),
    ],
  };
  const palletRows =
    openedPalletId === null
      ? []
      : [
          {
            entity: 'goods_receipt_pallet',
            entityId: openedPalletId,
            action: 'insert' as const,
            branchId: receipt.branchId,
            fields: [
              { field: 'code', after: pallet.code },
              { field: 'type_key', after: pallet.typeKey },
            ],
          },
        ];
  return {
    result: {
      commandId: input.commandId,
      goodsReceiptId: receipt.id,
      packageId: declaredPackage.id,
      unitId,
      code: declaredPackage.packageCode,
      pallet: { code: pallet.code, typeKey: pallet.typeKey, unitCount },
    },
    auditedRows: [unitRow, ...palletRows],
  };
}

/**
 * Records one scanned unit of a declared package on a pallet of a draft goods receipt. The first
 * unit opens the pallet. It adds rows to its own tables and never changes the receipt's version,
 * so a clerk's draft save stays valid. It takes the receipt row lock, so a confirm and a scan never
 * run side by side.
 */
export function recordReceivedUnitCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<RecordReceivedUnitInput, ReceivedUnitResult> {
  return {
    module: 'purchasing',
    name: 'record_received_unit',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptSave) },
    schema: recordReceivedUnitSchema,
    commandId: (input) => input.commandId,
    resultSchema: receivedUnitResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      assertBranchInScope(scope, options.branchId);
      await lockGoodsReceipt(tx, input.goodsReceiptId);
      const receipt = await loadOpenDraft(tx, input.goodsReceiptId, options.branchId);
      const onReceipt = await loadPackageOnReceipt(tx, receipt, input.packageId);
      const { declaredPackage } = onReceipt;
      await assertNotReceivedYet(tx, declaredPackage);
      await assertItemKeptInUnits(tx, options.ports, declaredPackage);
      await assertRoomForAnotherUnit(tx, receipt);
      await assertPalletIsNotAPackage(tx, receipt, input.pallet);
      const storedPallet = await findPalletToUse(tx, receipt, input.pallet);
      assertPalletMayHold(options.ports, input.pallet, declaredPackage);
      const attributes = measuredAttributeRows(options.ports, onReceipt, input.attributes);
      const by = { id: actor.id, name: actor.label };
      const palletId =
        storedPallet?.id ??
        (await insertPallet(tx, {
          goodsReceipt: receipt,
          code: input.pallet.code,
          typeKey: input.pallet.typeKey,
          by,
          stamp,
        }));
      const unitId = await insertReceivedUnit(tx, {
        goodsReceipt: receipt,
        expectedReceiptUnitId: declaredPackage.id,
        goodsReceiptPalletId: palletId,
        code: declaredPackage.packageCode,
        typeKey: declaredPackage.typeKey,
        quantity: { value: declaredPackage.quantityValue, unit: declaredPackage.quantityUnit },
        attributes,
        by,
        stamp,
      });
      const unitCount = await countUnitsOnPallet(tx, palletId);
      return recordedOutcome({
        input,
        receipt,
        declaredPackage,
        unitId,
        openedPalletId: storedPallet === null ? palletId : null,
        unitCount,
      });
    },
  };
}
