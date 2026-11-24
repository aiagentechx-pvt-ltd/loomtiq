import type { OrganisationData } from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export interface OrganisationHistoryRow {
  occurredAt: string;
  actorLabel: string;
  field: string;
  before: string;
  after: string;
}

export type OrganisationLoadResult = { ok: true; data: OrganisationData | null } | { ok: false };

export type OrganisationWriteResult =
  { ok: true; data: OrganisationData } | { ok: false; failure: WriteFailureBody };

/** The organisation screen talks to this port. HTTP and the sample store both fit. */
export interface OrganisationApi {
  load(): OrganisationLoadResult | Promise<OrganisationLoadResult>;
  create(body: unknown): OrganisationWriteResult | Promise<OrganisationWriteResult>;
  update(body: unknown): OrganisationWriteResult | Promise<OrganisationWriteResult>;
  /** Rows for the history drawer. An empty list still shows the retention note. */
  history(
    id: string,
  ): readonly OrganisationHistoryRow[] | Promise<readonly OrganisationHistoryRow[]>;
}
