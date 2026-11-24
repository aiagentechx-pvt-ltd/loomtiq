import { addDecimal } from './decimal';
import type {
  AiConfigStore,
  CostCaps,
  Route,
  SpendQuery,
  StoredCredential,
  TenantKeyStore,
  UsageLog,
  UsageRecord,
} from './ports';

/** In memory implementations for tests and local development. Everything is keyed by tenant. */

export class InMemoryConfigStore implements AiConfigStore {
  private readonly routes = new Map<string, Route>();
  private readonly credentials = new Map<string, StoredCredential>();
  private readonly caps = new Map<string, CostCaps>();

  /** Use feature `*` for the tenant default route. */
  setRoute(tenantId: string, feature: string, route: Route): void {
    this.routes.set(`${tenantId}\u0000${feature}`, route);
  }

  setCredential(credential: StoredCredential): void {
    this.credentials.set(`${credential.tenantId}\u0000${credential.id}`, credential);
  }

  /** Use feature `*` for the tenant wide cap. */
  setCaps(tenantId: string, feature: string, caps: CostCaps): void {
    this.caps.set(`${tenantId}\u0000${feature}`, caps);
  }

  async getRoute(tenantId: string, feature: string): Promise<Route | null> {
    return this.routes.get(`${tenantId}\u0000${feature}`) ?? this.routes.get(`${tenantId}\u0000*`) ?? null;
  }

  async getCredential(tenantId: string, credentialId: string): Promise<StoredCredential | null> {
    return this.credentials.get(`${tenantId}\u0000${credentialId}`) ?? null;
  }

  async getCaps(tenantId: string, feature: string): Promise<CostCaps> {
    const tenant = this.caps.get(`${tenantId}\u0000*`) ?? {};
    const own = feature === '*' ? {} : (this.caps.get(`${tenantId}\u0000${feature}`) ?? {});
    return {
      tenantMonthlyUsd: tenant.tenantMonthlyUsd ?? own.tenantMonthlyUsd,
      featureMonthlyUsd: own.featureMonthlyUsd,
    };
  }
}

export class InMemoryTenantKeyStore implements TenantKeyStore {
  private readonly keys = new Map<string, Uint8Array>();

  set(tenantId: string, wrappedDek: Uint8Array): void {
    this.keys.set(tenantId, wrappedDek);
  }

  async getWrappedDek(tenantId: string): Promise<Uint8Array | null> {
    return this.keys.get(tenantId) ?? null;
  }
}

export class InMemoryUsageLog implements UsageLog {
  readonly records: UsageRecord[] = [];

  async append(record: UsageRecord): Promise<void> {
    this.records.push(record);
  }

  async spend(query: SpendQuery): Promise<string> {
    let total = '0';
    for (const r of this.records) {
      if (r.tenantId !== query.tenantId) continue;
      if (query.feature !== undefined && r.feature !== query.feature) continue;
      if (r.at < query.since) continue;
      total = addDecimal(total, r.costUsd);
    }
    return total;
  }
}
