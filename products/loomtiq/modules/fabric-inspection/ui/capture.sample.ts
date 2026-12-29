import {
  captureErrors,
  type InspectionRun,
  type InspectionSetup,
  type FinishInspectionInput,
  type FinishUnitInput,
  type InspectionUnitView,
  type RecordCharacteristicResultInput,
  type RecordDefectInput,
  type RemoveSampleUnitInput,
  type RemoveSampleUnitResult,
  type SamplingPlan,
  type Score,
  type VoidResultLineInput,
} from '@loomtiq/contracts';
import {
  joinedByWork,
  recounted,
  withoutUnit,
  withSample,
  type CaptureOutcome,
  type QualityInspectionApi,
  type StartOutcome,
} from '@loomtiq/quality/ui';
import { newCommandId } from '@loomtiq/ui/form';

export const sampleRequestId = '0199b2a0-7c31-7abc-8def-0f0000000001';

const requestVersion = 2;
const sampleInstant = '2026-12-01T08:00:00.000Z';

export const sampleSetup: InspectionSetup = {
  standards: [
    {
      code: 'four_point_woven',
      version: 1,
      packVersion: '1',
      label: 'Woven four-point',
      isDefault: true,
      unitLabel: 'Roll',
      minimumUnits: 1,
      characteristics: [
        { code: 'actual_length', label: 'Actual length', unit: 'MTR', required: true },
        { code: 'cuttable_width', label: 'Cuttable width', unit: 'INH', required: true },
      ],
      measures: [
        { code: 'points_total', label: 'Total points', decimals: 0 },
        { code: 'points_per_area', label: 'Points per 100 sq yd', decimals: 1 },
      ],
      scoringMethodKey: 'four_point',
      sampling: null,
      samplingTable: null,
    },
  ],
  severityClasses: [
    { code: 'points_1', label: '1', hint: 'Up to 3 in' },
    { code: 'points_2', label: '2', hint: '3 to 6 in' },
    { code: 'points_3', label: '3', hint: '6 to 9 in' },
    { code: 'points_4', label: '4', hint: 'Over 9 in, or a hole' },
  ],
  zones: [
    { code: 'left_edge', label: 'Left edge' },
    { code: 'left', label: 'Left' },
    { code: 'middle', label: 'Middle' },
    { code: 'right', label: 'Right' },
    { code: 'right_edge', label: 'Right edge' },
  ],
  defects: [
    {
      code: 'slub',
      label: 'Slub',
      severityClasses: ['points_1', 'points_2', 'points_3', 'points_4'],
    },
    { code: 'hole', label: 'Hole', severityClasses: ['points_4'] },
    {
      code: 'stain',
      label: 'Stain',
      severityClasses: ['points_1', 'points_2', 'points_3', 'points_4'],
    },
    {
      code: 'missing_end',
      label: 'Missing end',
      severityClasses: ['points_1', 'points_2', 'points_3', 'points_4'],
    },
    {
      code: 'shade_bar',
      label: 'Shade bar',
      severityClasses: ['points_1', 'points_2', 'points_3', 'points_4'],
    },
    {
      code: 'knot',
      label: 'Knot',
      severityClasses: ['points_1', 'points_2', 'points_3', 'points_4'],
    },
    {
      code: 'crease',
      label: 'Crease',
      severityClasses: ['points_1', 'points_2', 'points_3', 'points_4'],
    },
  ],
  unitRemovalReasons: [
    { code: 'not_found', label: 'Not found' },
    { code: 'damaged', label: 'Damaged' },
  ],
};

/** A plan that picks three of the six rolls. */
export const sampleOfThree: SamplingPlan = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 3,
  flaggedUnitsJoin: true,
  onUnitFail: { action: 'raise', raisedPercentage: '30' },
};

/** The server's answer for a unit that has both readings: a fixed one, so the screen's own arithmetic would show. */
const scoredUnit: Score = {
  verdict: 'pass',
  grade: 'a',
  measures: [
    { code: 'points_total', value: '14', unit: null, decimals: 0, limit: null },
    { code: 'points_per_area', value: '8.9', unit: null, decimals: 1, limit: '15' },
  ],
};

/** The server's answer for a unit with a defect on it: another fixed one. */
const scoredUnitWithDefects: Score = {
  verdict: 'within_tolerance',
  grade: 'b',
  measures: [
    { code: 'points_total', value: '17', unit: null, decimals: 0, limit: null },
    { code: 'points_per_area', value: '10.8', unit: null, decimals: 1, limit: '15' },
  ],
};

const rollLabels = ['R-0051', 'R-0054', 'R-0058', 'R-0061', 'R-0063', 'R-0066'];

