import { acceptanceCountKey } from '../scoring/acceptance-count-method';
import type { DefectsPack } from './defects-pack';
import type { QualityPackProblem } from './pack-problem';
import { tableClassCodes, type SamplingTablesPack } from './sampling-pack';
import type { StandardsPack } from './standards-pack';

type PackStandard = StandardsPack['standards'][number];

function planTableProblems(
  { code, sampling, scoringMethodKey }: PackStandard,
  index: number,
  tableCodes: ReadonlySet<string>,
): QualityPackProblem[] {
  if (sampling?.method !== 'acceptance_table') {
    return [];
  }
  const problems: QualityPackProblem[] = [];
  const { tableCode } = sampling;
  if (tableCode !== undefined && !tableCodes.has(tableCode)) {
    problems.push({
      file: 'standards.json',
      path: `standards.${index}.sampling.tableCode`,
      message: `Standard "${code}" names sampling table "${tableCode}", which the pack does not have.`,
    });
  }
  if (scoringMethodKey !== acceptanceCountKey) {
    problems.push({
      file: 'standards.json',
      path: `standards.${index}.scoringMethodKey`,
      message: `Standard "${code}" samples by an acceptance table, so its scoring method is ${acceptanceCountKey}, not ${scoringMethodKey}.`,
    });
  }
  return problems;
}

/** What only two files together show: the tables the standards name, and the classes the tables count. */
export function samplingCrossProblems(
  { standards }: StandardsPack,
  { severityClasses }: DefectsPack,
  { tables }: SamplingTablesPack,
): QualityPackProblem[] {
  const tableCodes = new Set(tables.map((table) => table.code));
  const classCodes = new Set(severityClasses.map((severityClass) => severityClass.code));
  return [
    ...standards.flatMap((standard, index) => planTableProblems(standard, index, tableCodes)),
    ...tables.flatMap((table, index) =>
      tableClassCodes(table)
        .filter((classCode) => !classCodes.has(classCode))
        .map((classCode) => ({
          file: 'sampling-tables.json' as const,
          path: `tables.${index}`,
          message: `Table "${table.code}" counts severity class "${classCode}", which defects.json does not list.`,
        })),
    ),
  ];
}
