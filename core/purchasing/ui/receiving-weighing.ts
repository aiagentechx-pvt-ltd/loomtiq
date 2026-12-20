import type { ActivityListRow } from '@loomtiq/ui/form';
import type { MessageKey, MessageValues } from '@loomtiq/ui/shell';
import type { ReceivedPackageRow } from './package-weight-row';

type Translate = (key: MessageKey, values?: MessageValues) => string;

/** How many of the receipt's packages have a weighing. */
export function weighedCount(rows: readonly ReceivedPackageRow[]): {
  weighed: number;
  total: number;
} {
  return { weighed: rows.filter((row) => row.weighing !== null).length, total: rows.length };
}

const resultWords = {
  within: 'purchasing.packages.status.within',
  over: 'purchasing.packages.status.over',
  under: 'purchasing.packages.status.under',
  not_checked: 'purchasing.packages.status.notChecked',
} as const satisfies Record<NonNullable<ReceivedPackageRow['weighing']>['result'], MessageKey>;

export function weighingResultWord(result: keyof typeof resultWords, t: Translate): string {
  return t(resultWords[result]);
}

/**
 * The timer rows and one row for each package's latest weighing, newest first. When two share an
 * instant the timer row stays first.
 */
export function receivingActivityRows(
  timerRows: readonly ActivityListRow[],
  packages: readonly ReceivedPackageRow[],
  t: Translate,
): ActivityListRow[] {
  const weighingRows = packages.flatMap((row) =>
    row.weighing === null
      ? []
      : [
          {
            key: `weighing-${row.weighing.weighingId}`,
            text: t('purchasing.packages.activity.weighed', {
              code: row.packageCode,
              result: weighingResultWord(row.weighing.result, t),
            }),
            actor: row.weighing.weighedBy.name,
            at: row.weighing.weighedAt,
          },
        ],
  );
  return [...timerRows, ...weighingRows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
