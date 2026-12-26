import {
  inspectionErrors,
  type InspectionStandard,
  type SamplingPlan,
  type StartInspectionInput,
} from '@loomtiq/contracts';
import type { CommandSession } from '@loomtiq/write';
import {
  lotSeed,
  pickUnits,
  planSampleSize,
  settableSamplingNumbers,
  type SamplingSnapshot,
} from '../domain/sampling';
import type { JoiningUnit } from '../infra/sample-repository';
import { refusalOf } from './field-refusal';
import type { QualityPorts } from './ports';

const FIRST_ROUND = 1;

/** A unit of the new inspection, with the lot of its stock; null when the request does not state it. */
export interface UnitToSample {
  readonly id: string;
  readonly position: number;
  readonly lotCode: string | null;
}

export interface SampleRequest {
  readonly requestId: string;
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
  readonly ports: Pick<QualityPorts, 'tenantSampling'>;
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

function refuseUnbuiltPlan(code: string, { method, basis }: SamplingPlan): void {
  if (method === 'acceptance_table') {
    throw new Error(`Standard "${code}" samples by the method ${method}, which is not built yet.`);
  }
  if (basis === 'pieces') {
    throw new Error(`Standard "${code}" samples on the basis ${basis}, which is not built yet.`);
  }
}

function unitsByLot(units: readonly UnitToSample[]): Map<string | null, UnitToSample[]> {
  const byLot = new Map<string | null, UnitToSample[]>();
  for (const unit of units) {
    byLot.set(unit.lotCode, [...(byLot.get(unit.lotCode) ?? []), unit]);
  }
  return byLot;
}

/** Sizes and picks the sample lot by lot, so that no lot of the request is left out. */
function sampleLots(plan: SamplingPlan, { requestId, units }: SampleRequest) {
  const { selection } = plan;
  return [...unitsByLot(units)].map(([lotCode, lotUnits]) => {
    const lotSize = lotUnits.length;
    const targetSize = planSampleSize(plan, lotSize);
    const seed = lotSeed(requestId, lotCode);
    const picked =
      selection === 'manual'
        ? []
        : pickUnits({ units: lotUnits, excludedIds: new Set(), selection, seed }, targetSize);
    return { lot: { lotCode, lotSize, targetSize }, picked };
  });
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
  const base = { plan, round: FIRST_ROUND, furtherUnits: null, tableRow: null };
  if (!request.hasHandlingUnits) {
    return { snapshot: { ...base, skipped: true, lots: [] }, joining: [] };
  }
  refuseUnbuiltPlan(code, plan);
  const sampled = sampleLots(plan, request);
  return {
    snapshot: { ...base, skipped: false, lots: sampled.map(({ lot }) => lot) },
    joining: sampled
      .flatMap(({ picked }) => picked)
      .map((unit) => ({ inspectionUnitId: unit.id, origin: 'plan', lotCode: unit.lotCode })),
  };
}
