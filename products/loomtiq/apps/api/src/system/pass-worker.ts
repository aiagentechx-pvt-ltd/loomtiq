import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';

/** Work that is done in passes. `stop` ends the pass that is running early. */
export interface PassJob {
  runOnce(): Promise<unknown>;
  stop(): void;
}

export interface PassWorkerOptions {
  /** The name in the log. */
  name: string;
  /** 0 starts no timer: for a setting that switches the job off, or a test that runs the passes itself. */
  intervalMs: number;
  /** Runs after the last pass, such as closing the job's pool. */
  onStop: () => Promise<void>;
}

/** Runs a job on an interval while the API is up. A pass never overlaps the one before it. */
export class PassWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;
  private readonly logger: Logger;

  constructor(
    private readonly job: PassJob,
    private readonly options: PassWorkerOptions,
  ) {
    this.logger = new Logger(options.name);
  }

  onApplicationBootstrap(): void {
    if (this.options.intervalMs <= 0) {
      return;
    }
    this.timer = setInterval(() => {
      this.tick();
    }, this.options.intervalMs);
    this.timer.unref();
    this.tick();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.job.stop();
    await this.running;
    await this.options.onStop();
  }

  private tick(): void {
    if (this.running) {
      return;
    }
    this.running = this.job
      .runOnce()
      .catch((error: unknown) => {
        this.logger.error(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        this.running = null;
      });
  }
}
