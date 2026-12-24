import type { Runs } from '@loomtiq/contracts';
import { integrationSampleIds, sampleId } from './integration-sample';

type Run = Runs['rows'][number];

const MS_PER_MINUTE = 60_000;

const runOutcomes: readonly (Pick<Run, 'read' | 'sent' | 'failed' | 'notRouted'> & {
  minutesAgo: number;
  /** Null for a run that is still open. */
  minutesTaken: number | null;
  kind?: Run['kind'];
})[] = [
  { minutesAgo: 1, minutesTaken: null, read: 3, sent: 1, failed: 0, notRouted: 0 },
  { minutesAgo: 30, minutesTaken: 1.2, read: 6, sent: 5, failed: 1, notRouted: 0 },
  { minutesAgo: 90, minutesTaken: 0.5, read: 2, sent: 0, failed: 2, notRouted: 0 },
  {
    minutesAgo: 600,
    minutesTaken: 4.2,
    read: 0,
    sent: 0,
    failed: 0,
    notRouted: 0,
    kind: 'stock_check',
  },
  { minutesAgo: 4000, minutesTaken: 0.1, read: 84, sent: 83, failed: 0, notRouted: 1 },
];

/** Recent runs of the second sample connection, newest first: an open one and one of each result. */
export function runSamples(now: Date): Run[] {
  const minutesBefore = (minutes: number) =>
    new Date(now.getTime() - minutes * MS_PER_MINUTE).toISOString();
  return runOutcomes.map(({ minutesAgo, minutesTaken, kind = 'send', ...counts }, place) => ({
    runId: sampleId(61, place + 1),
    connection: { id: integrationSampleIds.failingConnection, name: 'Second system' },
    kind,
    startedAt: minutesBefore(minutesAgo),
    finishedAt: minutesTaken === null ? null : minutesBefore(minutesAgo - minutesTaken),
    ...counts,
  }));
}
