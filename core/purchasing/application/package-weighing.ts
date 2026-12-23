import { permissionKey } from '@loomtiq/auth';
import {
  packageWeightErrors,
  packageWeightResultSchema,
  recordPackageWeightSchema,
  type PackageWeightResult,
  type RecordPackageWeightInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { checkPackageWeight } from '../domain/package-weight-check';
import type { PackageWeightRules } from '../domain/package-weight-pack';
import { goodsReceiptSave } from '../domain/permissions';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import {
  findDeclaredPackageForWeighing,
  insertPackageWeight,
  type DeclaredPackageForWeighing,
} from '../infra/package-weight-repository';
import { lockGoodsReceipt } from '../infra/unloading-repository';
import { assertWeightIsMass } from './declared-package-check';
import { assertBranchInScope, refuseWith } from './errors';
import { loadOpenDraft } from './goods-receipt-load';
import type { PurchasingCommandOptions } from './options';
import { assertQuantityDecimals } from './quantity-decimals';

const WEIGHT_FIELD = 'grossWeight';

interface Weight {
  readonly value: string;
  readonly unit: string;
}

/** The package must be declared on the receipt's own expected receipt. */
async function loadPackageOnReceipt(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
  packageId: string,
): Promise<DeclaredPackageForWeighing> {
  const declaredPackage = await findDeclaredPackageForWeighing(tx, packageId);
  if (
    declaredPackage === null ||
    receipt.expectedReceiptId === null ||
    declaredPackage.expectedReceiptId !== receipt.expectedReceiptId
  ) {
    refuseWith(packageWeightErrors.packageNotOnReceipt, 'packageId', packageId);
  }
  return declaredPackage;
}

/** A measured weight is in a mass unit with allowed decimals, and in the declared unit when there is one. */
async function assertMeasuredWeight(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  weighing: { declaredPackage: DeclaredPackageForWeighing; measured: Weight },
): Promise<void> {
  const { declaredPackage, measured } = weighing;
  const { label, grossWeight: declared } = declaredPackage;
  const units = await assertQuantityDecimals(options.ports, tx, [
    { field: WEIGHT_FIELD, quantity: measured },
  ]);
  assertWeightIsMass({
    units,
    field: 'weighing',
    label,
    weightField: WEIGHT_FIELD,
    weight: measured,
  });
  if (declared !== null && declared.unit !== measured.unit) {
    refuseWith(
      packageWeightErrors.weightUnitDiffers,
      WEIGHT_FIELD,
      `${label}, ${measured.unit}, declared ${declared.unit}`,
    );
  }
}

/** A reason must be one of the edition's, and is accepted only for a weight beyond tolerance. */
function assertReason(
  rules: PackageWeightRules | undefined,
  weighing: { label: string; result: PackageWeightResult['result']; reasonCode: string | null },
): void {
  const { label, result, reasonCode } = weighing;
  if (reasonCode === null) {
    return;
  }
  if (!rules?.reasons.some((reason) => reason.code === reasonCode)) {
    refuseWith(packageWeightErrors.reasonUnknown, 'reasonCode', `${label}, ${reasonCode}`);
  }
  if (result === 'within' || result === 'not_checked') {
    refuseWith(packageWeightErrors.reasonNotNeeded, 'reasonCode', `${label}, ${result}`);
  }
}

/** What the command returns: the result and the one audited insert. */
function weighedOutcome(weighed: {
  input: RecordPackageWeightInput;
  receipt: GoodsReceiptRecord;
  declaredPackage: DeclaredPackageForWeighing;
  weighingId: string;
  result: PackageWeightResult['result'];
}) {
  const { input, receipt, declaredPackage, weighingId, result } = weighed;
  return {
    result: {
      commandId: input.commandId,
      goodsReceiptId: receipt.id,
      packageId: declaredPackage.id,
      weighingId,
      result,
    },
    auditedRows: [
      {
        entity: 'goods_receipt_package_weight',
        entityId: weighingId,
        action: 'insert' as const,
        branchId: receipt.branchId,
        fields: [
          { field: 'expected_receipt_unit_id', after: declaredPackage.id },
          { field: 'gross_weight', after: `${input.grossWeight.value} ${input.grossWeight.unit}` },
          { field: 'result', after: result },
          { field: 'reason_code', after: input.reasonCode },
        ],
      },
    ],
  };
}

/**
 * Records one measured gross weight of a declared package on a draft goods receipt. The result is
 * decided against the declared weight and the edition's tolerance and kept with them, so it reads
 * the same later. Weighing again adds a row. A reason is accepted only for a weight beyond tolerance.
 */
export function recordPackageWeightCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<RecordPackageWeightInput, PackageWeightResult> {
  return {
    module: 'purchasing',
    name: 'record_package_weight',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptSave) },
    schema: recordPackageWeightSchema,
    commandId: (input) => input.commandId,
    resultSchema: packageWeightResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      assertBranchInScope(scope, options.branchId);
      await lockGoodsReceipt(tx, input.goodsReceiptId);
      const receipt = await loadOpenDraft(tx, input.goodsReceiptId, options.branchId);
      const declaredPackage = await loadPackageOnReceipt(tx, receipt, input.packageId);
      const measured = input.grossWeight;
      await assertMeasuredWeight(options, tx, { declaredPackage, measured });
      const rules = options.ports.packageWeightRules?.();
      const check = checkPackageWeight({
        declared: declaredPackage.grossWeight,
        measured,
        tolerance: rules?.grossWeightTolerance ?? null,
      });
      assertReason(rules, {
        label: declaredPackage.label,
        result: check.result,
        reasonCode: input.reasonCode,
      });
      const weighingId = await insertPackageWeight(tx, {
        goodsReceipt: receipt,
        expectedReceiptUnitId: declaredPackage.id,
        grossWeight: measured,
        declaredGrossWeight: declaredPackage.grossWeight,
        tolerance: check.result === 'not_checked' ? null : (rules?.grossWeightTolerance ?? null),
        result: check.result,
        reasonCode: input.reasonCode,
        by: { id: actor.id, name: actor.label },
        stamp,
      });
      return weighedOutcome({
        input,
        receipt,
        declaredPackage,
        weighingId,
        result: check.result,
      });
    },
  };
}
