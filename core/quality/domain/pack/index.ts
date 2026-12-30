import { defectsPackSchema } from './defects-pack';
import type { QualityPackProblem } from './pack-problem';
import { samplingCrossProblems } from './sampling-cross-check';
import { samplingTablesPackSchema } from './sampling-pack';
import { scorecardPackSchema } from './scorecard-pack';
import { standardsPackSchema } from './standards-pack';

export { defectsPackSchema, type DefectsPack } from './defects-pack';
export type { QualityPackProblem } from './pack-problem';
export {
  samplingTablesPackSchema,
  tableClassCodes,
  type SamplingTablesPack,
} from './sampling-pack';
export { scorecardPackSchema, type ScorecardPack } from './scorecard-pack';
export { standardsPackSchema, type StandardsPack } from './standards-pack';

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const qualityPackTopics = {
  standards: standardsPackSchema,
  defects: defectsPackSchema,
  'sampling-tables': samplingTablesPackSchema,
  scorecard: scorecardPackSchema,
};

interface PackIssue {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

function problemsOf(
  file: QualityPackProblem['file'],
  issues: readonly PackIssue[] | undefined,
): QualityPackProblem[] {
  return (issues ?? []).map((issue) => ({
    file,
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));
}

/**
 * Checks the content of `standards.json`, `defects.json` and, when the pack has one,
 * `sampling-tables.json`; an empty list means the pack is sound. The rules that need two files are
 * checked once every file is sound by itself.
 */
export function checkQualityPack(
  standards: unknown,
  defects: unknown,
  tables: unknown = { tables: [] },
): QualityPackProblem[] {
  const parsedStandards = standardsPackSchema.safeParse(standards);
  const parsedDefects = defectsPackSchema.safeParse(defects);
  const parsedTables = samplingTablesPackSchema.safeParse(tables);
  if (parsedStandards.success && parsedDefects.success && parsedTables.success) {
    return samplingCrossProblems(parsedStandards.data, parsedDefects.data, parsedTables.data);
  }
  return [
    ...problemsOf('standards.json', parsedStandards.error?.issues),
    ...problemsOf('defects.json', parsedDefects.error?.issues),
    ...problemsOf('sampling-tables.json', parsedTables.error?.issues),
  ];
}
