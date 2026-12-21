import { defectsPackSchema } from './defects-pack';
import { standardsPackSchema } from './standards-pack';

export { defectsPackSchema, type DefectsPack } from './defects-pack';
export { standardsPackSchema, type StandardsPack } from './standards-pack';

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const qualityPackTopics = {
  standards: standardsPackSchema,
  defects: defectsPackSchema,
};

/** One thing wrong in a pack file: the file, the path inside it and what is wrong. */
export interface QualityPackProblem {
  readonly file: 'standards.json' | 'defects.json';
  readonly path: string;
  readonly message: string;
}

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

/** Checks the content of `standards.json` and `defects.json`; an empty list means both are sound. */
export function checkQualityPack(standards: unknown, defects: unknown): QualityPackProblem[] {
  return [
    ...problemsOf('standards.json', standardsPackSchema.safeParse(standards).error?.issues),
    ...problemsOf('defects.json', defectsPackSchema.safeParse(defects).error?.issues),
  ];
}
