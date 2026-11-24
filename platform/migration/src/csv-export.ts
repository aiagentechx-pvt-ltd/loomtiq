import type { DryRunReport } from './validate';

/**
 * Safe CSV and spreadsheet output (technical plan D40). A text cell that a spreadsheet would run
 * as a formula when the file is opened is written with a leading `'`, so it shows as text.
 * Numbers and booleans are written unchanged. Every CSV or spreadsheet export uses these
 * functions, so the rule has one definition.
 */

/** Characters a spreadsheet may skip before it reads `=`: whitespace (with NBSP), zero-width characters, a word joiner, a BOM. */
const LEADING_INVISIBLE = /^[\s​-‍⁠﻿]+/;

/** The start of the value as the check sees it: invisible characters dropped, full-width `＝ ＋ － ＠` folded to ASCII. */
function formulaHead(value: string): string {
  return value.replace(LEADING_INVISIBLE, '').slice(0, 256).normalize('NFKC');
}

/**
 * True when a spreadsheet would treat the text as a formula: it starts with `=` or `@`, a tab or a
 * carriage return, or with `+` or `-` followed by formula syntax (a call, a range, a pipe, a cell
 * reference). Leading whitespace and zero-width characters are skipped first. A plain signed
 * number (`-5.00`, `+3%`) and bullet text (`- Large boxes`) are not formulas.
 */
export function isFormulaLike(value: string): boolean {
  if (/^[\t\r]/.test(value)) return true;
  const head = formulaHead(value);
  if (/^[=@\t\r]/.test(head)) return true;
  if (!/^[+-]/.test(head)) return false;
  if (/^[+-]\s?[$€£]?\s?\d[\d,]*(?:\.\d+)?%?$/.test(head.trim())) return false;
  return /[(!|:"]|[A-Za-z]+\$?\d/.test(head);
}

/** Prefix `'` to formula-like text so it stays text. Applying it twice changes nothing more. */
export function neutralizeFormula(value: string): string {
  return isFormulaLike(value) ? `'${value}` : value;
}

/** A value an export may write. Dates are formatted by the caller (a business date or a UTC instant). */
export type CsvValue = string | number | boolean | null | undefined;

export interface CsvWriteOptions {
  /** One character that is not a quote or a line break. Defaults to a comma. */
  delimiter?: string;
  /** Defaults to CRLF, as RFC 4180 and spreadsheets expect. */
  lineEnding?: '\r\n' | '\n';
  /** Start the file with a UTF-8 byte-order mark so a spreadsheet reads non-ASCII text correctly. */
  byteOrderMark?: boolean;
}

function checkDelimiter(delimiter: string): void {
  if (delimiter.length !== 1 || delimiter === '"' || delimiter === "'" || delimiter === '\n' || delimiter === '\r') {
    throw new Error('The CSV delimiter must be one character that is not a quote or a line break.');
  }
}

/**
 * One CSV cell. Text is neutralized, then quoted when it holds the delimiter, a quote or a line
 * break (a doubled quote stands for a quote). Numbers and booleans are written as they are, and
 * null or undefined as an empty cell.
 */
export function csvCell(value: CsvValue, delimiter = ','): string {
  checkDelimiter(delimiter);
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' ? neutralizeFormula(value) : String(value);
  return text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A whole CSV file: an optional header row, then one line per row, each line ended. */
export function toCsv(
  header: readonly string[] | undefined,
  rows: readonly (readonly CsvValue[])[],
  options: CsvWriteOptions = {},
): string {
  const delimiter = options.delimiter ?? ',';
  checkDelimiter(delimiter);
  const lineEnding = options.lineEnding ?? '\r\n';
  const lines = (header ? [header, ...rows] : rows).map((row) =>
    row.map((value) => csvCell(value, delimiter)).join(delimiter),
  );
  const body = lines.map((line) => `${line}${lineEnding}`).join('');
  return options.byteOrderMark ? `﻿${body}` : body;
}

/** Column labels of the error report. A host may pass translated labels. */
export interface ReportColumnLabels {
  row: string;
  field: string;
  column: string;
  code: string;
  message: string;
}

const DEFAULT_REPORT_LABELS: ReportColumnLabels = {
  row: 'Row',
  field: 'Field',
  column: 'Source column',
  code: 'Code',
  message: 'Message',
};

/**
 * The dry-run error report as CSV: one line per issue, in row order, with the row number, target
 * field, source column, issue code and message. Source values echoed in a message are neutralized
 * like any other text, so a hostile upload cannot plant a formula in the report.
 */
export function dryRunReportCsv(
  report: DryRunReport,
  options: CsvWriteOptions & { labels?: Partial<ReportColumnLabels> } = {},
): string {
  const labels = { ...DEFAULT_REPORT_LABELS, ...options.labels };
  const issues = [...report.issues].sort((a, b) => a.rowNumber - b.rowNumber);
  return toCsv(
    [labels.row, labels.field, labels.column, labels.code, labels.message],
    issues.map((issue) => [issue.rowNumber, issue.field, issue.column ?? '', issue.code, issue.message]),
    options,
  );
}
