import type {
  CrosswalkEntry,
  CrosswalkRepository,
  ImportJob,
  ImportJobRepository,
  ImportRowRepository,
  MappingRepository,
  RowQuery,
  StagedRow,
} from './ports';
import type { MappingDefinition } from './mapping';

const clone = <T>(v: T): T => structuredClone(v);

/** In-memory repositories for tests and local runs. Data is partitioned by tenant id. */
export class InMemoryJobRepository implements ImportJobRepository {
  private readonly jobs = new Map<string, ImportJob>();

  async create(tenantId: string, job: ImportJob): Promise<void> {
    if (job.tenantId !== tenantId) throw new Error('Job belongs to a different tenant.');
    const key = `${tenantId}|${job.id}`;
    if (this.jobs.has(key)) throw new Error(`Job ${job.id} already exists.`);
    this.jobs.set(key, clone(job));
  }

  async get(tenantId: string, jobId: string): Promise<ImportJob | undefined> {
    const job = this.jobs.get(`${tenantId}|${jobId}`);
    return job && clone(job);
  }

  async update(tenantId: string, jobId: string, patch: Partial<Pick<ImportJob, 'status'>>): Promise<ImportJob> {
    const job = this.jobs.get(`${tenantId}|${jobId}`);
    if (!job) throw new Error(`Job ${jobId} not found.`);
    Object.assign(job, patch);
    return clone(job);
  }
}

export class InMemoryRowRepository implements ImportRowRepository {
  private readonly rows = new Map<string, StagedRow[]>();

  async putRows(tenantId: string, jobId: string, rows: StagedRow[]): Promise<void> {
    this.rows.set(`${tenantId}|${jobId}`, clone(rows).sort((a, b) => a.rowNumber - b.rowNumber));
  }

  async listRows(tenantId: string, jobId: string, query: RowQuery = {}): Promise<StagedRow[]> {
    const { statuses, afterRowNumber = 0, limit } = query;
    const found = (this.rows.get(`${tenantId}|${jobId}`) ?? []).filter(
      (r) => r.rowNumber > afterRowNumber && (!statuses || statuses.includes(r.status)),
    );
    return clone(limit === undefined ? found : found.slice(0, limit));
  }

  async updateRow(
    tenantId: string,
    jobId: string,
    rowNumber: number,
    patch: Partial<Pick<StagedRow, 'status' | 'newId' | 'error'>>,
  ): Promise<void> {
    const row = this.rows.get(`${tenantId}|${jobId}`)?.find((r) => r.rowNumber === rowNumber);
    if (!row) throw new Error(`Row ${rowNumber} of job ${jobId} not found.`);
    Object.assign(row, patch);
  }
}

export class InMemoryMappingRepository implements MappingRepository {
  private readonly mappings = new Map<string, MappingDefinition>();

  async save(tenantId: string, mapping: MappingDefinition): Promise<void> {
    this.mappings.set(`${tenantId}|${mapping.sourceSystem}|${mapping.entity}`, clone(mapping));
  }

  async get(tenantId: string, sourceSystem: string, entity: string): Promise<MappingDefinition | undefined> {
    const m = this.mappings.get(`${tenantId}|${sourceSystem}|${entity}`);
    return m && clone(m);
  }

  async list(tenantId: string, sourceSystem?: string): Promise<MappingDefinition[]> {
    return [...this.mappings.entries()]
      .filter(([k, m]) => k.startsWith(`${tenantId}|`) && (!sourceSystem || m.sourceSystem === sourceSystem))
      .map(([, m]) => clone(m));
  }
}

export class InMemoryCrosswalkRepository implements CrosswalkRepository {
  private readonly entries = new Map<string, CrosswalkEntry>();

  private key(tenantId: string, entity: string, legacyKey: string): string {
    return JSON.stringify([tenantId, entity, legacyKey]);
  }

  async put(tenantId: string, entry: CrosswalkEntry): Promise<void> {
    const key = this.key(tenantId, entry.entity, entry.legacyKey);
    const existing = this.entries.get(key);
    if (existing && existing.newId !== entry.newId) {
      throw new Error(`Legacy key "${entry.legacyKey}" of ${entry.entity} already maps to ${existing.newId}.`);
    }
    if (!existing) this.entries.set(key, clone(entry));
  }

  async get(tenantId: string, entity: string, legacyKey: string): Promise<CrosswalkEntry | undefined> {
    const e = this.entries.get(this.key(tenantId, entity, legacyKey));
    return e && clone(e);
  }

  async getMany(tenantId: string, entity: string, legacyKeys: string[]): Promise<Map<string, CrosswalkEntry>> {
    const out = new Map<string, CrosswalkEntry>();
    for (const k of legacyKeys) {
      const e = await this.get(tenantId, entity, k);
      if (e) out.set(k, e);
    }
    return out;
  }
}
