import { and, asc, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, type SeededUser } from '@loomtiq/testing';
import { executeCommand, WriteError, type CommandDefinition } from '@loomtiq/write';
import {
  recordDefectCommand,
  recordResultCommand,
  startInspectionCommand,
  voidResultLineCommand,
  type QualityPorts,
} from '../../index';
import { inspection, inspectionUnit } from '../../infra/schema';
import { branchOf, callerOf, createUnitRequest, database, home } from './request-fixtures';
import { standardA, STARTER_GRANTED, startPorts } from './start-inspection-fixtures';

/** The sample standard, plus a count that takes whole pieces, to try the decimals of a unit, and one in a unit with no factor. */
const captureStandard = {
  ...standardA,
  characteristics: [
    { code: 'length', label: 'Length', unit: 'MTR', required: true },
    { code: 'pieces', label: 'Pieces', unit: 'H87', required: false },
    { code: 'sets', label: 'Sets', unit: 'SET', required: false },
  ],
};

export const capturePorts: Required<
  Pick<QualityPorts, 'standards' | 'defectCatalogue' | 'scoringMethods'>
> = {
  standards: () => [{ standard: captureStandard, parameters: {} }],
  defectCatalogue: () => ({
    severityClasses: [
      { code: 'minor', label: 'Minor', hint: null },
      { code: 'major', label: 'Major', hint: null },
    ],
    zones: [{ code: 'edge', label: 'Edge' }],
    defects: [{ code: 'defect_a', label: 'Defect A', severityClasses: ['minor'] }],
  }),
  scoringMethods: startPorts.scoringMethods,
};

export const clerk = () => home().users.corporate;

/** Runs a capture command as the clerk on the first branch, unless told otherwise. */
export async function capture<Input, Result>(
  build: (branchId: string) => CommandDefinition<Input, Result>,
  body: unknown,
  options: { granted?: ReadonlySet<string>; user?: SeededUser; branchIndex?: 0 | 1 } = {},
) {
  const branch = branchOf(home(), options.branchIndex ?? 0);
  return executeCommand(
    await callerOf(options.user ?? clerk(), options.granted ?? STARTER_GRANTED),
    build(branch.id),
    body,
  );
}

export const record = (body: unknown, options?: Parameters<typeof capture>[2]) =>
  capture((branchId) => recordResultCommand({ branchId, ports: capturePorts }), body, options);
export const recordDefect = (body: unknown, options?: Parameters<typeof capture>[2]) =>
  capture((branchId) => recordDefectCommand({ branchId, ports: capturePorts }), body, options);
export const voidLine = (body: unknown, options?: Parameters<typeof capture>[2]) =>
  capture((branchId) => voidResultLineCommand({ branchId }), body, options);

/** Makes a request of three units and starts its inspection; returns the first unit's id. */
export async function openUnit(): Promise<{ requestId: string; unitId: string }> {
  const { requestId } = await createUnitRequest(clerk());
  await executeCommand(
    await callerOf(clerk(), STARTER_GRANTED),
    startInspectionCommand({ branchId: branchOf(home(), 0).id, ports: capturePorts }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-22',
      requestId,
      expectedRequestVersion: 1,
      standardCode: standardA.code,
    },
  );
  const [unit] = await asUser(database, clerk(), (tx) =>
    tx
      .select({ id: inspectionUnit.id })
      .from(inspectionUnit)
      .where(eq(inspectionUnit.requestId, requestId))
      .orderBy(asc(inspectionUnit.position))
      .limit(1),
  );
  if (!unit) {
    throw new Error('the started inspection has no unit');
  }
  return { requestId, unitId: unit.id };
}

export function resultBody(unitId: string, overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-22',
    inspectionUnitId: unitId,
    characteristicCode: 'length',
    value: { value: '12.5', unit: 'MTR' },
    ...overrides,
  };
}

export function defectBody(unitId: string, overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-22',
    inspectionUnitId: unitId,
    defectCode: 'defect_a',
    severityClass: 'minor',
    along: { value: '3.5', unit: 'MTR' },
    zone: 'edge',
    ...overrides,
  };
}

export function voidBody(unitId: string, lineId: string, overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-22',
    inspectionUnitId: unitId,
    lineKind: 'characteristic_result',
    lineId,
    reason: 'Read the wrong end',
    ...overrides,
  };
}

/** What a refused command tells the caller: its body, so a test sees the code and the field. */
export async function refusalBody(attempt: Promise<unknown>): Promise<unknown> {
  try {
    await attempt;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody();
    }
    throw error;
  }
  throw new Error('the command was not refused');
}

/** The newest value of each audited field of one row; entry ids are time-ordered. */
export async function auditedFields(entity: string, entityId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select()
      .from(auditEntryProbe)
      .where(and(eq(auditEntryProbe.entity, entity), eq(auditEntryProbe.entityId, entityId)))
      .orderBy(asc(auditEntryProbe.id)),
  );
  return Object.fromEntries(rows.map((row) => [row.fieldName, row.afterValue]));
}

export async function auditedRowCount(entity: string): Promise<number> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entity, entity)),
  );
  return rows.length;
}

/** The rows audited for an entity: one id per row, however many fields each row has. */
export async function auditedEntityIds(entity: string): Promise<readonly string[]> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .selectDistinct({ entityId: auditEntryProbe.entityId })
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entity, entity)),
  );
  return rows.map((row) => row.entityId);
}

/** Puts the unit, or its inspection, in a state by hand, as the finish command would have left it. */
export async function finish(target: 'unit' | 'inspection', id: string): Promise<void> {
  await asUser(database, clerk(), async (tx) => {
    if (target === 'unit') {
      await tx
        .update(inspectionUnit)
        .set({ state: 'finished' })
        .where(eq(inspectionUnit.id, id))
        .returning({ id: inspectionUnit.id });
      return;
    }
    await tx
      .update(inspection)
      .set({ state: 'finished' })
      .where(eq(inspection.requestId, id))
      .returning({ id: inspection.id });
  });
}
