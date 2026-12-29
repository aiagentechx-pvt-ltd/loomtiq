import { asc, eq } from 'drizzle-orm';
import type { InspectionStandard, ReceivingFinding, SamplingPlan } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { removeSampleUnitCommand } from '../../application/remove-sample-unit';
import { readInspectionRun } from '../../application/read-inspection-run';
import type { QualityPorts } from '../../application/ports';
import { startInspectionCommand } from '../../application/start-inspection';
import { readSamplingSnapshot, type SamplingSnapshot } from '../../domain';
import { inspection, inspectionSampleUnit, inspectionUnit } from '../../infra/schema';
import { finishPorts } from './finish-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  home,
  ports,
  requestBody,
} from './request-fixtures';
import {
  catalogue,
  standardA,
  STANDARD_PARAMETERS,
  STARTER_GRANTED,
  startPorts,
} from './start-inspection-fixtures';

type StartPorts = Parameters<typeof startInspectionCommand>[0]['ports'];

/** Ten percent of each lot, at least four units, picked by the system. */
export const tenPercentPlan: SamplingPlan = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 4,
  flaggedUnitsJoin: false,
  onUnitFail: { action: 'none' },
};

export const clerk = () => home().users.corporate;

export async function resetForSampling(): Promise<void> {
  await database.reset();
  await createSeries(clerk(), branchOf(home(), 0).companyId);
}

/** The ports of a host whose only standard samples by this plan. */
export function portsWithPlan(
  sampling: SamplingPlan | null,
  extra: Partial<StartPorts> = {},
  standard: InspectionStandard = standardA,
): StartPorts {
  return {
    ...startPorts,
    standards: () => [{ standard: { ...standard, sampling }, parameters: STANDARD_PARAMETERS }],
    ...extra,
  };
}

/** The unit code at a place of the lot; the codes sort as the places do. */
export function unitCode(lotCode: string | null, place: number): string {
  return `${lotCode ?? 'NO-LOT'}-${String(place).padStart(3, '0')}`;
}

/** Makes a ready request whose handling units hold one metre each: this many of each lot. */
export async function createLotsRequest(
  lots: readonly { lotCode?: string; unitCount: number }[],
  overrides: Parameters<typeof requestBody>[0] = {},
): Promise<string> {
  const stockKeys = lots.flatMap(({ lotCode, unitCount }) =>
    Array.from({ length: unitCount }, (_unit, index) => ({
      stockKeyId: uuidv7(),
      handlingUnitCode: unitCode(lotCode ?? null, index + 1),
      quantity: { value: '1', unit: 'MTR' },
      ...(lotCode === undefined ? {} : { lotCode }),
    })),
  );
  // A request of one lot carries that lot's code; one of several carries the receipt's.
  const onlyLot = lots.length === 1 ? lots[0]?.lotCode : undefined;
  const { data: created } = await create(
    clerk(),
    requestBody({
      stockKeyId: null,
      stockKeys,
      lot: {
        lotCode: onlyLot ?? 'GR-1/L-1',
        quantity: { value: String(stockKeys.length), unit: 'MTR' },
        units: [],
      },
      ...overrides,
    }),
  );
  return created.requestId;
}

export function startBody(requestId: string, overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-26',
    requestId,
    expectedRequestVersion: 1,
    standardCode: standardA.code,
    ...overrides,
  };
}

export async function startWith(ports: StartPorts, body: ReturnType<typeof startBody>) {
  const command = startInspectionCommand({ branchId: branchOf(home(), 0).id, ports });
  return executeCommand(await callerOf(clerk(), STARTER_GRANTED), command, body);
}

/** The sample rows of the request's inspection, in the order of their units. */
export async function sampleRowsOf(requestId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({
        inspectionUnitId: inspectionSampleUnit.inspectionUnitId,
        entry: inspectionSampleUnit.entry,
        origin: inspectionSampleUnit.origin,
        lotCode: inspectionSampleUnit.lotCode,
        position: inspectionUnit.position,
        label: inspectionUnit.label,
      })
      .from(inspectionSampleUnit)
      .innerJoin(inspectionUnit, eq(inspectionUnit.id, inspectionSampleUnit.inspectionUnitId))
      .where(eq(inspectionUnit.requestId, requestId))
      .orderBy(asc(inspectionUnit.position), asc(inspectionSampleUnit.id)),
  );
}

export async function storedInspection(requestId: string) {
  const [stored] = await asUser(database, clerk(), (tx) =>
    tx.select().from(inspection).where(eq(inspection.requestId, requestId)),
  );
  return stored;
}

export async function snapshotOf(requestId: string): Promise<SamplingSnapshot> {
  const text = (await storedInspection(requestId))?.samplingSnapshot;
  if (typeof text !== 'string') {
    throw new Error(`The inspection of request ${requestId} has no sampling snapshot.`);
  }
  return readSamplingSnapshot(text);
}

/** Every unit of the request's inspection, in the order of their places. */
export async function unitsOf(requestId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({ id: inspectionUnit.id, position: inspectionUnit.position })
      .from(inspectionUnit)
      .where(eq(inspectionUnit.requestId, requestId))
      .orderBy(asc(inspectionUnit.position)),
  );
}

const damaged = { code: 'damaged', label: 'Damaged' };

/** The ports of a host whose pack lists one reason, `damaged`, for taking a unit out. */
export const removalPorts = {
  defectCatalogue: () => ({ ...catalogue, unitRemovalReasons: [damaged] }),
};

export function removalBody(inspectionUnitId: string, overrides: Record<string, unknown> = {}) {
  return { commandId: uuidv7(), inspectionUnitId, reasonCode: damaged.code, ...overrides };
}

export async function takeOutOfSample(inspectionUnitId: string) {
  const branchId = branchOf(home(), 0).id;
  const command = removeSampleUnitCommand({ branchId, ports: removalPorts });
  return executeCommand(
    await callerOf(clerk(), STARTER_GRANTED),
    command,
    removalBody(inspectionUnitId),
  );
}

/** The run of the request as the inspection screen reads it. */
export async function readRun(
  requestId: string,
  extra: Partial<QualityPorts> = {},
  db: AppDatabase = database.app,
) {
  const { id: userId, tenantId, assignment } = clerk();
  const reader = {
    db,
    auth: { tenantId, userId, assignment },
    resolver: database.resolver,
    branchId: branchOf(home(), 0).id,
    ports: { ...ports, ...finishPorts(), ...extra },
  };
  return readInspectionRun(reader, requestId);
}

/** What receiving says of a package whose weight differed. */
export function findingOf(packageCode: string): ReceivingFinding {
  return {
    packageCode,
    packageLabel: packageCode,
    kind: 'gross_weight',
    declared: { value: '25', unit: 'KGM' },
    measured: { value: '26', unit: 'KGM' },
    difference: { value: '1', unit: 'KGM' },
    differencePercent: '4.0',
    tolerance: { overPercent: '2.0', underPercent: '2.0' },
    result: 'over',
    reason: { code: 'moisture', label: 'Moisture' },
  };
}
