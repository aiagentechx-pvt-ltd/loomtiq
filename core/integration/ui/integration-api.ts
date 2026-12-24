import type { Health } from '@loomtiq/contracts';

/** The connector screens talk to this port. The HTTP client and the sample store both fit. */
export interface IntegrationApi {
  /** Each connection the caller may see, with its counts and the health of every outward flow. */
  health(): Promise<Health>;
}