function openUnit(label: string, index: number): InspectionUnitView {
  return {
    inspectionUnitId: `0199b2a0-7c31-7abc-8def-0a000000000${String(index)}`,
    stockKeyId: `0199b2a0-7c31-7abc-8def-0c000000000${String(index)}`,
    label,
    quantity: null,
    state: 'open',
    measurements: [],
    defects: [],
    score: null,
    scoreIsLive: true,
    missingCharacteristics: ['actual_length', 'cuttable_width'],
    earlierResult: null,
    lotCode: null,
    sampleOrigin: null,
    removal: null,
    piecesChecked: null,
  };
}

function startingRun(unitLabel: string): InspectionRun {
  const [standard] = sampleSetup.standards;
  return {
    inspectionId: '0199b2a0-7c31-7abc-8def-0b0000000001',
    requestId: sampleRequestId,
    requestVersion,
    requestState: 'in_progress',
    state: 'open',
    standard: {
      code: 'four_point_woven',
      version: 1,
      label: standard?.label ?? '',
      unitLabel,
      minimumUnits: 1,
    },
    units: rollLabels.map(openUnit),
    lotResult: null,
    round: 1,
    furtherUnits: null,
    sample: null,
  };
}

function scoreOf(
  unit: InspectionUnitView,
  missingCharacteristics: readonly string[],
): Score | null {
  if (missingCharacteristics.length > 0) return null;
  return unit.defects.length > 0 ? scoredUnitWithDefects : scoredUnit;
}

const notUsed = () => Promise.reject(new Error('The capture screen does not send this.'));

/**
 * A server stand-in for the capture screen: a run of six units that scores a unit once it has a
 * length and a width, refuses a second reading of the same thing, and keeps every command it got.
 */
export class SampleCaptureApi implements QualityInspectionApi {
  runReads = 0;
  readonly results: RecordCharacteristicResultInput[] = [];
  readonly voids: VoidResultLineInput[] = [];
  readonly defects: RecordDefectInput[] = [];
  readonly finishes: FinishUnitInput[] = [];
  readonly lotFinishes: FinishInspectionInput[] = [];
  readonly removals: RemoveSampleUnitInput[] = [];
  /** Stores any photo. A test takes it away, or makes it wait or refuse. */
  uploadPhoto: QualityInspectionApi['uploadPhoto'] = ({ name }) =>
    Promise.resolve({ ok: true, result: { id: newCommandId(), name } });
  /** The next defect command is refused with this. */
  defectRefusal: { code: string; message: string } | null = null;
  /** Defect commands that are recorded and then fail without an answer, as a lost connection does. */
  lostDefectAnswers = 0;
  /** Finish-lot commands that are carried out and then fail without an answer. */
  lostLotFinishAnswers = 0;
  /** Reads that fail before the next one is answered. */
  failedReadsLeft = 0;
  private current: InspectionRun;
  private lineCount = 0;

  constructor(unitLabel = 'Roll', plan: SamplingPlan | null = null) {
    this.current = withSample(startingRun(unitLabel), plan);
  }

  /** Puts the run in a state that no command of this stand-in makes. */
  replaceRun(edit: (run: InspectionRun) => InspectionRun): void {
    this.current = edit(this.current);
  }

  setup() {
    return Promise.resolve(sampleSetup);
  }

  run() {
    this.runReads += 1;
    if (this.failedReadsLeft > 0) {
      this.failedReadsLeft -= 1;
      return Promise.reject(new Error('The server did not answer.'));
    }
    return Promise.resolve(this.current);
  }

  recordResult(command: RecordCharacteristicResultInput): Promise<CaptureOutcome> {
    this.results.push(command);
    const unit = this.unitOf(command.inspectionUnitId);
    if (unit?.measurements.some((line) => line.characteristicCode === command.characteristicCode)) {
      return Promise.resolve({ ok: false, failure: captureErrors.characteristicAlreadyRecorded });
    }
    this.lineCount += 1;
    const lineId = `0199b2a0-7c31-7abc-8def-0d00000000${String(this.lineCount).padStart(2, '0')}`;
    this.change(command.inspectionUnitId, (view) => ({
      measurements: [
        ...view.measurements,
        {
          lineId,
          characteristicCode: command.characteristicCode,
          value: command.value,
          recordedBy: 'Sample Inspector',
          recordedAt: sampleInstant,
        },
      ],
    }));
    return Promise.resolve({ ok: true, result: { commandId: command.commandId, lineId } });
  }

