import { planNextTry, type FailedTry, type RetryCounts } from '../domain/retry-plan';

/** In the middle of the jitter: a wait is exactly the one in the list. */
const noJitter = 0.5;
const waits = { waitsMinutes: [5, 15, 60], random: noJitter };
const noFailures: RetryCounts = { dataTries: 0, transientFailures: 0 };

function failedWith(
  errorClass: FailedTry['errorClass'],
  overrides: Partial<FailedTry> = {},
): FailedTry {
  return {
    errorClass,
    foundBeforeSending: false,
    retryAfterSeconds: null,
    arrivalCanBeLookedUp: true,
    ...overrides,
  };
}

const minutesInMs = (minutes: number): number => minutes * 60_000;

describe('retry plan', () => {
  it.each([
    [0, 5],
    [1, 15],
  ])('#492 TC5 waits after data failure %i + 1 for %i minutes', (dataTries, minutes) => {
    expect(planNextTry(failedWith('data'), { dataTries, transientFailures: 4 }, waits)).toEqual({
      status: 'waiting',
      waitMs: minutesInMs(minutes),
      dataTries: dataTries + 1,
      transientFailures: 0,
    });
  });

  it('#492 TC5 stops at the third data failure', () => {
    const counts = { dataTries: 2, transientFailures: 0 };
    expect(planNextTry(failedWith('data'), counts, waits)).toEqual({
      status: 'error',
      waitMs: null,
      dataTries: 3,
      transientFailures: 0,
    });
  });

  it('#492 TC5 stops at once for a data failure found before sending', () => {
    const failed = failedWith('data', { foundBeforeSending: true });
    expect(planNextTry(failed, noFailures, waits)).toMatchObject({
      status: 'error',
      waitMs: null,
      dataTries: 1,
    });
  });

  it('#492 TC5 holds a delivery of a closed period', () => {
    const counts = { dataTries: 1, transientFailures: 2 };
    expect(planNextTry(failedWith('period_closed'), counts, waits)).toEqual({
      status: 'held',
      waitMs: null,
      dataTries: 1,
      transientFailures: 0,
    });
  });

  it.each([
    ['system_down', 0, 5],
    ['system_down', 1, 15],
    ['system_down', 2, 60],
    ['system_down', 40, 60],
    ['throttled', 0, 5],
    ['unknown_outcome', 1, 15],
  ] as const)(
    '#492 TC5 waits after %s with %i failures before it for %i minutes, without a data try',
    (errorClass, transientFailures, minutes) => {
      const counts = { dataTries: 1, transientFailures };
      expect(planNextTry(failedWith(errorClass), counts, waits)).toEqual({
        status: 'waiting',
        waitMs: minutesInMs(minutes),
        dataTries: 1,
        transientFailures: transientFailures + 1,
      });
    },
  );

  it('#492 TC5 waits as long as the external system asked, without jitter', () => {
    const failed = failedWith('throttled', { retryAfterSeconds: 90 });
    expect(planNextTry(failed, noFailures, { ...waits, random: 0 }).waitMs).toEqual(
      minutesInMs(1.5),
    );
  });

  it('#492 TC5 holds an unknown outcome that nothing can look up', () => {
    const failed = failedWith('unknown_outcome', { arrivalCanBeLookedUp: false });
    expect(planNextTry(failed, noFailures, waits)).toEqual({
      status: 'held',
      waitMs: null,
      dataTries: 0,
      transientFailures: 1,
    });
  });

  it.each([
    [0, 4],
    [1, 6],
  ])('#492 TC5 spreads a wait of 5 minutes: random %i gives %i', (random, minutes) => {
    expect(planNextTry(failedWith('system_down'), noFailures, { ...waits, random }).waitMs).toEqual(
      minutesInMs(minutes),
    );
  });

  it('#492 repeats the only wait of a list of one', () => {
    const counts = { dataTries: 1, transientFailures: 0 };
    const oneWait = { ...waits, waitsMinutes: [7] };
    expect(planNextTry(failedWith('data'), counts, oneWait).waitMs).toEqual(minutesInMs(7));
  });
});
