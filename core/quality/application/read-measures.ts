import {
  qualityMeasuresSchema,
  reportPeriodQuerySchema,
  type QualityMeasures,
} from '@loomtiq/contracts';
import { reportWindowsOf } from '@loomtiq/periods';
import { countFirstPass } from '../infra/measure-queries';
import { parseQuery } from './parse-query';
import { inTenantScope, type QualityReader } from './read-worklist';

/** The branch's figures for the period asked for, up to its business date, and the period before. */
export async function readMeasures(
  reader: QualityReader,
  rawQuery: unknown,
  businessDate: string,
): Promise<QualityMeasures> {
  const { period } = parseQuery(reportPeriodQuerySchema, rawQuery);
  const windows = reportWindowsOf(period, businessDate);
  return inTenantScope(reader, async (tx) =>
    qualityMeasuresSchema.parse({
      firstPass: await countFirstPass(tx, reader.branchId, windows),
    }),
  );
}
