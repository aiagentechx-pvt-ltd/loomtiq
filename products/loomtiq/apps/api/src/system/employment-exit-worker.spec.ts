import type { EmploymentExitConsumer } from './employment-exit-consumer';
import { EmploymentExitWorker } from './employment-exit-worker';

function consumerWith(
  runOnce: () => Promise<{ processed: number; failed: number }>,
  stop: () => void = () => undefined,
) {
  return { runOnce, stop } as unknown as EmploymentExitConsumer;
}

describe('EmploymentExitWorker', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs a pass at start and on each interval, never two at once', async () => {
    vi.useFakeTimers();
    let active = 0;
    let overlap = false;
    let passes = 0;
    const release: Array<() => void> = [];
    const worker = new EmploymentExitWorker(
      consumerWith(() => {
        passes += 1;
        active += 1;
        overlap ||= active > 1;
        return new Promise((resolve) => {
          release.push(() => {
            active -= 1;
            resolve({ processed: 0, failed: 0 });
          });
        });
      }),
      1000,
    );
    worker.onApplicationBootstrap();
    expect(passes).toBe(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(passes).toBe(1);
    release.shift()?.();
    await vi.advanceTimersByTimeAsync(1000);
    expect(passes).toBe(2);
    expect(overlap).toBe(false);
    release.shift()?.();
    await worker.onModuleDestroy();
  });

  it('tells the consumer to stop, waits for the pass in flight, then closes', async () => {
    vi.useFakeTimers();
    let finish: () => void = () => undefined;
    let closed = false;
    let stopped = false;
    const worker = new EmploymentExitWorker(
      consumerWith(
        () =>
          new Promise((resolve) => {
            finish = () => {
              resolve({ processed: 0, failed: 0 });
            };
          }),
        () => {
          stopped = true;
        },
      ),
      1000,
      () => {
        closed = true;
        return Promise.resolve();
      },
    );
    worker.onApplicationBootstrap();
    const destroyed = worker.onModuleDestroy();
    await Promise.resolve();
    expect(stopped).toBe(true);
    expect(closed).toBe(false);
    finish();
    await destroyed;
    expect(closed).toBe(true);
  });

  it('survives a failing pass and starts no timer for an interval of 0', async () => {
    vi.useFakeTimers();
    let passes = 0;
    const failing = new EmploymentExitWorker(
      consumerWith(() => {
        passes += 1;
        return Promise.reject(new Error('boom'));
      }),
      1000,
    );
    failing.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(2500);
    expect(passes).toBe(3);
    await failing.onModuleDestroy();

    const off = new EmploymentExitWorker(
      consumerWith(() => {
        passes += 1;
        return Promise.resolve({ processed: 0, failed: 0 });
      }),
      0,
    );
    off.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5000);
    expect(passes).toBe(3);
    await off.onModuleDestroy();
  });
});
