import type { Runs } from '@loomtiq/contracts';
import type { ChipTone } from '@loomtiq/ui/form';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';

export type Run = Runs['rows'][number];

const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
const MS_PER_HOUR = 3_600_000;

/** How far back the runs are read. */
export const runPeriods = {
  day: { hours: 24, wordKey: 'integration.recentRuns.period.day' },
  week: { hours: 168, wordKey: 'integration.recentRuns.period.week' },
} as const satisfies Record<string, { hours: number; wordKey: MessageKey }>;

export type RunPeriod = keyof typeof runPeriods;

export function isRunPeriod(value: string): value is RunPeriod {
  return Object.hasOwn(runPeriods, value);
}

export function periodStart(period: RunPeriod, now: Date): string {
  return new Date(now.getTime() - runPeriods[period].hours * MS_PER_HOUR).toISOString();
}

export const runKindWords = {
  send: 'integration.recentRuns.kind.send',
  stock_check: 'integration.recentRuns.kind.stockCheck',
} as const satisfies Record<Run['kind'], MessageKey>;

const resultLooks = {
  running: { tone: 'info', wordKey: 'integration.recentRuns.result.running' },
  done: { tone: 'success', wordKey: 'integration.recentRuns.result.done' },
  partial: { tone: 'warning', wordKey: 'integration.recentRuns.result.partial' },
  failed: { tone: 'error', wordKey: 'integration.recentRuns.result.failed' },
} as const satisfies Record<string, { tone: ChipTone; wordKey: MessageKey }>;

/** The contract counts what a run did. Its result follows from those counts. */
export function runResultLook({ finishedAt, sent, failed }: Run) {
  if (finishedAt === null) {
    return resultLooks.running;
  }
  if (failed === 0) {
    return resultLooks.done;
  }
  return sent > 0 ? resultLooks.partial : resultLooks.failed;
}

/** The time a run took, such as 4m 12s, or nothing while it is open. */
export function runTimeText(
  { startedAt, finishedAt }: Run,
  t: ReturnType<typeof useMessages>,
): string {
  if (finishedAt === null) {
    return '';
  }
  const seconds = Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / MS_PER_SECOND);
  return t('integration.recentRuns.duration', {
    minutes: Math.floor(seconds / SECONDS_PER_MINUTE),
    seconds: seconds % SECONDS_PER_MINUTE,
  });
}
