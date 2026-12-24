import type { Health } from '@loomtiq/contracts';
import type { IntegrationApi } from './integration-api';
import { healthSample } from './integration-sample';

export interface MemoryIntegrationApiOptions {
  /** Seed with the two sample connections. */
  withSampleConnections?: boolean;
}

/** In-memory integration API for the screens, their stories and their tests. */
export class MemoryIntegrationApi implements IntegrationApi {
  private readonly healthRows: Health['rows'];

  constructor(options: MemoryIntegrationApiOptions = {}) {
    this.healthRows = options.withSampleConnections ? healthSample.rows : [];
  }

  health(): Promise<Health> {
    return Promise.resolve({ rows: structuredClone(this.healthRows) });
  }
}
