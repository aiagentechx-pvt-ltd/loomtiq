import { partyRequestLimits } from '../domain/party-request-limits';

interface RateWindow {
  start: number;
  count: number;
}

/** One request to count. A missing address is not counted against any address. */
export interface PartyRequest {
  userId: string;
  write: boolean;
  address: string | undefined;
}

/**
 * Fixed one-minute windows in memory, keyed by user, by user writes and by client address. The
 * oldest keys are dropped past `maxKeys`. The clock is passed in so tests fix it.
 */
export class PartyRateLimit {
  private readonly windows = new Map<string, RateWindow>();

  constructor(private readonly now: () => Date) {}

  /** Counts the request. Returns the whole seconds left in the window when a limit is passed, else null. */
  admit(request: PartyRequest): number | null {
    const retryAfterSeconds = [
      this.countAgainst(`user:${request.userId}`, partyRequestLimits.perUser),
      request.write
        ? this.countAgainst(`write:${request.userId}`, partyRequestLimits.writesPerUser)
        : null,
      request.address === undefined
        ? null
        : this.countAgainst(`address:${request.address}`, partyRequestLimits.perAddress),
    ];
    const refused = retryAfterSeconds.filter((seconds): seconds is number => seconds !== null);
    return refused.length === 0 ? null : Math.max(...refused);
  }

  private countAgainst(key: string, limit: number): number | null {
    const now = this.now().getTime();
    const { windowMs } = partyRequestLimits;
    let current = this.windows.get(key);
    if (current && now - current.start >= windowMs) {
      this.windows.delete(key);
      current = undefined;
    }
    if (!current) {
      this.makeRoom();
      current = { start: now, count: 0 };
      this.windows.set(key, current);
    }
    current.count += 1;
    if (current.count <= limit) {
      return null;
    }
    return Math.max(1, Math.ceil((current.start + windowMs - now) / 1000));
  }

  private makeRoom(): void {
    while (this.windows.size >= partyRequestLimits.maxKeys) {
      const oldest = this.windows.keys().next();
      if (oldest.done) {
        return;
      }
      this.windows.delete(oldest.value);
    }
  }
}
