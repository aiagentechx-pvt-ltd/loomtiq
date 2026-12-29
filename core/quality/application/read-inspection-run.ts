import { inspectionRunSchema, type InspectionRun } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import {
  findCurrentLinesOfUnits,
  findResults,
  findRunOfRequest,
  findUnitsOfInspection,
} from '../infra/inspection-queries';
import { findSampleRows } from '../infra/sample-repository';
import { findEarlierResults } from '../infra/round-queries';
import { earlierRoundsOf } from './earlier-rounds';
import { photoIdsOfDefects } from './defect-photos';
import { inTenantScope, type QualityReader } from './read-worklist';
import { sampleViewOf } from './sample-view';
import { measuresOf, scoreLines, scoringOf, type InspectionScoring } from './scoring-support';

const OPEN_STATE = 'open';

type RunLines = Awaited<ReturnType<typeof readLinesOfUnits>>;
type CurrentLines = Awaited<ReturnType<typeof findCurrentLinesOfUnits>>;
type Results = Awaited<ReturnType<typeof findResults>>;
type UnitRecord = Awaited<ReturnType<typeof findUnitsOfInspection>>[number];

/** The current lines of the units, each defect with the ids of its photos. */
async function readLinesOfUnits(tx: AppDatabase, unitIds: string[]) {
  const { measurements, defects } = await findCurrentLinesOfUnits(tx, unitIds);
  const photoIds = await photoIdsOfDefects(
    tx,
    defects.map((line) => line.lineId),
  );
  return {
    measurements,
    defects: defects.map((line) => ({
      ...line,
      photoFileIds: photoIds.get(line.lineId) ?? [],
    })),
  };
}

/** The figures of one result, as stored: the value with six decimals and the limit it was judged against. */
function storedMeasures(
  measures: Results['measures'],
  owner: 'unitResultId' | 'lotResultId',
  id: string,
) {
  return measures
    .filter((measure) => measure[owner] === id)
    .map((measure) => ({
      code: measure.code,
      value: measure.value,
      unit: measure.unit,
      decimals: measure.decimals,
      limit: measure.limitValue,
    }));
}

/** A finished unit shows what was stored when it finished, never a new score. */
function storedScoreOf(unit: UnitRecord, results: Results) {
  const stored = results.unitResults.find((result) => result.unitId === unit.id);
  if (!stored) {
    throw new Error(`Inspection unit ${unit.id} is finished and has no stored result.`);
  }
  return {
    verdict: stored.verdict,
    grade: stored.grade,
    measures: storedMeasures(results.measures, 'unitResultId', stored.id),
  };
}

/** An open unit is scored now from its current lines, with the one scoring path the finish uses. */
function liveScoreOf(
  scoring: InspectionScoring,
  lines: Pick<CurrentLines, 'measurements' | 'defects'>,
) {
  const { score, missing } = scoreLines(scoring, lines);
  if (!score) {
    return { score: null, missing };
  }
  const measures = measuresOf(scoring.standard, score).map(({ limitValue, ...measure }) => ({
    ...measure,
    unit: null,
    limit: limitValue,
  }));
  return { score: { verdict: score.verdict, grade: score.grade, measures }, missing };
}

function unitViewOf(
  unit: UnitRecord,
  parts: { scoring: InspectionScoring; lines: RunLines; results: Results },
) {
  const measurements = parts.lines.measurements.filter((line) => line.unitId === unit.id);
  const defects = parts.lines.defects.filter((line) => line.unitId === unit.id);
  const isOpen = unit.state === OPEN_STATE;
  const { score, missing } = isOpen
    ? liveScoreOf(parts.scoring, {
        measurements,
        defects,
      })
    : { score: storedScoreOf(unit, parts.results), missing: [] };
  return {
    inspectionUnitId: unit.id,
    stockKeyId: unit.stockKeyId,
    label: unit.label,
    quantity: { value: unit.quantityValue, unit: unit.quantityUnit },
    state: unit.state,
    piecesChecked: unit.piecesChecked,
    lotCode: unit.lotCode,
    measurements: measurements.map((line) => ({
      lineId: line.lineId,
      characteristicCode: line.characteristicCode,
      value: { value: line.value, unit: line.unit },
      recordedBy: line.recordedByName,
      recordedAt: line.recordedAt.toISOString(),
    })),
    defects: defects.map((line) => ({
      lineId: line.lineId,
      defectCode: line.defectCode,
      severityClass: line.severityClassCode,
      along:
        line.alongValue === null || line.alongUnit === null
          ? null
          : { value: line.alongValue, unit: line.alongUnit },
      zone: line.zoneCode,
      photoFileIds: line.photoFileIds,
      recordedBy: line.recordedByName,
      recordedAt: line.recordedAt.toISOString(),
    })),
    score,
    scoreIsLive: isOpen,
    missingCharacteristics: missing,
  };
}

/**
 * The whole run of a request: each unit with its current lines and its score (stored once the unit
 * is finished, computed now while it is open), and the lot result once there is one. The number of
 * statements does not depend on the number of units. A request with no inspection, or of another
 * branch, is not found. When there are defects, one more statement reads the ids of their photos.
 * With a sampling plan, one more statement reads the sample. In
 * a further round, one statement for each earlier round and two more read what those said.
 */
export async function readInspectionRun(
  reader: QualityReader,
  requestId: string,
): Promise<InspectionRun> {
  return inTenantScope(reader, async (tx) => {
    const run = await findRunOfRequest(tx, reader.branchId, requestId);
    if (!run) {
      throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
    }
    const scoring = scoringOf(reader.ports, run);
    const units = await findUnitsOfInspection(tx, run.inspectionId);
    const unitIds = units.map((unit) => unit.id);
    const lines = await readLinesOfUnits(tx, unitIds);
    const results = await findResults(tx, run.inspectionId, unitIds);
    const { lot } = results;
    const rounds = await earlierRoundsOf(tx, run);
    const round = rounds.length + 1;
    const earlierResults = await findEarlierResults(tx, rounds);
    const { sample, fieldsOf } = sampleViewOf(
      {
        samplingSnapshot: run.samplingSnapshot,
        units,
        rows: run.samplingSnapshot === null ? [] : await findSampleRows(tx, run.inspectionId),
        hasFailedUnit: results.unitResults.some((result) => result.verdict === 'fail'),
      },
      reader.ports.defectCatalogue,
    );
    return inspectionRunSchema.parse({
      inspectionId: run.inspectionId,
      requestId: run.requestId,
      requestVersion: run.requestVersion,
      requestState: run.requestState,
      state: run.state,
      standard: {
        code: scoring.standard.code,
        version: run.standardVersion,
        label: scoring.standard.label,
        unitLabel: scoring.standard.unitLabel,
        minimumUnits: run.minimumUnits,
        scoringMethodKey: scoring.standard.scoringMethodKey,
      },
      units: units.map((unit) => ({
        ...unitViewOf(unit, { scoring, lines, results }),
        ...fieldsOf(unit.id),
        earlierResult: earlierResults.get(unit.stockKeyId) ?? null,
      })),
      sample,
      round,
      furtherUnits: rounds[0]?.furtherUnits ?? null,
      lotResult: lot && {
        verdict: lot.verdict,
        grade: lot.grade,
        measures: storedMeasures(results.measures, 'lotResultId', lot.id),
        unitsInspected: lot.unitsInspected,
        rounds: round,
      },
    });
  });
}
