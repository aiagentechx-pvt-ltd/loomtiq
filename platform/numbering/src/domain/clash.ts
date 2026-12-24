import { parseTemplate, type ParsedTemplate, type TemplatePart } from './template';

/** What decides the text a series prints. */
export interface SeriesTemplate {
  readonly companyId: string;
  /** Null for a company-wide series. */
  readonly branchId: string | null;
  /** Null for a series that never restarts. */
  readonly fiscalYearLabel: string | null;
  readonly prefix: string;
  readonly template: string;
}

interface FixedText {
  readonly beforeSequence: string;
  readonly afterSequence: string;
}

// Stands in for each digit of a year, which is not stored with a series. Template text cannot hold
// it. A prefix is not checked, so a "?" in one is read as a year digit, which can only refuse more.
const YEAR_DIGIT = '?';
const DIGIT = /^[\d?]$/;

/**
 * Whether two different series can print one number. Padding does not keep them apart: `{seq:5}`
 * and `{seq:6}` meet at 100000. It does not know the branch and company codes, so it takes them to
 * differ from literal text and from the sequence, and it compares the texts on each side of `{seq}`
 * one by one. The unique index of the document table has the last word on what that misses.
 */
export function canPrintSameNumber(one: SeriesTemplate, other: SeriesTemplate): boolean {
  const parsedOne = parseTemplate(one.template);
  const parsedOther = parseTemplate(other.template);
  const bothPrint = (kind: TemplatePart['kind']) =>
    prints(parsedOne, kind) && prints(parsedOther, kind);
  if (bothPrint('company') && one.companyId !== other.companyId) return false;
  if (bothPrint('branch') && !canNumberSameBranch(one, other)) return false;
  if (bothPrint('fy') && areYearsOfOneCompany(one, other)) return false;
  const textOne = fixedTextOf(parsedOne, one.prefix);
  const textOther = fixedTextOf(parsedOther, other.prefix);
  return (
    differOnlyByLastDigits(textOne.beforeSequence, textOther.beforeSequence) &&
    differOnlyByFirstDigits(textOne.afterSequence, textOther.afterSequence)
  );
}

function prints(parsed: ParsedTemplate, kind: TemplatePart['kind']): boolean {
  return parsed.parts.some((part) => part.kind === kind);
}

/** A company-wide series can number any branch of its company. */
function canNumberSameBranch(one: SeriesTemplate, other: SeriesTemplate): boolean {
  if (one.companyId !== other.companyId) return false;
  return one.branchId === null || other.branchId === null || one.branchId === other.branchId;
}

/** Labels are compared inside one company only: two companies may name one year differently. */
function areYearsOfOneCompany(one: SeriesTemplate, other: SeriesTemplate): boolean {
  return one.companyId === other.companyId && one.fiscalYearLabel !== other.fiscalYearLabel;
}

function fixedTextOf(parsed: ParsedTemplate, prefix: string): FixedText {
  const sequenceAt = parsed.parts.findIndex((part) => part.kind === 'seq');
  const textOf = (parts: readonly TemplatePart[]) =>
    parts.map((part) => fixedPart(part, prefix)).join('');
  return {
    beforeSequence: textOf(parsed.parts.slice(0, sequenceAt)),
    afterSequence: textOf(parsed.parts.slice(sequenceAt + 1)),
  };
}

function fixedPart(part: TemplatePart, prefix: string): string {
  switch (part.kind) {
    case 'literal':
      return part.text;
    case 'prefix':
      return prefix;
    case 'fy':
      return YEAR_DIGIT.repeat(part.digits);
    case 'branch':
    case 'company':
    case 'seq':
      return `{${part.kind}}`;
  }
}

function differOnlyByLastDigits(one: string, other: string): boolean {
  const [shorter, longer] = byLength(one, other);
  return (
    canBeSameText(shorter, longer.slice(0, shorter.length)) &&
    isAllDigits(longer.slice(shorter.length))
  );
}

function differOnlyByFirstDigits(one: string, other: string): boolean {
  const [shorter, longer] = byLength(one, other);
  const extraLength = longer.length - shorter.length;
  return (
    canBeSameText(shorter, longer.slice(extraLength)) && isAllDigits(longer.slice(0, extraLength))
  );
}

function byLength(one: string, other: string): [shorter: string, longer: string] {
  return one.length <= other.length ? [one, other] : [other, one];
}

/** Both texts have the same length. A year digit can be any digit. */
function canBeSameText(one: string, other: string): boolean {
  return one.split('').every((character, position) => {
    const opposite = other.charAt(position);
    if (character === opposite) return true;
    const oneIsOfAYear = character === YEAR_DIGIT || opposite === YEAR_DIGIT;
    return oneIsOfAYear && isAllDigits(character + opposite);
  });
}

function isAllDigits(text: string): boolean {
  return [...text].every((character) => DIGIT.test(character));
}
