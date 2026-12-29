import {
  inspectionErrors,
  sampleErrors,
  type InspectionStandard,
  type SampleOrigin,
  type SamplingPlan,
  type StartInspectionInput,
} from '@loomtiq/contracts';
import type { CommandSession } from '@loomtiq/write';
import {
  lotSeed,
  pickUnits,
  planSampleSize,
  settableSamplingNumbers,
  splitSampleSize,
  type SamplingSnapshot,
} from '../domain/sampling';
import type { JoiningUnit } from '../infra/sample-repository';
import { CaptureRefusal } from './capture-support';
import { refusalOf } from './field-refusal';
import { flaggedUnitIds } from './flagged-units';
import { piecesIn, type HeldQuantity } from './pieces';
import type { QualityPorts } from './ports';
import type { SourceLine } from './read-request-findings';

const FIRST_ROUND = 1;

type TableRow = NonNullable<SamplingSnapshot['tableRow']>;

/** A unit of the new inspection, with the lot of its stock; null when the request does not state it. */
export interface UnitToSample extends HeldQuantity {
  readonly id: string;
  readonly label: string;
  readonly position: number;
  readonly lotCode: string | null;
}

export interface SampleRequest {
  readonly requestId: string;
  readonly source: SourceLine;
  readonly standard: InspectionStandard;
  readonly units: readonly UnitToSample[];
  /** False when the request names one stock key and no handling units: there is nothing to pick from. */
  readonly hasHandlingUnits: boolean;
}

export interface SampleAtStart {
  readonly snapshot: SamplingSnapshot;
  readonly joining: readonly JoiningUnit[];
}

type PlanScope = {
  readonly branchId: string;
  readonly ports: Pick<QualityPorts, 'tenantSampling' | 'receivingFindings'>;
};

/**
 * The pack's plan with the tenant's own numbers in place. They are checked again here: a new pack
 * version may no longer fit numbers that were right when they were saved.
 */
async function planToStart(
  { tx, auth, stamp }: CommandSession<StartInspectionInput>,
  { branchId, ports }: PlanScope,
  { code, plan }: { code: string; plan: SamplingPlan },
): Promise<SamplingPlan> {
  if (!ports.tenantSampling) {
    return plan;
  }
  const numbers = await ports.tenantSampling(tx, {
    tenantId: auth.tenantId,
    branchId,
    standardCode: code,
    at: stamp.at,
  });
  const problems = settableSamplingNumbers.problemsWith(plan, numbers);
  if (problems.length > 0) {
    const details = problems.map((problem) => `${problem.number}: ${problem.message}`);
    throw refusalOf(
      'standardCode',
      `${inspectionErrors.limitsDoNotFit.message} ${details.join(' ')}`,
    );
  }
  return settableSamplingNumbers.apply(plan, numbers);
}

/** The row of the standard's table for this lot size; null for a plan that has no table. */
function tableRowOf(
  { code, samplingTable }: InspectionStandard,
  { method }: SamplingPlan,
  lotSize: number,
): TableRow | null {
  if (method !== 'acceptance_table') {
    return null;
  }
  if (!samplingTable) {
    throw new Error(`Standard "${code}" samples by a table, and the host gave it none.`);
  }
  const row = samplingTable.bands.find(
    ({ lotSizeFrom, lotSizeTo }) =>
      lotSizeFrom <= lotSize && (lotSizeTo === null || lotSize <= lotSizeTo),
  );
  if (!row) {
    throw new CaptureRefusal(sampleErrors.samplingTableHasNoBand, 'standardCode');
  }
  return row;
}

function unitsByLot(units: readonly UnitToSample[]): Map<string | null, UnitToSample[]> {
  const byLot = new Map<string | null, UnitToSample[]>();
  for (const unit of units) {
    byLot.set(unit.lotCode, [...(byLot.get(unit.lotCode) ?? []), unit]);
  }
  return byLot;
}

const sumOf = (sizes: readonly number[]) => sizes.reduce((total, size) => total + size, 0);

