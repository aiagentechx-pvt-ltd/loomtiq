import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { EmploymentExitConsumer } from './employment-exit-consumer';

/** IAM must be disabled within 60 seconds of the approval, so a pass runs well inside that. */
export const EXIT_POLL_MS = 15_000;

/**
 * Runs the exit consumer on an interval while the API is up. A pass never overlaps
 * the one before it. On shutdown it stops the timer, tells the consumer to stop after
 * the event in flight, waits for that, then runs `onStop` (the consumer's pool). An
 * interval of 0 starts no timer.
 *
 * `platform/jobs` starts one durable workflow per business key and is not wired into
 * the API. This is a poll over an outbox, so a plain interval with row locks fits.
 */
export class EmploymentExitWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;
  private readonly logger = new Logger('employment-exit');

  constructor(
    private readonly consumer: EmploymentExitConsumer,
    private readonly intervalMs: number = EXIT_POLL_MS,
    private readonly onStop: () => Promise<void> = () => Promise.resolve(),
  ) {}

  onApplicationBootstrap(): void {
    if (this.intervalMs <= 0) {
      return;
    }
    this.timer = setInterval(() => {
      this.tick();
    }, this.intervalMs);
    this.timer.unref();
    this.tick();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.consumer.stop();
    await this.running;
    await this.onStop();
  }

  private tick(): void {
    if (this.running) {
      return;
    }
    const pass: Promise<unknown> = this.consumer
      .runOnce()
      .catch((error: unknown) => {
        this.logger.error(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (this.running === pass) {
          this.running = null;
        }
      });
    this.running = pass;
  }
}
