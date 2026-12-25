import { compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { convertsTo } from './exact-conversion';
import type { recipeBases } from './recipe';

/** A line as the version states it, with the base unit of its item. */
export interface LineOnBasis {
  readonly lineNumber: number;
  /** Null on a version by quantity. */
  readonly percentage: string | null;
  readonly isBalance: boolean;
  /** The unit of the line's quantity; by percentage, that of the batch. */
  readonly unit: string;
  readonly baseUnit: string;
  readonly linkAttributeKey: string | null;
  readonly underPercent: string;
  readonly overPercent: string;
}

/** What an output is expected in, with the base unit of its item. */
interface OutputOnBasis {
  readonly outputNumber: number;
  /** The unit of the expected quantity; for a share, that of the batch. */
  readonly unit: string;
  readonly baseUnit: string;
}

interface VersionOnBasis {
  readonly basis: (typeof recipeBases)[number];
  readonly lines: readonly LineOnBasis[];
  readonly outputs: readonly OutputOnBasis[];
}

type BasisProblem = { readonly message: string } & (
  | { readonly about: 'lines' }
  | { readonly about: 'line'; readonly lineNumber: number }
  | { readonly about: 'output'; readonly outputNumber: number }
);

const onLine = (line: LineOnBasis, message: string): BasisProblem => ({
  about: 'line',
  lineNumber: line.lineNumber,
  message,
});

const onLines = (message: string): BasisProblem => ({ about: 'lines', message });

/**
 * A line by percentage takes no link: its unit is of the batch's dimension (ADR-0039 D2). By
 * quantity a line has either a base quantity of its own or a link that gives one, never both.
 */
function linkProblem(line: LineOnBasis): BasisProblem | null {
  const { lineNumber, unit, baseUnit } = line;
  const converts = convertsTo(unit, baseUnit);
  if (line.linkAttributeKey !== null && line.percentage !== null) {
    return onLine(
      line,
      `Line ${lineNumber} is a percentage of the batch, so it takes no lot attribute.`,
    );
  }
  if (line.linkAttributeKey === null && !converts) {
    return onLine(
      line,
      `Line ${lineNumber} is in ${unit}, which does not convert to ${baseUnit}, the unit of its item.`,
    );
  }
  if (line.linkAttributeKey !== null && converts) {
    return onLine(
      line,
      `Line ${lineNumber} needs no lot attribute: ${unit} converts to ${baseUnit}, the unit of its item.`,
    );
  }
  return null;
}

function toleranceProblem(line: LineOnBasis): BasisProblem | null {
  const { lineNumber, underPercent, overPercent } = line;
  const isValid =
    compareDecimal(underPercent, '0') >= 0 &&
    compareDecimal(underPercent, '100') <= 0 &&
    compareDecimal(overPercent, '0') >= 0;
  return isValid
    ? null
    : onLine(
        line,
        `The tolerance of line ${lineNumber} is ${underPercent} percent under and ${overPercent} percent over. Under is 0 to 100, and over is 0 or more.`,
      );
}

function outputProblem(output: OutputOnBasis): BasisProblem | null {
  const { outputNumber, unit, baseUnit } = output;
  return convertsTo(unit, baseUnit)
    ? null
    : {
        about: 'output',
        outputNumber,
        message: `Output ${outputNumber} is expected in ${unit}, which does not convert to ${baseUnit}, the unit of its item.`,
      };
}

function percentageProblems(lines: readonly LineOnBasis[]): BasisProblem[] {
  const problems: BasisProblem[] = [];
  const sum = lines.reduce(
    (total, line) => total.plus(parseDecimal(line.percentage ?? '0')),
    parseDecimal('0'),
  );
  if (!sum.equals(100)) {
    problems.push(onLines(`The percentages add up to ${plainString(sum)}, not to 100.`));
  }
  const balanceLines = lines.filter((line) => line.isBalance).map((line) => line.lineNumber);
  if (balanceLines.length > 1) {
    problems.push(
      onLines(`Lines ${balanceLines.join(', ')} are all balance lines. A version has one at most.`),
    );
  }
  return problems;
}

const quantityProblems = (lines: readonly LineOnBasis[]) =>
  lines
    .filter((line) => line.isBalance)
    .map((line) =>
      onLine(
        line,
        `Line ${line.lineNumber} is a balance line, which only a version by percentage has.`,
      ),
    );

/**
 * What keeps a version from being saved, checked as a whole against its basis (ADR-0039 D2). Empty
 * when nothing does. The contract refuses some of it on a request already; here the figure and the
 * line are named, and a version that did not come in as a request is held to the same rules.
 */
export function recipeBasisProblems(version: VersionOnBasis): BasisProblem[] {
  const { basis, lines, outputs } = version;
  const ofBasis = basis === 'by_percentage' ? percentageProblems(lines) : quantityProblems(lines);
  const ofEach = [
    ...lines.flatMap((line) => [linkProblem(line), toleranceProblem(line)]),
    ...outputs.map(outputProblem),
  ];
  return [...ofBasis, ...ofEach.filter((problem) => problem !== null)];
}