/** The size of a lot as the plan counts it: its units, or the pieces they hold. */
function lotSizeOf({ basis }: SamplingPlan, units: readonly UnitToSample[]): number {
  return basis === 'pieces' ? sumOf(units.map(piecesIn)) : units.length;
}

/** The plan's count for each lot. A table is read once, for the whole request, and its size is spread. */
function targetSizesOf(
  plan: SamplingPlan,
  lotSizes: readonly number[],
  tableRow: TableRow | null,
): number[] {
  if (!tableRow) {
    return lotSizes.map((lotSize) => planSampleSize(plan, lotSize));
  }
  return splitSampleSize(planSampleSize(plan, sumOf(lotSizes), tableRow.sampleSize), lotSizes);
}

type SampledLot = {
  readonly lot: SamplingSnapshot['lots'][number];
  readonly joining: readonly JoiningUnit[];
};

interface LotToSample {
  readonly lotCode: string | null;
  readonly units: readonly UnitToSample[];
  readonly lotSize: number;
  readonly targetSize: number;
  readonly seed: string;
}

/**
 * Picks the plan's count from the units of a lot that are not flagged: a flagged unit comes on top.
 * When the plan takes every unit, a flagged one is simply among them.
 */
function sampleLot(
  plan: SamplingPlan,
  { lotCode, units, lotSize, targetSize, seed }: LotToSample,
  flaggedIds: ReadonlySet<string>,
): SampledLot {
  const { selection } = plan;
  const isManual = selection === 'manual';
  const excludedIds = plan.method === 'all' && !isManual ? new Set<string>() : flaggedIds;
  const picked = isManual ? [] : pickUnits({ units, excludedIds, selection, seed }, targetSize);
  const flagged = units.filter((unit) => excludedIds.has(unit.id));
  const joinAs = (origin: SampleOrigin) => (unit: UnitToSample) => ({
    inspectionUnitId: unit.id,
    origin,
    lotCode,
  });
  return {
    lot: { lotCode, lotSize, targetSize },
    joining: [...picked.map(joinAs('plan')), ...flagged.map(joinAs('flag'))],
  };
}

/** The sample a new inspection starts with; null when its standard has no plan. */
export async function sampleAtStart(
  session: CommandSession<StartInspectionInput>,
  scope: PlanScope,
  request: SampleRequest,
): Promise<SampleAtStart | null> {
  const { code, sampling } = request.standard;
  if (!sampling) {
    return null;
  }
  const plan = await planToStart(session, scope, { code, plan: sampling });
  const { requestId, source, units } = request;
  // Lot by lot, so that no lot of the request is left out.
  const lots = [...unitsByLot(units)];
  const lotSizes = lots.map(([, lotUnits]) => lotSizeOf(plan, lotUnits));
  // Without handling units the request is one unit, so a table on units is read for a lot of one.
  const tableRow = tableRowOf(request.standard, plan, sumOf(lotSizes));
  const base = { plan, round: FIRST_ROUND, furtherUnits: null, tableRow };
  // The inspector picks the pieces, so a plan on pieces needs no handling units.
  if (!request.hasHandlingUnits && plan.basis === 'units') {
    return { snapshot: { ...base, skipped: true, lots: [] }, joining: [] };
  }
  const flaggedIds = await flaggedUnitIds(session.tx, scope.ports.receivingFindings, {
    plan,
    source,
    units,
  });
  const targetSizes = targetSizesOf(plan, lotSizes, tableRow);
  const sampled = lots.map(([lotCode, lotUnits], index) =>
    sampleLot(
      plan,
      {
        lotCode,
        units: lotUnits,
        lotSize: lotSizes[index] ?? 0,
        targetSize: targetSizes[index] ?? 0,
        seed: lotSeed(requestId, lotCode),
      },
      flaggedIds,
    ),
  );
  return {
    snapshot: { ...base, skipped: false, lots: sampled.map(({ lot }) => lot) },
    joining: sampled.flatMap(({ joining }) => joining),
  };
}
