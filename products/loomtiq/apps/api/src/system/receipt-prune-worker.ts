import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { ReceiptPruner } from './receipt-pruner';

/**
 * Runs the receipt pruner on an interval while the API is up. A pass never overlaps the one
 * before it. On shutdown it stops the timer, tells the pruner to stop after the batch in
 * flight, waits for that, then runs `onStop` (the pruner's pool). An interval of 0 starts no
 * timer.
 */
export class ReceiptPruneWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;
  private readonly logger = new Logger('receipt-prune');

  constructor(
    private readonly pruner: ReceiptPruner,
    private readonly intervalMs: number,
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
    this.pruner.stop();
    await this.running;
    await this.onStop();
  }

  private tick(): void {
    if (this.running) {
      return;
    }
    const pass: Promise<unknown> = this.pruner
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
