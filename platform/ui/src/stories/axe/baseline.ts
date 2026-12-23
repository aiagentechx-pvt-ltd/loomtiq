/** The axe rules each story breaks today, by story key (`Title/Story`). It may only shrink. */
export type AxeBaseline = Record<string, readonly string[]>;

export interface AxeFinding {
  rule: string;
  colorScheme: 'light' | 'dark';
  /** The first element that breaks the rule, as a CSS selector. */
  selector: string;
}

/** What is wrong between a story's findings and its baseline entry: new rules, and rules now fixed. */
export function baselineProblems(
  storyKey: string,
  findings: readonly AxeFinding[],
  baseline: AxeBaseline,
): string[] {
  const allowed = baseline[storyKey] ?? [];
  const broken = findings
    .filter(({ rule }) => !allowed.includes(rule))
    .map(
      ({ rule, selector, colorScheme }) =>
        `${storyKey} breaks the axe rule ${rule} at ${selector} in ${colorScheme}.`,
    );
  const fixed = allowed
    .filter((rule) => !findings.some((finding) => finding.rule === rule))
    .map(
      (rule) => `${storyKey} no longer breaks ${rule}: remove it from stories-axe-baseline.json.`,
    );
  return [...broken, ...fixed];
}