  voidLine(command: VoidResultLineInput): Promise<CaptureOutcome> {
    this.voids.push(command);
    this.change(command.inspectionUnitId, (view) => ({
      measurements: view.measurements.filter((line) => line.lineId !== command.lineId),
      defects: view.defects.filter((line) => line.lineId !== command.lineId),
    }));
    return Promise.resolve({
      ok: true,
      result: { commandId: command.commandId, lineId: command.lineId },
    });
  }

  recordDefect(command: RecordDefectInput): Promise<CaptureOutcome> {
    this.defects.push(command);
    if (this.lostDefectAnswers > 0) {
      this.lostDefectAnswers -= 1;
      return Promise.reject(new Error('The server did not answer.'));
    }
    if (this.defectRefusal !== null) {
      return Promise.resolve({ ok: false, failure: this.defectRefusal });
    }
    this.lineCount += 1;
    const lineId = `0199b2a0-7c31-7abc-8def-0e00000000${String(this.lineCount).padStart(2, '0')}`;
    this.change(command.inspectionUnitId, (view) => ({
      defects: [
        ...view.defects,
        {
          lineId,
          defectCode: command.defectCode,
          severityClass: command.severityClass,
          along: command.along,
          zone: command.zone,
          photoFileIds: command.photoFileIds ?? [],
          recordedBy: 'Sample Inspector',
          recordedAt: sampleInstant,
        },
      ],
    }));
    return Promise.resolve({ ok: true, result: { commandId: command.commandId, lineId } });
  }

  finishUnit(command: FinishUnitInput): Promise<CaptureOutcome> {
    this.finishes.push(command);
    const unit = this.unitOf(command.inspectionUnitId);
    if (unit !== undefined && unit.missingCharacteristics.length > 0) {
      return Promise.resolve({ ok: false, failure: captureErrors.measurementsMissing });
    }
    this.change(command.inspectionUnitId, () => ({ state: 'finished' }));
    return Promise.resolve({ ok: true, result: { commandId: command.commandId, lineId: null } });
  }

  /** Refuses as the server does: a unit with lines still open, then too few finished units. */
  finishInspection(command: FinishInspectionInput): Promise<StartOutcome> {
    this.lotFinishes.push(command);
    const { units, standard } = this.current;
    const hasUnfinishedWork = units.some(
      (unit) =>
        unit.state !== 'finished' && (unit.measurements.length > 0 || unit.defects.length > 0),
    );
    if (hasUnfinishedWork) {
      return Promise.resolve({ ok: false, failure: captureErrors.unitNotFinished });
    }
    if (units.filter((unit) => unit.state === 'finished').length < standard.minimumUnits) {
      return Promise.resolve({ ok: false, failure: captureErrors.tooFewUnits });
    }
    const version = requestVersion + 1;
    this.current = { ...this.current, state: 'finished', requestVersion: version };
    if (this.lostLotFinishAnswers > 0) {
      this.lostLotFinishAnswers -= 1;
      return Promise.reject(new Error('The server did not answer.'));
    }
    return Promise.resolve({
      ok: true,
      result: {
        commandId: command.commandId,
        requestId: command.requestId,
        inspectionId: this.current.inspectionId,
        version,
        state: 'awaiting_decision',
      },
    });
  }

  startInspection = notUsed;

  removeSampleUnit(command: RemoveSampleUnitInput) {
    this.removals.push(command);
    const { commandId, inspectionUnitId, reasonCode } = command;
    const reason = sampleSetup.unitRemovalReasons.find(({ code }) => code === reasonCode);
    const { run, replacementUnitId } = withoutUnit(this.current, inspectionUnitId, {
      reasonCode,
      reason: reason?.label ?? '',
      recordedBy: 'Sample Inspector',
      recordedAt: sampleInstant,
    });
    this.current = run;
    const result: RemoveSampleUnitResult = { commandId, inspectionUnitId, replacementUnitId };
    return Promise.resolve({ ok: true as const, result });
  }

  private unitOf(inspectionUnitId: string) {
    return this.current.units.find((unit) => unit.inspectionUnitId === inspectionUnitId);
  }

  private change(
    inspectionUnitId: string,
    edit: (unit: InspectionUnitView) => Partial<InspectionUnitView>,
  ) {
    this.current = recounted({
      ...this.current,
      units: this.current.units.map((unit) => {
        if (unit.inspectionUnitId !== inspectionUnitId) return unit;
        const edited = { ...joinedByWork(this.current, unit), ...edit(unit) };
        const missingCharacteristics = ['actual_length', 'cuttable_width'].filter(
          (code) => !edited.measurements.some((line) => line.characteristicCode === code),
        );
        return {
          ...edited,
          missingCharacteristics,
          score: scoreOf(edited, missingCharacteristics),
        };
      }),
    });
  }
}
