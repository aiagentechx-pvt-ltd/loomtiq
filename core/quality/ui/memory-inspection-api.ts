import {
  captureErrors,
  inspectionErrors,
  type InspectionRun,
  type InspectionUnitView,
  type StartInspectionResult,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { defectCountSample, SAMPLE_UNIT_COUNT, type InspectionSample } from './inspection-sample';
import type {
  CaptureOutcome,
  InspectionOutcome,
  QualityInspectionApi,
  CaptureResult,
} from './quality-inspection-api';
import { NOT_FOUND, STALE_VERSION } from './memory-quality-read-api';

const SAMPLE_INSTANT = '2026-12-01T08:00:00.000Z';
const SAMPLE_PERSON = 'Sample Inspector';

function refused<Result>(failure: { code: string; message: string }): InspectionOutcome<Result> {
  return { ok: false, failure };
}

/** The same command id returns the stored outcome; only an accepted command is stored. */
class Replays<Result> {
  private readonly store = new Map<string, InspectionOutcome<Result>>();

  run(commandId: string, apply: () => InspectionOutcome<Result>): InspectionOutcome<Result> {
    const earlier = this.store.get(commandId);
    if (earlier) {
      return earlier;
    }
    const outcome = apply();
    if (outcome.ok) {
      this.store.set(commandId, outcome);
    }
    return outcome;
  }
}

/** In-memory inspections, for the screen tests and for building before the backend exists. */
export class MemoryInspectionApi implements QualityInspectionApi {
  private readonly runs = new Map<string, InspectionRun>();
  private readonly started = new Replays<StartInspectionResult>();
  private readonly finished = new Replays<StartInspectionResult>();
  private readonly captured = new Replays<CaptureResult>();

  constructor(private readonly sample: InspectionSample = defectCountSample) {}

  /** An open unit is scored as soon as nothing it needs is missing, as the server does. */
  private scored(unit: InspectionUnitView): InspectionUnitView {
    const isMissing = unit.missingCharacteristics.length > 0;
    return { ...unit, score: isMissing ? null : this.sample.scoreUnit(unit) };
  }

  private unitRun(unitId: string): InspectionRun | undefined {
    return [...this.runs.values()].find((run) =>
      run.units.some((unit) => unit.inspectionUnitId === unitId),
    );
  }

  /** Changes one open unit of a run; a finished or unknown unit is refused. */
  private changeUnit(
    command: { commandId: string; inspectionUnitId: string },
    change: (unit: InspectionUnitView) => InspectionUnitView,
    lineId: string | null,
  ): CaptureOutcome {
    const { commandId, inspectionUnitId: unitId } = command;
    return this.captured.run(commandId, () => {
      const run = this.unitRun(unitId);
      const unit = run?.units.find((candidate) => candidate.inspectionUnitId === unitId);
      if (!run || !unit) {
        return refused(NOT_FOUND);
      }
      if (unit.state === 'finished') {
        return refused(captureErrors.unitFinished);
      }
      const units = run.units.map((candidate) => (candidate === unit ? change(unit) : candidate));
      this.runs.set(run.requestId, { ...run, units });
      return { ok: true, result: { commandId, lineId } };
    });
  }

  setup() {
    return Promise.resolve(this.sample.setup);
  }

  run(requestId: string) {
    return Promise.resolve(this.runs.get(requestId) ?? null);
  }

  startInspection(command: Parameters<QualityInspectionApi['startInspection']>[0]) {
    return Promise.resolve(
      this.started.run(command.commandId, () => {
        if (this.runs.has(command.requestId)) {
          return refused(inspectionErrors.alreadyStarted);
        }
        const standard = this.sample.setup.standards.find(
          (candidate) => candidate.code === command.standardCode,
        );
        if (!standard) {
          return refused(inspectionErrors.unknownStandard);
        }
        const run: InspectionRun = {
          inspectionId: newCommandId(),
          requestId: command.requestId,
          requestVersion: command.expectedRequestVersion + 1,
          requestState: 'in_progress',
          state: 'open',
          standard,
          units: Array.from({ length: SAMPLE_UNIT_COUNT }, (_, index) => ({
            inspectionUnitId: newCommandId(),
            stockKeyId: newCommandId(),
            label: `${standard.unitLabel} ${String(index + 1)}`,
            quantity: null,
            state: 'open',
            measurements: [],
            defects: [],
            score: null,
            scoreIsLive: true,
            missingCharacteristics: standard.characteristics.map((item) => item.code),
            earlierResult: null,
            lotCode: null,
            sampleOrigin: null,
            removal: null,
            piecesChecked: null,
          })),
          lotResult: null,
          round: 1,
          furtherUnits: null,
          sample: null,
        };
        this.runs.set(command.requestId, run);
        return {
          ok: true,
          result: {
            commandId: command.commandId,
            requestId: command.requestId,
            inspectionId: run.inspectionId,
            version: run.requestVersion,
            state: 'in_progress',
          },
        };
      }),
    );
  }

  recordResult(command: Parameters<QualityInspectionApi['recordResult']>[0]) {
    const lineId = newCommandId();
    return Promise.resolve(
      this.changeUnit(
        command,
        (unit) =>
          this.scored({
            ...unit,
            measurements: [
              ...unit.measurements,
              {
                lineId,
                characteristicCode: command.characteristicCode,
                value: command.value,
                recordedBy: SAMPLE_PERSON,
                recordedAt: SAMPLE_INSTANT,
              },
            ],
            missingCharacteristics: unit.missingCharacteristics.filter(
              (code) => code !== command.characteristicCode,
            ),
          }),
        lineId,
      ),
    );
  }

  recordDefect(command: Parameters<QualityInspectionApi['recordDefect']>[0]) {
    const lineId = newCommandId();
    return Promise.resolve(
      this.changeUnit(
        command,
        (unit) => {
          const defects = [
            ...unit.defects,
            {
              lineId,
              defectCode: command.defectCode,
              severityClass: command.severityClass,
              along: command.along,
              zone: command.zone,
              photoFileIds: command.photoFileIds ?? [],
              recordedBy: SAMPLE_PERSON,
              recordedAt: SAMPLE_INSTANT,
            },
          ];
          return this.scored({ ...unit, defects });
        },
        lineId,
      ),
    );
  }

  voidLine(command: Parameters<QualityInspectionApi['voidLine']>[0]) {
    return Promise.resolve(
      this.changeUnit(
        command,
        (unit) => {
          const defects = unit.defects.filter((line) => line.lineId !== command.lineId);
          const measurements = unit.measurements.filter((line) => line.lineId !== command.lineId);
          const voidedCodes = unit.measurements
            .filter((line) => line.lineId === command.lineId)
            .map((line) => line.characteristicCode);
          return this.scored({
            ...unit,
            defects,
            measurements,
            missingCharacteristics: [...unit.missingCharacteristics, ...voidedCodes],
          });
        },
        command.lineId,
      ),
    );
  }

  finishUnit(command: Parameters<QualityInspectionApi['finishUnit']>[0]) {
    return Promise.resolve(
      this.changeUnit(
        command,
        (unit) => ({
          ...unit,
          state: 'finished',
          score: this.sample.scoreUnit(unit),
          scoreIsLive: false,
        }),
        null,
      ),
    );
  }

  finishInspection(command: Parameters<QualityInspectionApi['finishInspection']>[0]) {
    return Promise.resolve(
      this.finished.run(command.commandId, () => {
        const run = this.runs.get(command.requestId);
        if (!run) {
          return refused(NOT_FOUND);
        }
        if (run.requestVersion !== command.expectedRequestVersion) {
          return refused(STALE_VERSION);
        }
        if (run.units.some((unit) => unit.state === 'open')) {
          return refused(captureErrors.unitNotFinished);
        }
        const lotResult = {
          ...this.sample.scoreLot(run.units),
          unitsInspected: run.units.length,
          rounds: 1,
        };
        const version = run.requestVersion + 1;
        this.runs.set(command.requestId, {
          ...run,
          state: 'finished',
          requestState: 'awaiting_decision',
          requestVersion: version,
          lotResult,
        });
        return {
          ok: true,
          result: {
            commandId: command.commandId,
            requestId: command.requestId,
            inspectionId: run.inspectionId,
            version,
            state: 'awaiting_decision',
          },
        };
      }),
    );
  }
}
