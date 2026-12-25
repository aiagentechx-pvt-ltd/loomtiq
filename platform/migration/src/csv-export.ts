import { toCsv, type CsvWriteOptions } from '@loomtiq/csv';
import type { DryRunReport } from './validate';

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
