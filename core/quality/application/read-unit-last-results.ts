import {
  unitLastResultsQuerySchema,
  unitLastResultsSchema,
  type UnitLastResult,
  type UnitLastResults,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  findNewestUnitResults,
  findMeasuresOfUnitResults,
  type LastUnitResultRow,
  type UnitResultMeasureRow,
} from '../infra/unit-result-queries';
import { parseQuery } from './parse-query';
import { inTenantScope, type QualityReader } from './read-worklist';

function measureLabel(reader: QualityReader, standardCode: string, measureCode: string): string {
  const listed = reader.ports.standards?.().find((entry) => entry.standard.code === standardCode);
  const measure = listed?.standard.measures.find((item) => item.code === measureCode);
  return measure?.label ?? measureCode;
}

function measureOrder(reader: QualityReader, standardCode: string): readonly string[] {
  const listed = reader.ports.standards?.().find((entry) => entry.standard.code === standardCode);
  return listed?.standard.measures.map((measure) => measure.code) ?? [];
}

function measuresOf(
  reader: QualityReader,
  row: LastUnitResultRow,
  stored: readonly UnitResultMeasureRow[],
): UnitLastResult['measures'] {
  const order = measureOrder(reader, row.standardCode);
  const own = stored.filter((measure) => measure.unitResultId === row.resultId);
  const ranked = [...own].sort((left, right) => {
    const leftAt = order.indexOf(left.code);
    const rightAt = order.indexOf(right.code);
    return (leftAt === -1 ? order.length : leftAt) - (rightAt === -1 ? order.length : rightAt);
  });
  return ranked.map((measure) => ({
    code: measure.code,
    label: measureLabel(reader, row.standardCode, measure.code),
    decimals: measure.decimals,
    value: measure.value,
  }));
}

async function lastResultsOf(
  tx: AppDatabase,
  reader: QualityReader,
  handlingUnitCodes: readonly string[],
): Promise<UnitLastResults> {
  const rows = await findNewestUnitResults(tx, reader.branchId, handlingUnitCodes);
  const stored = await findMeasuresOfUnitResults(
    tx,
    rows.map((row) => row.resultId),
  );
  return unitLastResultsSchema.parse({
    units: rows.map((row) => ({
      handlingUnitCode: row.handlingUnitCode,
      measures: measuresOf(reader, row, stored),
      grade: row.grade,
      verdict: row.verdict,
      finishedAt: row.finishedAt.toISOString(),
    })),
  });
}

/** The newest finished inspection result of each handling unit code that has one on this branch. */
export function readUnitLastResults(
  reader: QualityReader,
  rawQuery: unknown,
): Promise<UnitLastResults> {
  const query = parseQuery(unitLastResultsQuerySchema, rawQuery);
  return inTenantScope(reader, (tx) => lastResultsOf(tx, reader, query.handlingUnitCodes));
}
