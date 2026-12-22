import {
  captureErrors,
  type InspectionRun,
  type InspectionSetup,
  type InspectionUnitView,
  type RecordCharacteristicResultInput,
  type Score,
  type VoidResultLineInput,
} from '@loomtiq/contracts';
import type { CaptureOutcome, QualityInspectionApi } from '@loomtiq/quality/ui';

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
    },
  ],
  severityClasses: [],
  zones: [],
  defects: [],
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
  };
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
  /** Reads that fail before the next one is answered. */
  failedReadsLeft = 0;
  private current: InspectionRun;
  private lineCount = 0;

  constructor(unitLabel = 'Roll') {
    this.current = startingRun(unitLabel);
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
    this.change(command.inspectionUnitId, (view) => [
      ...view.measurements,
      {
        lineId,
        characteristicCode: command.characteristicCode,
        value: command.value,
        recordedBy: 'Sample Inspector',
        recordedAt: sampleInstant,
      },
    ]);
    return Promise.resolve({ ok: true, result: { commandId: command.commandId, lineId } });
  }

  voidLine(command: VoidResultLineInput): Promise<CaptureOutcome> {
    this.voids.push(command);
    this.change(command.inspectionUnitId, (view) =>
      view.measurements.filter((line) => line.lineId !== command.lineId),
    );
    return Promise.resolve({
      ok: true,
      result: { commandId: command.commandId, lineId: command.lineId },
    });
  }

  recordDefect = notUsed;
  finishUnit = notUsed;
  finishInspection = notUsed;
  startInspection = notUsed;

  private unitOf(inspectionUnitId: string) {
    return this.current.units.find((unit) => unit.inspectionUnitId === inspectionUnitId);
  }

  private change(
    inspectionUnitId: string,
    measurementsOf: (unit: InspectionUnitView) => InspectionUnitView['measurements'],
  ) {
    this.current = {
      ...this.current,
      units: this.current.units.map((unit) => {
        if (unit.inspectionUnitId !== inspectionUnitId) return unit;
        const measurements = measurementsOf(unit);
        const missingCharacteristics = ['actual_length', 'cuttable_width'].filter(
          (code) => !measurements.some((line) => line.characteristicCode === code),
        );
        return {
          ...unit,
          measurements,
          missingCharacteristics,
          score: missingCharacteristics.length === 0 ? scoredUnit : null,
        };
      }),
    };
  }
}
