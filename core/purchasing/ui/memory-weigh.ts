import {
  packageWeightErrors,
  type PackageWeightReasons,
  type ReceivedPackages,
  type RecordPackageWeightInput,
} from '@loomtiq/contracts';
import { parseDecimal, roundExact, subtractDecimal } from '@loomtiq/decimal';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import { fail, type Person } from './memory-receiving-helpers';
import { SAMPLE_WEIGHT_PERCENT, weightResult } from './receiving-tolerance';

type PackageRow = ReceivedPackages['rows'][number];
type PackageWeighing = NonNullable<PackageRow['weighing']>;

const PERCENT_DECIMALS = 1;
const PERCENT = 100;

type Weighed = { ok: true; weighing: PackageWeighing } | { ok: false; failure: WriteFailureBody };

function refusalOf(args: {
  row: PackageRow;
  input: RecordPackageWeightInput;
  reasons: PackageWeightReasons['rows'];
  result: PackageWeighing['result'];
}): WriteFailureBody | null {
  const { row, input, reasons, result } = args;
  if (row.declaredGrossWeight && row.declaredGrossWeight.unit !== input.grossWeight.unit) {
    return fail(packageWeightErrors.weightUnitDiffers, 'grossWeight').failure;
  }
  if (input.reasonCode === null) return null;
  const beyond = result === 'over' || result === 'under';
  if (!beyond) return fail(packageWeightErrors.reasonNotNeeded, 'reasonCode').failure;
  if (!reasons.some((reason) => reason.code === input.reasonCode)) {
    return fail(packageWeightErrors.reasonUnknown, 'reasonCode').failure;
  }
  return null;
}

/** The weighing the server would store for one measured gross weight, or its refusal. */
export function weighPackage(args: {
  row: PackageRow;
  input: RecordPackageWeightInput;
  reasons: PackageWeightReasons['rows'];
  weighingId: string;
  by: Person;
  now: Date;
}): Weighed {
  const { row, input, reasons } = args;
  const declared = row.declaredGrossWeight;
  const measured = input.grossWeight;
  const result = declared === null ? 'not_checked' : weightResult(declared.value, measured.value);
  const refusal = refusalOf({ row, input, reasons, result });
  if (refusal) return { ok: false, failure: refusal };
  const difference = declared === null ? null : subtractDecimal(measured.value, declared.value);
  const percent =
    declared === null || difference === null
      ? null
      : roundExact(
          parseDecimal(difference).dividedBy(parseDecimal(declared.value)).times(PERCENT),
          PERCENT_DECIMALS,
          'half-up',
        );
  const reason = reasons.find((candidate) => candidate.code === input.reasonCode) ?? null;
  return {
    ok: true,
    weighing: {
      weighingId: args.weighingId,
      grossWeight: measured,
      result,
      difference: difference === null ? null : { value: difference, unit: measured.unit },
      differencePercent: percent,
      tolerance:
        declared === null
          ? null
          : { overPercent: SAMPLE_WEIGHT_PERCENT, underPercent: SAMPLE_WEIGHT_PERCENT },
      reason,
      weighedAt: args.now.toISOString(),
      weighedBy: args.by,
    },
  };
}
