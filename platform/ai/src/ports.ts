import type { ProviderName } from './types';

/**
 * Ports a host application implements. Every method takes the tenant id and must only
 * ever return that tenant's data. The gateway has no database of its own.
 */

/** A provider credential. The API key is stored only as envelope ciphertext. */
export interface StoredCredential {
  id: string;
  tenantId: string;
  provider: ProviderName;
  /** Output of `sealApiKey`. */
  apiKeyCiphertext: Uint8Array;
  /** Required for azure-openai and openai-compatible. Checked by the SSRF guard. */
  endpointUrl?: string;
  organizationId?: string;
  apiVersion?: string;
  active: boolean;
}

/** One link of a fallback chain. */
export interface RouteStep {
  credentialId: string;
  model: string;
  maxTokens?: number;
  temperature?: number;
}

export interface RetryPolicy {
  /** Extra attempts on the same step per error kind. Missing kinds are not retried. */
  maxRetries?: Partial<Record<'rate_limit' | 'server' | 'timeout' | 'network', number>>;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

/** The ordered chain for one tenant and feature. */
export interface Route {
  steps: RouteStep[];
  retry?: RetryPolicy;
  /** Per attempt timeout. */
  timeoutMs?: number;
}

/** Monthly cost caps in USD as decimal strings. A missing cap means no cap. */
export interface CostCaps {
  tenantMonthlyUsd?: string;
  featureMonthlyUsd?: string;
}

export interface AiConfigStore {
  /** The route of a feature, or a tenant wide default route, or null. */
  getRoute(tenantId: string, feature: string): Promise<Route | null>;
  getCredential(tenantId: string, credentialId: string): Promise<StoredCredential | null>;
  getCaps(tenantId: string, feature: string): Promise<CostCaps>;
}

/** The wrapped data key of a tenant, as produced by `createTenantKey`. */
export interface TenantKeyStore {
  getWrappedDek(tenantId: string): Promise<Uint8Array | null>;
}

export type UsageOutcome = 'success' | 'error' | 'rate_limited' | 'timeout' | 'cost_capped';

/** One model call. It never holds prompt or completion text. */
export interface UsageRecord {
  tenantId: string;
  userId: string;
  feature: string;
  provider: ProviderName;
  credentialId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** USD as a decimal string. */
  costUsd: string;
  latencyMs: number;
  outcome: UsageOutcome;
  errorKind?: string;
  requestId?: string;
  at: Date;
}

export interface SpendQuery {
  tenantId: string;
  since: Date;
  /** Restrict to one feature. Omit for the whole tenant. */
  feature?: string;
}

export interface UsageLog {
  append(record: UsageRecord): Promise<void>;
  /** Sum of `costUsd` of the tenant's records since the given instant, as a decimal string. */
  spend(query: SpendQuery): Promise<string>;
}
