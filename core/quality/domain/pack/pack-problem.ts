/** One thing wrong in a pack file: the file, the path inside it and what is wrong. */
export interface QualityPackProblem {
  readonly file: 'standards.json' | 'defects.json' | 'sampling-tables.json';
  readonly path: string;
  readonly message: string;
}
