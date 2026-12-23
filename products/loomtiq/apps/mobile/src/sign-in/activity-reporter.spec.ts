import { REPORT_PAUSE_MILLISECONDS, createActivityReporter } from './activity-reporter';

const START = new Date('2026-12-17T08:00:00.000Z').getTime();
const PAUSE_SECONDS = REPORT_PAUSE_MILLISECONDS / 1000;

const passSeconds = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1000);

function openReporter() {
  const report = jest.fn<Promise<void>, [Date]>().mockResolvedValue(undefined);
  /** The seconds after the start of each activity that was reported. */
  const reported = () => report.mock.calls.map(([activeAt]) => (activeAt.getTime() - START) / 1000);
  return { ...createActivityReporter(report), report, reported };
}

beforeEach(() => jest.useFakeTimers({ now: START }));
afterEach(() => jest.useRealTimers());

it('#641 TC13 the first activity is reported at once', () => {
  const { activitySeen, reported } = openReporter();
  activitySeen();
  expect(reported()).toEqual([0]);
});

it('#641 TC13 steady work is reported once in each pause, with its newest activity', async () => {
  const { activitySeen, reported } = openReporter();
  for (let second = 0; second < 2 * PAUSE_SECONDS; second += 10) {
    activitySeen();
    await passSeconds(10);
  }
  expect(reported()).toEqual([0, PAUSE_SECONDS - 10, 2 * PAUSE_SECONDS - 10]);
});

it('#641 TC13 without new activity nothing more is reported', async () => {
  const { activitySeen, reported } = openReporter();
  activitySeen();
  await passSeconds(10 * PAUSE_SECONDS);
  expect(reported()).toEqual([0]);
  activitySeen();
  expect(reported()).toEqual([0, 10 * PAUSE_SECONDS]);
});

it('#641 TC13 a failed report goes again after the pause, with the time of its activity', async () => {
  const { activitySeen, report, reported } = openReporter();
  report.mockRejectedValueOnce(new Error('no network'));
  activitySeen();
  await passSeconds(PAUSE_SECONDS);
  expect(reported()).toEqual([0, 0]);
  await passSeconds(PAUSE_SECONDS);
  expect(reported()).toEqual([0, 0]);
});

it('#641 TC13 newer activity takes the place of a report that failed', async () => {
  const { activitySeen, report, reported } = openReporter();
  report.mockRejectedValueOnce(new Error('no network'));
  activitySeen();
  await passSeconds(5);
  activitySeen();
  await passSeconds(PAUSE_SECONDS);
  expect(reported()).toEqual([0, 5]);
});

it('#641 TC14 after the stop nothing is reported, not even activity that waited', async () => {
  const { activitySeen, stop, reported } = openReporter();
  activitySeen();
  await passSeconds(5);
  activitySeen();
  stop();
  activitySeen();
  await passSeconds(2 * PAUSE_SECONDS);
  expect(reported()).toEqual([0]);
});
