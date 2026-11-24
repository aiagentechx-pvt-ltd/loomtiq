import type { ImportFileSpec, RowIssue, TargetField } from './types';
import type { MappingDefinition } from './mapping';

/*
 * Every port method takes the tenant id first. A host implements these over its own
 * storage (the database-backed versions are not part of this package yet).
 */

export type JobStatus = 'staged' | 'validated' | 'committing' | 'committed' | 'committed_with_errors';

export interface ImportJob {
  id: string;
  tenantId: string;
  entity: string;
  sourceSystem: string;
  fileName: string;
  fileSpec: ImportFileSpec;
  fields: TargetField[];
  status: JobStatus;
  createdAt: string;
}

export interface ImportJobRepository {
  create(tenantId: string, job: ImportJob): Promise<void>;
  get(tenantId: string, jobId: string): Promise<ImportJob | undefined>;
  update(tenantId: string, jobId: string, patch: Partial<Pick<ImportJob, 'status'>>): Promise<ImportJob>;
}

/** `valid` means waiting to be committed. `committing` is written before the row is sent, so a crash leaves a trace. */
export type RowStatus = 'valid' | 'invalid' | 'committing' | 'committed' | 'failed';

export interface StagedRow {
  rowNumber: number;
  status: RowStatus;
  /** Validated values when the row is valid, mapped values otherwise. */
  values: Record<string, unknown>;
  /** Legacy key of the row, used for duplicate checks and the crosswalk. */
  legacyKey?: string;
  issues: RowIssue[];
  newId?: string;
  error?: string;
}

export interface RowQuery {
  statuses?: RowStatus[];
  /** Only rows after this row number. */
  afterRowNumber?: number;
  limit?: number;
}

export interface ImportRowRepository {
  /** Replaces all staged rows of the job. */
  putRows(tenantId: string, jobId: string, rows: StagedRow[]): Promise<void>;
  /** Rows in row-number order. */
  listRows(tenantId: string, jobId: string, query?: RowQuery): Promise<StagedRow[]>;
  updateRow(
    tenantId: string,
    jobId: string,
    rowNumber: number,
    patch: Partial<Pick<StagedRow, 'status' | 'newId' | 'error'>>,
  ): Promise<void>;
}

export interface MappingRepository {
  /** Insert or replace the mapping for (source system, entity). */
  save(tenantId: string, mapping: MappingDefinition): Promise<void>;
  get(tenantId: string, sourceSystem: string, entity: string): Promise<MappingDefinition | undefined>;
  list(tenantId: string, sourceSystem?: string): Promise<MappingDefinition[]>;
}

export interface CrosswalkEntry {
  entity: string;
  legacyKey: string;
  newId: string;
  /** Job that created the entry. */
  jobId: string;
}

export interface CrosswalkRepository {
  /** Idempotent: the same (entity, legacy key, id) again is a no-op. A different id for the same key throws. */
  put(tenantId: string, entry: CrosswalkEntry): Promise<void>;
  get(tenantId: string, entity: string, legacyKey: string): Promise<CrosswalkEntry | undefined>;
  getMany(tenantId: string, entity: string, legacyKeys: string[]): Promise<Map<string, CrosswalkEntry>>;
}

/** Answers which of the given keys exist for an entity, for example by querying the module's table. */
export interface ReferenceLookup {
  findExisting(tenantId: string, entity: string, keys: string[]): Promise<ReadonlySet<string>>;
}
