import { uuidv7 } from '@loomtiq/db';
import type { InspectionShift, useInspectionHost } from './inspection-host-support';

const ROLL_LENGTH = { value: '91.0', unit: 'MTR' };
const ROLL_WIDTH = { value: '57', unit: 'INH' };
/** Three 4-point holes and one 2-point slub make 14 points on a roll: 8.9 per 100 square yards. */
export const FOURTEEN_POINTS = ['hole', 'hole', 'hole', 'slub'] as const;
/**
 * Sixteen 4-point holes make 64 points: 40.6 per 100 square yards, over the roll limit of 40. With
 * two rolls of 14 points the lot average is 19.5, still within its limit of 20.
 */
export const OVER_THE_LIMIT = Array.from({ length: 16 }, () => 'hole' as const);

interface WorklistRow {
  requestId: string;
  version: number;
  state: string;
  item: { id: string; code: string };
  place?: { code: string } | null;
  unitCount?: number;
}

interface Measure {
  code: string;
  value: string;
  limit: string | null;
}

interface InspectionRun {
  requestVersion: number;
  units: {
    inspectionUnitId: string;
    stockKeyId: string | null;
    label: string;
    state: string;
    score: { verdict: string; measures: Measure[] } | null;
  }[];
  lotResult: { verdict: string; unitsInspected: number; measures: Measure[] } | null;
}

type RequestToInspect = Pick<WorklistRow, 'requestId' | 'version'>;

type InspectionHost = Pick<ReturnType<typeof useInspectionHost>, 'step'>;

function startSteps({ step }: InspectionHost) {
  async function rollRequest(shift: InspectionShift, itemCode: string): Promise<WorklistRow> {
    const worklist = await step<{ rows: WorklistRow[] }>(shift, {
      method: 'GET',
      path: '/v1/quality/worklist',
      bearer: shift.storekeeper,
    });
    const row = worklist.rows.find(
      (candidate) => candidate.item.code === itemCode && candidate.unitCount !== undefined,
    );
    if (!row) {
      throw new Error(`Expected an inspection request for ${itemCode} made of rolls`);
    }
    return row;
  }

  function inspectorWrite(shift: InspectionShift, path: string, body: object) {
    return step(shift, {
      method: 'POST',
      path,
      bearer: shift.inspector,
      body: { commandId: uuidv7(), ...body },
    });
  }

  function inspectorRead<T>(shift: InspectionShift, path: string) {
    return step<T>(shift, { method: 'GET', path, bearer: shift.inspector });
  }

  function readRun(shift: InspectionShift, requestId: string): Promise<InspectionRun> {
    return inspectorRead(shift, `/v1/quality/requests/${requestId}/inspection`);
  }

  /** The inspector starts the default standard on the request. */
  async function startInspection(shift: InspectionShift, held: RequestToInspect): Promise<void> {
    const setup = await inspectorRead<{ standards: { code: string; isDefault: boolean }[] }>(
      shift,
      '/v1/quality/inspection-setup',
    );
    const standard = setup.standards.find((candidate) => candidate.isDefault);
    if (!standard) {
      throw new Error('Expected a default standard from the pack');
    }
    await inspectorWrite(shift, `/v1/quality/requests/${held.requestId}/inspection/start`, {
      businessDate: shift.seeded.businessDate,
      requestId: held.requestId,
      expectedRequestVersion: held.version,
      standardCode: standard.code,
    });
  }

  return { rollRequest, inspectorWrite, readRun, startInspection };
}

function captureSteps({ inspectorWrite }: Pick<ReturnType<typeof startSteps>, 'inspectorWrite'>) {
  /** Measures one roll, records its defects and finishes it. */
  async function inspectRoll(
    shift: InspectionShift,
    inspectionUnitId: string,
    defects: readonly string[],
  ) {
    const unitPath = `/v1/quality/inspection-units/${inspectionUnitId}`;
    const common = { businessDate: shift.seeded.businessDate, inspectionUnitId };
    await inspectorWrite(shift, `${unitPath}/results`, {
      ...common,
      characteristicCode: 'actual_length',
      value: ROLL_LENGTH,
    });
    await inspectorWrite(shift, `${unitPath}/results`, {
      ...common,
      characteristicCode: 'cuttable_width',
      value: ROLL_WIDTH,
    });
    for (const defectCode of defects) {
      await inspectorWrite(shift, `${unitPath}/defects`, {
        ...common,
        defectCode,
        severityClass: defectCode === 'slub' ? 'points_2' : 'points_4',
        along: null,
        zone: null,
      });
    }
    await inspectorWrite(shift, `${unitPath}/finish`, common);
  }

  return { inspectRoll };
}

/** The inspector's steps through the 4-point inspection of a lot of rolls. */
export function rollInspectionSteps(host: InspectionHost) {
  const { rollRequest, inspectorWrite, readRun, startInspection } = startSteps(host);
  const { inspectRoll } = captureSteps({ inspectorWrite });

  /** Finishes each roll of a started inspection with its defects, then the lot. */
  async function inspectStarted(
    shift: InspectionShift,
    held: RequestToInspect,
    defectsOfRoll: readonly (readonly string[])[],
  ): Promise<InspectionRun> {
    const started = await readRun(shift, held.requestId);
    for (const [index, unit] of started.units.entries()) {
      await inspectRoll(shift, unit.inspectionUnitId, defectsOfRoll[index] ?? []);
    }
    const measured = await readRun(shift, held.requestId);
    await inspectorWrite(shift, `/v1/quality/requests/${held.requestId}/inspection/finish`, {
      businessDate: shift.seeded.businessDate,
      requestId: held.requestId,
      expectedRequestVersion: measured.requestVersion,
    });
    return readRun(shift, held.requestId);
  }

  async function inspectLot(
    shift: InspectionShift,
    held: RequestToInspect,
    defectsOfRoll: readonly (readonly string[])[],
  ): Promise<InspectionRun> {
    await startInspection(shift, held);
    return inspectStarted(shift, held, defectsOfRoll);
  }

  return {
    rollRequest,
    inspectorWrite,
    readRun,
    startInspection,
    inspectRoll,
    inspectStarted,
    inspectLot,
  };
}
