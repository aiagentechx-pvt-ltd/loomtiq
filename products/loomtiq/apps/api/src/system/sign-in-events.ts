import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { permissionKey } from '@loomtiq/auth';
import {
  recordSignInEvent,
  signInEventEdit,
  type IdentityDirectory,
  type SignInEventData,
} from '@loomtiq/access';
import {
  systemPurpose,
  systemWriteCaller,
  type SystemEnv,
  type SystemPurpose,
} from './system-caller';

/** The audit actor id of the sign-in event writer. Never change it: audit rows name it. */
export const SIGN_IN_EVENT_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2104';

/** An event waits at most this long before it is in the audit log. */
export const SIGN_IN_EVENT_POLL_MS = 10_000;

const BATCH = 100;
const MAX_BATCHES_PER_PASS = 50;

export interface SignInEventSummary {
  written: number;
  failed: number;
}

/**
 * Moves the sign-in events IAM recorded into the security audit log. IAM and the product have
 * separate databases and cannot share a transaction, so IAM keeps each event until it is told it
 * was delivered. Delivery is at least once: the audit entry is keyed on the IAM event id, so an
 * event delivered twice is written once. An event that cannot be written stays at IAM and is
 * tried again on the next pass; it does not hold up the ones after it.
 */
export class SignInEventDrain {
  private readonly purpose: SystemPurpose;
  private stopping = false;

  constructor(
    private readonly env: SystemEnv,
    private readonly identity: IdentityDirectory,
    /** The tenants of this product. IAM serves other products too, and their events are not ours to take. */
    private readonly tenants: () => Promise<readonly string[]>,
    private readonly report: (message: string, error: unknown) => void = () => undefined,
  ) {
    this.purpose = systemPurpose(env.catalogue, {
      id: SIGN_IN_EVENT_ACTOR_ID,
      name: 'sign-in events',
      keys: [permissionKey(signInEventEdit)],
    });
  }

  stop(): void {
    this.stopping = true;
  }

  /**
   * One pass: the events of this host's tenants IAM holds, oldest first, in batches. IAM claims each
   * batch, so a replica running the same pass never writes the same event, and an event that fails
   * is skipped now and offered again when its claim ends (IAM stops offering it after a few tries).
   */
  async runOnce(): Promise<SignInEventSummary> {
    const summary: SignInEventSummary = { written: 0, failed: 0 };
    // Once per pass: counting each tenant's users is a transaction per tenant.
    const tenants = await this.tenants();
    for (let batches = 0; batches < MAX_BATCHES_PER_PASS && !this.stopping; batches += 1) {
      const events = await this.identity.takeSignInEvents(BATCH, tenants);
      if (events.length === 0) {
        break;
      }
      const delivered: string[] = [];
      for (const event of events) {
        try {
          await this.write(event);
          delivered.push(event.id);
          summary.written += 1;
        } catch (error) {
          summary.failed += 1;
          this.report(
            `The sign-in event ${event.id} could not be written to the audit log.`,
            error,
          );
        }
      }
      if (delivered.length > 0) {
        await this.identity.acknowledgeSignInEvents(delivered);
      }
    }
    // An empty acknowledgement still lets IAM remove what nothing will read again.
    await this.identity.acknowledgeSignInEvents([]);
    return summary;
  }

  private async write(event: SignInEventData): Promise<void> {
    const caller = await systemWriteCaller(this.env, this.purpose, event.organizationId);
    await recordSignInEvent(caller, event);
  }
}

/** Runs the drain on an interval while the API is up. A pass never overlaps the one before it. An interval of 0 starts no timer. */
export class SignInEventWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;
  private readonly logger = new Logger('sign-in-events');

  constructor(
    private readonly drain: SignInEventDrain,
    private readonly intervalMs: number = SIGN_IN_EVENT_POLL_MS,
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
    this.drain.stop();
    await this.running;
    await this.onStop();
  }

  private tick(): void {
    if (this.running) {
      return;
    }
    const pass: Promise<unknown> = this.drain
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
