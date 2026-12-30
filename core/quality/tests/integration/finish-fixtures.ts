import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  createScoringRegistry,
  finishInspectionCommand,
  finishUnitCommand,
  startInspectionCommand,
  type QualityPorts,
  type ScoringMethod,
  type ScoringParameters,
} from '../../index';
import { inspectionRequest, inspectionUnit } from '../../infra/schema';
import { capture, clerk, resultBody, record, recordDefect, defectBody } from './capture-fixtures';
import { branchOf, callerOf, createUnitRequest, database, home } from './request-fixtures';
import { standardA, STARTER_GRANTED, REGISTERED_METHOD_KEY } from './start-inspection-fixtures';

const FIGURE_SUFFIX = '.5';

/** The limit in the parameters a method was given, or null when they name none. */
function limitOf({ limit }: ScoringParameters): string | null {
  return typeof limit === 'string' ? limit : null;
}

function limitShown(parameters: ScoringParameters): { limit?: string } {
  const limit = limitOf(parameters);
  return limit === null ? {} : { limit };
}

/**
 * A fake method: a unit's figure is its count of current defects and its grade names the limit it
 * was judged by. A lot's figure is the count of units it covers, and its grade lists that limit, if
 * any, and the unit figures it was given.
 */
function fakeMethod(version: number, lotVerdict: 'pass' | 'fail'): ScoringMethod {
  return {
    key: REGISTERED_METHOD_KEY,
    version,
    parametersSchema: z.custom<ScoringParameters>(),
    scoreUnit: ({ parameters, defects }) => ({
      measures: [
        { code: 'score', value: `${defects.length}${FIGURE_SUFFIX}`, ...limitShown(parameters) },
      ],
      grade: limitOf(parameters),
      verdict: defects.length > 0 ? 'fail' : 'pass',
    }),
    scoreLot: ({ parameters, unitScores }) => ({
      measures: [
        { code: 'score', value: `${unitScores.length}${FIGURE_SUFFIX}`, ...limitShown(parameters) },
      ],
      grade: [limitOf(parameters), ...unitScores.map((score) => score.measures[0]?.value)]
        .filter(Boolean)
        .join('|'),
      verdict: lotVerdict,
    }),
  };
}

export function finishPorts(
  options: {
    minimumUnits?: number;
    methodVersion?: number;
    lotVerdict?: 'pass' | 'fail';
    limit?: string;
    headlineMeasureCode?: string;
  } = {},
): Required<Pick<QualityPorts, 'standards' | 'defectCatalogue' | 'scoringMethods'>> {
  const scoringMethods = createScoringRegistry();
  scoringMethods.register(fakeMethod(options.methodVersion ?? 3, options.lotVerdict ?? 'pass'));
  const standard = {
    ...standardA,
    minimumUnits: options.minimumUnits ?? 2,
    ...(options.headlineMeasureCode && { headlineMeasureCode: options.headlineMeasureCode }),
    characteristics: [
      { code: 'length', label: 'Length', unit: 'MTR', required: true },
      { code: 'pieces', label: 'Pieces', unit: 'H87', required: false },
    ],
  };
  return {
    standards: () => [{ standard, parameters: { limit: options.limit ?? null } }],
    defectCatalogue: () => ({
      severityClasses: [{ code: 'minor', label: 'Minor', hint: null }],
      zones: [{ code: 'edge', label: 'Edge' }],
      defects: [{ code: 'defect_a', label: 'Defect A', severityClasses: ['minor'] }],
    }),
    scoringMethods,
  };
}

interface RunUnit {
  readonly id: string;
  readonly label: string;
  readonly stockKeyId: string;
}

interface StartedRun {
  readonly requestId: string;
  readonly units: readonly RunUnit[];
}

/** Makes a request of three units and starts its inspection with the fake method; units are in label order. */
export async function startRun(
  options: { minimumUnits?: number; limit?: string } = {},
): Promise<StartedRun> {
  const { requestId } = await createUnitRequest(clerk());
  return startRunOf(requestId, options);
}

/** Starts the inspection of a ready request at version 1 with the fake method. */
export async function startRunOf(
  requestId: string,
  options: { minimumUnits?: number; limit?: string } = {},
): Promise<StartedRun> {
  await executeCommand(
    await callerOf(clerk(), STARTER_GRANTED),
    startInspectionCommand({ branchId: branchOf(home(), 0).id, ports: finishPorts(options) }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-22',
      requestId,
      expectedRequestVersion: 1,
      standardCode: standardA.code,
    },
  );
  const units = await asUser(database, clerk(), (tx) =>
    tx
      .select({
        id: inspectionUnit.id,
        label: inspectionUnit.label,
        stockKeyId: inspectionUnit.stockKeyId,
      })
      .from(inspectionUnit)
      .where(eq(inspectionUnit.requestId, requestId))
      .orderBy(asc(inspectionUnit.position)),
  );
  return { requestId, units };
}

/** Records the required length, and a defect for each count asked, on the unit. */
export async function captureUnit(unitId: string, defects = 0): Promise<void> {
  await record(resultBody(unitId));
  for (let count = 0; count < defects; count += 1) {
    await recordDefect(defectBody(unitId));
  }
}

export function finishUnitBody(unitId: string, overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-22',
    inspectionUnitId: unitId,
    ...overrides,
  };
}

export function finishInspectionBody(requestId: string, overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-22',
    requestId,
    expectedRequestVersion: 2,
    ...overrides,
  };
}

type FinishPorts = Parameters<typeof finishUnitCommand>[0]['ports'];

export const finishUnit = (
  body: unknown,
  ports: FinishPorts = finishPorts(),
  options?: Parameters<typeof capture>[2],
) => capture((branchId) => finishUnitCommand({ branchId, ports }), body, options);

export const finishInspection = (
  body: unknown,
  ports: FinishPorts = finishPorts(),
  options?: Parameters<typeof capture>[2],
) => capture((branchId) => finishInspectionCommand({ branchId, ports }), body, options);

export async function storedRequestOf(requestId: string) {
  const [found] = await asUser(database, clerk(), (tx) =>
    tx
      .select({ state: inspectionRequest.state, version: inspectionRequest.version })
      .from(inspectionRequest)
      .where(eq(inspectionRequest.id, requestId)),
  );
  return found;
}
