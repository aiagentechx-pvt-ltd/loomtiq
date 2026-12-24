import { PassWorker } from './pass-worker';

const HOUR = 3_600_000;

describe('a job that runs in passes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('#973 runs at the start and then once per interval, never two passes at once', async () => {
    let finishFirst = (): void => undefined;
    const runOnce = vi
      .fn<() => Promise<void>>()
      .mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValue(undefined);
    const worker = new PassWorker(
      { runOnce, stop: vi.fn() },
      { name: 'test', intervalMs: HOUR, onStop: () => Promise.resolve() },
    );

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(runOnce).toHaveBeenCalledTimes(1);

    finishFirst();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(runOnce).toHaveBeenCalledTimes(2);
    await worker.onModuleDestroy();
  });

  it('#973 waits for the pass that is running before it lets go of what the job uses', async () => {
    const steps: string[] = [];
    let finish = (): void => undefined;
    const pass = new Promise<void>((resolve) => (finish = resolve)).then(() => {
      steps.push('pass done');
    });
    const worker = new PassWorker(
      { runOnce: () => pass, stop: finish },
      {
        name: 'test',
        intervalMs: HOUR,
        onStop: () => {
          steps.push('closed');
          return Promise.resolve();
        },
      },
    );

    worker.onApplicationBootstrap();
    await worker.onModuleDestroy();

    expect(steps).toEqual(['pass done', 'closed']);
  });

  it('#501 TC6 never runs by itself when its interval is 0', async () => {
    const runOnce = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const onStop = vi.fn(() => Promise.resolve());
    const worker = new PassWorker(
      { runOnce, stop: vi.fn() },
      { name: 'test', intervalMs: 0, onStop },
    );

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(HOUR);
    await worker.onModuleDestroy();

    expect(runOnce).not.toHaveBeenCalled();
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});
